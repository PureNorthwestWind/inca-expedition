import { test, type TestContext } from 'node:test'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { io, type Socket } from 'socket.io-client'
import { DEFAULT_ROUNDS, MAX_ROUNDS, type Action, type CardId, type ToClient, type ToServer, type View } from '../shared/game.ts'
import { attachRooms } from '../server/rooms.ts'

import { expeditionDeck } from '../server/engine.ts'

// Supply an ordered prefix at the server boundary. The rest is the real shuffled deck.
async function setup(t: TestContext, first: CardId[] = []) {
  const http = createServer()
  const server = attachRooms(http, board => {
    const deck = expeditionDeck(board)
    if (board?.stage !== 1) return deck
    for (const id of first) {
      const pos = deck.indexOf(id)
      assert.notEqual(pos, -1)
      deck.splice(pos, 1)
    }
    return [...first, ...deck]
  })
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve))
  const addr = http.address()!
  assert.ok(typeof addr !== 'string')
  const sockets: Socket<ToClient, ToServer>[] = []
  t.after(async () => {
    for (const socket of sockets) socket.close()
    await server.close()
  })
  return async () => {
    const socket: Socket<ToClient, ToServer> = io(`http://127.0.0.1:${addr.port}`, { transports: ['websocket'], forceNew: true })
    sockets.push(socket)
    await new Promise<void>(resolve => socket.once('connect', resolve))
    let view: View
    socket.on('view', data => { view = data })
    return {
      get view() { return view },
      socket,
      act: (action: Action) => socket.timeout(2500).emitWithAck('action', action),
      wait: async (until: (v: View) => boolean) => {
        const stop = Date.now() + 7500
        while (!view || !until(view)) {
          if (Date.now() > stop) throw new Error('room did not update in time')
          await new Promise(r => setTimeout(r, 15))
        }
      },
    }
  }
}

const profile = { name: '探险家', avatar: 0 }
test('private simultaneous turns, reconnect, host handoff, finish and return to lobby', async t => {
  const client = await setup(t, ['aqua'])
  const a = await client()
  const b = await client()
  const c = await client()
  const { code, token } = await a.act({ type: 'create', profile })
  assert.ok(code && /^[A-Z2-9]{4}$/.test(code))
  assert.ok(token)
  assert.ok((await a.act({ type: 'start' })).error)
  assert.ok((await b.act({ type: 'join', code: '0000', profile })).error)
  const join = await b.act({ type: 'join', code: code.toLowerCase(), profile })
  assert.equal(join.code, code)
  await a.wait(v => v.players.length === 2)
  assert.notEqual(a.view.players[0].name, b.view.players[1].name)
  assert.ok((await b.act({ type: 'start' })).error)
  assert.deepEqual(await a.act({ type: 'start' }), {})
  assert.ok((await c.act({ type: 'join', code, profile })).error)
  assert.ok((await c.act({ type: 'resume', code, token: 'wrong' })).error)
  const turn = a.view.turn
  await a.act({ type: 'choose', turn, choice: 'camp' })
  await b.wait(v => v.players[0].picked)
  assert.equal(b.view.choice, undefined)
  assert.equal(a.view.choice, 'camp')
  assert.ok(!('deck' in a.view))
  assert.ok(!JSON.stringify(b.view).includes(token))
  assert.ok(!JSON.stringify(b.view).includes('camp'))
  a.socket.disconnect()
  await b.wait(v => v.host === v.me)
  const resumed = await c.act({ type: 'resume', code, token })
  assert.equal(resumed.code, code)
  assert.equal(c.view.me, a.view.me)
  assert.equal(c.view.choice, 'camp')
  await b.act({ type: 'choose', turn, choice: 'camp' })
  assert.equal(b.view.phase, 'roundEnd')
  for (let stage = 2; stage <= DEFAULT_ROUNDS; stage++) {
    await b.act({ type: 'next' })
    assert.equal(b.view.stage, stage)
    await Promise.all([b, c].map(player => player.act({ type: 'choose', turn: b.view.turn, choice: 'camp' })))
  }
  await c.wait(v => v.phase === 'finished')
  assert.deepEqual(c.view.players, b.view.players)
  assert.ok(c.view.players.every(p => p.score > 0))
  await b.act({ type: 'lobby' })
  assert.equal(b.view.players.length, 2)
  assert.equal(b.view.phase, 'lobby')
  assert.ok(b.view.players.every(p => p.score === 0))
  await b.act({ type: 'leave' })
  await c.wait(v => v.host === v.me)
  await c.act({ type: 'leave' })
  assert.ok((await c.act({ type: 'join', code, profile })).error)
})

