export const MAX_PLAYERS = 8
export const TURN_SECONDS = 30
// Reserve the same interval on the server and the table before each timed choice.
export const STEP_MS = { collect: 900, retreat: 850, bank: 700, deal: 680, advance: 390, share: 820 } as const
type Step = keyof typeof STEP_MS

export function turnSteps(campers: number, pickup: number, banking: boolean, share: number | null) {
  const steps: Step[] = []
  if (campers) {
    if (pickup) steps.push('collect')
    steps.push('retreat')
    if (banking) steps.push('bank')
  }
  if (share !== null) {
    steps.push('deal', 'advance')
    if (share) steps.push('share')
  }
  return steps
}

// Returnees pass the newest card first. Divide the pooled total just once, then
// take only what can be split evenly. Uncollected gems stay on their own cards.
export function collectTrail(gems: readonly number[], campers: number) {
  const remaining = [...gems]
  const total = gems.reduce((sum, n) => sum + n, 0)
  const each = campers ? Math.floor(total / campers) : 0
  let needed = each * campers
  for (let i = gems.length - 1; needed && i >= 0; i--) {
    const taken = Math.min(needed, gems[i])
    remaining[i] -= taken
    needed -= taken
  }
  return { each, remaining, trail: total - each * campers }
}
export const DEFAULT_ROUNDS = 5
export const SHOP_MIN_ROUNDS = 8
export const minRounds = (shop = false) => shop ? SHOP_MIN_ROUNDS : 1
export const roundsForMode = (rounds: number, shop = false) => Math.max(rounds, minRounds(shop))
export const STAGES = [
  '云雾石阶', '月影神庙', '翡翠深谷', '神鹰之巅', '日轮圣殿',
  '星辉古道', '黑曜石窟', '金豹祭坛', '天际悬桥', '黄金之城',
]
export const MAX_ROUNDS = STAGES.length
export const TREASURE_COPIES = 3
export const HAZARD_COPIES = 3
export const KINDS = { treasure: '宝藏卡', relic: '神器卡', hazard: '灾难卡' }

// The gallery has one entry per design, including two designs for each of 5, 7 and 11.
const treasures = {
  ruby:     { kind: 'treasure', name: '赤焰红宝', value: 1 },
  pearls:   { kind: 'treasure', name: '月光双珠', value: 2 },
  aqua:     { kind: 'treasure', name: '海蓝晶石', value: 3 },
  amethyst: { kind: 'treasure', name: '紫晶矿脉', value: 4 },
  emerald:  { kind: 'treasure', name: '翡翠宝石', value: 5 },
  citrine:  { kind: 'treasure', name: '落日黄晶', value: 5 },
  obsidian: { kind: 'treasure', name: '暗夜黑曜', value: 7 },
  diamond:  { kind: 'treasure', name: '冰川白钻', value: 7 },
  rose:     { kind: 'treasure', name: '蔷薇碧玺', value: 9 },
  teal:     { kind: 'treasure', name: '碧海宝瓮', value: 11 },
  sapphire: { kind: 'treasure', name: '星辰蓝宝', value: 11 },
  sunstone: { kind: 'treasure', name: '日耀金晶', value: 13 },
  garnet:   { kind: 'treasure', name: '榴火宝盘', value: 14 },
  peridot:  { kind: 'treasure', name: '翠谷宝矿', value: 15 },
  hoard:    { kind: 'treasure', name: '秘境宝箱', value: 17 },
} as const

const hazards = {
  spider: { kind: 'hazard', name: '巨型蜘蛛', label: '蜘蛛' },
  viper:  { kind: 'hazard', name: '密林毒蛇', label: '毒蛇' },
  fire:   { kind: 'hazard', name: '神庙火焰', label: '火焰' },
  rocks:  { kind: 'hazard', name: '崩塌落石', label: '落石' },
  undead: { kind: 'hazard', name: '不死僵尸', label: '僵尸' },
} as const

const relics = {
  cup:    { kind: 'relic', name: '圣鹰金杯', value: 5 },
  moon:   { kind: 'relic', name: '月光吊坠', value: 8 },
  puma:   { kind: 'relic', name: '金豹神像', value: 10 },
  mask:   { kind: 'relic', name: '太阳神面', value: 12 },
  condor: { kind: 'relic', name: '天穹神鹰', value: 15 },
} as const

