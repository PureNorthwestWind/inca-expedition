import { useEffect, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import type { Action, Profile, Result, ToClient, ToServer, View } from '../shared/game'

export type Send = (action: Action) => Promise<boolean>
const socket: Socket<ToClient, ToServer> = io({ autoConnect: false, reconnectionDelayMax: 3000 })
const SESSION = 'inca-seat'
const PROFILE = 'inca-profile'

export function getProfile(): Profile {
  const value = localStorage.getItem(PROFILE)
  if (value) return JSON.parse(value)
  return { name: '探险家' + Math.floor(1000 + 9000 * Math.random()), avatar: 0 }
}

// The auto-generated name is only a placeholder. Ask for a real nickname before
// a new player enters a room, while players who already renamed keep their name.
export function needsName(profile: Profile) {
  return /^探险家\d{4}$/.test(profile.name)
}

export function saveProfile(profile: Profile) {
  localStorage.setItem(PROFILE, JSON.stringify(profile))
}

function request(action: Action): Promise<Result> {
  if (!socket.connected) return Promise.reject(new Error('正在连接探险服务器，请稍后重试'))
  return socket.timeout(8000).emitWithAck('action', action)
}

export function useGame(notice: (text: string) => void) {
  const [view, setView] = useState<View | null>(null)
  const [status, setStatus] = useState<'ready' | 'waiting' | 'offline'>('waiting')
  const [pending, setPending] = useState(false)
  function forget() {
    sessionStorage.removeItem(SESSION)
    setView(null)
  }
  useEffect(() => {
    async function connected() {
      const raw = sessionStorage.getItem(SESSION)
      if (raw) {
        try {
          const { token, code } = JSON.parse(raw)
          const result = await request({ type: 'resume', token, code })
          if (result.error) {
            forget()
            notice(result.error)
          }
        } catch {
          if (socket.connected) socket.disconnect().connect()
          return
        }
      }
      setStatus('ready')
    }
    socket.on('connect', connected)
    socket.on('connect_error', () => setStatus('offline'))
    socket.on('disconnect', () => setStatus('offline'))
    socket.on('replaced', () => {
      forget()
      notice('你的座位已在另一个页面打开')
    })
    socket.on('kicked', () => {
      forget()
      notice('你已被房主移出房间')
    })
    socket.on('view', data => {
      // Render the server's countdown even when the player's clock is ahead or behind.
      if (data.deadline) data.deadline += Date.now() - data.sentAt
      setView(data)
    })
    socket.connect()
    return () => { socket.removeAllListeners(); socket.disconnect() }
  }, [notice])

  const send: Send = async action => {
    if (pending) return false
    setPending(true)
    try {
      const result = await request(action)
      if (result.error) { notice(result.error); return false }
      if (result.token) {
        sessionStorage.setItem(SESSION, JSON.stringify(result))
        if (location.search) window.history.replaceState(null, '', location.pathname)
      }
      if (action.type === 'leave') forget()
      return true
    } catch {
      notice('网络连接中断，正在重连')
      return false
    } finally {
      setPending(false)
    }
  }
  return { view, status, send, pending }
}

// A short filtered noise envelope, like a page flick or a card landing on the table.
let ctx: AudioContext | undefined
export function effect(flip = false) {
  if (localStorage.getItem('inca-muted') === '1' || !window.AudioContext) return
  ctx ??= new AudioContext()
  const t = ctx.currentTime
  const duration = flip ? 0.23 : 0.08
  const sound = ctx.createBufferSource()
  sound.buffer = ctx.createBuffer(1, ctx.sampleRate * duration, ctx.sampleRate)
  const data = sound.buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.setValueAtTime(flip ? 900 : 1500, t)
  filter.frequency.exponentialRampToValueAtTime(flip ? 4000 : 250, t + duration)
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.001, t)
  gain.gain.exponentialRampToValueAtTime(flip ? 0.17 : 0.23, t + (flip ? 0.095 : 0.006))
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration)
  sound.connect(filter).connect(gain).connect(ctx.destination)
  sound.start()
}

export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // LAN HTTP pages lack the async clipboard API.
    const el = document.createElement('textarea')
    el.value = text
    el.style.cssText = 'position:fixed;opacity:0;left:0;top:0'
    const target = document.querySelector('dialog[open]:last-of-type') ?? document.body
    target.append(el)
    el.select()
    try { return document.execCommand('copy') } finally { el.remove() }
  }
}
