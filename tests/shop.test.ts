import { test } from 'node:test'
import assert from 'node:assert/strict'
import { active, beginStage, choose, emptyBoard, newPlayer, settle, type Game } from '../server/engine.ts'
import { expire, finalAccounts, marketView, stageItems, trade } from '../server/shop.ts'
import { charges, item, sale } from '../shared/shop.ts'
import { catalogue, items } from '../shared/items.ts'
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
  assert.deepEqual(catalogue.map(t=>t.listNo),items.map(t=>t.id))
  assert.equal(catalogue[0].name,'“隐秘小径”')
  assert.equal(catalogue[71].name,'“诅咒娃娃”')
  assert.equal(catalogue[74].price,50)
  assert.equal(item(36).name,'地质勘察笔记')
  assert.deepEqual([2,12,28,33,51,57,62,63,69,71].map(i=>item(i).price),[20,15,15,25,10,20,25,30,30,10])
  assert.deepEqual([44,45,51,69,70].map(charges),[2,3,3,2,1])
})

test('scouting snapshots include first draw, hide repeats and stay private',()=>{
  const {view,step}=setup([22,23,24,28],['hoard','spider','pearls','spider','ruby','fire','cup','garnet','rocks','fire','viper'])
  const intel=()=>view().held.map(h=>h.info)
  assert.deepEqual(intel(),['前15张有 6 张灾难','前15张有神器，本回合带回神器得分 +20%',undefined,'前15张灾难类别 · 火焰、落石、蜘蛛、毒蛇，前10张宝藏每张 +8 钻'])
  assert.equal(view(1).notice,'')
  step()
  assert.equal(intel()[0],'前15张有 6 张灾难')
})

