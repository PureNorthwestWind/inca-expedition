import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { BookOpen, CircleAlert, Compass, LogIn, LogOut, Maximize, Minimize, Pencil, PlayingCards, Plus, Volume2, VolumeX } from 'lucide-react'
import { DEFAULT_ROUNDS, roundsForMode, type CardId, type Profile } from '../shared/game'
import { Avatar, Button, Card, Ornament, RoundSelect } from './ui'
import { ConfirmLeave, Details, Gallery, Invite, JoinModal, ProfileModal, Rules } from './modals'
import { effect, getProfile, needsName, saveProfile, useGame } from './session'
import { DeadlineProvider } from './feedback'
import { Gear, ShopToggle } from './shop'
import { Lobby, Table } from './play'
import './base.css'
import './home.css'
import './dialog.css'
import './table.css'
import './awards.css'
import './route.css'
import './gems.css'

type Popup = 'profile' | 'rules' | 'gallery' | 'join' | 'create' | 'exit' | 'invite' | null
const inviteCode = new URLSearchParams(location.search).get('room')?.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0,4) ?? ''

function Scene() {
  return <div className="scene" aria-hidden="true">
    {Array.from({ length: 34 }, (_, i) => <i key={i} style={{
      left: `${(i * 37 + 3) % 100}%`, bottom: `${(i * 13 + 1) % 66}%`,
      animationDuration: `${6 + i % 8}s`, animationDelay: `-${i * 37 % 12}s`,
    }} />)}
  </div>
}

