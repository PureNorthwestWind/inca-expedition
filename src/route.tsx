import { memo, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight, ChevronsRight, Footprints, MoveHorizontal, Tent } from 'lucide-react'
import { CARDS, isRelic, type Player, type View } from '../shared/game'
import { item } from '../shared/shop'
import { durations, type Playback } from './playback'
import { Avatar, Card } from './ui'
import { effect } from './session'
import type { ShowCard } from './modals'

const Face = memo(Card)
const ease = 'cubic-bezier(.22,.68,.24,1)'
const centerX = (box: DOMRect) => box.x + box.width / 2
const centerY = (box: DOMRect) => box.y + box.height / 2
// A sliding track temporarily increases scrollWidth. Measure its resting width instead.
const maxScroll = (strip: HTMLElement) => Math.max(0, strip.firstElementChild!.clientWidth - strip.clientWidth)

// Move the actual card back between the measured deck and landing slot. The two
// sides share a 3D plane so even a very small deck flips at the correct size.
function dealCard(root: HTMLElement, target: HTMLElement, animations: Animation[]) {
  const pile = root.querySelector<HTMLElement>('.pack-top')!
  const flight = root.querySelector<HTMLElement>('.flight')!
  const origin = root.getBoundingClientRect()
  const start = pile.getBoundingClientRect()
  const end = target.getBoundingClientRect()
  const track = root.querySelector<HTMLElement>('.route-track')!
  const scroll = track.parentElement!
  const previous = target.previousElementSibling as HTMLElement | null
  let packShift = 0
  if (previous) {
    const step = target.offsetLeft - previous.offsetLeft
    // A short route is centered. As it fills up, the deck stays pinned and only the cards slide.
    packShift = Math.max(0, step - maxScroll(scroll)) / 2
    const slide = { duration: 360, easing: ease }
    animations.push(track.animate([{ transform: `translateX(${step - packShift}px)` }, { transform: 'none' }], slide))
    animations.push(pile.parentElement!.animate([{ transform: `translateX(${packShift}px)` }, { transform: 'none' }], slide))
  }
  flight.style.left = `${end.x - origin.x}px`
  flight.style.top = `${end.y - origin.y}px`
  flight.style.width = `${end.width}px`
  const dx = centerX(start) + packShift - centerX(end)
  const dy = centerY(start) - centerY(end)
  const scale = start.width / end.width
  const at = (x: number, lift: number, size: number, angle: number, tilt: number) =>
    `translate3d(${dx * x}px, ${dy * x - lift}px, 0) perspective(850px) rotateZ(${tilt}deg) rotateY(${angle}deg) scale(${size})`
  animations.push(flight.animate([
    { offset: 0, transform: at(1, 0, scale, -180, 0) },
    { offset: .19, transform: at(.94, 13, scale + .08, -176, -6) },
    { offset: .43, transform: at(.58, 23, .97, -122, -5) },
    { offset: .68, transform: at(.13, 15, 1.025, -34, 3) },
    { offset: .87, transform: at(0, -2, .99, 0, -.6) },
    { offset: 1, transform: at(0, 0, 1, 0, 0) },
  ], { duration: durations.deal, fill: 'both', easing: 'cubic-bezier(.26,.06,.26,1)' }))
  effect(true)
}

function advanceParty(target: HTMLElement, animations: Animation[]) {
  const previous = target.previousElementSibling as HTMLElement | null
  const distance = previous ? previous.offsetLeft - target.offsetLeft : -target.offsetWidth * .7
  target.querySelectorAll<HTMLElement>('.pawn').forEach((token, i) => {
    const delay = i * 11
    const step = (x: number, h: number, r: number) => `translate(${x * distance}px, ${h}px) rotate(${r}deg)`
    animations.push(token.animate([
      { transform: step(1, 0, 0), opacity: previous ? 1 : 0 },
      { transform: step(.75, -13, -8), opacity: 1 },
      { transform: step(.47, 0, 3) },
      { transform: step(.18, -8, 7) },
      { transform: step(0, 0, 0) },
    ], { delay, duration: durations.advance - delay, easing: 'ease-in-out', fill: 'backwards' }))
  })
}

