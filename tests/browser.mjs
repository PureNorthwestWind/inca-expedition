// Run against a running production server. Override BROWSER_CHANNEL or GAME_URL as needed.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { CARD_IDS, STAGES } from '../shared/game.ts'

const url = process.env.GAME_URL || 'http://127.0.0.1:5173'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const log = []
const relicValues = [5, 8, 10, 12, 15]
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const wait = (p, selector) => p.locator(selector).first().waitFor()
const snap = async (p, file) => {
  if (!process.env.CAPTURE) return
  await p.waitForTimeout(480)
  await p.screenshot({ path: `.qa/${file}.png`, fullPage: true })
}

async function player(width, height, name, avatar) {
  const p = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(5500)
  p.on('pageerror', err => log.push(err.message))
  p.on('response', resp => { if (resp.status() >= 400) log.push(resp.status() + ' ' + resp.url()) })
  await p.goto(url)
  await wait(p, '.home')
  await click(p, '编辑探险家档案')
  await click(p, avatar)
  await p.getByLabel('探险家昵称').fill(name)
  await click(p, '保存档案')
  assert.equal(await p.locator('.profile-name').textContent(), name)
  return p
}

try {
  const [a,b] = await Promise.all([player(1366, 768, '木棉', '阿洛'), player(390, 844, '花火', '米娅')])
  await click(a, '游戏规则')
  await wait(a, '.rules')
  assert.ok((await a.locator('.rules').innerText()).includes('第二次'))
  assert.match(await a.locator('.rules').innerText(), /每轮有 45 张宝藏卡.*5、7、11 点各 6 张/)
  assert.match(await a.locator('.rules').innerText(), /下一轮重新洗匀全部 45 张宝藏卡/)
  assert.match(await a.locator('.rules').innerText(), /新增 1 张神器卡，分值依次为 5、8、10、12、15 分/)
  await snap(a, 'rules')
  await a.locator('.rule-example summary').click()
  for (let i = 0; i < 6; i++) await click(a, '下一步')
  assert.match(await a.locator('.example-content').innerText(), /僵尸剩 2 张/)
  await click(a, '从头看')
  assert.match(await a.locator('.example-content').innerText(), /沿途剩余 5 颗/)
  await click(a, '关闭')
  await click(a, '卡牌图鉴')
  assert.equal(await a.locator('.gallery .game-card').count(), CARD_IDS.length)
  assert.match(await a.locator('.gallery-text').innerText(), /45 张宝藏/)
  await a.waitForFunction(() => [...document.querySelectorAll('.gallery img')].every(img => img.complete && img.naturalWidth > 0))
  await click(a, '宝藏卡')
  assert.match(await a.locator('.gallery-text').innerText(), /15 种卡面，每种 3 张/)
  const values = await a.locator('.gallery .card-badge').allTextContents()
  assert.deepEqual(values.map(Number), [1, 2, 3, 4, 5, 5, 7, 7, 9, 11, 11, 13, 14, 15, 17])
  await snap(a, 'treasures')
  for (const [name, count] of [['赤焰红宝', 3], ['翡翠宝石', 6]]) {
    await click(a, '查看' + name)
    assert.ok((await a.locator('.detail h3').innerText()).includes(`同点数每轮 ${count} 张`))
    await a.keyboard.press('Escape')
    await a.locator('.detail').waitFor({ state: 'detached' })
  }
  await click(a, '神器卡')
  assert.deepEqual((await a.locator('.gallery .card-badge').allTextContents()).map(Number), relicValues)
  assert.deepEqual(await a.locator('.gallery figcaption').allTextContents(), relicValues.map((_, i) => `第 ${i + 1} 轮加入`))
  await snap(a, 'relics')
  await click(a, '查看天穹神鹰')
  assert.match(await a.locator('.detail h3').innerText(), /第 5 轮加入 · 价值 15 分/)
  await a.keyboard.press('Escape')
  await a.locator('.detail').waitFor({ state: 'detached' })
  await click(a, '灾难卡')
  assert.equal(await a.locator('.gallery .game-card').count(), 5)
  await snap(a, 'hazards')
  await click(a, '查看不死僵尸')
  await click(a, '下一张')
  assert.equal(await a.locator('.detail .card-title').textContent(), '巨型蜘蛛')
  await a.keyboard.press('Escape')
  await a.keyboard.press('Escape')
  await click(a, '创建房间')
  const code = await a.locator('.room-code strong').innerText()
  assert.match(code, /^[0-9A-Z]{4}$/)
  await a.locator('.room-code button').last().click()
  const link = await a.getByLabel('邀请链接').inputValue()
  assert.ok(link.endsWith('/?room=' + code))
  if (new URL(url).protocol === 'https:') assert.equal(new URL(link).origin, new URL(url).origin)
  await click(a, '关闭')
  await click(b, '加入房间')
  await b.getByLabel('四位房间号').fill('0000')
  await click(b, '进入房间')
  await wait(b, '.toast')
  assert.match(await b.locator('.toast').innerText(), /未找到/)
  await b.getByLabel('四位房间号').fill(code.toLowerCase())
  await click(b, '进入房间')
  await wait(a, '.seat:nth-child(2) b')
  assert.equal(await a.locator('.seat:nth-child(2) b').textContent(), '花火')
  assert.equal(await b.locator('.room-code strong').innerText(), code)
  await snap(a, 'lobby-final')
  await snap(b, 'lobby-mobile')
  await click(a, '开始探险')
  const undrawn = new Set()
  async function recordDraw() {
    const relic = a.locator('.drawn.relic .card-badge')
    if (await relic.count()) assert.ok(undrawn.delete(Number(await relic.innerText())))
  }
  for (let stage = 1; stage <= STAGES.length; stage++) {
    await Promise.all([a,b].map(p => wait(p, '.drawn')))
    const deckSize = Number((await a.locator('.route-total').innerText()).split('/')[1])
    undrawn.add(relicValues[stage - 1])
    // Each of the first four expeditions plays until a matching hazard ends it.
    assert.equal(deckSize, 45 + 15 - (stage - 1) + undrawn.size)
    await recordDraw()
    const remaining = 45 - await b.locator('.drawn.treasure').count()
    await click(b, '查看本轮灾难')
    assert.equal(await b.locator('.hazard-line').count(), 5)
    assert.ok((await b.locator('.trail-detail').innerText()).includes(`${remaining} 张宝藏卡`))
    const points = undrawn.size ? `（${[...undrawn].join('、')} 分）` : ''
    assert.ok((await b.locator('.trail-detail').innerText()).includes(`${undrawn.size} 张神器卡${points}`))
    if (stage === 1) await snap(b, 'detail-mobile')
    await click(b, '关闭')
    if (stage === 1) {
      assert.equal(deckSize, 61)
      await click(a, '继续探索')
      await wait(a, '.waiting')
      const remainders = await a.locator('.gem-cache b').allTextContents()
      await a.reload()
      await wait(a, '.waiting')
      assert.match(await a.locator('.waiting').innerText(), /继续探索/)
      assert.deepEqual(await a.locator('.gem-cache b').allTextContents(), remainders)
      await wait(b, '.choices')
      await click(b, '继续探索')
      await Promise.all([a,b].map(p => wait(p, '.path button:nth-child(2), .results')))
    }
    for (let i = 0; i < deckSize; i++) {
      await Promise.all([a,b].map(p => wait(p, '.choices, .results')))
      if (await a.locator('.results').count()) break
      const title = await a.locator('.drawn .card-title').innerText()
      assert.equal(await b.locator('.drawn .card-title').innerText(), title)
      const n = await a.locator('.path button').count()
      assert.equal(await a.locator('.choices .carved').count(), 2)
      assert.equal(await a.locator('.trail b').first().innerText(), await b.locator('.trail b').first().innerText())
      const gems = await a.locator('.gem-cache b').allTextContents()
      assert.deepEqual(gems, await b.locator('.gem-cache b').allTextContents())
      assert.equal(gems.reduce((sum, n) => sum + Number(n), 0), Number(await b.locator('.trail b').first().innerText()))
      if (n > 1) await recordDraw()
      if (n === 3 && stage === 1) {
        await snap(a, 'game-desktop')
        await snap(b, 'game-mobile')
      }
      const stop = stage === STAGES.length && n === 1
      await click(b, stop ? '返回营地' : '继续探索')
      await wait(b, '.waiting')
      await click(a, stop ? '返回营地' : '继续探索')
      await Promise.all([a,b].map(p => wait(p, `.path button:nth-child(${n + 1}), .results`)))
    }
    await Promise.all([a,b].map(p => wait(p, '.results')))
    const scores = p => p.locator('.ranks > div > b').allInnerTexts()
    assert.deepEqual(await scores(a), await scores(b))
    if (stage < STAGES.length) {
      assert.equal(await a.locator('.pair .game-card').count(), 2)
      assert.match(await b.locator('.last-hazard').innerText(), /第二次/)
    }
    console.log('round', stage, 'scores', await scores(a))
    await snap(a, 'round-' + stage)
    if (stage !== STAGES.length) await click(a, '下次远征')
  }
  await click(a, '返回房间')
  await wait(b, '.lobby')
  await click(b, '离开房间')
  await click(b, '离开')
  await wait(b, '.home')
  await b.goto(url + '/?room=' + code)
  assert.equal(await b.getByLabel('四位房间号').inputValue(), code)
  await click(b, '进入房间')
  await wait(b, '.lobby')
  await click(a, '离开房间')
  await click(a, '离开')
  await wait(a, '.home')
  await wait(b, '.seats-title button')
  await click(a, '单人练习')
  await wait(a, '.choices')
  assert.equal(await a.locator('.team-row').count(), 4)
  await click(a, '继续探索')
  await wait(a, '.path button:nth-child(2), .results')
  assert.deepEqual(log, [])
  console.log('Browser checks passed. Two independent sessions, 5 expeditions,',relicValues.length - undrawn.size,'relics revealed. No browser or HTTP errors.')
} finally {
  await browser.close()
}