test('only the lobby host sets the game length, which survives reconnects, replays and lobby resets', async t => {
  const client = await setup(t, ['aqua'])
  const host = await client()
  const guest = await client()
  const { code } = await host.act({ type: 'create', profile })
  assert.equal(host.view.totalRounds, DEFAULT_ROUNDS)
  for (const totalRounds of [0, -1, 1.2, MAX_ROUNDS + 1, '3' as unknown as number]) {
    assert.ok((await host.act({ type: 'setRounds', totalRounds })).error)
  }
  assert.deepEqual(await host.act({ type: 'setRounds', totalRounds: MAX_ROUNDS }), {})
  const { token } = await guest.act({ type: 'join', code: code!, profile })
  assert.equal(guest.view.totalRounds, MAX_ROUNDS)
  assert.ok((await guest.act({ type: 'setRounds', totalRounds: 4 })).error)
  assert.deepEqual(await host.act({ type: 'setRounds', totalRounds: 1 }), {})
  await guest.wait(v => v.totalRounds === 1)
  await host.act({ type: 'start' })
  assert.ok((await host.act({ type: 'setRounds', totalRounds: 3 })).error)
  guest.socket.disconnect()
  const resumed = await client()
  await resumed.act({ type: 'resume', code: code!, token: token! })
  assert.equal(resumed.view.totalRounds, 1)
  for (let i = 0; i < 2; i++) {
    if (i) await host.act({ type: 'replay' })
    const turn = host.view.turn
    assert.equal(host.view.stage, 1)
    assert.equal(host.view.totalRounds, 1)
    assert.equal(host.view.players[0].score, 0)
    await Promise.all([host, resumed].map(p => p.act({ type: 'choose', turn, choice: 'camp' })))
    await Promise.all([host, resumed].map(p => p.wait(v => v.phase === 'finished' && v.turn === turn)))
  }
  await host.act({ type: 'lobby' })
  assert.equal(host.view.totalRounds, 1)
  assert.equal(host.view.phase, 'lobby')
})

test('solo practice validates and uses custom game length', async t => {
  const client = await setup(t)
  const solo = await client()
  assert.ok((await solo.act({ type: 'practice', profile, totalRounds: 0 })).error)
  await solo.act({ type: 'practice', profile, totalRounds: 3 })
  assert.equal(solo.view.totalRounds, 3)
  assert.equal(solo.view.phase, 'playing')
})

test('host can remove a member from the waiting room and the removed seat is closed', async t => {
  const client = await setup(t)
  const host = await client()
  const guest = await client()
  const late = await client()
  const { code } = await host.act({ type: 'create', profile })
  const joined = await guest.act({ type: 'join', code: code!, profile })
  await host.wait(v => v.players.length === 2)
  const guestId = guest.view.me
  const hostId = host.view.me
  assert.equal(host.view.host, hostId)
  assert.ok((await guest.act({ type: 'kick', id: hostId })).error)
  assert.ok((await host.act({ type: 'kick', id: hostId })).error)
  const kicked = new Promise<void>(resolve => guest.socket.once('kicked', () => resolve()))
  assert.deepEqual(await host.act({ type: 'kick', id: guestId }), {})
  await kicked
  await host.wait(v => v.players.length === 1)
  assert.ok(!host.view.players.some(p => p.id === guestId))
  assert.ok((await late.act({ type: 'resume', code: code!, token: joined.token! })).error)
  assert.ok((await guest.act({ type: 'leave' })).error)
})

test('room limit, adding and removing bots, and private solo practice', async t => {
  const client = await setup(t, ['pearls', 'spider'])
  const host = await client()
  const guest = await client()
  const created = await host.act({ type: 'create', profile })
  const code = created.code!
  for (let i = 0; i < 7; i++) await host.act({ type: 'addBot' })
  assert.equal(host.view.players.length, 8)
  assert.ok((await guest.act({ type: 'join', code, profile })).error)
  await host.act({ type: 'removeBot', id: host.view.players[1].id })
  const entry = await guest.act({ type: 'join', code, profile })
  assert.equal(entry.code, code)
  assert.equal(guest.view.players.length, 8)
  await guest.act({ type: 'leave' })
  await host.act({ type: 'leave' })
  const practice = await guest.act({ type: 'practice', profile })
  assert.equal(guest.view.players.filter(p => p.bot).length, 3)
  assert.equal(guest.view.deadline, 0)
  assert.ok((await host.act({ type: 'join', code: practice.code!, profile })).error)
  await guest.act({ type: 'choose', turn: guest.view.turn, choice: 'explore' })
  await guest.wait(v => v.path.length === 2)
})

