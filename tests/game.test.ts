import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  active, beginStage, choose, divideTreasure, emptyBoard, expeditionDeck,
  newPlayer, resetGame, settle, type Game,
} from '../server/engine.ts'
import {
  CARDS, DEFAULT_ROUNDS, HAZARDS, MAX_PLAYERS, MAX_ROUNDS, RELICS, STAGES, STEP_MS, TREASURES, TREASURE_DECK, TURN_SECONDS,
  collectTrail, copiesInPlay, isHazard, isRelic, repeatRisk, undrawnRelics,
  type CardId, type Choice,
} from '../shared/game.ts'

function gameOf(count: number, cards?: CardId[]): Game {
  const game: Game = {
    board: emptyBoard(), players: Array.from({ length: count }, (_, avatar) =>
      newPlayer({ name: '探险家' + (avatar + 1), avatar })), decisions: new Map(), deck: [],
  }
  beginStage(game, true, cards ? () => cards.slice() : undefined)
  return game
}

function step(game: Game, ...choices: Choice[]) {
  const players = active(game)
  assert.equal(players.length, choices.length)
  players.forEach((p, i) => choose(game, p, game.board.turn, choices[i]))
  assert.equal(settle(game, true), true)
}

function everyone(g: Game, choice: Choice = 'explore') {
  step(g, ...active(g).map(() => choice))
}

// Move the given cards to the front without changing which cards the engine dealt.
function nextWith(g: Game, ...first: CardId[]) {
  beginStage(g, true, board => {
    const deck = expeditionDeck(board)
    for (const id of first) {
      const i = deck.indexOf(id)
      assert.notEqual(i, -1, `Missing ${id} in expedition ${g.board.stage}`)
      deck.splice(i, 1)
    }
    return [...first, ...deck]
  })
}

const originalValues = [1, 2, 3, 4, 5, 5, 7, 7, 9, 11, 11, 13, 14, 15, 17]
const treasureValues = originalValues.flatMap(value => [value, value, value])

test('the multiplayer decision window reserves time for the deal, advance and any returns', t => {
  const g = gameOf(3)
  assert.equal(g.board.deadline, 0)
  resetGame(g)
  t.mock.method(Date, 'now', () => 10000)
  beginStage(g, false, () => ['hoard', 'rocks', 'cup'])
  const deadline = Date.now() + STEP_MS.deal + STEP_MS.advance + TURN_SECONDS * 1000
  assert.equal(g.board.deadline, deadline + STEP_MS.share)
  for (const p of active(g)) choose(g, p, g.board.turn, 'explore')
  settle(g, false)
  assert.equal(g.board.deadline, deadline)
  for (const p of active(g)) choose(g, p, g.board.turn, p === g.players[0] ? 'explore' : 'camp')
  settle(g, false)
  assert.equal(g.board.deadline, deadline + STEP_MS.collect + STEP_MS.retreat + STEP_MS.bank)
})

test('pooled returns collect from newest cards first without relocating or double spending the residue', () => {
  const original = [5, 4, 0]
  assert.deepEqual(collectTrail(original, 2), { each: 4, remaining: [1, 0, 0], trail: 1 })
  assert.deepEqual(original, [5, 4, 0])
  const g = gameOf(6, ['emerald', 'emerald', 'undead', 'obsidian', 'undead'])
  everyone(g)
  assert.deepEqual(g.board.trailByCard, [5, 5])
  step(g, 'camp', 'camp', 'camp', 'explore', 'explore', 'explore')
  assert.deepEqual(g.board.trailByCard, [1, 0, 0])
  assert.deepEqual(g.players.map(p => p.score), [3, 3, 3, 0, 0, 0])
  step(g, 'camp', 'camp', 'explore')
  assert.deepEqual(g.board.trailByCard, [1, 0, 0, 0])
  assert.equal(g.players[5].bag, 7)
  everyone(g)
  assert.deepEqual(g.board.trailByCard, [0, 0, 0, 0, 0])
  assert.equal(g.players[5].lost, 7)
  beginStage(g, true, () => ['diamond'])
  assert.deepEqual(g.board.trailByCard, [1])
})

function checkTreasures(deck: CardId[]) {
  const cards = deck.filter(id => CARDS[id].kind === 'treasure')
  assert.equal(cards.length, 45)
  for (const id of TREASURES) assert.equal(cards.filter(card => card === id).length, 3, id)
  assert.deepEqual(cards.flatMap(id => {
    const card = CARDS[id]
    return card.kind === 'treasure' ? [card.value] : []
  }).sort((a, b) => a - b), treasureValues)
}

