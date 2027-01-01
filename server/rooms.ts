import { randomInt, randomUUID } from 'node:crypto'
import type { Server as HttpServer } from 'node:http'
import { Server, type Socket } from 'socket.io'
import { AVATARS, MAX_PLAYERS, MAX_ROUNDS, minRounds, roundsForMode } from '../shared/game.ts'
import type { Action, Player, Profile, Result, ToClient, ToServer } from '../shared/game.ts'
import { active, beginStage, botChoice, choose, emptyBoard, expeditionDeck, newPlayer, resetGame, settle } from './engine.ts'
import type { Game } from './engine.ts'

import { expire, finalAccounts, marketView, restriction, shopDone, trade } from './shop.ts'

type Client = Socket<ToServer, ToClient>
type Seat = { player: Player; secret: string; socket?: Client; offlineAt?: number }
type Room = Game & {
  code: string
  host: string
  solo: boolean
  seats: Map<string, Seat>
  emptySince?: number
  botAt: number
}
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const HOST_GRACE_MS = 5000

function validateRounds(count: number, shop = false) {
  const min = minRounds(shop)
  if (!Number.isInteger(count) || count < min || count > MAX_ROUNDS) {
    throw new Error(`每局回合数须为 ${min} 到 ${MAX_ROUNDS} 之间的整数`)
  }
  return count
}

function profile(input: Profile, players: Player[]) {
  const base = typeof input?.name === 'string' ? input.name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : ''
  if (!base || [...base].length > 10) throw new Error('请输入 1 到 10 个字的昵称')
  let name = base
  for (let i = 2; players.some(p => p.name === name); i++) {
    name = [...base].slice(0, 9).join('') + i
  }
  const avatar = Number.isInteger(input.avatar) && AVATARS[input.avatar] ? input.avatar : 0
  return { name, avatar }
}

function addBot(room: Room) {
  if (room.players.length >= MAX_PLAYERS) throw new Error('房间已满')
  const avatar = AVATARS.findIndex((_, i) => !room.players.some(p => p.avatar === i))
  room.players.push(newPlayer(profile({ name: AVATARS[avatar], avatar }, room.players), true))
}

function send(room: Room) {
  for (const { player, socket } of room.seats.values()) {
    if (!socket) continue
    socket.emit('view', {
      ...room.board, code: room.code, host: room.host, solo: room.solo, players: room.players,
      me: player.id, market: marketView(room,player), choice: room.decisions.get(player.id), sentAt: Date.now(),
    })
  }
}

function continuePlay(room: Room) {
  if (!settle(room, room.solo)) return
  // When the last human returns, let spectators see the payouts before bots move on.
  room.botAt = active(room).some(p => !p.bot)
    ? Date.now() + 1350
    : (room.animationEnd ?? Date.now()) + 430
}

function updateHost(room: Room) {
  const connected = [...room.seats.values()].filter(s => s.socket)
  if (connected.length === 0) room.emptySince ??= Date.now()
  else {
    room.emptySince = undefined
    const host = room.seats.get(room.host)
    if (!host || (host.offlineAt && Date.now() - host.offlineAt >= HOST_GRACE_MS)) {
      room.host = connected[0].player.id
    }
  }
}

function removePlayer(room: Room, p: Player) {
  room.seats.delete(p.id)
  if (room.board.phase === 'lobby') room.players = room.players.filter(other => other !== p)
  else {
    p.left = true
    p.online = false
    p.bag = 0
    p.state = 'lost'
    room.decisions.delete(p.id)
    continuePlay(room)
  }
  updateHost(room)
}

