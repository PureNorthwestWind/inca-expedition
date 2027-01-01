import { test } from 'node:test'
import assert from 'node:assert/strict'
import { active, beginStage, choose, emptyBoard, newPlayer, settle, type Game } from '../server/engine.ts'
import { expire, finalAccounts, marketView, stageItems, trade } from '../server/shop.ts'
import { charges, item, sale } from '../shared/shop.ts'
import { items } from '../shared/items.ts'
import type { CardId, Choice, Trade } from '../shared/game.ts'

function setup(ids: number[], cards: CardId[]=['hoard','pearls'], count=2) {
  const g:Game={board:{...emptyBoard(8),shop:true},players:Array.from({length:count},(_,avatar)=>
    newPlayer({name:'P'+avatar,avatar})),deck:[],decisions:new Map()}
  stageItems(g)
  const account=(i=0)=>g.dlc!.accounts.get(g.players[i].id)!
  const give=(i:number,...items:number[])=>account(i).held.push(...items.map(id=>({id,since:0,uses:charges(id)})))
  give(0,...ids)
  const begin=(deck:CardId[])=>beginStage(g,true,()=>[...deck])
  const step=(...votes:Choice[])=>{
    active(g).forEach((p,i)=>choose(g,p,g.board.turn,votes[i]??'explore'))
    assert.ok(settle(g,true))
  }
  const action=(op:Trade['op'],id?:number,params:Partial<Trade>={},i=0)=>
    trade(g,g.players[i],{type:'trade',stage:g.board.stage,turn:g.board.turn,op,id,...params})
  const view=(i=0)=>marketView(g,g.players[i])!
  begin(cards)
  return {g,account,begin,step,action,view,give,p:g.players[0],other:g.players[1]}
}

test('catalogue IDs, revised prices and charge limits',()=>{
  assert.deepEqual(items.map(t=>t.id),Array.from({length:75},(_,i)=>i+1))
  assert.equal(item(36).name,'地质勘察笔记')
  assert.deepEqual([2,12,28,33,51,57,62,63,69,71].map(i=>item(i).price),[15,15,25,25,5,10,25,30,30,10])
  assert.deepEqual([44,45,51,69,70].map(charges),[2,3,3,2,1])
})

test('scouting snapshots include first draw, hide repeats and stay private',()=>{
  const {view,step}=setup([22,23,24,28],['hoard','spider','pearls','spider','ruby','fire','cup','garnet','rocks','fire','viper'])
  const intel=()=>view().held.map(h=>h.info)
  assert.deepEqual(intel(),['前十张有 5 张灾难','前十张有神器','前五张宝藏总值 20','前十张灾难类别 · 火焰、落石、蜘蛛'])
  assert.equal(view(1).notice,'')
  step()
  assert.equal(intel()[0],'前十张有 5 张灾难')
})

test('blood contract needs five, spends three and only buffs a shared treasure',()=>{
  const {begin,step,p}=setup([12],['ruby'])
  p.score=4
  step('camp','camp')
  begin(['hoard'])
  assert.deepEqual([p.score,p.bag],[4,8])
  step('camp','camp')
  begin(['hoard','hoard'])
  assert.deepEqual([p.score,p.bag],[9,12])
  step('explore','camp')
  assert.equal(p.bag,29)
})

test('treasure, disaster, relic and eighth-node effects use revised values',()=>{
  const {p,step}=setup([8,33,38,65,72],['ruby','spider','ruby','cup','fire','pearls','emerald','aqua'],4)
  assert.equal(p.bag,4)
  step();step()
  assert.equal(p.bag,19)
  step()
  assert.equal(p.bag,14)
  step();step();step()
  const before=p.bag
  step()
  assert.equal(p.bag-before,6)
})

test('golden boots permit early retreat but destroy the bag before deposits',()=>{
  const {p,step,action,view}=setup([63,75],['hoard'])
  assert.equal(p.bag,9)
  action('use',75,{amount:9})
  step('camp','camp')
  assert.deepEqual([p.score,view().deposit],[0,0])
  const later=setup([63],Array(16).fill('pearls'))
  for(let i=1;i<16;i++)later.step()
  later.step('camp','camp')
  assert.equal(later.p.score,32)
})

