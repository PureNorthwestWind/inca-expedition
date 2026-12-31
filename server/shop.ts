import { randomInt } from 'node:crypto'
import { CARDS, HAZARDS, isHazard, isRelic, type Held, type Offer, type Market, type Trade, type Player, type Prompt, type Choice, type RelicId, type HazardId } from '../shared/game.ts'
import { items } from '../shared/items.ts'
import { capacity, charges, count, item, oncePerStage, sale, SHOP_SECONDS, targeted, usable } from '../shared/shop.ts'
import type { Game } from './engine.ts'

type Account = {
  held: Held[]; stock: Offer[]; refreshes: number; ready: boolean; points: number
  deposit: number; debt: number; notice: string; target?: string; bounty?: string; heir?: string
  bonus: boolean; nextBag: number; streak: number; record?: number; depositRequest: number
  blood: boolean; sent: boolean; firstGroup: boolean; decision?: Choice; prompt?: Prompt
  plans: Map<number, string>; traps: { id: number; node: number }[]
}
export type Expansion = { accounts: Map<string,Account>; step?: Prompt; pending?: HazardId }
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
function spend(a: Account,id: number,stage: number) {
  const h = get(a,id)!
  h.used = stage
  if (h.uses && !--h.uses) a.held.splice(a.held.indexOf(h),1)
}
function drawStock(g: Game,a: Account,expand = false) {
  const stage = g.board.stage
  const size = Math.min(8,stage+3) + (a.bonus ? 2 : 0)
  const options = items.filter(t => !get(a,t.id) && !a.stock.some(s=>s.id===t.id) &&
    !(t.id===56 && a.bonus))
  a.stock=Array.from({length:size},(_,i): Offer=>{
    const old=a.stock[i]
    if (old && (expand || (old.frozen && !old.sold))) return old
    const t=options.splice(randomInt(options.length),1)[0]
    return {id:t.id,price:t.price}
  })
  if (!expand && !a.refreshes && get(a,54)) {
    const available=a.stock.filter(s=>!s.frozen)
    if (available.length) pick(available).half=true
  }
}
function price(a: Account,s: Offer) {
  const base=item(s.id).price
  return Math.floor(Math.max(base?5:0,base-(s.reduction||0))*(s.half ? 0.5 : 1)*(get(a,52)?0.8:1))
}
const fee=(a: Account)=>!a.refreshes && get(a,53) ? 0 : [5,10,15,0][a.refreshes]
const fits=(a: Account,id: number)=>!get(a,id) && count(a.held,item(id).kind)<capacity[item(id).kind]
function buy(g: Game,p: Player,s: Offer,hazard?: HazardId) {
  const a=acc(g,p), cost=price(a,s)
  check(wallet(g,p)>=cost,'营地钻石不足')
  let id=s.id
  if(id===55){
    const candidates=items.filter(t=>t.id!==55 && fits(a,t.id) && !(t.id===56 && a.bonus))
    check(candidates.length,'行囊已满')
    id=pick(candidates).id
    if(id===17) hazard=pick(HAZARDS)
  }
  check(fits(a,id),'该类别已满或已持有此藏品')
  if(id===17) check(hazard && HAZARDS.includes(hazard),'请选择要防护的灾难')
  p.score-=cost
  s.sold=true
  s.frozen=false
  a.held.push({id,uses:charges(id),since:g.board.stage,hazard:id===17?hazard:undefined})
  if(id===56){a.bonus=true;drawStock(g,a,true)}
  if(id===57){p.score+=40;a.debt=50}
  notice(a,'获得「'+item(id).name+'」'+(id===17?' · '+CARDS[hazard!].name:''))
}
export function marketView(g: Game,p: Player): Market|undefined {
  if (!g.dlc || !g.board.shop) return
  const a=acc(g,p), humans=people(g).filter(t=>!t.bot)
  return {stock:a.stock.map(s=>({...s,price:price(a,s)})),held:a.held,refreshes:a.refreshes,fee:fee(a),
    ready:a.ready,balance:wallet(g,p),deposit:a.deposit,debt:a.debt,notice:a.notice,
    readyCount:humans.filter(t=>acc(g,t).ready).length,waiting:humans.length,target:a.target,
    bounty:a.bounty,prompt:a.prompt,locked:!!g.dlc.step,traps:a.traps.map(t=>t.node)}
}
export function startShop(g: Game,solo: boolean) {
  const b=g.board
  b.phase='roundEnd'
  b.deadline=solo?0:Date.now()+SHOP_SECONDS*1000
  for(const p of people(g)){
    const a=acc(g,p)
    if(a.debt){a.debt-=25;p.score-=25;log(g,p,57,'偿还 25 钻')}
    if(a.deposit) a.deposit=Math.floor(a.deposit*1.3)
    if(get(a,42) && b.onTrail.length && b.stage<b.totalRounds){
      const candidates=b.onTrail.filter(id=>b.discovered.includes(id))
      if(candidates.length){
        const id=pick(candidates)
        b.discovered.splice(b.discovered.indexOf(id),1)
        log(g,p,42,CARDS[id].name+' 将在下一轮回到牌堆')
      }
    }
    a.target=undefined
    a.refreshes=0
    a.ready=p.bot
    a.notice='本轮获得 '+p.gain+' 分 · 冻结商品可保留至下一轮'
    if(get(a,60))for(const s of a.stock) if(s.frozen) s.reduction=(s.reduction||0)+5
    drawStock(g,a)
    if(p.bot && b.stage<b.totalRounds){
      const choices=a.stock.filter(s=>item(s.id).kind==='永久' && fits(a,s.id) && price(a,s)<=wallet(g,p)*0.65)
      if(choices.length)buy(g,p,pick(choices),pick(HAZARDS))
    }
  }
}
export function shopDone(g:Game){
  return people(g).every(p=>acc(g,p).ready) || !!g.board.deadline && Date.now()>=g.board.deadline
}
export function finalAccounts(g:Game){
  for(const p of people(g)){
    const a=acc(g,p)
    const bonus=get(a,40)?new Set(p.relics).size*8:0
    if(bonus) log(g,p,40,'+'+bonus+' 分')
    if(a.deposit)log(g,p,75,'取回 '+a.deposit+' 钻')
    if(a.debt)log(g,p,57,'扣除未偿还的 '+a.debt+' 钻')
    p.score+=bonus+a.deposit-a.debt
    a.points+=bonus
    a.deposit=a.debt=0
  }
  g.board.deadline=0
  g.board.phase='finished'
}
export function stageItems(g:Game){
  g.dlc??={accounts:new Map()}
  const all=people(g)
  for(const p of all){
    const a:Account=g.dlc.accounts.get(p.id)??{held:[],stock:[],refreshes:0,ready:false,points:0,deposit:0,debt:0,notice:'',
      bonus:false,nextBag:0,streak:0,depositRequest:0,blood:false,sent:false,firstGroup:false,plans:new Map(),traps:[]}
    g.dlc.accounts.set(p.id,a)
    a.plans.clear()
    a.ready=a.sent=a.firstGroup=false
    a.traps=[]
    a.record=a.decision=a.prompt=undefined
    a.depositRequest=0
    a.notice=''
    p.bag=a.nextBag
    a.nextBag=0
    if(get(a,74) && !all.some(t=>t.id===a.target))a.target=top(all.filter(t=>t!==p))
    a.bounty=get(a,48)?top(all):undefined
    a.heir=get(a,73)?top(all.filter(t=>t!==p)):undefined
  }
  for(const p of all){
    const a=acc(g,p)
    a.blood=!!get(a,12)&&wallet(g,p)>=5
    if(a.blood)pay(g,p,-5)
    if(get(a,58))pay(g,p,Math.min(10,Math.floor(wallet(g,p)*.05)))
    if(get(a,28))a.notice='先知的遗书 · 前五张灾难：'+([...new Set(g.deck.slice(0,5).filter(isHazard))].map(id=>CARDS[id].label).join('、')||'无')
    if(a.bounty)a.notice+=' 悬赏：'+all.find(t=>t.id===a.bounty)?.name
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
  if(id===3||id===11){
    const amount=id===3?p.bag:n
    check(Number.isInteger(amount)&&amount>0&&amount<=p.bag&&(id===3||amount<=10),'请选择转移数量')
    text='已送回 '+transfer(g,p,amount)+' 钻'
  }else if(id===4||id===43){
    check(!a.traps.some(v=>v.node===b.path.length&&v.id===id),'此处已有该陷阱')
    a.traps.push({node:b.path.length,id})
    text='已放置在节点 '+b.path.length
  }else if(id===21){check(g.deck.length);text='下一张 · '+CARDS[g.deck[0]].name}
  else if(id===22)text='接下来三张有 '+g.deck.slice(0,3).filter(isHazard).length+' 张灾难'
  else if(id===23)text='接下来五张'+(g.deck.slice(0,5).some(isRelic)?'有':'没有')+'神器'
  else if(id===24)text='接下来三张宝藏总值 '+g.deck.slice(0,3).reduce((n,k)=>{const c=CARDS[k];return n+(c.kind==='treasure'?c.value:0)},0)
  else if(id===27){check(g.deck.length>1);g.deck.push(g.deck.shift()!)}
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
  if(![25,26,51].includes(id))spend(a,id,b.stage)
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
    case 'ready':a.ready=true;return
    case 'refresh':{
      check(a.refreshes<3 && wallet(g,p)>=fee(a),'刷新次数或钻石不足')
      check(a.stock.some(s=>!s.frozen),'请先解冻一件商品')
      p.score-=fee(a)
      a.refreshes++
      drawStock(g,a)
      a.notice='货架已更新 · 剩余 '+(3-a.refreshes)+' 次刷新'
      return
    }
    case 'freeze':case 'buy':{
      const s=a.stock.find(v=>v.id===id&&!v.sold)
      check(s,'商品已下架')
      if(t.op==='buy')return buy(g,p,s,t.hazard)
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
      a.held.splice(a.held.indexOf(h),1)
      if(id===74)a.target=undefined
      a.notice=t.op==='sell'?'典当获得 '+sale(h)+' 钻':'已丢弃，不返还钻石'
      return
    }
    case 'bind':
      check(get(a,74)&&people(g).some(v=>v!==p&&v.id===t.target))
      a.target=t.target
      notice(a,'已秘密绑定下一轮的同伴')
      return
    case 'withdraw':
      check(get(a,75)&&a.deposit>0)
      p.score+=a.deposit
      notice(a,'取回 '+a.deposit+' 钻')
      a.deposit=0
      return
    default:throw new Error('当前不可用')
  }
}

