import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { TURN_SECONDS, type View } from '../shared/game'
import { SHOP_SECONDS } from '../shared/shop'
import { timeWarning } from './session'

type Clock = { label: string; seconds: number; limit: number }
const ClockContext = createContext<Clock | null>(null)

// A single alarm drives the route, shop iframe, recap and any open dialogs.
export function DeadlineProvider({ view, children }: { view: View | null; children: ReactNode }) {
  const shopping = view?.phase === 'roundEnd' && !!view.market
  const deadline = view && (shopping || view.phase === 'playing') ? view.deadline : 0
  const [now, tick] = useState(Date.now)
  const warned = useRef(0)
  useLayoutEffect(() => {
    if (!deadline) { warned.current = 0; return }
    let handle = 0
    function update() {
      const time = Date.now()
      tick(time)
      const left = deadline - time
      if (left > 0) handle = window.setTimeout(update, (left % 1000 || 1000) + 5)
    }
    update()
    return () => window.clearTimeout(handle)
  }, [deadline])
  const limit = shopping ? SHOP_SECONDS : view?.market?.prompt === 'rewind' ? 10 : TURN_SECONDS
  const seconds = Math.min(limit, Math.max(0, Math.ceil((deadline - now) / 1000)))
  useEffect(() => {
    if (deadline && seconds > 0 && seconds <= 10 && warned.current !== deadline) {
      warned.current = deadline
      timeWarning()
    }
  }, [deadline, seconds])
  const label = shopping ? '购物' : view?.market?.prompt ? '藏品' : '决策'
  return <ClockContext.Provider value={deadline ? { label, seconds, limit } : null}>{children}</ClockContext.Provider>
}

export function Countdown() {
  const clock = useContext(ClockContext)
  if (!clock) return null
  const { label, seconds, limit } = clock
  return <div className="countdown" role="timer" aria-label={label+'剩余 '+seconds+' 秒'} data-urgent={seconds<=10 || undefined}>
    <svg viewBox="0 0 32 36" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M5 3h22M5 33h22M8 6c0 8 6 9 6 12s-6 4-6 12m16-24c0 8-6 9-6 12s6 4 6 12"/>
      <path fill="currentColor" stroke="none" d="M11 9h10l-5 7zm0 20 5-6 5 6zM1 18l3-4 3 4-3 4zm24 0 3-4 3 4-3 4z"/>
    </svg>
    <span>{label}</span><strong key={seconds}>{String(seconds).padStart(2,'0')}</strong><small>秒</small>
    <i><i style={{ transform:'scaleX('+seconds/limit+')' }}/></i>
  </div>
}

// React removes a conditional dialog in the same commit that changes the
// game state. Fade an inert visual copy so focus and input return immediately.
export function useDialog() {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    // A new sheet can replace the previous one before its fade completes.
    el.ownerDocument.querySelectorAll('.exit-layer').forEach(layer=>layer.remove())
    el.showModal()
    return () => {
      const doc = el.ownerDocument
      if (el.open && el.isConnected && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const copy = el.cloneNode(true) as HTMLDialogElement
        copy.removeAttribute('open')
        copy.removeAttribute('id')
        copy.inert = true
        copy.setAttribute('aria-hidden','true')
        copy.classList.add('dialog-echo')
        const rect = el.getBoundingClientRect()
        Object.assign(copy.style, { width:rect.width+'px', height:rect.height+'px', left:rect.left+'px', top:rect.top+'px' })
        const layer = doc.createElement('div')
        layer.className = 'exit-layer'
        layer.setAttribute('popover','manual')
        layer.append(copy)
        doc.body.append(layer)
        if (doc.defaultView && layer.isConnected) layer.showPopover?.()
        const scrolls = el.querySelectorAll('.modal-scroll,.listing')
        copy.querySelectorAll('.modal-scroll,.listing').forEach((v,i)=>v.scrollTop=scrolls[i].scrollTop)
        copy.scrollTop=el.scrollTop
        layer.addEventListener('animationend',e=>{ if(e.target===layer)layer.remove() })
        window.setTimeout(()=>layer.remove(),260)
      }
      el.close()
    }
  }, [])
  return ref
}
