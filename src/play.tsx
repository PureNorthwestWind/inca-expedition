import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowRight, Backpack, Bot, Check, CirclePlus, Clock3, Copy, Crown, Footprints,
  Gem, History, House, LogIn, MapPinned, Plus, RotateCcw, Share2, Skull, Sparkles, Sun, Tent, Users, X,
} from 'lucide-react'
import {
  CARDS, HAZARDS, KINDS, MAX_PLAYERS, STAGES, TREASURE_DECK, TURN_SECONDS, copiesInPlay, isHazard,
  repeatRisk, treasureText, undrawnRelics, type Choice, type Player, type View,
} from '../shared/game'
import { copy, type Send } from './session'
import { type ShowCard } from './modals'
import { Avatar, Button, Card, Modal, Ornament, RoundSelect } from './ui'
import { MarketScreen, MarketVeil, ShopToggle } from './shop'
import { Route } from './route'
import { GemFlights } from './gems'
import { Awards, type Placement } from './awards'
import { isTransfer, tableView, useLossProgress, usePlayback, type Playback } from './playback'

type RoomProps = { view: View; send: Send; pending: boolean }
type PlayProps = RoomProps & { me: Player; inspect: ShowCard }

export function Lobby({ view, send, pending, invite, notice }: RoomProps & {
  invite: () => void; notice: (text: string) => void
}) {
  const host = view.me === view.host
  const online = view.players.filter(p => p.online).length
  const full = view.players.length >= MAX_PLAYERS
  const [removing, setRemoving] = useState<Player | null>(null)
  return <>
  <div className="panel lobby">
    <Ornament><h2>探险营地</h2></Ornament>
    <div className="room-code">
      <span>房间号</span>
      <button onClick={async () => notice(await copy(view.code) ? '房间号已复制' : `房间号为 ${view.code}`)} aria-label="复制房间号">
        <strong>{view.code}</strong><Copy size={18} />
      </button>
      <button onClick={invite}><Share2 size={17} /> 邀请好友</button>
    </div>
    <div className="seats-title">
      <span><Users size={18} /> 探险队伍　{view.players.length} / {MAX_PLAYERS}</span>
      {host && !full && <button disabled={pending} onClick={() => send({ type: 'addBot' })}><CirclePlus size={18} /> 添加电脑</button>}
    </div>
    <div className="seats">
      {Array.from({ length: MAX_PLAYERS }, (_, i) => {
        const p = view.players[i]
        return p ? <div key={p.id} className={`seat ${view.me === p.id ? 'mine' : ''}`}>
          <Avatar index={p.avatar} />
          <b>{p.name}</b>
          <small>{p.id === view.host && <Crown size={14} />}{p.bot && <Bot size={15} />}
            {!p.online ? '离线' : p.bot ? '电脑' : p.id === view.host ? '房主' : '已加入'}{p.id === view.me && ' · 你'}</small>
          {p.bot && host && <button className="remove" aria-label={`移除${p.name}`} onClick={() => send({ type: 'removeBot', id: p.id })}><X size={16} /></button>}
          {!p.bot && host && p.id !== view.me && <button className="remove" title={`移除${p.name}`} aria-label={`移除${p.name}`} onClick={() => setRemoving(p)}><X size={16} /></button>}
        </div> : <button className="seat empty" key={i} onClick={invite}><Plus /><small>邀请好友</small></button>
      })}
    </div>
    <ShopToggle on={view.shop} pending={pending} change={host ? enabled=>send({type:'setShop',enabled}) : undefined}/>
    <div className="lobby-actions">
      <RoundSelect value={view.totalRounds} shop={view.shop} pending={pending}
        onChange={host ? totalRounds => send({ type: 'setRounds', totalRounds }) : undefined} />
      {host ? <Button disabled={pending || online < 2} onClick={() => send({ type: 'start' })}>
        <Footprints />开始探险
      </Button> : <p>等待房主开始探险…</p>}
    </div>
    {host && <p className="hint">{online < 2 ? '至少需要 2 人，邀请好友或添加电脑即可开始' : '所有人到齐后就可以开始了'}</p>}
  </div>
  {removing && <Modal title="移除成员" onClose={() => setRemoving(null)}>
    <p className="leave-note">确定要把「{removing.name}」移出房间吗？被移除的玩家会返回首页。</p>
    <div className="dual">
      <Button variant="jade" onClick={() => setRemoving(null)}>留下</Button>
      <Button disabled={pending} onClick={async () => {
        if (await send({ type: 'kick', id: removing.id })) setRemoving(null)
      }}>移除<ArrowRight /></Button>
    </div>
  </Modal>}
  </>
}

