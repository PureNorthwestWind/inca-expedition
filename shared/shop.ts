import { items, type Kind } from './items.ts'
import type { Held } from './game.ts'

export const capacity: Record<Kind, number> = { 永久: 5, 消耗品: 3, 陷阱: 2, 诅咒: Infinity }
export const item = (id: number) => items[id - 1]
export const charges = (id: number) => [4,11,35,45,49,51].includes(id) ? 3 :
  [21,25,27,37,43,44,50,69].includes(id) ? 2 : ['消耗品','陷阱'].includes(item(id).kind) ? 1 : 0
export const count = (held: Held[], kind: Kind) => held.filter(h => item(h.id).kind === kind).length
export const sale = (h: Held) => Math.floor((h.paid ?? item(h.id).price) * 7 / 10)
export const oncePerGame = [1,3,9,16,26,39,41,47,69,70,71]
export const usable = [3,4,11,21,25,26,27,35,41,43,44,45,49,69,75]
export const oncePerStage = [43,44,45,69]
export const targeted = [25,44,45,49]
export const SHOP_SECONDS = 90
export const FULL_SHOP_STAGE = 4
export const EARLY_SLOTS = 6
export const BASE_SLOTS = 8
export const CABINET_SLOTS = 2