function retreatParty(root: HTMLElement, animations: Animation[]) {
  const base = root.getBoundingClientRect()
  const camp = root.querySelector('.pack-top')!.getBoundingClientRect()
  const start = root.querySelectorAll<HTMLElement>('.pawn.departing')
  const distance = root.querySelector('.route-step')!.clientWidth
  root.querySelectorAll<HTMLElement>('.return-flight').forEach((token, i) => {
    const box = start[i].getBoundingClientRect()
    token.style.left = `${box.x - base.x}px`
    token.style.top = `${box.y - base.y}px`
    token.style.width = `${box.width}px`
    const dx = centerX(camp) - centerX(box)
    const dy = centerY(camp) - centerY(box)
    const hops = Math.min(6, Math.max(2, Math.round(Math.abs(dx) / distance)))
    const keys = Array.from({ length: hops * 2 + 1 }, (_, n) => {
      const f = n / (2 * hops)
      const hop = n % 2 === 1
      const y = f * dy - Math.sin(f * Math.PI) * (17 + i % 3 * 9) - (hop ? 13 : 0)
      const scale = f < .84 ? 1 : 1 - (f - .84) * 4.7
      return {
        transform: `translate(${f * dx}px, ${y}px) rotate(${hop ? -12 : 0}deg) scale(${scale})`,
        opacity: f === 1 ? 0 : 1,
      }
    })
    const delay = i * 23
    animations.push(token.animate(keys, { delay, duration: durations.retreat - delay, fill: 'both', easing: 'ease-in-out' }))
  })
}

function Token({ p, me, className }: { p: Player; me: string; className: string }) {
  const title = p.name + (me === p.id ? '（你）' : '')
  return <span className={`${className}${me === p.id ? ' self' : ''}`} data-player={p.id} title={title}>
    <Avatar index={p.avatar} />
  </span>
}

function usePan() {
  const strip = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; left: number } | null>(null)
  const ignoreClick = useRef(false)
  const [edges, setEdges] = useState({ left: false, right: false })
  const refresh = () => {
    const el = strip.current!
    const left = el.scrollLeft > 2
    const right = maxScroll(el) - el.scrollLeft > 2
    setEdges(old => old.left === left && old.right === right ? old : { left, right })
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start || start.id !== event.pointerId) return
    const el = event.currentTarget
    const dx = event.clientX - start.x
    if (!ignoreClick.current && Math.abs(dx) < 6) return
    ignoreClick.current = true
    if (!el.hasPointerCapture(start.id)) el.setPointerCapture(start.id)
    el.classList.add('dragging')
    el.scrollLeft = start.left - dx
  }
  function stop() {
    drag.current = null
    strip.current?.classList.remove('dragging')
  }
  const pan = (direction: 'left' | 'right' | 'home' | 'end') => {
    const el = strip.current!
    const step = Math.max(100, el.clientWidth * .77)
    const left = direction === 'home' ? 0 : direction === 'end' ? maxScroll(el) :
      el.scrollLeft + (direction === 'right' ? step : -step)
    el.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  return { strip, edges, refresh, stop, pan, move, drag, ignoreClick }
}

type RouteProps = { view: View; frame: Playback; inspect: ShowCard; children: ReactNode }

