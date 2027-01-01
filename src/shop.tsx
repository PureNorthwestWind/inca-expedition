import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Backpack, BookOpen, Check, Lock, RefreshCw, Snowflake, Store, X, ChevronLeft, ChevronRight } from 'lucide-react'
import { CARDS, HAZARDS, SHOP_MIN_ROUNDS, type Trade, type View, type HazardId } from '../shared/game'
import { catalogue, type Kind } from '../shared/items'
import { BASE_SLOTS, FULL_SHOP_STAGE, capacity, count, item, sale, targeted, usable } from '../shared/shop'
import { Countdown, useDialog } from './feedback'
import { Modal } from './ui'
import type { Send } from './session'
import './shop.css'

type Props = { view: View; send: Send; pending: boolean }
type Request = Omit<Trade,'stage'|'turn'|'type'>
const number = (n:number)=>String(n).padStart(2,'0')
const art = (id:number)=>'/shop/'+number(id)+'.svg'
const kinds = Object.keys(capacity) as Kind[]
const me = (v:View)=>v.players.find(p=>p.id===v.me)!
const others = (v:View)=>v.players.filter(p=>!p.left&&p.id!==v.me)
const act = (v:View,send:Send,t:Request)=>send({type:'trade',turn:v.turn,stage:v.stage,...t})
export function ShopToggle({on,change,pending}:{on?:boolean;change?:(enabled:boolean)=>void;pending:boolean}){
  return <button type="button" className="dlc-switch" aria-pressed={!!on} disabled={!change||pending}
    title={`开启后至少 ${SHOP_MIN_ROUNDS} 回合，每次远征结束后可用营地钻石购买藏品`} onClick={()=>change?.(!on)}>
    <Store size={16}/>商店 DLC · {on?'开':'关'}</button>
}
function Wallet({balance}:{balance:number}){
  const [shown,show]=useState(balance)
  const current=useRef(balance)
  useEffect(()=>{
    const from=current.current
    if(from===balance)return
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){
      show(current.current=balance)
      return
    }
    const start=performance.now(), duration=Math.min(850,350+Math.abs(balance-from)*12)
    let frame=0
    function tick(now:number){
      const progress=Math.min(1,Math.max(0,(now-start)/duration))
      current.current=balance+Math.round((from-balance)*(1-progress)**2)
      show(current.current)
      if(progress<1)frame=requestAnimationFrame(tick)
    }
    frame=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(frame)
  },[balance])
  return <div className="wallet" aria-label={'可用钻石 '+balance} data-paying={shown>balance||undefined}>
    <img src="/art/gem.svg" alt="可用钻石"/><span aria-hidden="true">{shown}</span>
  </div>
}
function Cost({n}:{n:number}){return <span className="cost"><img alt="钻石" src="/art/gem.svg"/>{n}</span>}
function Sheet({title,close,children,large=false}:{title:string;close:()=>void;children:ReactNode;large?:boolean}){
  const ref=useDialog()
  return <dialog id={large?'library':'detail'} ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div><div className="detailsHead">{title}<Countdown/><button aria-label="关闭" onClick={close}><X/></button></div>{children}</div>
  </dialog>
}
export function MarketVeil({stage,opening=false,covered=false}:{stage:number;opening?:boolean;covered?:boolean}){
  return <aside className={'market-veil'+(opening?' opening':covered?' covered':'')} aria-hidden="true">
    <div className="market-sigil"><img src="/shop/sun.svg" alt=""/>
      <small>第 {number(stage)} 次远征结束</small><strong>秘境行商</strong>
    </div>
  </aside>
}