function App() {
  const [profile, setProfile] = useState(getProfile)
  const [practiceShop,setPracticeShop] = useState(false)
  const [selectedRounds, setPracticeRounds] = useState(DEFAULT_ROUNDS)
  const practiceRounds = roundsForMode(selectedRounds, practiceShop)
  const [popup, show] = useState<Popup>(inviteCode ? 'join' : null)
  const [detail, setDetail] = useState<{ id: CardId; node?: number } | null>(null)
  const inspect = (id: CardId | null, node?: number) => setDetail(id ? { id, node } : null)
  const [muted, mute] = useState(() => localStorage.getItem('inca-muted') === '1')
  const [full, setFull] = useState(!!document.fullscreenElement)
  const [message, setMessage] = useState('')
  const [url, setURL] = useState(location.origin)
  const timer = useRef(0)
  const notice = useCallback((text: string) => {
    setMessage(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(''), 2700)
  }, [])
  const { view, send, pending, status } = useGame(notice)
  const me = view?.players.find(p => p.id === view.me)
  const requireName = needsName(profile)
  function close() { show(null); setMessage('') }
  function remember(p: Profile) { saveProfile(p); setProfile(p) }

  useEffect(() => {
    if (['localhost', '127.0.0.1'].includes(location.hostname)) {
      fetch('/local-invite').then(r => r.text()).then(addr => { if (addr.startsWith('http://')) setURL(addr) }).catch(() => {})
    }
    const update = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])

  useEffect(() => {
    if (view && popup === 'join') close()
    if (view?.phase !== 'lobby' && popup === 'invite') close()
  }, [view?.phase])

  useEffect(() => {
    setDetail(null)
    window.scrollTo(0, 0)
  }, [view?.phase])

  async function fullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
      else await document.exitFullscreen()
    } catch { notice('当前浏览器不支持全屏显示') }
  }

  return <DeadlineProvider view={view}><div className={`app ${view ? 'in-room' : 'at-home'}`} onClickCapture={e => {
    if ((e.target as Element).closest('button') && !muted) effect()
  }}>
    <Scene />
    <header className="toolbar">
      {!view ? <button className="profile" onClick={() => show('profile')} aria-label="编辑探险家档案">
        <Avatar index={profile.avatar} />
        <span className="profile-name">{profile.name}</span>
        <Pencil size={16} />
      </button> : <button className="nav back" onClick={() => show('exit')} aria-label="离开房间">
        <LogOut size={20} /><span>离开房间</span>
      </button>}
      {view?.market && view.phase==='playing' && <Gear key={view.stage} {...{view,send,pending}}/>}
      <nav>
        <button className="nav" onClick={() => show('rules')} aria-label="游戏规则"><BookOpen /><span>游戏规则</span></button>
        <button className="nav" onClick={() => show('gallery')} aria-label="卡牌图鉴"><PlayingCards /><span>卡牌图鉴</span></button>
        <div className="nav-line" />
        <button className="round" aria-label={muted ? '开启音效' : '关闭音效'} title={muted ? '开启音效' : '关闭音效'} onClick={() => {
          localStorage.setItem('inca-muted', muted ? '0' : '1')
          if (muted) effect()
          mute(!muted)
        }}>{muted ? <VolumeX /> : <Volume2 />}</button>
        {document.fullscreenEnabled && <button className="round full" aria-label={full ? '退出全屏' : '全屏显示'} title={full ? '退出全屏' : '全屏显示'} onClick={fullscreen}>
          {full ? <Minimize /> : <Maximize />}
        </button>}
      </nav>
    </header>
    {status === 'offline' && <div className="reconnect" role="status"><CircleAlert size={16} /> 网络中断，正在重新连接…</div>}
    {!view && <main className="home">
      <div className="home-content">
        <div className="brand">
          <h1><img src="/art/logo.webp" draggable={false} alt="印加秘境" /></h1>
          <Ornament className="english">INCA EXPEDITION</Ornament>
        </div>
        <div className="fan">
          {(['emerald', 'mask', 'undead'] as const).map(id =>
            <Card key={id} id={id} hero onClick={() => inspect(id)} />)}
        </div>
        <div className="home-actions">
          <Button disabled={pending} onClick={() => requireName ? show('create') : void send({ type: 'create', profile })}><Plus strokeWidth={3} />创建房间</Button>
          <Button disabled={pending} variant="jade" onClick={() => show('join')}><LogIn strokeWidth={2.5} />加入房间</Button>
        </div>
        <Ornament className="practice">
          <button disabled={pending} onClick={() => send({ type: 'practice', profile, totalRounds: practiceRounds, shop: practiceShop })}><Compass />单人练习</button>
          <RoundSelect value={practiceRounds} shop={practiceShop} onChange={setPracticeRounds} pending={pending} />
          <ShopToggle on={practiceShop} change={setPracticeShop} pending={pending}/>
        </Ornament>
      </div>
    </main>}
    {view && me && <main className="room">
      {view.phase === 'lobby' && <Lobby {...{ view, send, notice, pending }} invite={() => show('invite')} />}
      {view.phase !== 'lobby' && <Table {...{ view, send, me, inspect, pending }} home={() => send({ type: 'leave' })} />}
    </main>}
    {popup === 'profile' && <ProfileModal initial={profile} close={close} save={(p: Profile) => {
      remember(p); close()
    }} />}
    {popup === 'create' && <ProfileModal title="创建房间" action="创建房间" note="进入房间前，请先设置你的探险家昵称" pending={pending}
      initial={{ ...profile, name: '' }} close={close} save={async p => {
        if (await send({ type: 'create', profile: p })) { remember(p); close() }
      }} />}
    {popup === 'join' && <JoinModal initial={inviteCode} requireName={requireName} save={remember} {...{ profile, pending, send, close }} />}
    {popup === 'rules' && <Rules close={close} totalRounds={view?.totalRounds} />}
    {popup === 'gallery' && <Gallery {...{ close, inspect }} />}
    {popup === 'exit' && view && <ConfirmLeave close={close} playing={view.phase === 'playing' || view.phase === 'roundEnd'}
      leave={async () => { if (await send({ type: 'leave' })) close() }} />}
    {popup === 'invite' && view && <Invite code={view.code} {...{ url, close }} />}
    {detail && <Details {...detail} view={view} inspect={inspect} close={() => inspect(null)} />}
    {message && createPortal(<div key={message} className="toast" role="status">{message}</div>,
      Array.from(document.querySelectorAll('dialog[open]')).at(-1) ?? document.body)}
  </div></DeadlineProvider>
}

createRoot(document.getElementById('root')!).render(<App />)