test('blood contract needs three, spends three and only buffs a shared treasure',()=>{
  const {begin,step,p}=setup([12],['ruby'])
  p.score=2
  step('camp','camp')
  begin(['hoard'])
  assert.deepEqual([p.score,p.bag],[2,8])
  p.score=3
  p.bag=0
  step('camp','camp')
  begin(['hoard','hoard'])
  assert.deepEqual([p.score,p.bag],[0,12])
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
  assert.equal(p.score,20)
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
  account().stock=[23,13,20,56,4,9,8,22].map(id=>({id,price:item(id).price,half:id===23}))
  assert.equal(view().stock[0].price,8)
  action('buy',23)
  assert.equal(sale(account().held[1]),5)
  action('sell',23)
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
  account().stock=[{id:57,price:20}]
  action('buy',57)
  assert.equal(p.score,120)
  for(let i=0;i<2;i++){
    begin(['cup','pearls'])
    p.bag=10
    step('camp','explore');step('camp')
    assert.equal(p.score,120+(i+1)*11)
  }
  assert.equal(view().loanRounds,0)
  account().stock=[{id:57,price:20,frozen:true}]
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
  account().stock=[4,5,6,23,13,20].map(id=>({id,price:item(id).price,frozen:true}))
  begin(['pearls'])
  step('camp','camp')
  const frozen=view().stock.slice(0,6)
  assert.deepEqual(frozen.map(s=>s.id),[23,13,20,4,5,6])
  assert.ok(frozen.every(s=>s.frozen&&s.price===item(s.id).price-10))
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

test('weighted shares use only the first five treasure draws, preserving the remainder',()=>{
  const {p,other,g,step,view}=setup([24,30],['pearls','spider','cup','hoard','hoard','hoard','hoard','hoard'])
  assert.deepEqual([p.bag,other.bag,g.board.trail],[1,0,2])
  assert.deepEqual(g.board.weightedShares,{[p.id]:1,[other.id]:0})
  step();step()
  for(let i=0;i<4;i++)step()
  assert.deepEqual([p.bag,other.bag,g.board.trail],[45,20,10])
  assert.ok(view().held[0].inactive)
  step()
  assert.equal(g.board.weightedShares,undefined)
  assert.deepEqual([p.bag,other.bag,g.board.trail],[53,28,12])
  const multi=setup([24],['ruby','hoard'],3)
  multi.give(1,24)
  multi.step()
  assert.deepEqual(multi.g.players.map(p=>p.bag),[6,6,3])
  assert.equal(multi.g.board.trail,3)
})

test('prophesied hazards count distinct types in 15 cards, and pay on only ten treasures',()=>{
  const {g,p,other,step,view}=setup([22,28,30],[...Array(11).fill('ruby'),'spider','fire','fire','viper','rocks'])
  assert.equal(view().held[0].info,'前15张有 4 张灾难')
  for(let i=1;i<11;i++)step()
  assert.deepEqual([p.bag,other.bag,g.board.trail],[60,0,11])
})

test('beetle counts each relic in the first 15, resets and scores no spendable currency',()=>{
  const {begin,p,step,view}=setup([23],['cup',...Array(13).fill('ruby'),'moon','mask'])
  step('camp')
  assert.deepEqual([p.score,view().balance],[7,0])
  step('camp')
  begin(['moon','ruby'])
  step('camp')
  assert.deepEqual([p.score,view().balance],[16,0])
})

test('statue purchase requires two distinct hazards and adjusts the protected amount after rounding',()=>{
  const {account,action,step,p,begin,view}=setup([2,68],['spider'])
  step('camp','camp')
  p.score=15
  account().stock=[{id:17,price:15}]
  assert.throws(()=>action('buy',17))
  assert.throws(()=>action('buy',17,{protection:['fire','fire']}))
  assert.equal(p.score,15)
  action('buy',17,{protection:['fire','viper']})
  assert.deepEqual(view().held.at(-1)?.protection,['fire','viper'])
  for(const [i,id] of (['fire','viper','rocks'] as const).entries()){
    const before:number=p.score
    begin([id,id])
    p.bag=23
    step()
    const protectedValue=i===2?0:Math.floor(Math.floor(17*(100+15*(i+2))/100)*7/10)
    assert.deepEqual([p.score-before,p.lost],[25+protectedValue,23-protectedValue])
  }
})

test('emergency return collects trail and relics once, keeps exploring and excludes only that payout from the loan',()=>{
  const {g,account,action,p,view,step}=setup([3,2,23,32,36,63,67,68,57],['hoard','cup','pearls'])
  account().loanRounds=2
  step()
  p.bag=18
  action('use',3)
  // (18 bag + 2 trail) * 1.15 + 20 notebook, plus 6 non-cash relic points
  assert.deepEqual([p.score,view().balance,p.bag,p.state,p.picked],[49,43,0,'active',false])
  assert.deepEqual([g.board.trail,g.board.trailByCard,g.board.onTrail,p.relics],[0,[0,0],[],['cup']])
  assert.throws(()=>action('use',3))
  step()
  assert.equal(p.bag,2)
  p.score+=10
  step('camp','camp')
  assert.equal(p.score,55)
  assert.equal(view().loanRounds,1)
  const empty=setup([3],['cup'])
  empty.action('use',3)
  assert.equal(empty.p.score,5)
})

test('emergency return triggers trial and medal only once, then resets the failure streak',()=>{
  const {account,action,step,p}=setup([3,9,13,19],['fire','spider','viper'])
  account().streak=3
  step();step()
  assert.equal(p.bag,10)
  action('use',3)
  assert.equal(p.score,115)
  step('camp','camp')
  assert.equal(p.score,115)
})

test('gloves cap successful pickups at ten, boots cap at twenty and both reset',()=>{
  const {p,g,step,begin}=setup([29,63],['pearls',...Array(20).fill('ruby')])
  for(let i=1;i<21;i++)step()
  assert.deepEqual([p.bag,g.board.trail],[31,10])
  step('camp','camp')
  begin(['ruby'])
  assert.deepEqual([p.bag,g.board.trail],[2,0])
})

test('toll station takes two, can be placed once per stage, and retires after two uses',()=>{
  const {action,step,view,p,begin}=setup([43],['hoard','pearls'])
  for(let i=0;i<2;i++){
    if(i)begin(['hoard','pearls'])
    const before:number=p.score
    action('use',43)
    step('explore','camp')
    assert.equal(p.score-before,2)
    assert.throws(()=>action('use',43))
    step('camp')
  }
  assert.equal(view().retired[0].id,43)
})

test('frozen discounts can reach zero, badge and half price round up only once',()=>{
  const {p,account,action,view,step,begin}=setup([52,60],['pearls'])
  step('camp','camp')
  account().stock=[{id:2,price:20,half:true},{id:51,price:10,frozen:true}]
  assert.deepEqual(view().stock.map(s=>s.price),[9,9])
  begin(['pearls']);step('camp','camp')
  assert.equal(view().stock.find(s=>s.id===51)?.price,0)
  p.score=0
  action('buy',51)
  assert.equal(account().held.at(-1)?.paid,0)
})

test('gluttony adds 30 percent in a group and fang pays two when alone',()=>{
  const {p,step}=setup([6,67],['hoard','hoard'])
  assert.equal(p.bag,10)
  step('explore','camp')
  assert.equal(p.bag,29)
})

test('placed traps are public by owner and node, private plans stay private and marks reset',()=>{
  const {action,give,view,step,begin,p,other}=setup([43,21],['hoard','pearls'],3)
  give(1,4)
  action('use',43)
  action('use',4,{},1)
  action('use',21)
  const marks=[{owner:p.id,node:1,id:43},{owner:other.id,node:1,id:4}]
  for(let i=0;i<3;i++)assert.deepEqual(view(i).traps,marks)
  assert.equal(view(2).notice,'')
  step()
  assert.deepEqual(view(2).traps,marks)
  step('camp','camp','camp')
  begin(['pearls'])
  assert.deepEqual(view(2).traps,[])
})