export function MarketScreen({view:v,send,pending,recap,enter}:Props & {recap:()=>void;enter:boolean}){
  const [intro,setIntro]=useState(enter)
  const [leaving,setLeaving]=useState(false)

  const [root,setRoot]=useState<HTMLElement|null>(null)
  useEffect(()=>{
    if(!root||!intro)return
    const timer=window.setTimeout(()=>setIntro(false),700)
    return ()=>window.clearTimeout(timer)
  },[root,intro])
  const [mode,setMode]=useState<'shop'|'pack'|'atlas'>('shop')
  const [filter,setFilter]=useState<Kind|'全部'>('全部')
  const [id,select]=useState(0)
  const [protection,setProtection]=useState<[HazardId,HazardId]>(['spider','viper'])
  const [target,setTarget]=useState('')
  const [confirm,setConfirm]=useState(false)
  const a=v.market!,stock=a.stock,bag=a.held,locked=pending||a.ready
  const held=bag.find(h=>h.id===id),offer=stock.find(s=>s.id===id)
  const t=item(id),price=offer?.price??0
  const candidates=others(v)
  const last=v.stage===v.totalRounds
  const chosen=candidates.find(p=>p.id===(target||a.target))??candidates[0]
  function close(){select(0);setConfirm(false)}
  function open(name:typeof mode){close();setFilter('全部');setMode(name)}
  async function trade(r:Request){
    if(await act(v,send,r)){setLeaving(false);close();if(r.op!=='drop'&&r.op!=='sell')setMode('shop')}
  }
  const list=mode==='pack'?bag.map(h=>item(h.id)):catalogue
  const issue=a.ready?'已就绪':offer?.sold?'已售出':a.balance<price?'钻石不足':held?'已持有':
    id!==55&&t&&count(bag,t.kind)>=capacity[t.kind]?'行囊已满':''
  useEffect(()=>{
    const text=root?.ownerDocument.getElementById('say')
    if(text)text.textContent=a.ready?'正在等待其他探险家，所有人就绪后继续。':a.notice
  },[root,a.notice,a.ready])
  function card(n:number){
    const it=item(n),shop=mode==='shop',s=shop?stock.find(o=>o.id===n):undefined
    const held=bag.find(h=>h.id===n)
    return <div className={'tile '+(s?.frozen?'frozen ':'')+(s?.sold?'sold':'')} data-kind={it.kind} key={n}>
      <button className="view" onClick={()=>select(n)}>
        <span className="tag">◇ {it.kind}</span><img className="pic" src={art(n)} alt=""/>
        <span className="name">{it.name}</span>
        <span className="price">{s?.sold?'已售出':mode==='pack'?(held?.uses?'剩余 '+held.uses+' 次':'已持有'):
          <>{s&&s.price<it.price&&<span className="old">{it.price}</span>}<Cost n={s?.price??it.price}/></>}</span>
      </button>
      {shop?!s?.sold&&<button className="freeze" disabled={locked} title={s?.frozen?'解冻':'冻结 · 刷新和换轮保留'}
        aria-label={(s?.frozen?'解冻':'冻结')+it.name} onClick={()=>trade({op:'freeze',id:n})}><Snowflake/></button>:<span className="num">{number(it.listNo)}</span>}
    </div>
  }
  return <>
    {intro&&<MarketVeil stage={v.stage} covered opening={!!root}/>}
    <iframe className={'shop-frame'+(intro&&root?' emerging':'')} title="秘境行商" src="/shop/counter.html" onLoad={e=>setRoot(e.currentTarget.contentDocument?.getElementById('market-root')??null)}/>
    {root&&createPortal(<>
      <header><div className="brand"><div className="crest"/><div><h1>秘境行商</h1><div className="sub">印 加 秘 境　 /　远 征 补 给</div></div></div>
        <div className="stage"><span>第 {number(v.stage)} / {number(v.totalRounds)} 回合</span></div>
        <Countdown/>
        <button id="atlas" onClick={()=>open('atlas')}><BookOpen className="ico"/>藏品图鉴</button>
        <Wallet balance={a.balance}/>
      </header>
      <section id="market"><div className="row"><h2>本轮货架</h2><span id="slots">{number(stock.filter(s=>!s.sold).length)} / {number(stock.length)}</span>
        <div className="line"/>
        {!!a.maps.length&&!a.ready&&<button id="map-choice" onClick={()=>{open('pack');select(42)}}>选择神器</button>}
        <button id="refresh" disabled={locked||a.refreshes>=3||a.balance<a.fee} onClick={()=>trade({op:'refresh'})}>
          <RefreshCw className="ico"/>刷新 <small>{3-a.refreshes}/3</small>{a.refreshes===3?'已用尽':!a.fee?'免费':<Cost n={a.fee}/>}</button></div>
        <div id="shelf">{stock.map(s=>card(s.id))}{v.stage<FULL_SHOP_STAGE&&Array.from({length:BASE_SLOTS-stock.length},(_,i)=>
          <div className="tile empty" key={'empty'+i}><Lock className="ico"/>第 {FULL_SHOP_STAGE} 回合解锁</div>)}</div>
      </section>
      <footer><button id="reset" onClick={recap}>本轮结算</button><button id="pack" onClick={()=>open('pack')}><Backpack className="ico"/>行囊 · {bag.length}
        {kinds.map(k=><span className="stock" key={k}>{k}<strong>{count(bag,k)}{isFinite(capacity[k])?'/'+capacity[k]:''}</strong></span>)}</button>
        <div className="line"/><button className="gold" id="next" disabled={locked} onClick={()=>setLeaving(true)}>
          {a.ready?'已就绪':last?'结束购物':'准备出发'}{!v.solo&&' '+a.readyCount+'/'+a.waiting}</button></footer>
      {leaving&&!a.ready&&<Sheet title={last?'结束购物？':'离开商店？'} close={()=>setLeaving(false)}>
        <div className="checkout">
          <Store aria-hidden="true"/>
          <h3>{last?'确认结束本局购物吗？':'准备好出发了吗？'}</h3>
          <p>还剩 <Cost n={a.balance}/>，确认后本轮不能再购买或刷新商品。</p>
          {!!a.maps.length&&<p>未选择的地图将自动放回分值最高的可选神器。</p>}
        </div>
        <div className="actions">
          <button onClick={()=>setLeaving(false)}>继续购物</button>
          <button className="gold" disabled={locked} onClick={()=>trade({op:'ready'})}>{last?'确认结束':'确认出发'}</button>
        </div>
      </Sheet>}
      {mode!=='shop'&&<Sheet title={mode==='pack'?'我的行囊':'藏品图鉴 · 75'} large close={()=>open('shop')}>
        <div className="tools">{mode==='atlas'?(['全部',...kinds] as const).map(k=><button key={k} className={filter===k?'on':''} onClick={()=>setFilter(k)}>{k}</button>):
        <span>可用 {a.balance} 钻　存入 {a.deposit} 钻　契约剩余 {a.loanRounds} 轮</span>}</div>
        <div className="listing">{list.length?list.filter(it=>filter==='全部'||it.kind===filter).map(it=>card(it.id)):<p className="blank">还没有藏品，点击货架查看详情。</p>}</div>
      </Sheet>}
      {t&&<Sheet title={mode==='shop'?'购买藏品':'藏品详情'} close={close}>
        <div className="detailBody" data-kind={t.kind}><div className="hero"><img src={art(id)} alt=""/></div>
          <div className="copy"><span className="tag">◇ {t.kind}　{held?.protection?.map(k=>CARDS[k].label).join('、')}</span>
            <h3>{t.name}</h3><p>{t.effect}</p>{t.note&&<p className="note">{t.note}</p>}
            {id===56&&<p className="note">第 {FULL_SHOP_STAGE} 回合起可获得。新增两格优先售卖原价高于 25 钻的藏品。</p>}
            {mode==='shop'&&id===17&&<div>防护灾难（选两种）<br/>{protection.map((hazard,i)=>
              <select key={i} aria-label={'防护灾难 '+(i+1)} value={hazard} onChange={e=>{
                const next=e.target.value as HazardId
                setProtection(i===0?[next,protection[1]]:[protection[0],next])
              }}>
                {HAZARDS.map(k=><option key={k} value={k} disabled={k===protection[1-i]}>{CARDS[k].name}</option>)}
              </select>)}</div>}
          </div></div>
        <div className="actions">
          {mode==='shop'?<><span>持有 <Cost n={a.balance}/></span>
            {!offer?.sold&&<button disabled={locked} onClick={()=>trade({op:'freeze',id})}><Snowflake className="ico"/>{offer?.frozen?'解冻':'冻结'}</button>}
            <button className="gold" disabled={locked||!!issue} onClick={()=>trade({op:'buy',id,protection:id===17?protection:undefined})}>{issue||'确认购买'} <Cost n={price}/></button></>:
            mode==='pack'&&held&&!a.ready?<>{id===75&&<span>终局自动取回 · 已存 {a.deposit} 钻</span>}
            {id===42&&!!a.maps.length&&<><span>未指定时自动选择最高分</span>
              {a.maps.map(relic=><button disabled={pending} key={relic} onClick={()=>trade({op:'map',relic})}>
                放回{CARDS[relic].name} · {CARDS[relic].value} 分</button>)}</>}
            {id===74&&!last&&chosen&&<>{a.target&&<span>已绑定 {candidates.find(p=>p.id===a.target)?.name}</span>}<select aria-label="绑定同伴" value={chosen.id} onChange={e=>setTarget(e.target.value)}>
              {candidates.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <button disabled={pending} onClick={()=>trade({op:'bind',target:chosen.id})}>秘密绑定</button>{a.target&&<button disabled={pending} onClick={()=>trade({op:'bind'})}>取消绑定</button>}</>}
            {t.kind!=='诅咒'&&id!==59&&bag.some(h=>h.id===59)&&<button disabled={pending} onClick={()=>trade({op:'sell',id})}>典当 +{sale(held)} 钻</button>}
            {t.kind==='永久'&&<button disabled={pending} onClick={()=>confirm?trade({op:'drop',id}):setConfirm(true)}>{confirm?'确定丢弃？':'丢弃（不返还）'}</button>}
            <button onClick={close}>返回</button></>:<><span>原价 <Cost n={t.price}/></span><button onClick={close}>返回</button></>}
        </div></Sheet>}
    </>,root)}
  </>
}

function GearStrip({children}:{children:ReactNode}){
  const ref=useRef<HTMLDivElement>(null)
  const [edges,setEdges]=useState({left:false,right:false})
  useEffect(()=>{
    const el=ref.current!
    function update(){
      const left=el.scrollLeft>1,right=el.scrollLeft+el.clientWidth<el.scrollWidth-1
      setEdges(e=>e.left===left&&e.right===right?e:{left,right})
    }
    const observer=new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll',update)
    update()
    return ()=>{observer.disconnect();el.removeEventListener('scroll',update)}
  },[children])
  function move(direction:number){
    const el=ref.current!
    el.scrollBy({left:direction*Math.max(50,el.clientWidth-60),
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  }
  return <div className="gear-track">
    {edges.left&&<button className="gear-prev" aria-label="向左查看藏品" onClick={()=>move(-1)}><ChevronLeft size={19}/></button>}
    <div className="gear-strip" ref={ref} role="group" aria-label="我的藏品">{children}</div>
    {edges.right&&<button className="gear-next" aria-label="向右查看藏品" onClick={()=>move(1)}><ChevronRight size={19}/></button>}
  </div>
}

export function Gear({view:v,send,pending}:Props){
  const [open,setOpen]=useState(false),[id,setId]=useState(0),[n,setN]=useState(0),[target,choose]=useState('')
  const a=v.market!,p=me(v),q=a.prompt
  const [order]=useState(()=>[...a.held,...a.retired].map(it=>it.id))
  const gear=[...a.held,...a.retired].sort((x,y)=>order.indexOf(x.id)-order.indexOf(y.id))
  const h=gear.find(it=>it.id===id)
  const mine=a.traps.filter(t=>t.owner===v.me)
  const candidates=others(v).filter(it=>it.state==='active')
  const selected=candidates.find(it=>it.id===target)??candidates[0]
  const max=id===11?Math.min(10,p.bag):p.bag
  const usableNow=h&&!h.inactive&&usable.includes(id)&&p.state==='active'&&!a.locked&&!p.picked
  const nodes=v.trailByCard.map((amount,i)=>({amount,i})).filter(x=>x.amount)
  const respond=(answer:Trade['answer'])=>act(v,send,{op:'respond',answer,target:selected?.id})
  function inspect(id:number){
    setId(id)
    setN(id===11?Math.min(10,p.bag):id===35?nodes[0]?.i??0:0)
    setOpen(true)
  }
  const selectTarget=<select aria-label="选择目标" value={selected?.id||''} onChange={e=>choose(e.target.value)}>
    {!selected&&<option>暂无可选目标</option>}{candidates.map(it=><option value={it.id} key={it.id}>{it.name}</option>)}</select>
  const icons=gear.map(it=>{
    const t=item(it.id),status=it.inactive||(it.uses?'剩余 '+it.uses+' 次':t.kind)
    return <button key={it.id} type="button" className="gear-icon" data-kind={t.kind} data-inactive={!!it.inactive}
      title={t.name+' · '+status} aria-label={t.name+' · '+status} onClick={()=>inspect(it.id)}>
      <img src={art(it.id)} alt=""/>
      {it.inactive?<i>✓</i>:it.uses>0?<i>{it.uses}</i>:null}
      <span>{t.name}</span>
    </button>
  })
  const unavailable=targeted.includes(id)&&!selected || id===3&&!max&&!v.trail&&!v.onTrail.length || id===11&&!max ||
    id===11&&!n || id===35&&!nodes.length || id===41&&!v.onTrail.length
  return <>
    <div className="gear-bar">
      <button className={'gear-btn'+(a.notice?' marked':'')} onClick={()=>inspect(0)} aria-label="藏品行囊">
        <Backpack size={19}/><span>行囊</span><b>{a.held.length}</b>
      </button>
      {gear.length>0?<GearStrip>{icons}</GearStrip>:
        <small>远征结束后可购买藏品</small>}
    </div>
    {(!!q||open)&&<Modal title={q?(q==='rewind'?'时间沙漏':'藏品决策'):h?item(id).name:'藏品行囊'}
      onClose={()=>{if(q)void respond('skip');setOpen(false)}}>
      <div className="gear">
        <p className="gear-status">{q?a.notice:h?.info||a.notice||'提交行动前可使用道具，被动效果自动触发。'}</p>
        {q?<div className="gear-ops">
          {q==='goat'&&selectTarget}
          {(q==='revise'||q==='escape')&&<button disabled={pending} onClick={()=>respond('explore')}>继续探索</button>}
          <button disabled={pending} onClick={()=>respond('camp')}>{q==='rewind'?'使用时间沙漏':q==='goat'?'指定目标':q==='ticket'?'使用船票':'返回营地'}</button>
          <button disabled={pending} onClick={()=>respond('skip')}>{q==='revise'?'维持原选择':'放弃使用'}</button>
        </div>:!h?<>{!!mine.length&&<p>我的陷阱　{mine.map(t=>item(t.id).name+' · 第 '+t.node+' 张').join('、')}</p>}
          {!gear.length?<p>行囊为空，本轮结束后可以在商店购买藏品。</p>:<div className="gear-grid">{icons}</div>}
        </>:<>
          <div className="gear-detail" data-inactive={!!h.inactive}>
            <img src={art(id)} alt=""/>
            <div><strong>{h.inactive||item(id).kind} {h.uses>0?' · 剩余 '+h.uses+' 次':''} {h.protection?.map(k=>CARDS[k].label).join('、')}</strong>
              <p>{item(id).effect}</p>{item(id).note&&<p className="gear-note">{item(id).note}</p>}</div>
          </div>
          {usableNow&&<div className="gear-ops">{targeted.includes(id)&&selectTarget}
            {(id===11||id===75)&&<><input aria-label="钻石数量" type="range" min="0" max={max} value={n} onChange={e=>setN(+e.target.value)}/>{n} 钻</>}
            {id===35&&<select aria-label="宝藏节点" value={n} onChange={e=>setN(+e.target.value)}>{nodes.map(x=><option key={x.i} value={x.i}>节点 {x.i+1} · {x.amount} 钻</option>)}</select>}
            {id===41&&<select aria-label="献祭神器" value={n} onChange={e=>setN(+e.target.value)}>{v.onTrail.map((k,i)=><option key={k} value={i}>{CARDS[k].name}</option>)}</select>}
            <button disabled={pending||unavailable} onClick={async()=>{
              if(await act(v,send,{op:'use',id,target:selected?.id,amount:n}))setOpen(false)
            }}><Check size={16}/>{id===75?'设置撤退存入':'使用藏品'}</button>
          </div>}
          <button className="gear-back" onClick={()=>setOpen(false)}>返回探索 <ChevronRight size={16}/></button>
        </>}
      </div>
    </Modal>}
  </>
}