export const CARDS = { ...treasures, ...hazards, ...relics }
export type CardId = keyof typeof CARDS
export type HazardId = keyof typeof hazards
export type RelicId = keyof typeof relics
export type Kind = keyof typeof KINDS
export const TREASURES = Object.keys(treasures) as (keyof typeof treasures)[]
export const TREASURE_DECK = Object.freeze(
  TREASURES.flatMap(id => Array.from({ length: TREASURE_COPIES }, () => id))
)
export const HAZARDS = Object.keys(hazards) as HazardId[]
// Introduce each relic once, in the order shown in the gallery.
export const RELICS = (Object.keys(relics) as RelicId[]).sort((a, b) => relics[a].value - relics[b].value)
export const CARD_IDS = [...TREASURES, ...HAZARDS, ...RELICS]
export function isHazard(id: CardId): id is HazardId { return CARDS[id].kind === 'hazard' }
export function isRelic(id: CardId): id is RelicId { return CARDS[id].kind === 'relic' }

export const AVATARS = ['阿洛', '伊娜', '老乔', '米娅', '里昂', '小岚', '绒绒', '花斑']
export type Choice = 'explore' | 'camp'
export type Phase = 'lobby' | 'playing' | 'roundEnd' | 'finished'
export type Profile = { name: string; avatar: number }
export type Player = Profile & {
  id: string
  bot: boolean
  online: boolean
  left: boolean
  bag: number
  score: number
  gain: number
  lost: number
  relics: RelicId[]
  state: 'active' | 'safe' | 'lost'
  picked: boolean
}
export type Held = { id: number; uses: number; since: number; protection?: [HazardId, HazardId]; used?: number; paid?: number; inactive?: string; info?: string }
export type Offer = { id: number; frozen?: boolean; sold?: boolean; reduction?: number; half?: boolean; price: number }
export type Prompt = 'rewind' | 'revise' | 'ticket' | 'escape' | 'goat'
export type PlacedTrap = { owner: string; node: number; id: number }
export type Market = {
  stock: Offer[]; held: Held[]; retired: Held[]; maps: RelicId[]; refreshes: number; fee: number; ready: boolean
  balance: number; deposit: number; loanRounds: number; notice: string; readyCount: number; waiting: number
  target?: string; prompt?: Prompt; locked: boolean; traps: PlacedTrap[]; bounty?: string
}
export type Trade = {
  type: 'trade'; stage: number; turn: number
  op: 'buy' | 'freeze' | 'refresh' | 'ready' | 'drop' | 'sell' | 'use' | 'map' | 'bind' | 'respond'
  id?: number; relic?: RelicId; protection?: [HazardId, HazardId]; target?: string; amount?: number; answer?: Choice | 'skip'
}
export type Board = {
  shop?: boolean
  phase: Phase
  totalRounds: number
  stage: number
  deckSize: number
  removedHazards: HazardId[]
  discovered: RelicId[]
  onTrail: RelicId[]
  disaster?: HazardId
  trail: number
  // Parallel to path. Repeated copies of the same design occupy different slots.
  trailByCard: number[]
  path: CardId[]
  drawCount: number
  weightedShares?: Record<string, number>
  turn: number
  deadline: number
  history: string[]
}
export type View = Board & {
  market?: Market
  code: string
  solo: boolean
  me: string
  choice?: Choice
  sentAt: number
  host: string
  players: Player[]
}
export type Action =
  | { type: 'create'; profile: Profile }
  | { type: 'practice'; profile: Profile; totalRounds?: number; shop?: boolean }
  | { type: 'setShop'; enabled: boolean }
  | Trade
  | { type: 'setRounds'; totalRounds: number }
  | { type: 'join'; code: string; profile: Profile }
  | { type: 'resume'; code: string; token: string }
  | { type: 'addBot' | 'start' | 'next' | 'replay' | 'lobby' | 'leave' }
  | { type: 'removeBot' | 'kick'; id: string }
  | { type: 'choose'; turn: number; choice: Choice }
export type Result = { error?: string; token?: string; code?: string }
export type ToServer = { action: (request: Action, reply: (result: Result) => void) => void }
export type ToClient = { view: (data: View) => void; replaced: () => void; kicked: () => void }

// Uses public information only. Removed cards stay out until the game is reset.
export function copiesInPlay(board: Board, id: HazardId) {
  return HAZARD_COPIES - board.removedHazards.filter(removed => removed === id).length
}

// A relic leaves the draw pile on reveal, whether or not a player takes it home.
export function undrawnRelics(board: Board) {
  return RELICS.slice(0, board.stage).filter(id => !board.discovered.includes(id))
}

export function repeatRisk(board: Board) {
  const seen = board.path.filter(isHazard)
  const danger = seen.reduce((n, id) => n + copiesInPlay(board, id) - 1, 0)
  const remaining = board.deckSize - board.path.length
  return { danger, remaining, percent: remaining > 0 ? Math.round(100 * danger / remaining) : 0 }
}

export function treasureText(value: number, count: number) {
  if (value < count) return `${value} 颗不够 ${count} 人分，全部留在沿途`
  const rest = value % count
  return `${count} 人各得 ${Math.floor(value / count)} 颗${rest ? `，余 ${rest} 颗留在沿途` : '，刚好分完'}`
}
