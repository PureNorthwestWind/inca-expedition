import { useLayoutEffect, useRef } from 'react'
import { durations, flightMs, type Playback, type Transfer } from './playback'

type Point = { x: number; y: number }
type Source = Point & { amount: number; slot: string }
type Destination = Point & { id: string; amount: number; bag: Point }

function point(element: Element, height = .5): Point {
  const r = element.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height * height }
}

// The shelf can be much longer than the screen. Draw off-screen payouts from
// the trail counter so they stay visible without jumping to earlier cards.
function trailSources(board: Element, frame: Playback): Source[] {
  const strip = board.querySelector('.route-scroll')!.getBoundingClientRect()
  const steps = board.querySelectorAll('.route-step')
  const { remaining } = frame.pickup!
  const sources: Source[] = []
  let hidden = 0
  for (let i = remaining.length - 1; i >= 0; i--) {
    const amount = frame.before!.trailByCard[i] - remaining[i]
    if (!amount) continue
    const gem = steps[i].querySelector('.gem-cache img')!
    const pos = point(gem)
    if (pos.x < strip.left || pos.x > strip.right) hidden += amount
    else sources.push({ ...pos, amount, slot: String(i + 1) })
  }
  if (hidden) sources.push({ ...point(board.querySelector('.supplies .trail svg')!), amount: hidden, slot: 'trail' })
  return sources
}

function destinations(board: Element, frame: Playback, kind: Transfer): Destination[] {
  const players = frame.view.players
  return Array.from(board.querySelectorAll<HTMLElement>('.team-row[data-receiving]')).map(row => {
    const id = row.dataset.player!
    const bag = point(row.querySelector('.bag-slot svg')!)
    const target = kind === 'bank' ? point(row.querySelector('.bank-slot svg')!) : bag
    const amount = kind === 'bank' ? players.find(p => p.id === id)!.gain :
      kind === 'collect' ? frame.pickup!.each : frame.view.weightedShares?.[id] ?? frame.share
    return { ...target, id, amount, bag }
  }).filter(target => target.amount > 0)
}

function fly(layer: HTMLElement, frame: Playback, kind: Transfer) {
  const board = layer.parentElement!
  const origin = layer.getBoundingClientRect()
  const targets = destinations(board, frame, kind)
  if (!targets.length) return
  const banking = kind === 'bank'
  const time = flightMs[kind]
  const total = targets.reduce((n, t) => n + t.amount, 0)
  const sources = kind === 'collect' ? trailSources(board, frame) :
    kind === 'share' ? [{ ...point(board.querySelector('.route-step.latest')!, .31),
      amount: total, slot: String(frame.view.path.length) }] : []
  const small = origin.width < 620
  function sprite(cls: string, from: Point) {
    const el = document.createElement('span')
    el.className = cls
    el.style.left = `${from.x - origin.x}px`
    el.style.top = `${from.y - origin.y}px`
    layer.append(el)
    return el
  }
  function launch(from: Point, to: Destination, slot: string, count: number, order: number) {
    const gem = sprite('gem-flight', from)
    gem.dataset.from = slot
    gem.dataset.to = to.id
    gem.dataset.amount = String(count)
    const dx = to.x - from.x
    const dy = to.y - from.y
    const side = ((order * 7) % 11 - 5) / 5
    const curve = banking ? (Math.abs(dx) < 10 ? -24 : 0) : side * (small ? 30 : 66)
    const lift = banking ? (Math.abs(dx) < 10 ? 12 : 34) : (small ? 54 : 88) + side * 23
    const delay = banking ? 0 : order * 145 / Math.max(1, total - 1)
    const keys = Array.from({ length: 17 }, (_, i) => {
      const u = i / 16
      const arc = 4 * u * (1 - u)
      const x = u * dx + arc * curve
      const y = u * dy - arc * lift
      const scale = .5 + .66 * arc
      return {
        transform: `translate(-50%, -50%) translate3d(${x}px,${y}px,0) rotate(${side * 30 * arc}deg) scale(${scale})`,
        opacity: Math.min(1, i * .6, 16 - i),
      }
    })
    gem.animate(keys, { duration: time - delay, delay, easing: 'cubic-bezier(.32,.05,.64,.73)', fill: 'both' })
  }

  // Deal one gem per player in rotation. Bundle very long hauls by source and
  // recipient to cap the number of simultaneous particles on narrow screens.
  if (banking) {
    for (const t of targets) launch(t.bag, t, 'bag', t.amount, 0)
  } else {
    let cursor = 0
    for (const source of sources) {
      const groups = total > 24 ? Math.min(targets.length, source.amount) : source.amount
      for (let i = 0; i < groups; i++) {
        const count = Math.floor((source.amount - 1 - i) / groups) + 1
        launch(source, targets[(cursor + i) % targets.length], source.slot, count, cursor + i)
      }
      cursor += source.amount
    }
  }

  for (const t of targets) {
    const pulse = sprite('gem-pulse', t)
    const gain = sprite('gem-gain', t)
    gain.textContent = '+' + t.amount
    pulse.animate([
      { transform: 'translate(-50%,-50%) scale(.25)', opacity: 0 },
      { transform: 'translate(-50%,-50%) scale(.65)', opacity: 1, offset: .33 },
      { transform: 'translate(-50%,-50%) scale(1.6)', opacity: 0 },
    ], { delay: time - 70, duration: durations[kind] - time + 70, fill: 'both' })
    gain.animate([
      { transform: 'translate(-50%,-55%) scale(.45)', opacity: 0 },
      { transform: 'translate(-50%,-130%) scale(1.1)', opacity: 1, offset: .27 },
      { transform: 'translate(-50%,-144%)', opacity: 1, offset: .8 },
      { transform: 'translate(-50%,-165%)', opacity: 0 },
    ], { delay: time - 170, duration: durations[kind] - time + 170, fill: 'both' })
  }
}

export function GemFlights({ frame, kind }: { frame: Playback; kind: Transfer }) {
  const layer = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = layer.current!
    fly(el, frame, kind)
    return () => el.replaceChildren()
    // Only start once per transfer, even as balances or connectivity update.
  }, [kind, frame.view.turn])
  return <div ref={layer} className="gem-flights" aria-hidden="true" />
}