test('six clients share trail, payouts and the next deck with one fewer hazard and one new relic', async t => {
  // Two real draws (7, 3) leave 1 + 3 after giving each of six players 1, just like a single 10.
  const connect = await setup(t, ['emerald', 'diamond', 'aqua', 'undead', 'spider', 'obsidian', 'undead'])
  const players = await Promise.all(Array.from({ length: 6 }, () => connect()))
  const host = players[0]
  const { code } = await host.act({ type: 'create', profile })
  for (const guest of players.slice(1)) await guest.act({ type: 'join', code: code!, profile })
  assert.deepEqual(await host.act({ type: 'start' }), {})
  await Promise.all(players.map(p => p.wait(v => v.phase === 'playing')))
  assert.equal(host.view.trail, 5)
  assert.equal(host.view.deckSize, 61)
  async function vote(leaving: number[] = []) {
    const turn = host.view.turn
    const active = players.filter(p => p.view.players.find(who => who.id === p.view.me)?.state === 'active')
    const replies = await Promise.all(active.map(p =>
      p.act({ type: 'choose', turn, choice: leaving.includes(players.indexOf(p)) ? 'camp' : 'explore' })))
    assert.ok(replies.every(r => !r.error))
    await Promise.all(players.map(p => p.wait(v => v.turn === turn + 1)))
    for (const p of players) {
      assert.deepEqual(p.view.players, host.view.players)
      assert.equal(p.view.trail, host.view.trail)
      assert.deepEqual(p.view.trailByCard, host.view.trailByCard)
      assert.deepEqual(p.view.path, host.view.path)
    }
  }
  await vote()
  await vote()
  await vote()
  assert.equal(host.view.trail, 9)
  assert.deepEqual(host.view.trailByCard, [5, 1, 3, 0])
  assert.ok(host.view.players.every(p => p.bag === 1))
  await vote([0, 1])
  assert.equal(host.view.trail, 1)
  assert.deepEqual(host.view.trailByCard, [1, 0, 0, 0, 0])
  assert.equal(host.view.path.at(-1), 'spider')
  assert.equal(host.view.phase, 'playing')
  await vote()
  assert.equal(host.view.trail, 4)
  assert.deepEqual(host.view.trailByCard, [1, 0, 0, 0, 0, 3])
  assert.deepEqual(host.view.players.map(p => p.bag), [0, 0, 2, 2, 2, 2])
  await vote()
  assert.equal(host.view.phase, 'roundEnd')
  assert.equal(host.view.disaster, 'undead')
  assert.deepEqual(host.view.players.map(p => p.score), [5, 5, 0, 0, 0, 0])
  assert.deepEqual(host.view.players.map(p => p.lost), [0, 0, 2, 2, 2, 2])
  await host.act({ type: 'next' })
  await Promise.all(players.map(p => p.wait(v => v.stage === 2)))
  for (const p of players) {
    assert.equal(p.view.deckSize, 61)
    assert.ok(p.view.history.some(line => line.includes('月光吊坠（8 分）') && line.includes('共 2 张神器卡')))
    assert.deepEqual(p.view.removedHazards, ['undead'])
    assert.equal(p.view.path.length, 1)
  }
})

test('shop mode floors practice and lobby rounds at eight without affecting classic mode',async t=>{
  const client=await setup(t,['pearls'])
  const host=await client(), guest=await client(), solo=await client()
  const {code}=await host.act({type:'create',profile})
  await host.act({type:'setRounds',totalRounds:3})
  await guest.act({type:'join',code:code!,profile})
  await host.act({type:'setShop',enabled:true})
  await guest.wait(v=>v.shop===true&&v.totalRounds===8)
  assert.equal(host.view.totalRounds,8)
  assert.ok((await host.act({type:'setRounds',totalRounds:7})).error)
  assert.deepEqual(await host.act({type:'setRounds',totalRounds:10}),{})
  await host.act({type:'setShop',enabled:false})
  assert.equal(host.view.totalRounds,10)
  assert.deepEqual(await host.act({type:'setRounds',totalRounds:1}),{})
  await host.act({type:'start'})
  const turn=host.view.turn
  await Promise.all([host,guest].map(p=>p.act({type:'choose',turn,choice:'camp'})))
  await host.wait(v=>v.phase==='finished')
  await host.act({type:'setShop',enabled:true})
  assert.equal(host.view.totalRounds,1)
  await host.act({type:'replay'})
  assert.equal(host.view.totalRounds,8)
  assert.equal(host.view.market?.held.length,0)
  await solo.act({type:'practice',profile,shop:true,totalRounds:2})
  assert.equal(solo.view.totalRounds,8)
})