export function Route({ view, frame, inspect, children }: RouteProps) {
  const root = useRef<HTMLDivElement>(null)
  const { strip, edges, refresh, stop, pan, move, drag, ignoreClick } = usePan()
  const { leaving, beats: [beat] } = frame
  const cards = beat === 'deal' ? frame.view.path : view.path
  const last = cards.length - 1
  const position = beat === 'deal' ? last - 1 : last
  const party = view.players.filter(p => !p.left && (p.state === 'active' || (view.disaster && p.state === 'lost')))
  const retreat = beat === 'retreat'
  const atCamp = retreat || beat === 'home' || beat === 'bank'
  const danger = view.disaster
  const overflow = edges.left || edges.right

  useLayoutEffect(() => {
    const el = strip.current!
    const body = root.current!
    const active = body.querySelector<HTMLElement>('.route-step:last-child')!
    stop()
    el.scrollLeft = maxScroll(el)
    refresh()
    const animations: Animation[] = []
    if (beat === 'deal') dealCard(body, active, animations)
    if (beat === 'advance') advanceParty(active, animations)
    if (beat === 'retreat') retreatParty(body, animations)
    if (!beat && window.matchMedia('(prefers-reduced-motion: reduce)').matches) effect(true)
    return () => animations.forEach(a => a.cancel())
  }, [beat, frame.view.turn])

  useLayoutEffect(() => {
    const el = strip.current!
    const resize = new ResizeObserver(() => {
      if (!drag.current) el.scrollLeft = maxScroll(el)
      refresh()
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [])

  return <>
    <div className="route-head">
      <div className="route-title">
        <Footprints size={18} /><strong>探索路线</strong>
        <small className="route-total">{cards.length} / {view.deckSize}</small>
      </div>
      {overflow && <div className="route-nav">
        <span><MoveHorizontal size={16} />左右拖动</span>
        <button aria-label="向左查看" disabled={!edges.left || !!beat} onClick={() => pan('left')}><ChevronLeft /></button>
        <button aria-label="向右查看" disabled={!edges.right || !!beat} onClick={() => pan('right')}><ChevronRight /></button>
        <button aria-label="回到最新一张" disabled={!edges.right || !!beat} onClick={() => pan('end')}>最新<ChevronsRight /></button>
      </div>}
      {children}
    </div>
    <div className="route-body" ref={root}>
      <div className="route-shelf">
        <div className="pack">
          <div className="pack-top">{atCamp && <span><Tent />营地</span>}</div>
          <div className="pack-count">余 {view.deckSize - cards.length} 张</div>
        </div>
        <div className="path">
          <div className={`route-scroll ${overflow ? 'can-pan' : ''}`} ref={strip} onScroll={refresh}
            aria-label="已翻开的探索路线" role="region" tabIndex={overflow ? 0 : -1}
            onKeyDown={e => {
              if (beat) return
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
                e.preventDefault()
                pan(e.key === 'Home' ? 'home' : e.key === 'End' ? 'end' : e.key === 'ArrowRight' ? 'right' : 'left')
              }
            }}
            onPointerDown={e => {
              ignoreClick.current = false
              if (!overflow || beat || e.pointerType === 'touch' || e.button !== 0) return
              drag.current = { id: e.pointerId, x: e.clientX, left: e.currentTarget.scrollLeft }
            }}
            onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
            onPointerLeave={e => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) stop() }}
            onClickCapture={e => {
              if (ignoreClick.current && e.detail) {
                e.preventDefault()
                e.stopPropagation()
                ignoreClick.current = false
              }
            }}>
            <div className="route-track">
              {cards.map((id, i) => {
                const current = i === last
                const card = CARDS[id]
                const gems = view.trailByCard[i] ?? 0
                const payout = beat === 'collect' && gems > frame.pickup!.remaining[i]
                const traps = view.market?.traps.filter(t=>t.node===i+1).map(t=>({
                  ...t, name:view.players.find(p=>p.id===t.owner)!.name
                })) ?? []
                const title = `第 ${i + 1} 张 ${card.name}${card.kind === 'hazard' ? '' : ` · ${card.value}`}` +
                  (gems ? `，剩余 ${gems} 颗沿途宝石` : '') +
                  traps.map(t=>'，'+t.name+'设置了'+item(t.id).name).join('')
                const taken = isRelic(id) && view.players.some(p => p.relics.includes(id))
                return <button key={i} className={`route-step${current ? ' latest' : ''}${id === danger ? ' matched' : ''}`}
                  aria-label={title} aria-current={current ? 'step' : undefined} disabled={!!beat}
                  title={title} onClick={() => inspect(id,i+1)}>
                  <Face id={id} className={current ? 'drawn' : ''} />
                  {gems > 0 && <span className={payout ? 'gem-cache paying' : 'gem-cache'} data-count={gems}>
                    <img src="/art/gem.svg" draggable={false} alt="" /><span>余</span><b>{gems}</b>
                  </span>}
                  {!!traps.length && <span className="trap-mark" key={traps.length}>
                    {traps.slice(0,traps.length===2?2:1).map(t=>
                      <span className="trap-owner" key={t.owner+'-'+t.id}>
                        <img src={'/shop/'+String(t.id).padStart(2,'0')+'.svg'} draggable={false} alt={item(t.id).name}/>
                        <span>{t.name}</span>
                      </span>)}
                    {traps.length>2&&<b>+{traps.length-1}</b>}
                  </span>}
                  {taken && <span className="retrieved"><Check size={13} />已带回</span>}
                  {position === i && !!party.length && <span className="party" data-size={party.length}>
                    {party.map(p => <Token key={p.id} p={p} me={view.me}
                      className={retreat && leaving.includes(p.id) ? 'pawn departing' : 'pawn'} />)}
                  </span>}
                  <span className="step-number">{String(i + 1).padStart(2, '0')}</span>
                </button>
              })}
            </div>
          </div>
        </div>
      </div>
      {beat === 'deal' && <div className="flight" aria-hidden="true">
        <div className="flight-back" /><div className="flight-front"><Card id={cards[last]} /></div>
      </div>}
      {retreat && party.filter(p => leaving.includes(p.id)).map(p =>
        <Token key={p.id} p={p} me={view.me} className="return-flight" />)}
    </div>
  </>
}
