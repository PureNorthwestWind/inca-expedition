import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Backpack, BookOpen, Check, Lock, RefreshCw, Snowflake, Store, X, ChevronRight } from 'lucide-react'
import { CARDS, HAZARDS, type Trade, type View, type HazardId } from '../shared/game'
import { items, type Kind } from '../shared/items'
import { capacity, count, item, oncePerStage, sale, targeted, usable } from '../shared/shop'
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
    title="每次远征结束后，用营地钻石购买藏品" onClick={()=>change?.(!on)}>
    <Store size={16}/>商店 DLC · {on?'开':'关'}</button>
}
function Time({deadline}:{deadline:number}){
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    if(!deadline)return
    const timer=setInterval(()=>setNow(Date.now()),500)
    return ()=>clearInterval(timer)
  },[deadline])
  return deadline?<span className="dlc-time">{Math.max(0,Math.ceil((deadline-now)/1000))} 秒</span>:null
}
function Cost({n}:{n:number}){return <span className="cost"><img alt="钻石" src="/art/gem.svg"/>{n}</span>}
function Sheet({title,close,children,large=false}:{title:string;close:()=>void;children:ReactNode;large?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{ref.current?.showModal()},[])
  return <dialog id={large?'library':'detail'} ref={ref} onCancel={close} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div><div className="detailsHead">{title}<button aria-label="关闭" onClick={close}><X/></button></div>{children}</div>
  </dialog>
}
export function MarketScreen({view:v,send,pending,recap}:Props & {recap:()=>void}){
  const [root,setRoot]=useState<HTMLElement|null>(null)
  const [mode,setMode]=useState<'shop'|'pack'|'atlas'>('shop')
  const [filter,setFilter]=useState<Kind|'全部'>('全部')
  const [id,select]=useState(0)
  const [hazard,setHazard]=useState<HazardId>('spider')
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
    if(await act(v,send,r)){close();if(r.op!=='drop'&&r.op!=='sell')setMode('shop')}
  }
  const list=mode==='pack'?bag.map(h=>item(h.id)):items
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
        aria-label={(s?.frozen?'解冻':'冻结')+it.name} onClick={()=>trade({op:'freeze',id:n})}><Snowflake/></button>:<span className="num">{number(n)}</span>}
    </div>
  }
  return <>
    <iframe className="shop-frame" title="秘境行商" src="/shop/counter.html" onLoad={e=>setRoot(e.currentTarget.contentDocument?.getElementById('market-root')??null)}/>
    {root&&createPortal(<>
      <header><div className="brand"><div className="crest"/><div><h1>秘境行商</h1><div className="sub">印 加 秘 境　 /　远 征 补 给</div></div></div>
        <div className="stage"><span>第 {number(v.stage)} / {number(v.totalRounds)} 回合</span><Time deadline={v.deadline}/></div>
        <button id="atlas" onClick={()=>open('atlas')}><BookOpen className="ico"/>藏品图鉴</button>
        <div className="wallet"><img src="/art/gem.svg" alt="可用钻石"/>{a.balance}</div>
      </header>
      <section id="market"><div className="row"><h2>本轮货架</h2><span id="slots">{number(stock.filter(s=>!s.sold).length)} / {number(stock.length)}</span>
        <div className="line"/><button id="refresh" disabled={locked||a.refreshes>=3||a.balance<a.fee} onClick={()=>trade({op:'refresh'})}>
          <RefreshCw className="ico"/>刷新 <small>{3-a.refreshes}/3</small>{a.refreshes===3?'已用尽':<Cost n={a.fee}/>}</button></div>
        <div id="shelf">{stock.map(s=>card(s.id))}{Array.from({length:Math.max(0,8-stock.length)},(_,i)=>
          <div className="tile empty" key={'empty'+i}><Lock className="ico"/>第 {v.stage+i+1} 回合解锁</div>)}</div>
      </section>
      <footer><button id="reset" onClick={recap}>本轮结算</button><button id="pack" onClick={()=>open('pack')}><Backpack className="ico"/>行囊 · {bag.length}
        {kinds.map(k=><span className="stock" key={k}>{k}<strong>{count(bag,k)}{isFinite(capacity[k])?'/'+capacity[k]:''}</strong></span>)}</button>
        <div className="line"/><button className="gold" id="next" disabled={locked} onClick={()=>trade({op:'ready'})}>
          {a.ready?'已就绪':last?'结束购物':'准备出发'}{!v.solo&&' '+a.readyCount+'/'+a.waiting}</button></footer>
      {mode!=='shop'&&<Sheet title={mode==='pack'?'我的行囊':'藏品图鉴 · 75'} large close={()=>open('shop')}>
        <div className="tools">{mode==='atlas'?(['全部',...kinds] as const).map(k=><button key={k} className={filter===k?'on':''} onClick={()=>setFilter(k)}>{k}</button>):
        <span>可用 {a.balance} 钻　存入 {a.deposit} 钻　待还 {a.debt} 钻</span>}</div>
        <div className="listing">{list.length?list.filter(it=>filter==='全部'||it.kind===filter).map(it=>card(it.id)):<p className="blank">还没有藏品，点击货架查看详情。</p>}</div>
      </Sheet>}
      {t&&<Sheet title={mode==='shop'?'购买藏品':'藏品详情'} close={close}>
        <div className="detailBody" data-kind={t.kind}><div className="hero"><img src={art(id)} alt=""/></div>
          <div className="copy"><span className="tag">◇ {t.kind}　{held?.hazard&&CARDS[held.hazard].name}</span>
            <h3>{t.name}</h3><p>{t.effect}</p>{t.note&&<p className="note">{t.note}</p>}
            {mode==='shop'&&id===17&&<select aria-label="指定灾难" value={hazard} onChange={e=>setHazard(e.target.value as HazardId)}>
              {HAZARDS.map(k=><option key={k} value={k}>{CARDS[k].name}</option>)}</select>}
          </div></div>
        <div className="actions">
          {mode==='shop'?<><span>持有 <Cost n={a.balance}/></span>
            {!offer?.sold&&<button disabled={locked} onClick={()=>trade({op:'freeze',id})}><Snowflake className="ico"/>{offer?.frozen?'解冻':'冻结'}</button>}
            <button className="gold" disabled={locked||!!issue} onClick={()=>trade({op:'buy',id,hazard})}>{issue||'确认购买'} <Cost n={price}/></button></>:
            mode==='pack'&&held&&!a.ready?<>{id===75&&<button disabled={!a.deposit||pending} onClick={()=>trade({op:'withdraw'})}>取回 {a.deposit} 钻</button>}
            {id===74&&!last&&chosen&&<><select value={chosen.id} onChange={e=>setTarget(e.target.value)}>
              {candidates.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <button disabled={pending} onClick={()=>trade({op:'bind',target:chosen.id})}>秘密绑定</button></>}
            {t.kind!=='诅咒'&&id!==59&&bag.some(h=>h.id===59)&&<button disabled={pending} onClick={()=>trade({op:'sell',id})}>典当 +{sale(held)} 钻</button>}
            {t.kind==='永久'&&<button disabled={pending} onClick={()=>confirm?trade({op:'drop',id}):setConfirm(true)}>{confirm?'确定丢弃？':'丢弃（不返还）'}</button>}
            <button onClick={close}>返回</button></>:<><span>原价 <Cost n={t.price}/></span><button onClick={close}>返回</button></>}
        </div></Sheet>}
    </>,root)}
  </>
}

