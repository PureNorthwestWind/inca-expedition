import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import sirv from 'sirv'
import { attachRooms } from './rooms.ts'

const port = Number(process.env.PORT || 5173)
const host = process.env.HOST || '0.0.0.0'
const dev = process.argv.includes('--dev')
const networks = Object.values(networkInterfaces()).flat()
  .filter(i => i && i.family === 'IPv4' && !i.internal)
  .map(i => `http://${i!.address}:${port}`)

if (!dev && !existsSync('dist/index.html')) {
  const { build } = await import('vite')
  await build()
}
const http = createServer()
const files = dev
  ? (await import('vite')).createServer({ server: { middlewareMode: true, ws: { server: http } } })
      .then(vite => vite.middlewares)
  : sirv('dist', { etag: true })
const serve = await files
http.on('request', (req, res) => {
  // Only the local host needs a LAN address for its invitation links.
  if (req.url === '/local-invite') {
    const ip = req.socket.remoteAddress
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
    res.end(ip === '127.0.0.1' || ip === '::1' ? networks[0] ?? '' : '')
    return
  }
  serve(req, res)
})
attachRooms(http)
http.listen(port, host, () => {
  console.log(`印加秘境   http://localhost:${port}`)
  if (host === '0.0.0.0') for (const address of networks) console.log(`局域网     ${address}`)
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    const browser = spawn('explorer.exe', [`http://localhost:${port}/`], { windowsHide: true })
    browser.on('error', () => console.log('请用浏览器打开上面的本机网址。'))
  }
})
