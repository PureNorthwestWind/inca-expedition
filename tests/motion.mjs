// A controlled game on an ephemeral local server. No test deck can be supplied by a client.
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { io } from 'socket.io-client'
import sirv from 'sirv'
import { attachRooms } from '../server/rooms.ts'
import { expeditionDeck } from '../server/engine.ts'

const serve = sirv(process.env.TEST_DIST || 'dist')
const server = createServer((req, res) => req.url === '/local-invite' ? res.end('') : serve(req, res))
const stack = ['hoard', 'cup', 'undead', 'sunstone', 'emerald', 'teal', 'rocks', 'peridot', 'garnet', 'undead']
const rooms = attachRooms(server, board => {
  const deck = expeditionDeck(board)
  const first = board.stage === 1 ? stack : board.stage === 2 ? ['pearls'] : ['emerald', 'emerald']
  for (const id of first) {
    const i = deck.indexOf(id)
    assert.notEqual(i, -1)
    deck.splice(i, 1)
  }
  return [...first, ...deck]
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const errors = []
const peers = []
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const wait = (p, selector) => p.locator(selector).first().waitFor()
const snap = async (p, name) => {
  if (process.env.CAPTURE) await p.screenshot({ path: `.qa/motion-${name}.png`, fullPage: true })
}
const ready = (p, n) => wait(p, `.board[data-beat="ready"] .route-step.latest:nth-child(${n})`)
async function player(name, avatar, mobile) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
    isMobile: mobile, hasTouch: mobile, reducedMotion: 'no-preference',
  })
  p.setDefaultTimeout(7500)
  p.on('pageerror', err => errors.push(String(err)))
  p.on('response', r => { if (r.status() >= 400) errors.push(r.url()) })
  await p.goto(base)
  await click(p, '编辑探险家档案')
  await p.locator('.avatars button').nth(avatar).click()
  await p.getByLabel('探险家昵称').fill(name)
  await click(p, '保存档案')
  return p
}