// Round effects are evaluated on the server. Only the owner receives scouting and choice information.
export function onDraw(g:Game,ps:Player[],share=0){
  const b=g.board, index=b.path.length-1,card=CARDS[b.path[index]],n=hazards(g)
  for(const p of ps){
    const a=acc(g,p)
    if(card.kind==='treasure'){
      const percent=100+(a.blood?50:0)+(get(a,61)?100:0)+(get(a,62)?75:0)+(get(a,67)?40:0)
      let received=Math.floor(share*percent/100)
      if(get(a,66))received*=randomInt(4)
      p.bag+=received-share
      if(get(a,5))p.bag+=n
      if(get(a,6)&&ps.length===1)p.bag+=3
      if(get(a,8)&&index>=9)p.bag+=2
      if(get(a,29)&&b.trailByCard[index])p.bag+=removeTrail(g,index,1)
      if(get(a,33)&&card.value<ps.length)p.bag+=3
      if(get(a,72)){
        const prev=b.path.slice(0,-1).reverse().find(id=>CARDS[id].kind==='treasure')
        const prior=prev&&CARDS[prev]
        if(prior?.kind==='treasure'&&prior.value===card.value)p.bag+=card.value*2
      }
    }else if(card.kind==='hazard'){
      if(n===3&&get(a,13))p.bag+=15
      if(get(a,65))p.bag+=10
    }else{
      if(get(a,38))p.bag+=8
      if(get(a,65))p.bag=Math.max(0,p.bag-5)
    }
    if(get(a,63))p.bag+=2
  }
  if(share)for(const p of ps)if(get(acc(g,p),30)){
    b.trailByCard[index]++;b.trail++;p.bag++
  }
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
  if(get(a,63)&&g.board.path.length<=5)return '沉重的金靴 · 前五节点无法撤退'
  return ''
}
function steal(g:Game,owner:Player,victim:Player,id:number,amount:number){
  const a=acc(g,victim)
  if(get(a,50)){
    spend(a,50,g.board.stage)
    const n=Math.min(wallet(g,owner),5)
    pay(g,owner,-n);pay(g,victim,n)
    log(g,victim,50,'抵消「'+item(id).name+'」，反取 '+n+' 钻')
    return
  }
  const n=Math.min(victim.bag,amount)
  victim.bag-=n
  if(id===45)owner.bag+=n
  else pay(g,owner,n)
  log(g,owner,id,'从'+victim.name+'收取 '+n+' 钻')
}
function relics(g:Game,p:Player,ids:RelicId[]){
  const a=acc(g,p)
  p.relics.push(...ids)
  const score=ids.reduce((n,id)=>n+CARDS[id].value,0)
  a.points+=score
  pay(g,p,score+(get(a,36)?10*ids.length:0))
  if(ids.length)g.board.history.push(p.name+' 带回 '+ids.map(id=>CARDS[id].name).join('、'))
}
function returnParty(g:Game,team:Player[],leavers:Player[]){
  const b=g.board,all=people(g),alone=leavers.length===1
  const left=(p:Player)=>leavers.includes(p)
  for(const p of team){
    const a=acc(g,p)
    a.decision=left(p)?'camp':'explore'
    if(leavers.length&&!left(p)){
      if(get(a,7))p.bag+=2*leavers.length
      if(!a.firstGroup&&get(a,46))p.bag+=5*leavers.length
    }
    if(leavers.length)a.firstGroup=true
    for(const [id,target] of a.plans){
      const other=team.find(t=>t.id===target)
      if(!other)continue
      if(id===44&&left(p)&&left(other)){pay(g,p,10);pay(g,other,10)}
      if(id===45&&!left(p)&&left(other))steal(g,p,other,id,8)
      if(id===49&&left(p)!==left(other)){
        if(left(p))pay(g,p,8)
        else p.bag+=8
      }
    }
    const partner=team.find(t=>t.id===a.target)
    if(partner){
      if(left(p)&&left(partner)){pay(g,p,12);pay(g,partner,12)}
      else if(left(p)!==left(partner))pay(g,p,-Math.min(5,wallet(g,p)))
    }
    checkBag(g,p)
  }
  for(const p of leavers){
    const a=acc(g,p)
    if(a.plans.has(51))spend(a,51,b.stage)
    else for(const owner of all.filter(o=>o!==p)){
      for(const trap of acc(g,owner).traps.toReversed()){
        steal(g,owner,p,trap.id,trap.id===4?Math.floor(p.bag/2):3)
      }
    }
  }
  for(const p of team)acc(g,p).plans.clear()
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
    const put=get(a,75)?Math.min(p.bag,a.depositRequest):0
    a.deposit+=put;p.bag-=put
    let value=p.bag
    if(get(a,14))value=randomInt(2)?value*2:Math.floor(value/2)
    if(get(a,64))value=alone?value+25:Math.floor(value*.75)
    if(collectors.includes(p))value+=extra*(alone&&get(a,32)?2:1)
    if(get(a,9)&&hazards(g)>=3)value+=20
    if(get(a,19))value+=a.streak*15
    const tree=get(a,2)
    if(tree)value=Math.floor(value*(10+Math.min(3,b.stage-tree.since))/10)
    if(get(a,68))value=Math.floor(value*.7)
    pay(g,p,value)
    if(alone)relics(g,p,b.onTrail.splice(0))
    else if(b.onTrail.length && get(a,39)){
      relics(g,p,b.onTrail.splice(0,1));spend(a,39,b.stage)
    }
    p.bag=0;p.state='safe';a.streak=0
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
  if(step==='revise' && t.answer!=='skip'){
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
    transfer(g,p,p.bag);p.state='safe'
    if(b.onTrail.length)relics(g,p,b.onTrail.splice(0))
    log(g,p,71,'在翻牌前撤退')
  }
  d.step=undefined
  return {leavers:tickets,pickup:0}
}
export function rewind(g:Game,id:HazardId) {
  const owner=active(g).find(p=>get(acc(g,p),70))
  if(!owner || !g.deck.length)return false
  spend(acc(g,owner),70,g.board.stage)
  owner.bag+=15
  g.deck.push(id)
  log(g,owner,70,'将重复灾难放到牌堆底，背包 +15')
  return true
}
export function danger(g:Game,id:HazardId){
  const d=g.dlc!,team=active(g),b=g.board
  if(!d.pending){
    d.pending=id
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
  const losses=new Map(failed.map(p=>[p.id,p.bag]))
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
    let kept=Math.floor(before*(get(a,17)?.hazard===id ? .75 : get(a,15) ? .2 : 0))
    if(get(a,16)){kept=before;spend(a,16,b.stage)}
    if(a.record!==undefined)kept=a.record
    if(get(a,20)&&wallet(g,p)===lowest)kept+=15
    if(get(a,18))a.nextBag=12
    if(get(a,19))a.streak=Math.min(3,a.streak+1)
    if(get(a,68))kept+=25
    if(get(a,61))kept-=Math.min(20,wallet(g,p))
    const victim=a.plans.get(47)
    if(victim&&losses.has(victim)){kept+=Math.floor(losses.get(victim)!/4);spend(a,47,b.stage)}
    pay(g,p,kept)
    p.lost=before;p.bag=0;p.state='lost'
    b.history.push(p.name+' 遭遇灾难 · 背包 '+before+' 颗，补偿与惩罚合计 '+kept+' 分')
  }
  for(const p of people(g)){
    const a=acc(g,p)
    if(a.bounty&&a.bounty!==p.id&&p.state==='safe'&&losses.has(a.bounty))pay(g,p,15)
    if(a.heir&&team.includes(p)&&losses.has(a.heir))pay(g,p,Math.min(25,Math.floor(losses.get(a.heir)!/2)))
    const partner=failed.find(t=>t.id===a.target)
    if(partner&&failed.includes(p)){
      pay(g,p,Math.floor(losses.get(p.id)!/4))
      pay(g,partner,Math.floor(losses.get(partner.id)!/4))
    }
  }
  d.pending=d.step=undefined
  return active(g).length?'continue':'end'
}