function Clock({ deadline }: { deadline: number }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!deadline) return
    const handle = window.setInterval(() => tick(Date.now()), 250)
    return () => window.clearInterval(handle)
  }, [deadline])
  const left = Math.min(TURN_SECONDS, Math.max(0, Math.ceil((deadline - now) / 1000)))
  return <span className={left <= 6 ? 'clock urgent' : 'clock'}><Clock3 size={16} /> {left} 秒</span>
}

const choiceNames = { explore: '继续探索', camp: '返回营地' }

function drawMessage(view: View) {
  const current = view.path.at(-1)!
  const card = CARDS[current]
  if (card.kind === 'treasure') return treasureText(card.value, view.drawCount)
  if (card.kind === 'relic') return `价值 ${card.value} 分，留在沿途等人单独回营`
  return isHazard(current) && copiesInPlay(view, current) > 1
    ? `首次遇到${card.label}，再遇一次将损失背包宝石`
    : `这是最后一张${card.label}，本轮不会再遇到它`
}

function Decisions({ view, me, send, pending, frame }: PlayProps & { frame: Playback }) {
  const current = view.path.at(-1)
  const active = view.players.filter(p => p.state === 'active')
  const select = (choice: Choice) => send({ type: 'choose', turn: view.turn, choice })
  const exploring = me.state === 'active'
  const beat = frame.beats[0]
  const returning = beat === 'retreat' || beat === 'home' || beat === 'bank' || beat === 'collect'
  const disaster = view.disaster
  const title = beat === 'collect' ? '沿途宝石' : returning ? '返回营地' : beat === 'deal' ? '探索中' : disaster ? '灾难重复' : KINDS[CARDS[current!].kind]
  const message = beat === 'collect' ? `${frame.leaving.length} 人各取 ${frame.pickup!.each} 颗，沿途还剩 ${frame.pickup!.trail} 颗` :
    beat === 'bank' ? `${frame.leaving.length} 人将本轮收获存入营地` :
    returning ? `${frame.leaving.length} 人带着收获返回营地` :
    beat === 'deal' ? `正在翻开第 ${frame.view.path.length} 张牌` :
    disaster ? `第 ${view.path.indexOf(disaster) + 1}、${view.path.length} 张都是${CARDS[disaster].label}，远征终止` :
    (view.market?.held.some(h=>h.id===63)&&view.path.length<=15?'金靴 · 现在撤退会丢弃全部背包钻石':'') ||
    view.market?.notice || drawMessage(view)
  return <section className="decision">
    <div className="current-caption" aria-live="polite">
      <b>{title}</b><span>{message}</span>
    </div>
    {beat ? <div className="waiting motion-note">
      {disaster ? <><Skull size={19} />{me.state === 'safe' ? '已回营，收获保留' : '未回营的背包清空'}</> :
        beat === 'share' ? <><Backpack size={19} />{frame.landed ? '已装入背包' : '宝石分配中'}</> :
        beat === 'collect' ? <><Backpack size={18} />回营者平分沿途宝石</> :
        beat === 'bank' ? <><Tent size={18} />{frame.landed ? '已存入营地' : '结算回营得分'}</> :
        returning ? <><Tent size={18} />{beat === 'home' ? '全队已回营' : '沿原路回营'}</> :
        <><Footprints size={18} />{beat === 'advance' ? '队伍前进中' : '抽取探索卡'}</>}
    </div> : view.market?.locked ? <div className="waiting">正在处理藏品决策…</div> : !exploring || view.choice ? <div className="waiting">
      <Check size={20} />
      {exploring ? `已选「${choiceNames[view.choice!]}」　等待队友 ${active.filter(p => p.picked).length}/${active.length}` : `已安全回营，本轮获得 ${me.gain} 分 · 观战中`}
    </div> : <div className="choices">
      <Button disabled={pending} onClick={() => select('explore')}><Footprints />继续探索</Button>
      <Button disabled={pending} variant="jade" onClick={() => select('camp')}><Tent />返回营地</Button>
    </div>}
  </section>
}