function processAction(room: Room, p: Player, action: Action, deal: typeof expeditionDeck) {
  const b = room.board
  if (action.type === 'trade') {
    trade(room,p,action)
    if(action.op==='respond')continuePlay(room)
    if(b.phase==='roundEnd' && shopDone(room))advance(room,deal)
    return
  }
  if (action.type === 'choose') {
    if (b.deadline && Date.now() >= b.deadline) throw new Error('本次选择时间已到')
    choose(room, p, action.turn, action.choice)
    continuePlay(room)
    return
  }
  if (p.id !== room.host) throw new Error('只有房主可以执行此操作')
  if ((b.phase === 'lobby'||b.phase === 'finished') && action.type === 'setShop') {
    b.shop=action.enabled===true
    // The scoreboard still describes the completed game until reset.
    if (b.phase === 'lobby') b.totalRounds = roundsForMode(b.totalRounds, b.shop)
    return
  }
  if (b.phase === 'lobby' && action.type === 'setRounds') {
    b.totalRounds = validateRounds(action.totalRounds, b.shop)
    return
  }
  if (b.phase === 'lobby' && action.type === 'addBot') return addBot(room)
  if (b.phase === 'lobby' && action.type === 'removeBot') {
    room.players = room.players.filter(other => !other.bot || other.id !== action.id)
    return
  }
  if (b.phase === 'finished' && action.type === 'lobby' && !room.solo) return resetGame(room)

  if ((b.phase === 'lobby' && action.type === 'start') ||
      (b.phase === 'finished' && action.type === 'replay')) {
    if (room.players.filter(other => other.online && !other.left).length < 2) {
      throw new Error('至少需要两位探险家，可以添加电脑玩家')
    }
    resetGame(room)
  } else if (!(b.phase === 'roundEnd' && !b.shop && action.type === 'next')) {
    throw new Error('当前无法执行该操作')
  }
  beginStage(room, room.solo, deal)
  room.botAt = Date.now() + 1100
}

function advance(room:Room,deal:typeof expeditionDeck) {
  if(room.board.stage===room.board.totalRounds)return finalAccounts(room)
  beginStage(room,room.solo,deal)
  room.botAt=Date.now()+1100
}

