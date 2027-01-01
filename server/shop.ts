import { randomInt } from 'node:crypto'
import { CARDS, HAZARDS, isHazard, isRelic, type Held, type Offer, type Market, type Trade, type Player, type Prompt, type Choice, type RelicId, type HazardId } from '../shared/game.ts'
import { items } from '../shared/items.ts'
import {
  BASE_SLOTS, CABINET_SLOTS, EARLY_SLOTS, FULL_SHOP_STAGE, SHOP_SECONDS,
  capacity, charges, count, item, oncePerGame, oncePerStage, sale, targeted, usable,
} from '../shared/shop.ts'
import type { Game } from './engine.ts'

type Account = {
  held: Held[]; stock: Offer[]; refreshes: number; ready: boolean; points: number
  deposits: { amount: number; stage: number }[]; loanRounds: number; startBalance: number; notice: string; target?: string; bounty?: string; heir?: string
  bonus: boolean; nextBag: number; streak: number; record?: number; depositRequest: number
  beetles: number; prophecy: number; scavenged: number
  blood: boolean; sent: boolean; firstGroup: boolean; decision?: Choice; prompt?: Prompt
  retired: Held[]; freeRefresh: boolean; maps: RelicId[]; intel: Map<number,string>
  plans: Map<number, string>; traps: { id: number; node: number }[]
}
export type Expansion = { accounts: Map<string,Account>; step?: Prompt; pending?: HazardId; unclaimed: RelicId[]; guaranteed: RelicId[]; rewindBy?: string }
const pick = <T>(a: T[]) => a[randomInt(a.length)]
const check: (ok: unknown, reason?: string) => asserts ok = (ok, reason = '当前无法执行此操作') => {
  if (!ok) throw new Error(reason)
}
const people = (g: Game) => g.players.filter(p => !p.left)
const active = (g: Game) => people(g).filter(p => p.state === 'active')
const acc = (g: Game, p: Player) => g.dlc!.accounts.get(p.id)!
const get = (a: Account, id: number) => a.held.find(h => h.id === id)
const wallet = (g: Game,p: Player) => Math.max(0, p.score - acc(g,p).points)
const log = (g: Game,p: Player,id: number,text: string) => g.board.history.push(p.name+' · '+item(id).name+' '+text)
const notice = (a: Account,s: string) => { a.notice = s }
const top = (ps: Player[]) => ps.toSorted((x,y)=>y.score-x.score)[0]?.id
const pay = (g: Game,p: Player,n: number) => { p.score += n; p.gain += n; return g }
const hazards = (g: Game) => new Set(g.board.path.filter(isHazard)).size
const ready = (a: Account,id: number,stage: number) => {
  const h = get(a,id)
  return h && (!oncePerStage.includes(id) || h.used !== stage)
}
function retire(a: Account,h: Held,reason: string) {
  a.held.splice(a.held.indexOf(h),1)
  a.retired.push({...h, inactive:reason})
}
function spend(a: Account,id: number,stage: number) {
  const h = get(a,id)!
  h.used = stage
  if (h.uses && !--h.uses) retire(a,h,'已用尽')
}
const totalDeposit=(a: Account)=>a.deposits.reduce((sum,d)=>sum+d.amount,0)
function eligible(g: Game,a: Account,id: number) {
  if(id===57 && g.board.totalRounds-g.board.stage<2)return false
  if(id===56 && (g.board.stage<FULL_SHOP_STAGE || a.bonus))return false
  return !oncePerGame.includes(id) || !a.retired.some(h=>h.id===id)
}
// Only base prices determine shelf placement. Discounts apply after the draw.
function drawStock(g: Game, a: Account, reason: 'enter' | 'refresh' | 'expand') {
  const early = g.board.stage < FULL_SHOP_STAGE
  const size = early ? EARLY_SLOTS : BASE_SLOTS + (a.bonus ? CABINET_SLOTS : 0)
  const slots = Array<Offer | undefined>(size).fill(undefined)
  const fitsSlot = (i: number, price: number) => early ? price < 25 :
    i < 3 ? price < 20 : i < 6 ? price === 20 || price === 25 : price > 25

  // Keep the existing page intact on expansion. At the stage-4 boundary,
  // move frozen offers to the right band before allocating any new offers.
  const overflow: Offer[] = []
  a.stock.forEach((old, i) => {
    if (reason === 'expand') {
      slots[i] = old
      return
    }
    if (!old.frozen || old.sold || !eligible(g,a,old.id) || get(a,old.id)) return
    const price = item(old.id).price
    if (!slots[i] && fitsSlot(i,price)) slots[i] = old
    else overflow.push(old)
  })
  for (const old of overflow) {
    const index = slots.findIndex((s,i) => !s && fitsSlot(i,item(old.id).price))
    // More than three frozen items can share a band on transition. Honor
    // the freeze and use another free slot rather than deleting a purchase plan.
    slots[index < 0 ? slots.indexOf(undefined) : index] = old
  }

  const previous = new Set(a.stock.map(s => s.id))
  const reserved = new Set(slots.map(s => s?.id))
  const pool = items.filter(t => (!early || t.price < 25) && eligible(g,a,t.id) &&
    !get(a,t.id) && !reserved.has(t.id))
  function fill(i: number, fallback: boolean) {
    const candidates = pool.filter(t => fallback || fitsSlot(i,t.price))
    if (!candidates.length) return
    const fresh = candidates.filter(t => !previous.has(t.id))
    const chosen = pick(fresh.length ? fresh : candidates)
    slots[i] = {id:chosen.id, price:chosen.price}
    pool.splice(pool.indexOf(chosen),1)
  }
  // Reserve all possible matches first. Random backfills must not starve a later band.
  for (let i=0; i<size; i++) if (!slots[i]) fill(i,false)
  for (let i=0; i<size; i++) if (!slots[i]) fill(i,true)
  a.stock = slots.filter((s): s is Offer => !!s)
  if (reason === 'enter' && get(a,54)) {
    const available=a.stock.filter(s=>!s.frozen)
    if (available.length) pick(available).half=true
  }
}
function price(a: Account,s: Offer) {
  const base=item(s.id).price
  return Math.ceil(Math.max(0,base-(s.reduction||0))*(s.half?1:2)*(get(a,52)?85:100)/200)
}
const fee=(a: Account)=>a.freeRefresh && get(a,53) ? 0 : [5,10,15,0][a.refreshes]
const fits=(a: Account,id: number)=>!get(a,id) && count(a.held,item(id).kind)<capacity[item(id).kind]
function buy(g: Game,p: Player,s: Offer,protection?: Held['protection']) {
  const a=acc(g,p), cost=price(a,s)
  check(wallet(g,p)>=cost,'营地钻石不足')
  let id=s.id
  check(eligible(g,a,id) && (g.board.stage>=FULL_SHOP_STAGE || item(id).price<25),'该商品本局已失效')
  if(id===55){
    const candidates=items.filter(t=>t.id!==55 && fits(a,t.id) && eligible(g,a,t.id))
    check(candidates.length,'行囊已满')
    id=pick(candidates).id
  }
  if(id===17 && (s.id===55 || p.bot)){
    const first=pick(HAZARDS)
    protection=[first,pick(HAZARDS.filter(k=>k!==first))]
  }
  check(fits(a,id),'该类别已满或已持有此藏品')
  if(id===17) check(Array.isArray(protection) && protection.length===2 &&
    protection.every(k=>HAZARDS.includes(k)) && protection[0]!==protection[1],'请选择两种不同的灾难')
  p.score-=cost
  s.sold=true
  s.frozen=false
  a.retired=a.retired.filter(h=>h.id!==id)
  a.held.push({id,paid:cost,uses:charges(id),since:g.board.stage,protection:id===17?protection:undefined})
  if(id===56){a.bonus=true;drawStock(g,a,'expand')}
  if(id===57){p.score+=40;a.loanRounds=2}
  notice(a,'获得「'+item(id).name+'」'+(id===17?' · '+protection!.map(k=>CARDS[k].label).join('、'):''))
}
function displayGear(g: Game,a: Account,h: Held): Held {
  const stage=g.board.stage,id=h.id
  let inactive: string|undefined
  if(oncePerStage.includes(id)&&h.used===stage || id===10&&a.sent || id===46&&a.firstGroup)inactive='本轮已使用'
  if(a.plans.has(id))inactive='已指定'
  if(id===12&&!a.blood)inactive='本轮未生效'
  if(id===74&&!a.target)inactive='未绑定'
  if(a.traps.some(t=>t.id===id&&t.node===g.board.path.length))inactive='本节点已放置'
  if(id===1 && a.decision==='camp')inactive='已失效'
  if(id===22&&a.intel.has(id))inactive='已查阅'
  if(id===23&&a.intel.has(id)&&!a.beetles || id===28&&a.intel.has(id)&&!a.prophecy)inactive='本轮无加成'
  if(id===29&&a.scavenged>=10)inactive='本轮已达上限'
  if(id===24||id===28){
    const drawn=treasureCount(g)
    if(drawn>=(id===24?5:10))inactive='本轮已结束'
  }
  return {...h, inactive, info:a.intel.get(id)}
}
export function marketView(g: Game,p: Player): Market|undefined {
  if (!g.dlc || !g.board.shop) return
  const a=acc(g,p), humans=people(g).filter(t=>!t.bot)
  return {stock:a.stock.map(s=>({...s,price:price(a,s)})),held:a.held.map(h=>displayGear(g,a,h)),retired:a.retired,
    maps:a.maps.filter(id=>!g.dlc!.guaranteed.includes(id)),refreshes:a.refreshes,fee:fee(a),
    ready:a.ready,balance:wallet(g,p),deposit:totalDeposit(a),loanRounds:a.loanRounds,notice:a.notice,
    readyCount:humans.filter(t=>acc(g,t).ready).length,waiting:humans.length,target:a.target,
    bounty:a.bounty,prompt:a.prompt,locked:!!g.dlc.step,
    traps:people(g).flatMap(owner=>acc(g,owner).traps.map(({node,id})=>({owner:owner.id,node,id})))}
}
export function startShop(g: Game,solo: boolean) {
  const b=g.board
  b.phase='roundEnd'
  b.deadline=solo?0:Date.now()+SHOP_SECONDS*1000
  const d=g.dlc!
  d.guaranteed=[]
  d.unclaimed.push(...b.onTrail)
  for(const p of people(g)){
    const a=acc(g,p)
    const heart=get(a,1)
    if(heart && heart.since<b.stage)retire(a,heart,'已失效')
    if(a.loanRounds){
      const income=Math.max(0,wallet(g,p)-a.startBalance)
      const deduction=Math.ceil(income*4/10)
      pay(g,p,-deduction)
      log(g,p,57,'本轮钻石收益扣除 '+deduction+' 钻')
      if(!--a.loanRounds)retire(a,get(a,57)!,'已结清')
    }
    for(const d of a.deposits)if(b.stage>d.stage && b.stage<=d.stage+2)d.amount=Math.floor(d.amount*12/10)
    a.maps=get(a,42)&&b.stage<b.totalRounds?[...d.unclaimed]:[]
    a.freeRefresh=!!get(a,53)
    a.target=undefined
    a.refreshes=0
    a.ready=p.bot
    a.notice='本轮获得 '+p.gain+' 分 · 冻结商品可保留至下一轮'
    for(const s of a.stock){
      s.half=false
      if(get(a,60)&&s.frozen)s.reduction=(s.reduction||0)+10
    }
    drawStock(g,a,'enter')
    if(p.bot)chooseMap(g,p)
    if(p.bot && b.stage<b.totalRounds){
      const choices=a.stock.filter(s=>item(s.id).kind==='永久' && fits(a,s.id) && price(a,s)<=wallet(g,p)*0.65)
      if(choices.length)buy(g,p,pick(choices))
    }
  }
}
function chooseMap(g:Game,p:Player,selected?:RelicId) {
  const a=acc(g,p),d=g.dlc!
  const available=a.maps.filter(id=>d.unclaimed.includes(id))
  const id=selected??available.toSorted((x,y)=>CARDS[y].value-CARDS[x].value)[0]
  if(!id)return
  check(available.includes(id),'该神器已被选择')
  d.guaranteed.push(id)
  d.unclaimed.splice(d.unclaimed.indexOf(id),1)
  a.maps=[]
  notice(a,CARDS[id].name+' 将在下轮重复灾难前出现')
  log(g,p,42,a.notice)
}
export function prepareMaps(g:Game){
  if(!g.dlc)return
  for(const p of people(g))chooseMap(g,p)
  g.board.discovered=g.board.discovered.filter(id=>!g.dlc!.guaranteed.includes(id))
}
// A map still protects its relic if a player moves the top card.
export function protectRelics(g: Game) {
  const ids=g.dlc?.guaranteed
  if(!ids?.length)return
  const seen=new Set(g.board.path.filter(isHazard))
  const at=g.deck.findIndex(k=>{
    if(!isHazard(k))return false
    if(seen.has(k))return true
    seen.add(k)
    return false
  })
  for(const id of ids){
    const index=g.deck.indexOf(id)
    if(at>=0&&index>=at){
      g.deck.splice(index,1)
      g.deck.splice(randomInt(at+1),0,id)
    }
  }
}
export function shopDone(g:Game){
  return people(g).every(p=>acc(g,p).ready) || !!g.board.deadline && Date.now()>=g.board.deadline
}
export function finalAccounts(g:Game){
  for(const p of people(g)){
    const a=acc(g,p)
    const bonus=get(a,40)?new Set(p.relics).size*15:0
    if(bonus) log(g,p,40,'+'+bonus+' 分')
    const deposit=totalDeposit(a)
    if(deposit)log(g,p,75,'取回 '+deposit+' 钻')
    p.score+=bonus+deposit
    a.points+=bonus
    a.deposits=[]
  }
  g.board.deadline=0
  g.board.phase='finished'
}
export function stageItems(g:Game){
  g.dlc??={accounts:new Map(),unclaimed:[],guaranteed:[]}
  const all=people(g)
  for(const p of all){
    const a:Account=g.dlc.accounts.get(p.id)??{held:[],stock:[],refreshes:0,ready:false,points:0,deposits:[],loanRounds:0,startBalance:0,
      retired:[],maps:[],freeRefresh:false,intel:new Map(),notice:'',beetles:0,prophecy:0,scavenged:0,
      bonus:false,nextBag:0,streak:0,depositRequest:0,blood:false,sent:false,firstGroup:false,plans:new Map(),traps:[]}
    g.dlc.accounts.set(p.id,a)
    a.intel.clear()
    a.scavenged=0
    a.plans.clear()
    a.ready=a.sent=a.firstGroup=false
    a.traps=[]
    a.record=a.decision=a.prompt=undefined
    a.depositRequest=0
    a.notice=''
    p.bag=a.nextBag
    a.nextBag=0
    if(!all.some(t=>t.id===a.target))a.target=undefined
    a.bounty=get(a,48)?top(all):undefined
    a.heir=get(a,73)?all.filter(t=>t!==p).sort((x,y)=>wallet(g,y)-wallet(g,x))[0]?.id:undefined
  }
  for(const p of all){
    const a=acc(g,p)
    a.blood=!!get(a,12)&&wallet(g,p)>=3
    if(get(a,58))p.bag+=Math.min(10,Math.floor(wallet(g,p)/10))
    if(a.blood)pay(g,p,-3)
    a.startBalance=wallet(g,p)
    const first=g.deck.slice(0,15)
    if(get(a,22))a.intel.set(22,'前15张有 '+first.filter(isHazard).length+' 张灾难')
    a.beetles=get(a,23)?first.filter(isRelic).length:0
    if(get(a,23))a.intel.set(23,'前15张'+(a.beetles?'有神器，本回合带回神器得分 +'+a.beetles*20+'%':'没有神器'))
    const kinds=[...new Set(first.filter(isHazard))].sort()
    a.prophecy=get(a,28)?2*kinds.length:0
    if(get(a,28))a.intel.set(28,'前15张灾难类别 · '+(kinds.map(id=>CARDS[id].label).join('、')||'无')+'，前10张宝藏每张 +'+a.prophecy+' 钻')
    a.notice=[...a.intel.values()].join(' · ')
    if(a.bounty)a.notice+=' 悬赏：'+all.find(t=>t.id===a.bounty)?.name
    checkBag(g,p)
  }
}
function removeTrail(g:Game,i:number,n:number){
  const taken=Math.min(n,g.board.trailByCard[i])
  g.board.trailByCard[i]-=taken
  g.board.trail-=taken
  return taken
}
function transfer(g:Game,p:Player,n:number){
  const amount=Math.min(n,p.bag)
  p.bag-=amount
  pay(g,p,amount)
  return amount
}
function use(g:Game,p:Player,t:Trade) {
  const b=g.board,a=acc(g,p),id=t.id!
  check(p.state==='active'&&!p.picked&&!g.dlc!.step,'请在行动前使用')
  check(usable.includes(id)&&ready(a,id,b.stage),'该藏品当前不可用')
  const target=active(g).find(v=>v!==p&&v.id===t.target)
  if(targeted.includes(id))check(target,'请选择仍在探索的队友')
  let text='已使用「'+item(id).name+'」'
  const n=t.amount??-1
  if(id===3){
    check(p.bag||b.trail||b.onTrail.length,'没有可带回的钻石或神器')
    const before=wallet(g,p), relicCount=b.onTrail.length
    const trail=b.trail
    b.trail=0
    b.trailByCard.fill(0)
    bankReturn(g,p,trail,true,true)
    relics(g,p,b.onTrail.splice(0))
    // Exclude just this payout from the loan. Later income still counts.
    const banked=wallet(g,p)-before
    if(a.loanRounds)a.startBalance+=banked
    text='已送回 '+banked+' 钻和 '+relicCount+' 件神器，可继续探索'
    log(g,p,id,text)
  }else if(id===11){
    check(Number.isInteger(n)&&n>0&&n<=p.bag&&n<=10,'请选择转移数量')
    text='已送回 '+transfer(g,p,n)+' 钻'
  }else if(id===4||id===43){
    check(!a.traps.some(v=>v.node===b.path.length&&v.id===id),'此处已有该陷阱')
    a.traps.push({node:b.path.length,id})
    text='已放置在节点 '+b.path.length
  }else if(id===21){check(g.deck.length);text='下一张 · '+CARDS[g.deck[0]].name}
  else if(id===27){check(g.deck.length>1);g.deck.push(g.deck.shift()!);protectRelics(g)}
  else if(id===35){
    check(Number.isInteger(n)&&b.trailByCard[n]>0,'请选择有余数的宝藏节点')
    p.bag+=removeTrail(g,n,Infinity)
  }else if(id===41){
    check(Number.isInteger(n)&&!!b.onTrail[n],'请选择沿途神器')
    const relic=b.onTrail.splice(n,1)[0]
    p.bag+=CARDS[relic].value*2
    log(g,p,id,'献祭了'+CARDS[relic].name)
  }else if(id===69){a.record=p.bag;text='已记录 '+p.bag+' 钻'}
  else if(id===75){
    check(Number.isInteger(n)&&n>=0&&n<=p.bag)
    a.depositRequest=n
    text='下次主动撤退存入 '+n+' 钻'
  }else{
    check(!a.plans.has(id),'本次行动已安排')
    a.plans.set(id,target?.id||p.id)
    text='已安排「'+item(id).name+'」，选择行动后生效'
  }
  if(![25,26,75].includes(id))spend(a,id,b.stage)
  checkBag(g,p)
  notice(a,text)
}
export function trade(g:Game,p:Player,t:Trade){
  const b=g.board
  check(b.shop && g.dlc && !p.left && b.stage===t.stage && b.turn===t.turn,'当前阶段已结束')
  check(!b.deadline||Date.now()<b.deadline,'时间已到')
  const a=acc(g,p)
  if(b.phase==='playing'){
    if(t.op==='respond')return respond(g,p,t)
    check(t.op==='use')
    return use(g,p,t)
  }
  check(b.phase==='roundEnd'&&!a.ready,'购物已结束')
  const id=t.id!,h=get(a,id)
  switch(t.op){
    case 'map':
      check(t.relic && a.maps.includes(t.relic))
      chooseMap(g,p,t.relic)
      return
    case 'ready':chooseMap(g,p);a.ready=true;return
    case 'refresh':{
      check(a.refreshes<3 && wallet(g,p)>=fee(a),'刷新次数或钻石不足')
      check(a.stock.some(s=>!s.frozen),'请先解冻一件商品')
      p.score-=fee(a)
      if(fee(a)===0)a.freeRefresh=false
      else a.refreshes++
      drawStock(g,a,'refresh')
      a.notice='货架已更新 · 剩余 '+(3-a.refreshes)+' 次刷新'
      return
    }
    case 'freeze':case 'buy':{
      const s=a.stock.find(v=>v.id===id&&!v.sold)
      check(s,'商品已下架')
      if(t.op==='buy')return buy(g,p,s,t.protection)
      s.frozen=!s.frozen
      notice(a,s.frozen?'已冻结「'+item(id).name+'」':'已解冻')
      return
    }
    case 'drop':case 'sell':{
      check(h && item(id).kind!=='诅咒')
      if(t.op==='sell'){
        check(get(a,59)&&id!==59)
        p.score+=sale(h)
      }else check(item(id).kind==='永久')
      if(id===69&&h.uses<charges(id))retire(a,h,'已移除')
      else a.held.splice(a.held.indexOf(h),1)
      if(id===42)chooseMap(g,p)
      if(id===19)a.streak=0
      if(id===74)a.target=undefined
      a.notice=t.op==='sell'?'典当获得 '+sale(h)+' 钻':'已丢弃，不返还钻石'
      return
    }
    case 'bind':
      check(get(a,74)&&(t.target===undefined||people(g).some(v=>v!==p&&v.id===t.target)))
      a.target=t.target
      notice(a,a.target?'已秘密绑定下一轮的同伴':'已取消绑定')
      return
    default:throw new Error('当前不可用')
  }
}

