import { items, type Kind } from './items.ts'
import type { Held } from './game.ts'

export const capacity: Record<Kind, number> = { 永久: 5, 消耗品: 3, 陷阱: 2, 诅咒: Infinity }
export const item = (id: number) => items[id - 1]
export const charges = (id: number) => [4,11,35,43,44,45,49,51].includes(id) ? 3 :
  [21,25,27,37,50].includes(id) ? 2 : ['消耗品','陷阱'].includes(item(id).kind) ? 1 : 0
export const count = (held: Held[], kind: Kind) => held.filter(h => item(h.id).kind === kind).length
export const sale = (h: Held) => Math.floor(item(h.id).price * 7 * (h.uses || 1) / (10 * (charges(h.id) || 1)))
export const usable = [3,4,11,21,22,23,24,25,26,27,35,41,43,44,45,49,51,69,75]
export const oncePerStage = [11,22,23,24,69]
export const targeted = [25,44,45,49]
export const SHOP_SECONDS = 90