function TrailDetails({ view, inspect, close }: { view: View; inspect: ShowCard; close: () => void }) {
  const risk = repeatRisk(view)
  const treasuresLeft = TREASURE_DECK.length - view.path.filter(id => CARDS[id].kind === 'treasure').length
  const relicsLeft = undrawnRelics(view)
  return <Modal title="沿途详情" onClose={close}>
    <div className="trail-detail">
      <p>回营者平分 <b>{view.trail} 颗</b>沿途宝石，独自回营还能带走沿途神器。</p>
      {!!view.onTrail.length && <div className="unclaimed">
        {view.onTrail.map(id => <button key={id} onClick={() => inspect(id)}>
          <img src={`/art/cards/${id}.webp`} alt="" />{CARDS[id].name} +{CARDS[id].value}
        </button>)}
      </div>}
      <h3>本轮灾难</h3>
      {HAZARDS.map(id => {
        const card = CARDS[id]
        const seen = view.path.includes(id)
        const count = copiesInPlay(view, id) - Number(seen)
        return <button key={id} className="hazard-line" onClick={() => inspect(id)}>
          <img src={`/art/cards/${id}.webp`} alt="" />
          <b>{card.label}</b>
          <span className={seen && count ? 'danger' : ''}>{!seen ? '未遇到' : count ? '再遇即终止' : '已无同类'}</span>
          <span>牌堆余 {count} 张</span>
        </button>
      })}
      <p>牌堆还剩 {risk.remaining} 张，其中有 <b>{treasuresLeft} 张宝藏卡</b> 和 <b>{relicsLeft.length} 张神器卡</b>
        {relicsLeft.length > 0 && `（${relicsLeft.map(id => CARDS[id].value).join('、')} 分）`}。
        {risk.danger ? `有 ${risk.danger} 张灾难卡会让远征终止，下一张重复的概率约为 ${risk.percent}%。` : '下一张不会遇到重复灾难。'}</p>
    </div>
  </Modal>
}

function Log({ view }: { view: View }) {
  return <ol className="events">{view.history.toReversed().map((text, i) => <li key={i}>{text}</li>)}</ol>
}

export function Table(props: PlayProps & { home: () => void }) {
  const frame = usePlayback(props.view)
  const view = tableView(frame)
  const me = view.players.find(p => p.id === view.me)!
  if (!frame.beats.length && view.phase !== 'playing') return <Standings {...props} view={view} me={me} />
  return <Expedition key={view.stage} {...props} view={view} me={me} frame={frame} />
}