// Sample the real painted elements, including intermediate positions and bag values.
async function observe(p) {
  await p.evaluate(() => {
    window.framesSeen = []
    let initialIds
    function frame() {
      const el = document.querySelector('.board')
      if (el) {
        const center = selector => {
          const rect = el.querySelector(selector)?.getBoundingClientRect()
          return rect ? Math.round(rect.left + rect.width / 2) : null
        }
        const pawn = el.querySelector('.latest .pawn')
        const roster = [...el.querySelectorAll('.team-row')]
        initialIds ??= roster.map(row => row.dataset.player)
        // Track the same recipients through UI reordering.
        const seats = initialIds.map(id => roster.find(row => row.dataset.player === id))
        const flights = [...el.querySelectorAll('.gem-flight')]
        const diamond = flights[0]?.getBoundingClientRect()
        window.framesSeen.push({
          beat: el.dataset.beat, n: el.querySelectorAll('.route-step').length,
          paid: !!el.dataset.landed,
          bags: seats.map(s => Number(s.querySelector('.bag-value').textContent)),
          bank: seats.map(s => Number(s.querySelector('.bank-slot b').textContent)),
          trail: Number(el.querySelector('.supplies .trail b').textContent),
          remainder: [...el.querySelectorAll('.gem-cache')].map(g => Number(g.dataset.count)),
          sources: [...new Set(flights.map(g => g.dataset.from))],
          amounts: seats.map(s => flights.filter(g => g.dataset.to === s.dataset.player)
            .reduce((n, g) => n + Number(g.dataset.amount), 0)),
          gemY: diamond && Math.round(diamond.y + diamond.height / 2),
          arrows: el.querySelector('.route-nav') !== null,
          flown: center('.flight'), going: center('.return-flight'), pawn: center('.latest .pawn'),
          opacity: pawn ? Number(getComputedStyle(pawn).opacity) : null,
          bag: Number(el.querySelector('.my-bag').textContent),
          safe: Number(seats[1].querySelector('.bank-slot b').textContent),
          secondX: Math.round(seats[1].getBoundingClientRect().left),
          order: roster.map(row => initialIds.indexOf(row.dataset.player)),
          matched: el.querySelectorAll('.route-step.matched').length,
        })
      }
      if (!document.querySelector('.results')) requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
}

try {
  const [a, b] = await Promise.all([player('阿洛', 0, false), player('米娅', 3, true)])
  await click(a, '创建房间')
  await a.getByLabel('每局回合数').selectOption('3')
  const code = await a.locator('.room-code strong').innerText()
  await click(b, '加入房间')
  await b.getByLabel('四位房间号').fill(code)
  await click(b, '进入房间')
  await wait(b, '.lobby')
  assert.match(await b.locator('.round-select').textContent(), /共 3 回合/)
  assert.equal(await b.locator('.round-select select').count(), 0)
  for (const [name, avatar] of [['老乔',2],['伊娜',1],['里昂',4],['小岚',5],['绒绒',6],['花斑',7]]) {
    const client = io(base, { transports: ['websocket'], forceNew: true })
    const peer = { client }
    peers.push(peer)
    client.on('view', view => { peer.view = view })
    const result = await client.timeout(4000).emitWithAck('action', { type: 'join', code, profile: { name, avatar } })
    assert.equal(result.code, code)
  }
  await observe(a)
  await wait(a, '.seat:nth-child(8) b')
  await click(a, '开始探险')
  const pages = [a,b]
  if (process.env.CAPTURE) {
    await wait(a, '.board[data-beat=share] .gem-flight')
    await a.waitForTimeout(315)
    await Promise.all([snap(a, 'share'), snap(b, 'share-phone')])
  }
  for (let n = 1; n <= stack.length - 1; n++) {
    await Promise.all(pages.map(p => ready(p, n)))
    const count = n > 3 ? 7 : 8
    for (const p of pages) {
      assert.equal(await p.locator('.latest .pawn').count(), count)
      assert.equal(await p.locator('.pawn').count(), count)
      assert.equal(await p.locator('.path button').count(), n)
      assert.equal(await p.locator('.drawn img').getAttribute('src'), '/art/cards/' + stack[n-1] + '.webp')
      assert.equal(await p.evaluate(() => document.body.scrollWidth <= innerWidth), true)
    }
    if (n === 3) {
      for (const p of pages) {
        assert.equal(await p.locator('.route-step:first-child .gem-cache b').textContent(), '1')
        assert.ok(await p.locator('.team-row:last-child .bank-slot').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight))
      }
      await snap(a, 'party')
      await snap(b, 'phone')
      await click(b, '返回营地')
      await wait(b, '.waiting')
      assert.equal(await a.locator('.return-flight').count(), 0)
      assert.equal(await a.locator('.withdrawn').count(), 0)
      assert.equal(await a.locator('.pawn').count(), 8)
    } else if (n < 3) await click(b, '继续探索')
    if (n === 4) {
      assert.equal(await a.locator('.gem-cache').count(), 1)
      assert.equal(await a.locator('.latest .gem-cache b').textContent(), '6')
      assert.equal(await b.locator('.decision-label b').nth(1).innerText(), '8')
      assert.equal(await b.locator('.pawn.self').count(), 0)
      assert.equal(await a.locator('.retrieved').count(), 1)
      for (const p of pages) {
        assert.equal(await p.locator('.team-row:first-child .player-name b').textContent(), '米娅')
        assert.match(await p.locator('.team-row:first-child .withdrawn').textContent(), /已撤离/)
        assert.equal(await p.locator('.withdrawn').count(), 1)
        assert.equal(await p.locator('.team-row:first-child .bank-slot b').textContent(), '8')
      }
      await Promise.all([snap(a, 'withdrawn'), snap(b, 'withdrawn-phone')])
    }
    if (n === 9) {
      await snap(a, 'long')
      const strip = a.locator('.route-scroll')
      const left = () => strip.evaluate(el => el.scrollLeft)
      const before = await left()
      const box = await strip.boundingBox()
      assert.ok(before > 150)
      await a.mouse.move(box.x + 40, box.y + box.height / 2)
      await a.mouse.down()
      await a.mouse.move(box.x + 415, box.y + box.height / 2, { steps: 18 })
      await a.mouse.up()
      assert.ok(await left() < before - 140)
      assert.equal(await a.locator('dialog[open]').count(), 0)
      await snap(a, 'pan')
      await click(a, '回到最新一张')
      await a.waitForFunction(() => {
        const strip = document.querySelector('.route-scroll')
        return strip.scrollWidth - strip.clientWidth - strip.scrollLeft < 2
      })
      await a.locator('.route-step.latest').click()
      await wait(a, '.detail')
      await click(a, '关闭')
      const touch = await b.context().newCDPSession(b)
      const track = b.locator('.route-scroll')
      const start = await track.evaluate(el => el.scrollLeft)
      const bounds = await track.boundingBox()
      const y = bounds.y + bounds.height / 2
      for (let x = 112; x < 320; x += 15) {
        await touch.send('Input.dispatchTouchEvent', { type: x === 112 ? 'touchStart' : 'touchMove', touchPoints: [{ x, y }] })
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await b.waitForTimeout(150)
      assert.ok(await track.evaluate(el => el.scrollLeft) < start - 70)
      assert.equal(await b.locator('dialog[open]').count(), 0)
      await click(b, '回到最新一张')
    }
    await Promise.all(peers.map(({client,view}, i) => client.timeout(4000).emitWithAck('action', {
      type: 'choose', turn: view.turn, choice: n === 9 && i < 2 ? 'camp' : 'explore',
    })))
    await click(a, '继续探索')
    if (n === 9) {
      await wait(a, '.board[data-beat=collect] .gem-flight')
      assert.ok(await b.locator('.gem-flight[data-from=trail]').count() > 0, 'off-screen cards use the trail counter')
      if (process.env.CAPTURE) {
        await a.waitForTimeout(315)
        await Promise.all([snap(a, 'collect'), snap(b, 'collect-phone')])
      }
      await wait(a, '.board[data-beat=retreat]')
      assert.equal(await a.locator('.return-flight').count(), 2)
      await wait(a, '.board[data-beat=bank] .gem-flight')
      if (process.env.CAPTURE) {
        await a.waitForTimeout(215)
        await snap(a, 'bank')
      }
      await wait(a, '.board[data-beat=deal]')
      assert.equal(await a.locator('.flight-back').count(), 1)
      await wait(a, '.board[data-beat=danger]')
      assert.equal(await a.locator('.matched').count(), 2)
      assert.equal(await a.locator('.pawn').count(), 5)
      await snap(a, 'alarm')
    }
  }
  await Promise.all(pages.map(p => wait(p, '.results')))
  const frames = await a.evaluate(() => window.framesSeen)
  const order = frames.map(f => f.beat).filter((s,i,all) => !i || s !== all[i-1])
  assert.deepEqual(order.slice(-7), ['collect','retreat','bank','deal','advance','danger','loss'])
  const during = (n, beat) => frames.filter(f => f.n === n && f.beat === beat)
  const split = during(1, 'share')
  assert.ok(split.at(-1).gemY - split[0].gemY > 240)
  assert.deepEqual(split[0].amounts, Array(8).fill(2))
  assert.deepEqual(split[0].remainder, [1])
  assert.ok(split.every(f => f.bags.every(n => n === (f.paid ? 2 : 0))))
  assert.ok(during(1, 'advance').every(f => f.bag === 0))
  assert.equal(during(5, 'share').length, 0, 'no share for a 5 with 7 players')
  assert.deepEqual(during(5, 'ready')[0].remainder, [6, 5])
  assert.deepEqual(during(6, 'share')[0].amounts, [1,0,1,1,1,1,1,1])
  const single = during(3, 'collect')
  assert.deepEqual(single[0].amounts, [0,1,0,0,0,0,0,0])
  assert.ok(during(3, 'retreat').every(f => f.bags[1] === 3 && f.safe === 0 && f.trail === 0))
  assert.deepEqual(during(3, 'bank')[0].amounts, [0,8,0,0,0,0,0,0])
  assert.ok(during(3, 'bank').every(f => f.paid ? f.safe === 8 && f.bags[1] === 0 : f.safe === 0 && f.bags[1] === 3))
  assert.ok(new Set(during(4, 'deal').map(f => f.secondX)).size > 3, 'the first return moves smoothly into the lead')
  assert.deepEqual(during(4, 'ready')[0].order, [1,0,2,3,4,5,6,7])
  const collected = during(9, 'collect')
  assert.deepEqual(collected[0].amounts, [0,0,8,8,0,0,0,0])
  assert.deepEqual(collected[0].sources.sort(), ['4','5','6','8'])
  assert.deepEqual(collected[0].remainder, [6,5,4,1])
  assert.equal(collected.at(-1).trail, 0)
  assert.deepEqual(collected.at(-1).remainder, [])
  assert.deepEqual(during(9, 'retreat')[0].bags, [8,0,16,16,8,8,8,8])
  assert.deepEqual(during(9, 'bank').at(-1).bank, [0,8,16,16,0,0,0,0])
  console.log('Gem motion passed. Checked card sources, eight destinations, partial draws, group pickup, relic and camp scores.')
  assert.ok(frames.filter(f => f.n < 6).every(f => !f.arrows), 'a short route should stay centered without arrows while dealing')
  const end = frames.filter(f => f.n === 10)
  const dealt = end.filter(f => f.beat === 'deal')
  const walking = end.filter(f => f.beat === 'advance')
  const returning = frames.filter(f => f.n === 9 && f.beat === 'retreat')
  const loss = end.filter(f => f.beat === 'loss')
  assert.ok(dealt.at(-1).flown - dealt[0].flown > 300)
  assert.ok(walking.at(-1).pawn - walking[0].pawn > 70)
  assert.ok(returning[0].going - returning.at(-1).going > 350)
  assert.ok(dealt.every(f => f.matched === 0))
  assert.ok(end.filter(f => f.beat !== 'loss').every(f => f.bag === 8))
  assert.ok(new Set(loss.map(f => f.bag)).size > 3)
  assert.equal(loss.at(-1).bag, 0)
  assert.equal(loss.at(-1).opacity, 0)
  assert.ok(end.every(f => f.safe === 8))
  assert.deepEqual(end.at(-1).order, [2,3,1,0,4,5,6,7])
  assert.equal(await a.locator('.podium').count(), 0)
  assert.deepEqual(await a.locator('.ranks > div > b').allTextContents(), await b.locator('.ranks > div > b').allTextContents())
  console.log('Motion passed: private voting, 8 avatars, mouse and touch scroll, retreat, draw/flip, movement, double hazard, loss', [...new Set(loss.map(f => f.bag))])
  await click(a, '下次远征')
  await Promise.all(pages.map(p => ready(p, 1)))
  assert.equal(await a.locator('.withdrawn').count(), 0)
  assert.deepEqual(await a.locator('.team-row .bank-slot b').allTextContents(), ['16','16','8','0','0','0','0','0'])
  await Promise.all(peers.map(({client,view}) => client.timeout(4000).emitWithAck('action', { type: 'choose', turn: view.turn, choice: 'camp' })))
  await Promise.all(pages.map(p => click(p, '返回营地')))
  await wait(a, '.board[data-beat=retreat]')
  assert.equal(await a.locator('.return-flight').count(), 8)
  await wait(a, '.results')
  assert.equal(await a.locator('.last-hazard').count(), 0)
  await click(a, '下次远征')
  for (let n = 1; n <= 2; n++) {
    await Promise.all(pages.map(p => ready(p, n)))
    assert.deepEqual(await a.locator('.gem-cache b').allTextContents(), Array(n).fill('5'))
    const choice = n === 1 ? 'explore' : 'camp'
    await Promise.all(peers.map(({client,view}) => client.timeout(4000).emitWithAck('action', { type: 'choose', turn: view.turn, choice })))
    await Promise.all(pages.map(p => click(p, n === 1 ? '继续探索' : '返回营地')))
  }
  await wait(a, '.board[data-beat=retreat]')
  assert.deepEqual(await a.locator('.bag-value').allTextContents(), Array(8).fill('1'))
  assert.equal(await a.locator('.route-step:first-child .gem-cache b').textContent(), '2')
  assert.equal(await a.locator('.latest .gem-cache').count(), 0)
  await wait(a, '.board[data-beat=bank]')
  await Promise.all(pages.map(p => wait(p, '.finale')))
  for (const p of pages) {
    assert.deepEqual(await p.locator('.prize-score b').allTextContents(), ['17','17','9'])
    assert.deepEqual(await p.locator('.plinth span').allTextContents(), ['1','1','3'])
    assert.deepEqual(await p.locator('.finishers .place').allTextContents(), Array(5).fill('4'))
    assert.deepEqual(await p.locator('.final-score b').allTextContents(), Array(5).fill('1'))
    assert.equal(await p.locator('.winner-crown').count(), 2)
    assert.equal(await p.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  }
  assert.ok(await a.locator('.prize').first().evaluate(el => el.getAnimations().some(anim => anim.animationName === 'ascend')))
  if (process.env.CAPTURE) {
    await a.waitForTimeout(1750)
    await Promise.all([snap(a, 'awards'), snap(b, 'awards-phone')])
  }
  await click(a, '查看末轮明细与记录')
  assert.deepEqual(await a.locator('dialog .ranks > div > b').allTextContents(), ['17','17','9','1','1','1','1','1'])
  await click(a, '关闭')
  assert.deepEqual(errors, [])
  console.log('All-camp return passed. No browser errors.')
} finally {
  for (const { client } of peers) client.close()
  await browser.close()
  await rooms.close()
}