test('trap 04 uses only that node, before magnetic pickup and division',()=>{
  const {g,action,step,p,other,give}=setup([4],['garnet','hoard'],4)
  give(1,31)
  action('use',4)
  step('explore','camp')
  assert.deepEqual([p.score,other.score,g.board.trail],[1,4,2])
})

test('each trap spends a path charge, excess traps still collect tolls',()=>{
  const {action,give,step,view,p,other}=setup([51],['hoard','hoard'],5)
  p.bag=20
  for(let i=1;i<5;i++){give(i,43);action('use',43,{},i)}
  step('camp')
  assert.equal(view().retired[0].id,51)
  assert.equal(p.score,19)
  assert.equal(other.score,0)
})

test('two accomplice charges, target persists past an uneventful decision',()=>{
  const {action,step,view,p,other}=setup([44,74],['pearls','pearls'])
  action('use',44,{target:other.id})
  step()
  assert.equal(view().held[0].uses,1)
  assert.throws(()=>action('use',44,{target:other.id}))
  step('camp','camp')
  assert.deepEqual([p.score,other.score],[17,17])
})

test('voluntary partnership awards 25 each, no automatic binding',()=>{
  const {action,step,p,other,begin,view}=setup([74],['pearls'])
  assert.equal(view().target,undefined)
  step('camp','camp')
  action('bind',undefined,{target:other.id})
  begin(['pearls'])
  step('camp','camp')
  assert.deepEqual([p.score,other.score],[27,27])
})

test('free roll leaves three paid rolls, no new half-price offer on roll',()=>{
  const {account,step,view,p,action}=setup([53,54],['pearls'])
  step('camp','camp')
  p.score=100
  assert.equal(account().stock.filter(x=>x.half).length,1)
  for(const cost of [0,5,10,15]){
    assert.equal(view().fee,cost)
    action('refresh')
    assert.equal(account().stock.filter(x=>x.half).length,0)
  }
  assert.equal(view().refreshes,3)
  assert.equal(p.score,70)
  assert.throws(()=>action('refresh'))
})

test('half price rounds up, resale uses actual paid amount, cabinet adds two immediately',()=>{
  const {account,step,view,p,action,g}=setup([59],['pearls'])
  g.board.stage=4
  step('camp','camp')
  p.score=100
  account().stock=[2,13,20,56,4,9,8,22].map(id=>({id,price:item(id).price,half:id===2}))
  assert.equal(view().stock[0].price,8)
  action('buy',2)
  assert.equal(sale(account().held[1]),5)
  action('sell',2)
  assert.equal(p.score,97)
  const page=view().stock.map(s=>s.id)
  action('buy',56)
  assert.equal(view().stock.length,10)
  assert.deepEqual(view().stock.slice(0,8).map(s=>s.id),page)
  assert.equal(view().stock[3].sold,true)
  assert.ok(view().stock.slice(8).every(s=>item(s.id).price>25))
  action('refresh')
  assert.equal(view().stock.length,10)
  assert.ok(view().stock.slice(6).every(s=>item(s.id).price>25))
})

test('loan excludes relic scores, expires after two settlements and cannot be frozen into last two stores',()=>{
  const {account,action,begin,p,step,view,g}=setup([],['pearls'])
  g.board.stage=5
  step('camp','camp')
  p.score=100
  account().stock=[{id:57,price:10}]
  action('buy',57)
  assert.equal(p.score,130)
  for(let i=0;i<2;i++){
    begin(['cup','pearls'])
    p.bag=10
    step('camp','explore');step('camp')
    assert.equal(p.score,130+(i+1)*11)
  }
  assert.equal(view().loanRounds,0)
  account().stock=[{id:57,price:10,frozen:true}]
  assert.throws(()=>action('buy',57))
  begin(['pearls']);step('camp','camp')
  assert.ok(!view().stock.some(h=>h.id===57))
})

