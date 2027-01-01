import { randomInt, randomUUID } from 'node:crypto'
import {
  CARDS, DEFAULT_ROUNDS, HAZARDS, RELICS, STAGES, STEP_MS, TREASURE_DECK, TURN_SECONDS,
  collectTrail, copiesInPlay, isHazard, isRelic, repeatRisk, roundsForMode, treasureText, turnSteps, undrawnRelics,
} from '../shared/game.ts'
import type { Board, CardId, Choice, Player, Profile } from '../shared/game.ts'

import { danger, onDraw, weightedShares, resolveTurn, restriction, prepareMaps, protectRelics, stageItems, startShop, type Expansion } from './shop.ts'

export type Game = {
  dlc?: Expansion
  solo?: boolean
  board: Board
  players: Player[]
  deck: CardId[]
  decisions: Map<string, Choice>
  animationEnd?: number
}

export function emptyBoard(totalRounds = DEFAULT_ROUNDS): Board {
  return {
    phase: 'lobby', totalRounds, stage: 0, deckSize: 0, path: [], trail: 0, trailByCard: [], drawCount: 0, turn: 0,
    deadline: 0, history: [], removedHazards: [], discovered: [], onTrail: [],
  }
}

export function newPlayer(profile: Profile, bot = false): Player {
  return {
    ...profile, id: randomUUID(), online: true, bot, left: false, picked: false,
    state: 'active', score: 0, relics: [], bag: 0, gain: 0, lost: 0,
  }
}

function shuffle<T>(items: T[]) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[items[j], items[i]] = [items[i], items[j]]
  }
  return items
}

// Start each expedition with every treasure, whether the last one ended in camp or disaster.
// Only removed hazards and revealed relics are excluded for the rest of the game.
export function expeditionDeck(board: Board = { ...emptyBoard(), stage: 1 }): CardId[] {
  const hazards = HAZARDS.flatMap(id => Array.from({ length: copiesInPlay(board, id) }, () => id))
  return shuffle([...TREASURE_DECK, ...hazards, ...undrawnRelics(board)])
}

export function active(game: Game) {
  return game.players.filter(p => !p.left && p.state === 'active')
}

export function resetGame(game: Game) {
  const turn = game.board.turn
  game.board = { ...emptyBoard(roundsForMode(game.board.totalRounds, game.board.shop)), turn, shop: game.board.shop }
  game.dlc = undefined
  game.deck = []
  game.decisions.clear()
  game.players = game.players.filter(p => !p.left)
  for (const p of game.players) {
    Object.assign(p, { score: 0, relics: [], bag: 0, gain: 0, lost: 0, picked: false, state: 'active' })
  }
}

export function beginStage(game: Game, solo: boolean, deal = expeditionDeck) {
  if (!game.board.stage) game.board.totalRounds = roundsForMode(game.board.totalRounds, game.board.shop)
  if(game.board.shop)prepareMaps(game)
  const { stage, totalRounds, turn, removedHazards, discovered } = game.board
  game.solo=solo
  if (stage >= totalRounds) throw new Error('本局已结束')
  game.board = {
    ...emptyBoard(totalRounds), shop: game.board.shop, phase: 'playing', stage: stage + 1, turn, removedHazards, discovered,
  }
  const b = game.board
  game.deck = deal(b)
  protectRelics(game)
  b.deckSize = game.deck.length
  for (const p of game.players) {
    p.gain = p.bag = p.lost = 0
    p.state = p.left ? 'lost' : 'active'
  }
  if (b.shop) stageItems(game)
  b.history.push(`第 ${b.stage} 次远征 · ${STAGES[stage]}`)
  const added = stage < RELICS.length ? CARDS[RELICS[stage]] : null
  const relicNote = added ? `本轮新增${added.name}（${added.value} 分）` : '本轮不再新增神器'
  b.history.push(`${relicNote} · 洗牌时共 ${undrawnRelics(b).length} 张神器卡`)
  reveal(game, solo)
}

function clearChoices(game: Game) {
  game.decisions.clear()
  for (const p of game.players) p.picked = false
}