export function attachRooms(http: HttpServer, deal = expeditionDeck) {
  const io = new Server<ToServer, ToClient>(http, {
    serveClient: false, maxHttpBufferSize: 8192, pingInterval: 10000, pingTimeout: 12000,
  })
  const rooms = new Map<string, Room>()
  const memberships = new Map<Client, { room: Room; seat: Seat }>()

  function create(solo: boolean, totalRounds?: number) {
    let code: string
    do {
      code = Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('')
    } while (rooms.has(code))
    const room: Room = {
      code, host: '', solo, players: [], deck: [], board: emptyBoard(totalRounds), botAt: 0,
      seats: new Map(), decisions: new Map(),
    }
    rooms.set(code, room)
    return room
  }

  function sit(socket: Client, room: Room, seat: Seat): Result {
    if (seat.socket && seat.socket !== socket) {
      memberships.delete(seat.socket)
      seat.socket.emit('replaced')
    }
    memberships.set(socket, { room, seat })
    seat.player.online = true
    seat.socket = socket
    seat.offlineAt = undefined
    room.seats.set(seat.player.id, seat)
    updateHost(room)
    send(room)
    return { code: room.code, token: seat.secret }
  }

  function handle(socket: Client, action: Action): Result {
    const current = memberships.get(socket)
    if (current) {
      const { room, seat } = current
      if (action.type === 'leave') {
        memberships.delete(socket)
        removePlayer(room, seat.player)
        if (!room.seats.size) rooms.delete(room.code)
      } else if (action.type === 'kick') {
        if (seat.player.id !== room.host) throw new Error('只有房主可以执行此操作')
        if (room.board.phase !== 'lobby') throw new Error('只能在大厅移除成员')
        if (action.id === room.host) throw new Error('不能移除房主')
        const target = room.seats.get(action.id)
        if (!target) throw new Error('该成员已离开房间')
        if (target.socket) {
          memberships.delete(target.socket)
          target.socket.emit('kicked')
        }
        removePlayer(room, target.player)
      } else {
        processAction(room, seat.player, action, deal)
      }
      send(room)
      return {}
    }

    if (action.type === 'create' || action.type === 'practice') {
      const p = newPlayer(profile(action.profile, []))
      const solo = action.type === 'practice'
      const room = create(solo, solo && action.totalRounds !== undefined ? validateRounds(action.totalRounds) : undefined)
      room.players.push(p)
      if (room.solo) {
        room.board.shop=action.type==='practice' && action.shop===true
        for (let i = 0; i < 3; i++) addBot(room)
        beginStage(room, true, deal)
        room.botAt = Date.now() + 1100
      }
      return sit(socket, room, { player: p, secret: randomUUID() })
    }
    if (action.type === 'resume' || action.type === 'join') {
      const code = String(action.code).trim().toUpperCase()
      const room = rooms.get(code)
      if (action.type === 'resume') {
        const seat = room && [...room.seats.values()].find(s => s.secret === action.token)
        if (!room || !seat) throw new Error('原房间已失效，请重新加入')
        return sit(socket, room, seat)
      }
      if (!room || room.solo) throw new Error('未找到房间，请检查四位房间号')
      if (room.board.phase !== 'lobby') throw new Error('这间房的探险已经开始')
      if (room.players.length >= MAX_PLAYERS) throw new Error('房间已满，请换一个房间')
      const p = newPlayer(profile(action.profile, room.players))
      room.players.push(p)
      return sit(socket, room, { player: p, secret: randomUUID() })
    }
    throw new Error('请先加入房间')
  }

  io.on('connection', socket => {
    let last = 0
    let count = 0
    socket.on('action', (action, reply) => {
      if (typeof reply !== 'function') return
      if (Date.now() - last > 1000) { last = Date.now(); count = 0 }
      if (++count > 14) return reply({ error: '操作太快，请稍后重试' })
      try {
        reply(handle(socket, action))
      } catch (error) {
        reply({ error: error instanceof Error ? error.message : '操作失败，请重试' })
      }
    })
    socket.on('disconnect', () => {
      const current = memberships.get(socket)
      if (!current) return
      const { seat, room } = current
      memberships.delete(socket)
      seat.socket = undefined
      seat.offlineAt = Date.now()
      seat.player.online = false
      updateHost(room)
      send(room)
    })
  })

  // A single clock owns timeouts and bot decisions, including rooms with no active human.
  const timer = setInterval(() => {
    const now = Date.now()
    for (const room of rooms.values()) {
      if (room.emptySince) {
        if (now - room.emptySince > 300000) rooms.delete(room.code)
        continue
      }
      let changed = false
      if (room.seats.get(room.host)?.offlineAt) {
        const previous = room.host
        updateHost(room)
        changed = previous !== room.host
      }
      if (room.board.phase === 'lobby') {
        for (const s of room.seats.values()) {
          if (s.offlineAt && now - s.offlineAt > 60000) {
            removePlayer(room, s.player)
            changed = true
          }
        }
      }
      if(room.board.shop && room.board.phase==='roundEnd' && shopDone(room)){
        advance(room,deal)
        changed=true
      }
      if (room.board.phase === 'playing') {
        const { deadline, turn } = room.board
        if (room.dlc?.step && deadline && now>=deadline) {
          expire(room)
          changed=true
        }
        for (const p of active(room)) {
          if (p.picked) continue
          const forced=room.dlc && restriction(room,p)
          if (p.bot && now >= room.botAt) choose(room, p, turn, forced?'explore':botChoice(room, p))
          else if (deadline && now >= deadline) choose(room, p, turn, forced?'explore':'camp')
          else continue
          changed = true
        }
        if (changed) continuePlay(room)
      }
      if (changed) send(room)
    }
  }, 200)
  timer.unref()
  http.on('close', () => clearInterval(timer))
  return io
}