test('deposit tranches only accrue in the next two stages and unlock at game end',()=>{
  const {begin,step,p,action,view,g}=setup([75],['pearls'])
  for(const amount of [25,10,0,0]){
    p.bag=amount
    action('use',75,{amount})
    step('camp','camp')
    if(g.board.stage<4)begin(['pearls'])
  }
  assert.equal(view().deposit,50)
  assert.equal(p.score,0)
  finalAccounts(g)
  assert.equal(p.score,50)
})

test('timeglass waits ten seconds, only acceptance pushes the repeated card to the bottom',()=>{
  for(const response of ['camp','skip','timeout'] as const){
    const {step,g,action,p,view}=setup([70],['spider','spider','ruby'])
    const t=Date.now()
    step()
    assert.equal(view().prompt,'rewind')
    assert.ok(g.board.deadline>=t+10000&&g.board.deadline<=Date.now()+10000)
    if(response==='timeout')expire(g)
    else action('respond',undefined,{answer:response})
    settle(g,true)
    if(response==='camp'){
      assert.deepEqual(g.deck,['ruby','spider'])
      assert.deepEqual(g.board.path,['spider'])
      assert.equal(p.bag,15)
      assert.equal(view().retired[0].id,70)
      assert.ok(active(g).every(v=>!v.picked))
    }else{
      assert.equal(p.state,'lost')
      assert.equal(view().held[0].id,70)
    }
  }
})

test('map chooses one unclaimed relic and guarantees it before repeat',()=>{
  const {action,view,step,g,begin}=setup([42],['cup','moon','spider','spider'])
  step();step();step()
  assert.deepEqual(view().maps,['cup','moon'])
  action('map',undefined,{relic:'cup'})
  assert.throws(()=>action('map',undefined,{relic:'moon'}))
  begin(['spider','spider','cup'])
  assert.ok([...g.board.path,...g.deck].indexOf('cup')<2)
})

test('two records per game, only once each round, exhausted record still settles',()=>{
  const {step,action,view,begin,p}=setup([69],['hoard','spider','spider'])
  for(let i=0;i<2;i++){
    action('use',69)
    assert.throws(()=>action('use',69))
    if(i===0)assert.equal(view().held[0].inactive,'本轮已使用')
    step();step()
    if(!i)begin(['hoard','spider','spider'])
  }
  assert.equal(p.score,16)
  assert.equal(view().retired[0].id,69)
})


test('trial survives early retreats but only pays once per game, including later offers',()=>{
  const {account,view,step,action,begin,p}=setup([9],['spider'])
  step('camp','camp')
  assert.equal(view().held[0].uses,1)
  begin(['spider','viper','fire'])
  step();step();step('camp','camp')
  assert.equal(p.score,30)
  assert.equal(view().retired[0].id,9)
  assert.equal(view().held.length,0)
  account().stock=[{id:9,price:25}]
  assert.throws(()=>action('buy',9),/失效/)
  begin(['spider','viper','fire'])
  step();step();step('camp','camp')
  assert.equal(p.score,30)
})

test('the museum scores pre-owned relics and the field notebook pays per real relic',()=>{
  const {g,step,p,view,give}=setup([36],['cup','moon','ruby'])
  step();step('camp','explore')
  assert.equal(p.score,53)
  assert.equal(view().balance,40)
  step('camp')
  give(0,40)
  finalAccounts(g)
  assert.equal(p.score,83)
})

test('heir and bounty also pay a player already back at camp',()=>{
  const {p,other,begin,step}=setup([48,73],['spider'])
  step('camp','camp')
  other.score=100
  begin(['spider','hoard','spider'])
  step('camp','explore')
  step()
  assert.equal(p.score,28)
})

test('interest goes into the bag and the crown adds 20 percent before lock check',()=>{
  const {p,begin,step,g}=setup([58,62],['spider'])
  step('camp','camp')
  p.score=90
  begin(['hoard','hoard'])
  assert.equal(p.bag,18)
  assert.throws(()=>choose(g,p,g.board.turn,'camp'),/30/)
  step('explore','camp')
  assert.equal(p.bag,38)
})