test('three copies of each original treasure keep the value ratios and all 15 hazards', () => {
  assert.deepEqual(TREASURES.map(id => CARDS[id].value), originalValues)
  assert.deepEqual(HAZARDS.map(id => CARDS[id].label), ['蜘蛛', '毒蛇', '火焰', '落石', '僵尸'])
  const first = new Set<string>()
  for (let i = 0; i < 100; i++) {
    const deck = expeditionDeck()
    first.add(CARDS[deck[0]].kind)
    checkTreasures(deck)
    for (const id of HAZARDS) assert.equal(deck.filter(c => c === id).length, 3)
    assert.equal(deck.length, 61)
    assert.deepEqual(deck.filter(isRelic), ['cup'])
  }
  assert.ok(first.has('hazard'))
})

test('all table sizes split every new treasure evenly without touching earlier remainders', () => {
  for (let n = 1; n <= MAX_PLAYERS; n++) {
    const g = gameOf(n, [...TREASURE_DECK])
    let total = 0
    let previous = 0
    for (const [i, id] of TREASURE_DECK.entries()) {
      const value = CARDS[id].value
      if (i > 0) everyone(g)
      total += value
      assert.equal(g.board.trail, previous + value % n)
      assert.equal(g.board.trailByCard[i], value % n)
      assert.equal(g.board.trailByCard.reduce((sum, x) => sum + x, 0), g.board.trail)
      assert.ok(g.players.every(p => p.bag === g.players[0].bag))
      assert.equal(g.board.trail + n * g.players[0].bag, total)
      previous = g.board.trail
    }
    everyone(g, 'camp')
    assert.ok(g.players.every(p => p.score === Math.floor(total / n)))
    assert.equal(g.board.trail, 0)
  }
})

test('every treasure returns after all 45 were drawn, both on retreat and on disaster', () => {
  for (const retreat of [true, false]) {
    const g = gameOf(6, [...TREASURE_DECK, 'undead', 'undead'])
    for (let i = 1; i < 45; i++) everyone(g)
    checkTreasures(g.board.path)
    assert.deepEqual(g.deck, ['undead', 'undead'])
    assert.equal(g.board.phase, 'playing')
    if (retreat) everyone(g, 'camp')
    else {
      everyone(g)
      everyone(g)
    }
    assert.equal(g.board.phase, 'roundEnd')
    assert.deepEqual(g.board.removedHazards, retreat ? [] : ['undead'])
    beginStage(g, true)
    assert.equal(g.board.path.length, 1)
    checkTreasures([...g.board.path, ...g.deck])
    assert.equal(g.board.deckSize, retreat ? 62 : 61)
  }
})

test('six-player worked example including the hypothetical 10-point treasure', () => {
  const g = gameOf(6, ['emerald', 'undead', 'spider', 'obsidian', 'undead'])
  const bags = () => g.players.map(p => p.bag)
  assert.deepEqual(bags(), [0, 0, 0, 0, 0, 0])
  assert.equal(g.board.trail, 5)

  // 10 is intentionally not in the photographed deck. Exercise the same split as a normal draw.
  divideTreasure(g.board, active(g), 10)
  assert.deepEqual(bags(), [1, 1, 1, 1, 1, 1])
  assert.equal(g.board.trail, 9)
  everyone(g)
  assert.equal(g.board.path.at(-1), 'undead')
  step(g, 'camp', 'camp', 'explore', 'explore', 'explore', 'explore')
  assert.equal(g.board.trail, 1)
  assert.deepEqual(g.players.map(p => p.score), [5, 5, 0, 0, 0, 0])
  assert.equal(g.board.path.at(-1), 'spider')
  assert.equal(g.board.phase, 'playing')
  everyone(g)
  assert.deepEqual(bags(), [0, 0, 2, 2, 2, 2])
  assert.equal(g.board.trail, 4)
  everyone(g)
  assert.equal(g.board.phase, 'roundEnd')
  assert.equal(g.board.disaster, 'undead')
  assert.deepEqual(bags(), [0, 0, 0, 0, 0, 0])
  assert.deepEqual(g.players.map(p => p.lost), [0, 0, 2, 2, 2, 2])
  assert.deepEqual(g.players.map(p => p.score), [5, 5, 0, 0, 0, 0])
  assert.deepEqual(g.board.removedHazards, ['undead'])
  beginStage(g, true)
  const next = [...g.board.path, ...g.deck]
  checkTreasures(next)
  assert.equal(next.filter(c => c === 'undead').length, 2)
  assert.equal(next.filter(c => c === 'spider').length, 3)
  assert.ok(g.players.every(p => p.state === 'active' && p.gain === 0))
  assert.deepEqual(g.players.map(p => p.score), [5, 5, 0, 0, 0, 0])
})

