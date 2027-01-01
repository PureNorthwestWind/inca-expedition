import { useEffect, useRef } from 'react'
import type { CSSProperties, ReactNode, ButtonHTMLAttributes } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { CARDS, KINDS, MAX_ROUNDS, minRounds, type CardId } from '../shared/game'

export function RoundSelect({ value, onChange, pending, shop }: {
  value: number; onChange?: (n: number) => void; pending: boolean; shop?: boolean
}) {
  const min = minRounds(shop)
  return <span className="round-select">
    {onChange ? <>
      <select aria-label="每局回合数" value={value} disabled={pending} onChange={e => onChange(Number(e.target.value))}>
        {Array.from({ length: MAX_ROUNDS - min + 1 }, (_, i) => <option key={i} value={i + min}>{i + min} 回合</option>)}
      </select>
      <ChevronDown size={16} aria-hidden="true" />
    </> : <span>共 {value} 回合</span>}
  </span>
}

export function Avatar({ index }: { index: number }) {
  return <span className="avatar" aria-hidden="true">
    <span style={{ backgroundPosition: `${index % 4 * 100 / 3}% ${index < 4 ? 0 : 100}%` }} />
  </span>
}

export function Ornament({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`ornament ${className}`}><i />{children}<i /></div>
}

export function Button({ variant = 'gold', className = '', children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'gold' | 'jade'
}) {
  return <button className={`carved ${variant} ${className}`} {...props}>
    <span className="surface"><span className="corner" /><span className="corner" />
      <span className="button-label">{children}</span>
    </span>
  </button>
}

export function Modal({ title, onClose, children, wide = false }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={ref} className={`panel modal ${wide ? 'wide' : ''}`} aria-label={title}
    onCancel={e => { e.preventDefault(); onClose() }}
    onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="modal-inner">
      <div className="modal-top">
        <Ornament><h2>{title}</h2></Ornament>
        <button type="button" className="round close" aria-label="关闭" onClick={onClose}><X size={20} /></button>
      </div>
      <div className="modal-scroll">{children}</div>
    </div>
  </dialog>
}

export function CardSuit({ id }: { id: CardId }) {
  const type = CARDS[id].kind
  return <svg className="suit" viewBox="0 0 40 40" aria-hidden="true">
    {type === 'treasure' ? <>
      <path fill="#bcffe9" d="M2 15 10 6h20l8 9-18 20Z" />
      <path fill="#33e3a7" d="m5 15 6-7h6l-5 7zm9 0 6-7 6 7zm14 0-5-7h6l6 7zM7 17h5l6 13zm26 0h-5l-6 13z" />
      <path fill="#00a874" d="m14 17 6 14 6-14z" />
    </> : type === 'relic' ? <>
      <path fill="#ffd572" d="M17 1h6v6l4 1 5-5 5 5-5 5 1 4h6v6h-6l-1 4 5 5-5 5-5-5-4 1v6h-6v-6l-4-1-5 5-5-5 5-5-1-4H1v-6h6l1-4-5-5 5-5 5 5 4-1z" />
      <circle cx="20" cy="20" r="10" fill="#582600" stroke="#fff097" strokeWidth="2"/>
      <path fill="#ffdc6b" d="m20 12 7 8-7 8-7-8z" />
    </> : <>
      <path fill="#ffdfb4" fillRule="evenodd" d="M5 18a15 15 0 1 1 30 0c0 7-3 8-7 10v6h-4v-4h-2v5h-4v-5h-2v4h-4v-6c-4-2-7-3-7-10Zm4-3c0 11 9 9 9 4Zm22 0-9 4c0 5 9 7 9-4Zm-11 7-3 5h6z"/>
    </>}
  </svg>
}

// Reusable engraved frame. The face art and all values remain separate.
function Frame() {
  return <svg className="engraving" viewBox="0 0 200 300" preserveAspectRatio="none" aria-hidden="true">
    <path fill="none" stroke="currentColor" strokeWidth="1.5" d="M19 7H181L193 19V281L181 293H19L7 281V19Z" />
    <path fill="none" stroke="currentColor" d="M39 11h40l6-3h30l6 3h40M39 289h40l6 3h30l6-3h40M10 63v117M190 63v117" opacity=".6"/>
    {[0,1,2,3].map(i => <g key={i} transform={`translate(${i % 2 ? 200 : 0} ${i > 1 ? 300 : 0}) scale(${i % 2 ? -1 : 1} ${i > 1 ? -1 : 1})`}>
      <path fill="var(--bezel)" stroke="currentColor" strokeWidth="1.6" d="M4 46V13L13 4H46L39 11H29V20H20V29H11V39Z" />
      <path fill="currentColor" d="M9 17 17 9h6v7h-7v7H9Zm21-6h8l-8 8ZM11 30v8l8-8Z" />
      <path fill="currentColor" d="m24 20 4 4-4 4-4-4z" />
    </g>)}
    <path className="name-shade" d="M8 278V239l8-9h48l9-5h18l9-7 9 7h18l9 5h48l8 9v39l-14 14H22Z"/>
    <g fill="none" stroke="currentColor" strokeWidth="1.35">
      <path d="M9 239l8-9h48l9-5h16l10-8 10 8h16l9 5h48l8 9M55 280h27l5 4h26l5-4h27" />
      <path d="M20 234h44m72 0h44M84 229h8l8-6 8 6h8" opacity=".75"/>
    </g>
    <path fill="currentColor" d="m42 280 5-3 5 3-5 3zm106 0 5-3 5 3-5 3zm-53 0 5-4 5 4-5 4z"/>
  </svg>
}

export function Card({ id, hero = false, onClick, className = '', style }: {
  id: CardId; hero?: boolean; onClick?: () => void; className?: string; style?: CSSProperties
}) {
  const card = CARDS[id]
  const name = hero ? KINDS[card.kind] : card.name
  const face = <span className="card-surface">
    <img src={`/art/cards/${id}.webp`} draggable={false} alt="" />
    <Frame />
    <span className="card-badge">{hero || card.kind === 'hazard' ? <CardSuit id={id} /> : <b>{card.value}</b>}</span>
    <span className="card-title">{name}</span>
  </span>
  const cls = `game-card ${card.kind} ${hero ? 'hero-card' : ''} ${className}`
  return onClick ? <button className={cls} style={style} aria-label={`查看${name}`} onClick={onClick}>{face}</button>
    : <div className={cls} style={style}>{face}</div>
}