test('each stage and refresh uses the right price bands before discounts',()=>{
  const {begin,step,p,action,view}=setup([52,53,54],['pearls'])
  p.score=1000
  for(let stage=1;stage<=8;stage++){
    if(stage>1)begin(['pearls'])
    step('camp','camp')
    let previous:number[]=[]
    for(let roll=0;roll<=4;roll++){
      if(roll)action('refresh')
      const ids=view().stock.map(s=>s.id)
      const prices=ids.map(id=>item(id).price)
      assert.equal(ids.length,stage<4?6:8)
      assert.equal(new Set(ids).size,ids.length)
      assert.ok(ids.every(id=>!previous.includes(id)&&![52,53,54].includes(id)))
      if(stage<4){
        assert.ok(!ids.includes(56))
        assert.ok(prices.every(v=>v<25))
      }else{
        assert.ok(prices.slice(0,3).every(v=>v<20))
        assert.ok(prices.slice(3,6).every(v=>v===20||v===25))
        assert.ok(prices.slice(6).every(v=>v>25))
      }
      if(stage>=7)assert.ok(!ids.includes(57))
      previous=ids
    }
  }
})

test('early cabinet is unavailable directly and through a blind box',()=>{
  const {step,g,p,account,action}=setup([],['pearls'])
  g.board.stage=3
  step('camp','camp')
  p.score=200
  account().stock=[56,55,9].map(id=>({id,price:item(id).price}))
  assert.throws(()=>action('buy',56))
  assert.throws(()=>action('buy',9))
  // Fill the collection except for the box, cabinet and one curse.
  // The box must still be usable even when its normal pool is nearly empty.
  account().held=items.filter(t=>t.id!==56&&t.id!==55&&t.id!==64)
    .map(t=>({id:t.id,since:0,uses:charges(t.id)}))
  action('buy',55)
  assert.ok(!account().bonus)
  assert.ok(account().held.some(h=>h.id===64))
})

test('stage four moves frozen offers to their price tier without losing their discount',()=>{
  const {g,begin,step,action,account,view,p}=setup([60],['pearls'])
  g.board.stage=3
  step('camp','camp')
  p.score=100
  account().stock=[4,5,6,2,13,20].map(id=>({id,price:item(id).price,frozen:true}))
  begin(['pearls'])
  step('camp','camp')
  const frozen=view().stock.slice(0,6)
  assert.deepEqual(frozen.map(s=>s.id),[2,13,20,4,5,6])
  assert.ok(frozen.every(s=>s.frozen&&s.price===item(s.id).price-5))
  assert.ok(view().stock.slice(6).every(s=>item(s.id).price>25))
  action('refresh')
  assert.deepEqual(view().stock.slice(0,6),frozen)
})

test('excess early freezes survive the transition and thawed slots recover their tier',()=>{
  const {g,begin,step,action,account,view,p}=setup([],['pearls'])
  g.board.stage=3
  step('camp','camp')
  p.score=100
  account().stock=[1,4,5,6,7,10].map(id=>({id,price:20,frozen:true}))
  begin(['pearls'])
  step('camp','camp')
  assert.equal(view().stock.filter(s=>s.frozen).length,6)
  for(const s of view().stock.slice(0,3))action('freeze',s.id)
  action('refresh')
  assert.ok(view().stock.slice(0,3).every(s=>s.price<20))
  assert.ok(view().stock.slice(3,6).every(s=>s.frozen&&s.price===20))
})

test('exhausted premium pool backfills all cabinet slots without duplicates or owned items',()=>{
  const high=items.filter(t=>t.price>25).map(t=>t.id)
  const {g,account,step,action,p,view}=setup([...high,56],['pearls'])
  g.board.stage=5
  account().bonus=true
  p.score=100
  step('camp','camp')
  for(let i=0;i<4;i++){
    if(i)action('refresh')
    const ids=view().stock.map(s=>s.id)
    assert.equal(new Set(ids).size,10)
    assert.equal(ids.length,10)
    assert.ok(ids.every(id=>!high.includes(id)&&id!==56))
    assert.ok(view().stock.slice(0,3).every(s=>s.price<20))
    assert.ok(view().stock.slice(3,6).every(s=>s.price===20||s.price===25))
  }
})