test('two treasures of equal value do not collide, and unclaimed remainders stay on the trail', () => {
  const g = gameOf(6, ['emerald', 'citrine', 'diamond', 'ruby'])
  everyone(g)
  assert.equal(g.board.phase, 'playing')
  assert.equal(g.board.trail, 10)
  step(g, 'camp', 'camp', 'camp', 'explore', 'explore', 'explore')
  assert.deepEqual(g.players.map(p => p.score), [3, 3, 3, 0, 0, 0])
  assert.equal(g.board.trail, 2)
  step(g, 'camp', 'explore', 'explore')
  assert.equal(g.players[3].score, 4)
  assert.equal(g.board.trail, 1)
  everyone(g, 'camp')
  assert.equal(g.board.phase, 'roundEnd')
  assert.deepEqual(g.board.removedHazards, [])
})

test('all five different dangers are safe, then any prior type ends the stage immediately', () => {
  for (const hazard of HAZARDS) {
    const g = gameOf(3, [...HAZARDS, hazard, 'hoard'])
    for (let i = 1; i < 5; i++) everyone(g)
    assert.equal(g.board.phase, 'playing')
    everyone(g)
    assert.equal(g.board.phase, 'roundEnd')
    assert.equal(g.board.disaster, hazard)
    assert.deepEqual(g.deck, ['hoard'])
    assert.deepEqual(g.board.removedHazards, [hazard])
    assert.equal(g.board.deadline, 0)
  }
})

test('a departing group is safe before the losing draw, removed copies persist but sightings reset', () => {
  const g = gameOf(3, ['hoard', 'fire', 'fire'])
  everyone(g)
  step(g, 'camp', 'explore', 'explore')
  assert.equal(g.players[0].score, 7)
  assert.equal(g.players[0].state, 'safe')
  assert.equal(g.players[1].lost, 5)
  beginStage(g, false, () => ['fire', 'fire', 'spider'])
  assert.equal(g.board.phase, 'playing')
  assert.ok(g.board.deadline > Date.now())
  assert.deepEqual(repeatRisk(g.board), { danger: 1, remaining: 2, percent: 50 })
  everyone(g)
  assert.equal(copiesInPlay(g.board, 'fire'), 1)
  assert.equal(expeditionDeck(g.board).filter(c => c === 'fire').length, 1)
  beginStage(g, true, () => ['fire', 'spider', 'rocks'])
  assert.equal(repeatRisk(g.board).danger, 0)
  everyone(g, 'camp')
  assert.equal(g.players[0].score, 7)
  assert.deepEqual(g.board.removedHazards, ['fire', 'fire'])
  resetGame(g)
  assert.equal(copiesInPlay(g.board, 'fire'), 3)
  assert.equal(g.players[0].score, 0)
})

test('one relic enters each stage in ascending order, all five can carry over and score 50 once', () => {
  assert.deepEqual(RELICS.map(id => CARDS[id].value), [5, 8, 10, 12, 15])
  const g = gameOf(2, ['ruby', 'cup'])
  for (let stage = 1; stage <= 4; stage++) {
    if (stage > 1) nextWith(g, 'ruby')
    assert.deepEqual(g.deck.filter(isRelic).sort(), RELICS.slice(0, stage).sort())
    everyone(g, 'camp')
  }
  nextWith(g, 'condor', 'moon', 'cup', 'mask', 'puma', 'spider')
  assert.equal(g.board.deckSize, 65)
  for (let i = 1; i < 5; i++) everyone(g)
  assert.deepEqual(g.board.onTrail, ['condor', 'moon', 'cup', 'mask', 'puma'])
  assert.deepEqual(undrawnRelics(g.board), [])
  step(g, 'camp', 'explore')
  everyone(g, 'camp')
  assert.equal(g.board.phase, 'finished')
  assert.deepEqual(g.players.map(p => p.score), [50, 0])
  assert.equal(g.players[0].relics.length, 5)
  resetGame(g)
  nextWith(g, 'ruby')
  assert.deepEqual(g.deck.filter(isRelic), ['cup'])
  assert.deepEqual(g.players[0].relics, [])
})