// Round effects are evaluated on the server. Only the owner receives scouting and choice information.
const treasureCount=(g:Game)=>g.board.path.filter(k=>CARDS[k].kind==='treasure').length
export function weightedShares(g:Game,ps:Player[],value:number){
  if(treasureCount(g)>5)return
  const weights=ps.map(p=>get(acc(g,p),24)?2:1)
  const total=weights.reduce<number>((n,w)=>n+w,0)
  if(total===ps.length)return
  return Object.fromEntries(ps.map((p,i)=>[p.id,Math.floor(value*weights[i]/total)]))
}
export function onDraw(g:Game,ps:Player[]){
  const b=g.board, index=b.path.length-1,card=CARDS[b.path[index]],n=hazards(g)
  const early=card.kind==='treasure'&&treasureCount(g)<=10
  let dropped=0
  for(const p of ps){
    const a=acc(g,p)
    if(card.kind==='treasure'){
      const share=b.weightedShares?.[p.id]??Math.floor(card.value/ps.length)
      const percent=100+(a.blood&&ps.length>1?50:0)+(get(a,61)?100:0)+(get(a,62)?20:0)+(get(a,67)&&ps.length>1?30:0)
      let received=Math.floor(share*percent/100)
      if(get(a,66))received*=randomInt(3)
      p.bag+=received-share
      if(early)p.bag+=a.prophecy
      // One base gem is dropped and immediately replaced. Only natural
      // remainders are available to gloves during this distribution.
      if(received&&get(a,30))dropped++
      if(share&&get(a,5))p.bag+=n
      if(get(a,6)&&ps.length===1)p.bag+=2
      if(get(a,8)&&index>=7)p.bag+=2
      if(get(a,29)&&a.scavenged<10&&b.trailByCard[index]){
        p.bag+=removeTrail(g,index,1)
        a.scavenged++
      }
      if(get(a,33)&&card.value<ps.length)p.bag+=ps.length
      if(get(a,72)){
        const prev=b.path.slice(0,-1).reverse().find(id=>CARDS[id].kind==='treasure')
        const prior=prev&&CARDS[prev]
        if(prior?.kind==='treasure'&&prior.value===card.value)p.bag+=card.value
      }
    }else if(card.kind==='hazard'){
      if(n===3&&get(a,13))p.bag+=10
      if(get(a,65))p.bag+=10
    }else{
      if(get(a,38))p.bag+=10
      if(get(a,65))p.bag=Math.max(0,p.bag-15)
    }
    if(get(a,63)&&index<20)p.bag++
  }
  b.trailByCard[index]+=dropped
  b.trail+=dropped
  for(const p of ps)checkBag(g,p)
}
function checkBag(g:Game,p:Player){
  const a=acc(g,p)
  if(get(a,10)&&!a.sent&&p.bag>=20){transfer(g,p,5);a.sent=true;log(g,p,10,'送回 5 钻')}
}
export function restriction(g:Game,p:Player){
  const a=acc(g,p)
  if(!g.deck.length)return ''
  if(get(a,62)&&p.bag<30)return '贪婪之冠 · 背包达到 30 钻才能撤退'
  return ''
}
function blocked(g:Game,owner:Player,victim:Player,id:number){
  const a=acc(g,victim)
  if(id!==45 && get(a,51)){
    spend(a,51,g.board.stage)
    log(g,victim,51,'绕过「'+item(id).name+'」')
    return true
  }
  if(get(a,50)){
    spend(a,50,g.board.stage)
    const n=Math.min(wallet(g,owner),5)
    pay(g,owner,-n);pay(g,victim,n)
    log(g,victim,50,'抵消「'+item(id).name+'」，反取 '+n+' 钻')
    return true
  }
  return false
}
function steal(g:Game,owner:Player,victim:Player,id:number,amount:number){
  if(blocked(g,owner,victim,id))return
  const n=Math.min(victim.bag,amount)
  victim.bag-=n
  if(id===45)owner.bag+=n
  else pay(g,owner,n)
  log(g,owner,id,'从'+victim.name+'收取 '+n+' 钻')
}
function relics(g:Game,p:Player,ids:RelicId[]){
  const a=acc(g,p)
  p.relics.push(...ids)
  const score=ids.reduce((n,id)=>n+Math.floor(CARDS[id].value*(5+a.beetles)/5),0)
  a.points+=score
  pay(g,p,score+(get(a,36)?20*ids.length:0))
  if(ids.length)g.board.history.push(p.name+' 带回 '+ids.map(id=>CARDS[id].name).join('、'))
}
function coinValue(a:Account,value:number,positiveOnly:boolean){
  if(!get(a,14))return value
  if(randomInt(2))return Math.floor(value*3/2)
  return positiveOnly?value:Math.floor(value/2)
}
function adjustedReturn(a:Account,stage:number,value:number,positiveOnly:boolean){
  const tree=get(a,2)
  if(tree)value=Math.floor(value*(100+15*Math.min(3,stage-tree.since))/100)
  if(!positiveOnly&&get(a,68))value=Math.floor(value*7/10)
  return value
}
// Emergency evacuation banks a solo return without changing the player's
// actual decision or triggering penalties for leaving the expedition.
function bankReturn(g:Game,p:Player,trail:number,alone:boolean,emergency=false){
  const a=acc(g,p),b=g.board
  if(!emergency&&get(a,63)&&b.path.length<=15)p.bag=0
  const put=get(a,75)?Math.min(p.bag,a.depositRequest):0
  if(put)a.deposits.push({amount:put,stage:b.stage})
  a.depositRequest=0
  let value=coinValue(a,p.bag-put,emergency)
  if(get(a,64))value=alone?value+10:Math.floor(value*.75)
  value+=trail*(alone&&get(a,32)?2:1)
  if(get(a,9)&&hazards(g)>=3){value+=30;spend(a,9,b.stage)}
  if(get(a,19))value+=a.streak*25
  pay(g,p,adjustedReturn(a,b.stage,value,emergency))
  p.bag=0
  a.streak=0
  a.record=undefined
}
function returnParty(g:Game,team:Player[],leavers:Player[]){
  const b=g.board,all=people(g),alone=leavers.length===1
  const left=(p:Player)=>leavers.includes(p)
  for(const p of team){
    const a=acc(g,p)
    a.decision=left(p)?'camp':'explore'
    if(leavers.length&&!left(p)){
      if(get(a,7))p.bag+=2*leavers.length
      if(!a.firstGroup&&get(a,46))p.bag+=10*leavers.length
    }
    if(leavers.length)a.firstGroup=true
    for(const [id,target] of a.plans){
      const other=team.find(t=>t.id===target)
      if(!other)continue
      if(id===44&&left(p)&&left(other)){pay(g,p,15);pay(g,other,15)}
      if(id===45&&!left(p)&&left(other))steal(g,p,other,id,8)
      if(id===49&&left(p)!==left(other)){
        if(left(p))pay(g,p,8)
        else p.bag+=8
      }
    }
    const partner=team.find(t=>t.id===a.target)
    if(partner){
      if(left(p)&&left(partner)){pay(g,p,25);pay(g,partner,25)}
    }
    checkBag(g,p)
  }
  for(const p of leavers){
    const traps=all.filter(o=>o!==p).flatMap(owner=>acc(g,owner).traps.map(trap=>({owner,...trap})))
    for(const {owner,id,node} of traps.sort((x,y)=>y.node-x.node)){
      if(id===4){
        const half=Math.floor(b.trailByCard[node-1]/2)
        if(!blocked(g,owner,p,id)&&half)pay(g,owner,removeTrail(g,node-1,half))
      }else steal(g,owner,p,id,2)
    }
  }
  for(const p of team){
    const plans=acc(g,p).plans
    for(const id of plans.keys())if(id!==44&&id!==45)plans.delete(id)
  }
  const collectors=leavers.filter(p=>!get(acc(g,p),67))
  const take=(n:number)=>{
    let amount=0
    for(let i=b.trailByCard.length-1;i>=0&&amount<n;i--)amount+=removeTrail(g,i,n-amount)
    return amount
  }
  for(const p of collectors)if(get(acc(g,p),31))pay(g,p,take(5)*(alone&&get(acc(g,p),32)?2:1))
  const extra=collectors.length?Math.floor(b.trail/collectors.length):0
  take(extra*collectors.length)
  if(!alone && b.onTrail.length){
    b.onTrail.sort((x,y)=>CARDS[x].value-CARDS[y].value)
    for(const p of leavers)if(get(acc(g,p),37)){
      const value=CARDS[b.onTrail[0]].value
      pay(g,p,value);acc(g,p).points+=value;spend(acc(g,p),37,b.stage)
    }
  }
  for(const p of leavers){
    const a=acc(g,p)
    bankReturn(g,p,collectors.includes(p)?extra:0,alone)
    if(alone)relics(g,p,b.onTrail.splice(0))
    else if(b.onTrail.length && get(a,39)){
      relics(g,p,b.onTrail.splice(0,1));spend(a,39,b.stage)
    }
    p.state='safe'
    b.history.push(p.name+' 回营 · 本轮净收益 '+p.gain+' 分')
  }
  if(leavers.length)for(const p of team.filter(t=>!left(t))){
    const a=acc(g,p)
    if(get(a,34))p.bag+=Math.min(5,b.trail)
    checkBag(g,p)
  }
  return extra
}
function prompt(g:Game,p:Player,step:Prompt,text:string){
  g.dlc!.step=step
  const a=acc(g,p)
  a.prompt=step;a.notice=text
}
function respond(g:Game,p:Player,t:Trade){
  const a=acc(g,p),step=a.prompt
  check(step && p.state==='active' && (t.answer==='explore'||t.answer==='camp'||t.answer==='skip'))
  if(step==='rewind'&&t.answer!=='skip'){
    check(get(a,70)&&!g.dlc!.rewindBy)
    g.dlc!.rewindBy=p.id
    expire(g)
  }else if(step==='revise' && t.answer!=='skip'){
    if(t.answer==='camp')check(!restriction(g,p),restriction(g,p))
    g.decisions.set(p.id,t.answer)
  }else if(step==='ticket'&&t.answer==='camp'){
    check(!restriction(g,p),restriction(g,p))
    g.decisions.set(p.id,'camp')
  }else if(step==='escape'){
    a.decision=t.answer==='skip'?undefined:t.answer
  }else if(step==='goat'&&t.answer!=='skip'){
    check(active(g).some(v=>v!==p&&v.id===t.target&&!get(acc(g,v),1)),'请选择同时失败的队友')
    a.plans.set(47,t.target!)
  }
  a.prompt=undefined
  a.notice='已确认'
}
function waiting(g:Game) {
  return active(g).some(p=>acc(g,p).prompt)
}
export function expire(g:Game){
  for(const p of active(g))acc(g,p).prompt=undefined
}
export function resolveTurn(g:Game){
  const d=g.dlc!,team=active(g),b=g.board
  if(waiting(g))return
  const camping=()=>team.filter(p=>g.decisions.get(p.id)==='camp')
  if(!d.step){
    for(const p of team){
      const a=acc(g,p)
      const info:string[]=[]
      const other=team.find(v=>v.id===a.plans.get(25))
      if(other){
        info.push(other.name+' 选择'+(camping().includes(other)?'撤退':'探索'))
        spend(a,25,b.stage)
      }
      if(a.plans.has(26)){
        info.push('其他人中有 '+camping().filter(t=>t!==p).length+' 人撤退')
        spend(a,26,b.stage)
      }
      if(info.length)prompt(g,p,'revise',info.join(' · '))
    }
    if(waiting(g))return
  }
  if(d.step!=='ticket'){
    const leavers=camping()
    const pickup=returnParty(g,team,leavers)
    if(leavers.length)for(const p of active(g)){
      if(get(acc(g,p),71)&&!p.bot&&!restriction(g,p))prompt(g,p,'ticket','队友已回营，现在可以使用船票撤退')
    }
    if(waiting(g))return
    d.step=undefined
    return {leavers,pickup}
  }
  const tickets=camping()
  for(const p of tickets){
    const a=acc(g,p)
    spend(a,71,b.stage)
    if(get(a,63)&&b.path.length<=15)p.bag=0
    transfer(g,p,p.bag);p.state='safe';a.decision='camp';a.streak=0
    if(b.onTrail.length)relics(g,p,b.onTrail.splice(0))
    log(g,p,71,'在翻牌前撤退')
  }
  d.step=undefined
  return {leavers:tickets,pickup:0}
}
export function danger(g:Game,id:HazardId){
  const d=g.dlc!,team=active(g),b=g.board
  if(!d.pending){
    d.pending=id
    for(const p of team){
      p.picked=true
      if(!p.bot&&get(acc(g,p),70)){
        prompt(g,p,'rewind','重复灾难 · '+CARDS[id].name+'。使用时间沙漏可使全队免灾，并让你的背包增加 15 钻。')
      }
    }
    if(d.step==='rewind')return 'wait'
  }
  if(waiting(g))return 'wait'
  if(d.step==='rewind'){
    const owner=team.find(p=>p.id===d.rewindBy)
    d.step=undefined
    d.rewindBy=undefined
    if(owner){
      d.pending=undefined
      spend(acc(g,owner),70,b.stage)
      owner.bag+=15
      checkBag(g,owner)
      g.deck.push(id)
      b.path.pop()
      b.trailByCard.pop()
      log(g,owner,70,'将重复灾难放到牌堆底，背包 +15')
      return 'rewound'
    }
  }
  if(!d.step){
    for(const p of team){
      const a=acc(g,p)
      a.decision=undefined
      p.picked=true
      if(get(a,1)){
        if(p.bot)a.decision='camp'
        else prompt(g,p,'escape','无畏者之心 · 支付一半背包撤退，或支付四分之三继续')
      }else if(get(a,47)&&!p.bot&&team.some(t=>t!==p&&!get(acc(g,t),1))){
        prompt(g,p,'goat','替罪羊 · 可指定一名同时失败的队友')
      }
    }
  }
  if(waiting(g))return 'wait'
  const failed=team.filter(p=>!acc(g,p).decision)
  // Compute protected amounts before any transfer so seat order cannot change a loss.
  const insured=new Map(failed.map(p=>{
    const a=acc(g,p)
    let saved=get(a,15)?Math.floor(p.bag/5):0
    if(get(a,16))saved=p.bag
    else if(get(a,17)?.protection?.includes(id)){
      const covered=Math.floor(p.bag*3/4)
      saved=adjustedReturn(a,b.stage,coinValue(a,covered,false),false)
    }
    return [p.id,Math.max(saved,a.record??0)]
  }))
  const losses=new Map(failed.map(p=>[p.id,Math.max(0,p.bag-insured.get(p.id)!)]))
  const lowest=Math.min(...people(g).map(p=>wallet(g,p)))
  for(const p of team){
    const a=acc(g,p)
    if(a.decision){
      p.bag=Math.floor(p.bag/(a.decision==='camp'?2:4))
      if(a.decision==='camp'){transfer(g,p,p.bag);p.state='safe'}
      spend(a,1,b.stage)
      log(g,p,1,p.state==='safe'?'撤退':'继续探索')
      continue
    }
    const before=p.bag
    let kept=insured.get(p.id)!
    if(get(a,16))spend(a,16,b.stage)
    if(get(a,20)&&wallet(g,p)===lowest)kept+=20
    if(get(a,18))a.nextBag=10
    if(get(a,19))a.streak=Math.min(3,a.streak+1)
    if(get(a,68))kept+=25
    if(get(a,61))kept-=Math.min(20,wallet(g,p))
    const victim=a.plans.get(47)
    if(victim&&losses.has(victim)){kept+=Math.floor(losses.get(victim)!/4);spend(a,47,b.stage)}
    pay(g,p,kept)
    p.lost=losses.get(p.id)!;p.bag=0;p.state='lost'
    b.history.push(p.name+' 遭遇灾难 · 背包 '+before+' 颗，补偿与惩罚合计 '+kept+' 分')
  }
  for(const p of people(g)){
    const a=acc(g,p)
    if(a.bounty&&a.bounty!==p.id&&losses.has(a.bounty))pay(g,p,20)
    if(a.heir&&losses.has(a.heir))pay(g,p,Math.min(25,Math.floor(losses.get(a.heir)!/2)))
    const partner=failed.find(t=>t.id===a.target)
    if(partner&&failed.includes(p)){
      pay(g,p,Math.floor(losses.get(p.id)!/4))
      pay(g,partner,Math.floor(losses.get(partner.id)!/4))
    }
  }
  d.pending=d.step=undefined
  return active(g).length?'continue':'end'
}