function endStage(game: Game, text: string) {
  const b = game.board
  b.phase = b.stage === b.totalRounds ? 'finished' : 'roundEnd'
  b.deadline = 0
  if (game.dlc) {
    startShop(game, !!game.solo)
  }
  if (b.onTrail.length) {
    b.history.push(`${game.dlc?'未带回的神器':'未带回的神器移出本局'} · ${b.onTrail.map(id => CARDS[id].name).join('、')}`)
  }
  if (b.trail) b.history.push(`沿途剩余 ${b.trail} 颗宝石，无人带回`)
  b.onTrail = []
  b.trail = 0
  b.trailByCard.fill(0)
  b.history.push(text)
  clearChoices(game)
}

// A new treasure never redistributes gems left by earlier draws.
export function divideTreasure(board: Board, explorers: Player[], value: number) {
  const share = Math.floor(value / explorers.length)
  let remainder = value
  for (const p of explorers) {
    const amount = board.weightedShares?.[p.id] ?? share
    p.bag += amount
    remainder -= amount
  }
  board.trail += remainder
  board.trailByCard[board.path.length - 1] += remainder
}

function reveal(game: Game, solo: boolean, campers: Player[] = [], pickup = 0) {
  const b = game.board
  clearChoices(game)
  const id = game.deck.shift()!
  const card = CARDS[id]
  const explorers = active(game)
  b.drawCount = explorers.length
  const repeat = isHazard(id) && b.path.includes(id)
  b.path.push(id)
  b.trailByCard.push(0)
  b.turn++
  b.weightedShares = game.dlc && card.kind === 'treasure' ? weightedShares(game, explorers, card.value) : undefined
  const share = b.weightedShares ? Math.max(...Object.values(b.weightedShares)) :
    card.kind === 'treasure' ? Math.floor(card.value / b.drawCount) : 0
  const steps = turnSteps(campers.length, pickup, campers.some(p => p.gain > 0), share)
  game.animationEnd = Date.now() + steps.reduce((ms, step) => ms + STEP_MS[step], 0)
  b.deadline = solo ? 0 : game.animationEnd + TURN_SECONDS * 1000

  if (card.kind === 'treasure') {
    divideTreasure(b, explorers, card.value)
    if (game.dlc) onDraw(game, explorers)
    const split = b.weightedShares ? '按权重分配 · '+explorers.map(p=>p.name+' '+b.weightedShares![p.id]+' 颗').join('、') :
      treasureText(card.value, explorers.length)
    b.history.push(`${card.name}（${card.value}）· ${split}。沿途共 ${b.trail} 颗`)
  } else if (isHazard(id)) {
    const label = CARDS[id].label
    if (!repeat) {
      if (game.dlc) onDraw(game, explorers)
      const warning = copiesInPlay(b, id) > 1 ? `再遇${label}就会失败` : '牌堆中已没有同类灾难'
      b.history.push(`首次遇到${label} · ${warning}`)
      return
    }
    if (game.dlc) {
      finishDanger(game,id,solo)
      return
    }
    b.disaster = id
    b.removedHazards.push(id)
    const lost = explorers.map(p => `${p.name} −${p.bag}`)
    for (const p of explorers) {
      p.lost = p.bag
      p.bag = 0
      p.state = 'lost'
    }
    b.history.push(`背包损失 · ${lost.join('、')}`)
    endStage(game, `再次遇到${label}，远征终止。本局移除 1 张${label}，还剩 ${copiesInPlay(b, id)} 张`)
  } else if (isRelic(id)) {
    if(game.dlc) onDraw(game,explorers)
    b.discovered.push(id)
    b.onTrail.push(id)
    b.history.push(`发现${card.name} · 价值 ${CARDS[id].value} 分，等待单独回营的探险家`)
  }
}