test('multiple campers leave relics behind for a later solo return, with no separate claim action', () => {
  const g = gameOf(4, ['ruby', 'cup'])
  everyone(g, 'camp')
  nextWith(g, 'cup', 'spider', 'moon', 'spider')
  assert.throws(() => choose(g, g.players[0], g.board.turn, 'claim' as Choice))
  step(g, 'camp', 'camp', 'explore', 'explore')
  assert.deepEqual(g.board.onTrail, ['cup'])
  everyone(g)
  step(g, 'camp', 'explore')
  assert.equal(g.board.disaster, 'spider')
  assert.equal(g.players[2].score, 13)
  assert.deepEqual(g.players[2].relics, ['cup', 'moon'])
  assert.deepEqual(g.board.onTrail, [])
  nextWith(g, 'ruby')
  assert.deepEqual(g.deck.filter(isRelic), ['puma'])
})

test('unclaimed reveals leave after camp or disaster, while the other relics stay', () => {
  const g = gameOf(3, ['ruby', 'cup'])
  everyone(g, 'camp')
  nextWith(g, 'moon')
  everyone(g, 'camp')
  assert.deepEqual(g.board.discovered, ['moon'])
  assert.ok(g.players.every(p => !p.relics.length))
  assert.deepEqual(g.board.onTrail, [])
  nextWith(g, 'cup', 'fire', 'fire')
  assert.deepEqual(g.deck.filter(isRelic), ['puma'])
  everyone(g)
  everyone(g)
  assert.equal(g.board.disaster, 'fire')
  nextWith(g, 'ruby')
  assert.deepEqual(g.deck.filter(isRelic).sort(), ['mask', 'puma'])
  resetGame(g)
  assert.deepEqual(g.board.discovered, [])
})

test('rejects duplicated and stale choices and waits for all active players', () => {
  const g = gameOf(2, ['pearls', 'ruby'])
  const [a, b] = g.players
  const { turn } = g.board
  choose(g, a, turn, 'camp')
  assert.equal(settle(g, true), false)
  assert.throws(() => choose(g, a, turn, 'explore'))
  choose(g, b, turn, 'explore')
  settle(g, true)
  assert.throws(() => choose(g, b, turn, 'explore'))
  assert.throws(() => choose(g, a, g.board.turn, 'explore'))
})

test('playing to the end of a standard or extended game always leaves a valid deck', () => {
  assert.equal(DEFAULT_ROUNDS, 5)
  assert.equal(MAX_ROUNDS, 10)
  for (let n = 0; n < 30; n++) {
    const g = gameOf(8)
    if (n % 2) g.board.totalRounds = MAX_ROUNDS
    for (let stage = 1; stage <= g.board.totalRounds; stage++) {
      if (stage > 1) beginStage(g, false)
      assert.ok(g.board.history[0].includes(STAGES[stage - 1]))
      if (stage > RELICS.length) assert.match(g.board.history[1], /不再新增神器/)
      const deck = [...g.board.path, ...g.deck]
      checkTreasures(deck)
      assert.equal(deck.length, g.board.deckSize)
      assert.equal(g.board.removedHazards.length, stage - 1)
      while (g.board.phase === 'playing') {
        const risk = repeatRisk(g.board)
        assert.equal(risk.remaining, g.deck.length)
        assert.equal(risk.danger, g.deck.filter(id => isHazard(id) && g.board.path.includes(id)).length)
        assert.deepEqual(undrawnRelics(g.board).sort(), g.deck.filter(isRelic).sort())
        everyone(g)
      }
      assert.equal(g.board.phase, stage < g.board.totalRounds ? 'roundEnd' : 'finished')
      assert.ok(g.players.every(p => p.bag === 0 && p.score === 0))
    }
    assert.throws(() => beginStage(g, true), /本局已结束/)
  }
})

test('long games retain undrawn relics without duplicating or re-issuing them', () => {
  const g = gameOf(2)
  resetGame(g)
  g.board.totalRounds = MAX_ROUNDS
  for (let stage = 1; stage <= MAX_ROUNDS; stage++) {
    nextWith(g, stage === 6 ? 'condor' : 'ruby')
    const expected = RELICS.slice(0, stage).filter(id => stage < 6 || id !== 'condor')
    assert.deepEqual(g.deck.filter(isRelic).sort(), expected.sort())
    everyone(g, 'camp')
  }
  assert.equal(g.board.phase, 'finished')
})