export function Gear({view:v,send,pending}:Props){
  const [open,setOpen]=useState(false),[id,setId]=useState(0),[n,setN]=useState(0),[target,choose]=useState('')
  const a=v.market!,p=me(v),h=a.held.find(it=>it.id===id),q=a.prompt
  const candidates=others(v).filter(it=>it.state==='active')
  const selected=candidates.find(it=>it.id===target)??candidates[0]
  const max=id===11?Math.min(10,p.bag):p.bag
  const usableNow=h&&usable.includes(id)&&p.state==='active'&&!a.locked&&!p.picked
  const shown=!!q||open
  const chooseTarget=<select aria-label="选择目标" value={selected?.id||''} onChange={e=>choose(e.target.value)}>
    {!selected&&<option>暂无可选目标</option>}{candidates.map(it=><option value={it.id} key={it.id}>{it.name}</option>)}</select>
  const nodes=v.trailByCard.map((amount,i)=>({amount,i})).filter(x=>x.amount)
  const respond=(answer:Trade['answer'])=>act(v,send,{op:'respond',answer,target:selected?.id})
  return <>
    <button className={'nav gear-btn'+(a.notice?' marked':'')} onClick={()=>setOpen(true)} aria-label="藏品行囊"><Backpack/><span>行囊 {a.held.length}</span></button>
    {shown&&<Modal title={q?'藏品决策':'藏品行囊'} onClose={()=>{if(q)void respond('skip');setOpen(false)}}>
      <div className="gear"><p className="gear-status"><Time deadline={v.deadline}/> {a.notice||'在提交选择前使用藏品。被动效果会自动触发。'}</p>
      {q?<div className="gear-ops">{q==='goat'&&chooseTarget}
        {q!=='goat'&&q!=='ticket'&&<button disabled={pending} onClick={()=>respond('explore')}>继续探索</button>}
        <button disabled={pending} onClick={()=>respond('camp')}>{q==='goat'?'指定目标':q==='ticket'?'使用船票':'返回营地'}</button>
        <button disabled={pending} onClick={()=>respond('skip')}>{q==='revise'?'维持原选择':'放弃使用'}</button></div>:<>
        {!!a.traps.length&&<p>本轮陷阱节点　{a.traps.join('、')}</p>}
        {!a.held.length&&<p>行囊为空，本轮结束后可以在商店购买藏品。</p>}
        <div className="gear-grid">{a.held.map(it=><button key={it.id} className={it.id===id?'active':''}
          onClick={()=>{setId(it.id);setN(it.id===11?Math.min(10,p.bag):it.id===35?nodes[0]?.i??0:0)}}>
            <img src={art(it.id)} alt=""/>{item(it.id).name}<small>{it.uses?'剩余 '+it.uses+' 次':item(it.id).kind}</small></button>)}</div>
        {h&&<><h3>{item(id).name} {h.hazard&&CARDS[h.hazard].label}</h3><p>{item(id).effect}</p><p>{item(id).note}</p>
          {usableNow&&<div className="gear-ops">{targeted.includes(id)&&chooseTarget}
            {(id===11||id===75)&&<><input aria-label="钻石数量" type="range" min="0" max={max} value={n} onChange={e=>setN(+e.target.value)}/>{n} 钻</>}
            {id===35&&<select value={n} onChange={e=>setN(+e.target.value)}>{nodes.map(x=><option key={x.i} value={x.i}>节点 {x.i+1} · {x.amount} 钻</option>)}</select>}
            {id===41&&<select value={n} onChange={e=>setN(+e.target.value)}>{v.onTrail.map((k,i)=><option key={k} value={i}>{CARDS[k].name}</option>)}</select>}
            <button disabled={pending||oncePerStage.includes(id)&&h.used===v.stage} onClick={async()=>{
              if(await act(v,send,{op:'use',id,target:selected?.id,amount:n}))setId(0)
            }}><Check size={16}/>{oncePerStage.includes(id)&&h.used===v.stage?'本轮已使用':id===75?'设置撤退存入':'使用藏品'}</button>
          </div>}</>}
        <button className="gear-back" onClick={()=>setOpen(false)}>返回探索 <ChevronRight size={16}/></button>
      </>}</div>
    </Modal>}
  </>
}