function finishDanger(game:Game,id:typeof HAZARDS[number],solo:boolean) {
  const b=game.board
  const previous=game.dlc!.step
  const result=danger(game,id)
  if(result==='wait'){
    if(game.dlc!.step!==previous){
      b.deadline=game.dlc!.step==='rewind'?Date.now()+10000:solo?0:Date.now()+TURN_SECONDS*1000
    }
    return
  }
  clearChoices(game)
  if(result==='rewound'){
    b.turn++
    b.deadline=solo?0:Date.now()+TURN_SECONDS*1000
    return
  }
  b.removedHazards.push(id)
  if(result==='continue'){
    b.path.pop()
    b.trailByCard.pop()
    b.deckSize--
    b.turn++
    b.deadline=solo?0:Date.now()+TURN_SECONDS*1000
    b.history.push('无畏者之心生效，幸存者可继续探索')
  }else{
    b.disaster=id
    endStage(game,'再次遇到'+CARDS[id].label+'，远征终止')
  }
}

export function choose(game: Game, player: Player, turn: number, choice: Choice) {
  const b = game.board
  if (b.phase !== 'playing' || turn !== b.turn) throw new Error('这一轮已经结束')
  if (player.left || player.state !== 'active') throw new Error('你已结束本次远征')
  if (player.picked) throw new Error('你已经做出了选择')
  if (choice !== 'explore' && choice !== 'camp') throw new Error('当前无法选择这个行动')
  if(game.dlc && choice==='camp'){
    const reason=restriction(game,player)
    if(reason)throw new Error(reason)
  }
  player.picked = true
  game.decisions.set(player.id, choice)
}

function returnToCamp(b: Board, campers: Player[]) {
  if (!campers.length) return 0
  const before = b.trail
  const { each: extra, remaining, trail } = collectTrail(b.trailByCard, campers.length)
  b.trailByCard = remaining
  b.trail = trail
  const relics = campers.length === 1 ? b.onTrail.splice(0) : []
  const points = relics.reduce((n, id) => n + CARDS[id].value, 0)
  const items = campers.map(p => {
    const gain = p.bag + extra + points
    const parts = [`背包 ${p.bag}`, `沿途 ${extra}`]
    if (relics.length) parts.push(`神器 ${points}`)
    p.relics.push(...relics)
    p.score += gain
    p.gain = gain
    p.bag = 0
    p.state = 'safe'
    return `${p.name} +${gain}（${parts.join(' + ')}）`
  })
  if (relics.length) b.history.push(`${campers[0].name} 独自带回${relics.map(id => CARDS[id].name).join('、')}`)
  b.history.push(`回营 · ${items.join('、')}。沿途 ${before} 颗，余 ${b.trail} 颗`)
  return extra
}

// First lock in the departing group's score. Only then may the next card affect those still inside.
export function settle(game: Game, solo: boolean) {
  const b = game.board
  const team = active(game)
  if (b.phase !== 'playing' || !team.every(p => p.picked)) return false
  if(game.dlc){
    if(game.dlc.pending){finishDanger(game,game.dlc.pending,solo);return true}
    const phase=game.dlc.step
    const result=resolveTurn(game)
    if(!result){
      if(phase!==game.dlc.step)b.deadline=solo?0:Date.now()+TURN_SECONDS*1000
      return true
    }
    if(!active(game).length || !game.deck.length)endStage(game,'本轮远征结束')
    else reveal(game,solo,result.leavers,result.pickup)
    return true
  }
  const campers = team.filter(p => game.decisions.get(p.id) === 'camp')
  const pickup = returnToCamp(b, campers)
  if (!active(game).length) endStage(game, '探索结束，队伍已返回营地')
  else reveal(game, solo, campers, pickup)
  return true
}

export function botChoice(game: Game, player: Player): Choice {
  const b = game.board
  const risk = repeatRisk(b).percent
  const prize = b.onTrail.length > 0
  if (!player.bag && !b.trail && !prize) return 'explore'
  if (risk === 100) return 'camp'
  const odds = risk * 1.65 + Math.min(28, player.bag * 1.4) + Math.min(12, b.trail) + (prize ? 32 : 0)
  return randomInt(100) < odds ? 'camp' : 'explore'
}
