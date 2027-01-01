import { useEffect, useLayoutEffect, useReducer, useState } from 'react'
import { CARDS, STEP_MS, collectTrail, turnSteps, type View } from '../shared/game'

// Keep the server snapshot intact. Only advance the displayed turn after its motions finish.
export const durations = { ...STEP_MS, danger: 440, loss: 920, home: 520, market: 460 }
type Beat = keyof typeof durations
export const flightMs = { collect: 650, bank: 410, share: 610 }
export type Transfer = keyof typeof flightMs
export function isTransfer(beat?: Beat): beat is Transfer {
  return beat === 'collect' || beat === 'bank' || beat === 'share'
}
export type Playback = {
  view: View
  before?: View
  leaving: string[]
  pickup?: ReturnType<typeof collectTrail>
  share: number
  landed: boolean
  beats: Beat[]
  pending: View[]
}
type Event = { type: 'receive'; view: View } | { type: 'skip' | 'next' | 'land' }
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const sameStep = (a: View, b: View) => a.turn === b.turn && a.phase === b.phase && a.stage === b.stage

function still(view: View): Playback {
  return { view, beats: [], leaving: [], share: 0, landed: false, pending: [] }
}

function transition(view: View, previous?: View): Playback {
  const frame = still(view)
  if (document.hidden) return frame
  const before = previous?.phase === 'playing' && previous.stage === view.stage ? previous : undefined
  // A new connection mid-expedition should see the current table immediately.
  if (!before && (view.phase !== 'playing' || view.path.length !== 1 || view.choice)) return frame
  if (before && view.turn > before.turn + 1) return frame
  frame.before = before
  const moved = !before || view.path.length > before.path.length
  frame.leaving = before?.players.filter(p => p.state === 'active' &&
    view.players.some(n => n.id === p.id && n.state === 'safe')).map(p => p.id) ?? []
  if (reduced()) {
    if (view.disaster) frame.beats.push('danger')
    return frame
  }
  if (before && frame.leaving.length) frame.pickup = collectTrail(before.trailByCard, frame.leaving.length)
  const card = CARDS[view.path.at(-1)!]
  if (moved && card.kind === 'treasure') frame.share = view.weightedShares ? Math.max(...Object.values(view.weightedShares)) : Math.floor(card.value / view.drawCount)
  const banking = view.players.some(p => frame.leaving.includes(p.id) && p.gain > 0)
  frame.beats = turnSteps(frame.leaving.length, frame.pickup?.each ?? 0, banking, moved ? frame.share : null)
  if (view.disaster) frame.beats.push('danger', 'loss')
  else if (!moved && frame.leaving.length) frame.beats.push('home')
  if (view.phase==='roundEnd' && view.market) frame.beats.push('market')
  return frame
}

function play(state: Playback, event: Event): Playback {
  const latest = state.pending.at(-1) ?? state.view
  if (event.type === 'receive') {
    const { view } = event
    if (latest === view) return state
    if (document.hidden || view.code !== latest.code || view.me !== latest.me) return still(view)
    // Votes, presence and reconnections update the same turn without replaying a card.
    if (sameStep(latest, view)) {
      if (!state.pending.length) return { ...state, view }
      return { ...state, pending: [...state.pending.slice(0, -1), view] }
    }
    if (!state.beats.length) return transition(view, state.view)
    // A spectator may get another turn while watching a return. Bound the backlog after lag.
    if (state.pending.length >= 2) return still(view)
    return { ...state, pending: [...state.pending, view] }
  }
  if (event.type === 'skip') return still(latest)
  if (event.type === 'land') return { ...state, landed: true }
  if (state.beats.length > 1) return { ...state, landed: false, beats: state.beats.slice(1) }
  const [next, ...pending] = state.pending
  if (!next) return still(state.view)
  const frame = transition(next, state.view)
  return frame.beats.length ? { ...frame, pending } : still(latest)
}

export function usePlayback(view: View) {
  const [frame, dispatch] = useReducer(play, view, v => transition(v))
  useLayoutEffect(() => { dispatch({ type: 'receive', view }) }, [view])
  useEffect(() => {
    const skip = () => dispatch({ type: 'skip' })
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    document.addEventListener('visibilitychange', skip)
    preference.addEventListener('change', skip)
    return () => {
      document.removeEventListener('visibilitychange', skip)
      preference.removeEventListener('change', skip)
    }
  }, [])
  useLayoutEffect(() => {
    const beat = frame.beats[0]
    if (!beat) return
    const timer = window.setTimeout(() => dispatch({ type: 'next' }), durations[beat])
    const arrival = isTransfer(beat) ? window.setTimeout(() => dispatch({ type: 'land' }), flightMs[beat]) : undefined
    return () => { window.clearTimeout(timer); window.clearTimeout(arrival) }
  }, [frame.beats])
  return frame
}

// The server settles atomically. Show each intermediate balance only when the
// gems land, even if the next draw has already ended this expedition.
export function tableView({ view, before, leaving, beats: [beat], share, pickup, landed }: Playback): View {
  if (beat === 'advance' || beat === 'share') {
    if (!share || landed) return view
    return { ...view, players: view.players.map(p =>
      p.state === 'active' ? { ...p, bag: Math.max(0,p.bag - (view.weightedShares?.[p.id] ?? share)) } : p) }
  }
  if (beat !== 'deal' && beat !== 'collect' && beat !== 'retreat' && beat !== 'bank') return view
  if (!before) {
    return { ...view, path: [], history: view.history.slice(0, 2), onTrail: [], trail: 0, trailByCard: [],
      discovered: view.discovered.filter(id => !view.onTrail.includes(id)),
      players: view.players.map(p => ({ ...p, bag: 0 })) }
  }
  if (!pickup || (beat === 'collect' && !landed)) return before
  const banked = beat === 'deal' || (beat === 'bank' && landed)
  return {
    ...before,
    trail: pickup.trail, trailByCard: pickup.remaining,
    onTrail: banked && leaving.length === 1 ? [] : before.onTrail,
    players: before.players.map(p => {
      if (!leaving.includes(p.id)) return p
      if (banked) return view.players.find(n => n.id === p.id)!
      return { ...p, state: beat === 'bank' ? 'safe' : p.state, bag: p.bag + pickup.each }
    }),
  }
}

// The final snapshot already has zero bags. Display each lost amount until the impact.
export function useLossProgress(loss: boolean) {
  const [fraction, set] = useState(0)
  useLayoutEffect(() => {
    if (!loss) return
    const start = performance.now()
    let handle = 0
    function tick(now: number) {
      const progress = Math.min(1, Math.max(0, (now - start) / 610))
      set(progress)
      if (progress < 1) handle = requestAnimationFrame(tick)
    }
    handle = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(handle)
  }, [loss])
  return loss ? fraction : 0
}