// Equal grid slots let us recover the previous positions at the current screen
// width, including moves between rows on a phone. Never reorder the route party.
function useRosterMotion(order: string) {
  const team = useRef<HTMLElement>(null)
  const previous = useRef<string[]>([])
  useLayoutEffect(() => {
    const old = previous.current
    const ids = order.split(',')
    previous.current = ids
    if (!old.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const rows = Array.from(team.current!.querySelectorAll<HTMLElement>('.team-row'))
    const slots = rows.map(row => ({ x: row.offsetLeft, y: row.offsetTop }))
    const moves: Animation[] = []
    rows.forEach((row, i) => {
      const from = old.indexOf(ids[i])
      if (!slots[from] || from === i) return
      const dx = slots[from].x - slots[i].x
      const dy = slots[from].y - slots[i].y
      const rising = from > i
      const zIndex = rising ? 2 : 1
      moves.push(row.animate([
        { transform: `translate(${dx}px, ${dy}px)`, zIndex },
        { transform: `translate(${dx * .5}px, ${dy * .5 + (rising ? -9 : 7)}px) scale(${rising ? 1.02 : .95})`,
          offset: .5, backgroundColor: rising ? '#153c30' : '#071c18' },
        { transform: 'none', zIndex },
      ], { delay: 140, duration: 440, easing: 'ease-in-out', fill: 'backwards' }))
    })
    return () => moves.forEach(move => move.cancel())
  }, [order])
  return team
}

function byScore(a: Player, b: Player) { return b.score - a.score }

function Expedition(props: PlayProps & { frame: Playback }) {
  const { view, me, frame, inspect } = props
  const beat = frame.beats[0]
  const loss = useLossProgress(beat === 'loss')
  const bag = (p: Player) => p.state === 'lost' && !p.left ? Math.ceil(p.lost * (1 - loss)) : p.bag
  const roster = view.players.toSorted(byScore)
  const team = roster.length
  const teamRef = useRosterMotion(roster.map(p => p.id).join(','))
  const status = (p: Player) => {
    if (p.left) return '已离开'
    if (!p.online) return '已断线'
    if (frame.leaving.includes(p.id)) {
      if (beat === 'collect') return '收取宝石'
      if (beat === 'retreat') return '回营中'
    }
    if (p.state === 'lost') return beat === 'loss' ? '背包清空' : '遭遇灾难'
    if (beat === 'share') return '分配宝石'
    if (beat) return '探索中'
    return p.picked ? '已选择' : '选择中'
  }
  const [log, openLog] = useState(false)
  const [details, showDetails] = useState(false)
  const risk = repeatRisk(view)
  useEffect(() => {
    if (window.scrollY > 100 && innerWidth <= 780) window.scrollTo(0, 0)
  }, [frame.view.turn])
  return <div className="board" data-beat={beat ?? 'ready'} data-fatal={view.disaster ? 'true' : undefined}
    data-landed={frame.landed || undefined}>
    {beat==='market'&&<MarketVeil stage={view.stage}/>}
    <div className="panel stage-bar">
      <div className="stage">
        <MapPinned /><div><small>{view.solo ? '单人练习' : `房间 ${view.code}`} · 远征 {view.stage} / {view.totalRounds}</small><h2>{STAGES[view.stage - 1]}</h2></div>
      </div>
      <button className="danger-strip" disabled={!!view.disaster} aria-label="查看本轮灾难" onClick={() => showDetails(true)}>
        <span>本轮灾难</span>
        <span className="danger-faces">
          {HAZARDS.map(id => {
            const seen = view.path.includes(id)
            const danger = seen && (copiesInPlay(view, id) > 1 || id === view.disaster)
            const status = !seen ? '未遇到' : danger ? '再遇即终止' : '已无同类'
            const label = `${CARDS[id].label} · ${status}`
            return <span key={id} title={label} className={!seen ? '' : danger ? 'seen' : 'cleared'}>
              <img src={`/art/cards/${id}.webp`} alt={label} />
              {seen && <i>{danger ? '!' : <Check size={10} />}</i>}
            </span>
          })}
        </span>
        <small>{view.disaster ? <b>灾难重复</b> : <>下张重复 <b>{risk.percent}%</b></>}</small>
      </button>
      <div className="supplies">
        <button className="trail" disabled={!!view.disaster} onClick={() => showDetails(true)} aria-label={`沿途宝石 ${view.trail} 颗`}>
          <Gem size={20} /><span>沿途宝石</span><b>{view.trail}</b>
        </button>
        <button className="trail relic-count" disabled={!!view.disaster} onClick={() => showDetails(true)} aria-label={`沿途神器 ${view.onTrail.length} 件`}>
          <Sun size={20} /><span>神器</span><b>{view.onTrail.length}</b>
        </button>
      </div>
      <button className="round" onClick={() => openLog(true)} aria-label="远征记录" title="远征记录"><History size={20} /></button>
    </div>
    <div className="panel tabletop">
      <Route view={view} frame={frame} inspect={inspect}>
        <div className="decision-label">
          <span><Backpack size={17} /> 背包 <b className={me.state === 'lost' ? 'my-bag hit' : 'my-bag'}>{bag(me)}</b></span>
          <span><Tent size={17} /> 已得 <b>{me.score}</b></span>
          {!view.solo && <Clock deadline={frame.view.deadline} />}
        </div>
      </Route>
      <Decisions {...props} />
    </div>
    <aside ref={teamRef} className="panel team" aria-label="探险队，按已得分数从高到低排列" style={{ '--players': team } as CSSProperties} data-members={team}>
      {roster.map(p => <div key={p.id} data-player={p.id} data-state={p.state}
        data-receiving={(beat === 'share' ? p.state === 'active' : frame.leaving.includes(p.id)) || undefined}
        className={`team-row ${p.id === view.me ? 'mine' : ''}`}>
        <div className="player-id"><Avatar index={p.avatar} />
          <div className="player-name"><b title={p.name}>{p.name}</b>
            {p.state === 'safe' ? <small className="withdrawn" title={p.online ? '已安全返回营地' : '已撤离 · 已断线'}>
              {p.id === view.me ? '你' : <Check size={12} strokeWidth={3} />}已撤离
            </small> : <small>
              {p.bot && <Bot size={13} />}{p.id === view.me ? '你 · ' : ''}{status(p)}
            </small>}
          </div>
        </div>
        <div className="player-loot">
          <span className="bag-slot" title="背包" aria-label={`背包 ${bag(p)}`}><Backpack size={15} /><b className="bag-value">{bag(p)}</b></span>
          <span className="bank-slot" title="已得分数" aria-label={`已得 ${p.score} 分`}><Tent size={15} /><b>{p.score}</b></span>
        </div>
      </div>)}
    </aside>
    {isTransfer(beat) && <GemFlights key={beat} frame={frame} kind={beat} />}
    {details && !view.disaster && <TrailDetails view={view} inspect={inspect} close={() => showDetails(false)} />}
    {log && <Modal title="远征记录" onClose={() => openLog(false)}><Log view={view} /></Modal>}
  </div>
}

function RoundSummary({ view, me, inspect, ranking }: Pick<PlayProps, 'view' | 'me' | 'inspect'> & { ranking: Placement[] }) {
  const last = view.disaster
  return <>
    {last ? <div className="last-hazard">
      <div className="pair">
        <Card id={last} />
        <Card id={last} onClick={() => inspect(last)} />
      </div>
      <p><b>第二次遇到{CARDS[last].label}，远征终止</b><br />
        {me.state === 'safe' ? `你已回营，本轮获得 ${me.gain} 分。` :
          me.lost ? `你丢失了背包中的 ${me.lost} 颗宝石。` : '你的背包是空的，本轮未得分。'}
        <small>移除 1 张{CARDS[last].label}，本局还剩 {copiesInPlay(view, last)} 张</small>
      </p>
    </div> : <p>{view.shop?'本轮远征已结束':'全队已返回营地'}</p>}
    <div className="ranks">
      <div><span>排名</span><span>探险家</span><span>神器</span><span>本轮</span><span>总分</span></div>
      {ranking.map(({ player: p, rank }) => {
        return <div key={p.id} className={view.me === p.id ? 'mine' : ''}>
          <span>{rank === 1 ? <Crown size={20} aria-label="第 1 名" /> : rank}</span>
          <span><Avatar index={p.avatar} /><b>{p.name}{p.id === view.me ? ' (你)' : ''}</b></span>
          <span className="banked-relics">{p.relics.length ? p.relics.map(id =>
            <button key={id} title={`${CARDS[id].name} · ${CARDS[id].value} 分`} onClick={() => inspect(id)}>
              <img src={`/art/cards/${id}.webp`} alt={`${CARDS[id].name} ${CARDS[id].value} 分`} />
            </button>) : '—'}</span>
          <span>{p.gain>=0?'+':''}{p.gain}</span><b>{p.score}</b>
        </div>
      })}
    </div>
  </>
}

function Standings({ view, send, me, pending, home, inspect }: PlayProps & { home: () => void }) {
  const finished = view.phase === 'finished'
  const host = view.me === view.host
  const players = view.players.filter(p => !p.left).sort(byScore)
  const ranking = players.map(player => ({
    player, rank: players.findIndex(other => other.score === player.score) + 1,
  }))
  const canReplay = players.filter(p => p.online).length >= 2
  const [log, openLog] = useState(false)
  const [recap,setRecap]=useState(false)
  const [enter,setEnter]=useState(true)
  const shopping=!finished && view.shop && !!view.market
  if(shopping&&!recap)return <MarketScreen {...{view,send,pending}} enter={enter} recap={()=>{setEnter(false);setRecap(true)}}/>
  const summary = <RoundSummary {...{ view, me, inspect, ranking }} />
  return <section className={finished ? 'panel results finale' : 'panel results'}>
    {finished ? <Awards ranking={ranking} me={me.id} rounds={view.totalRounds} /> : <>
      <Sparkles className="result-icon" />
      <Ornament><h2>第 {view.stage} 次远征结束</h2></Ornament>
      {summary}
    </>}
    <button className="results-log" onClick={() => openLog(true)}><History size={16} />
      {finished ? '查看末轮明细与记录' : '查看本轮记录'}
    </button>
    {log && <Modal title={finished ? '末轮明细' : '远征记录'} wide={finished} onClose={() => openLog(false)}>
      {finished && <div className="last-round">{summary}<h3>远征记录</h3></div>}
      <Log view={view} />
    </Modal>}
    {finished&&<div><ShopToggle on={view.shop} pending={pending} change={host ? enabled=>send({type:'setShop',enabled}) : undefined}/></div>}
    {shopping ? <div className="result-actions"><Button onClick={()=>setRecap(false)}>返回商店<ArrowRight/></Button></div> : host ? <div className="result-actions">
      {finished && <Button variant="jade" onClick={() => view.solo ? home() : send({ type: 'lobby' })}>
        {view.solo ? <House /> : <LogIn />}{view.solo ? '返回首页' : '返回房间'}
      </Button>}
      {(!finished || canReplay) && <Button disabled={pending} onClick={() => send({ type: finished ? 'replay' : 'next' })}>
        {finished ? <><RotateCcw />再来一局</> : <>下次远征<ArrowRight /></>}
      </Button>}
    </div> : <p>等待房主{finished ? '选择下一局' : '开启下次远征'}…</p>}
  </section>
}
