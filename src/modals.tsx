import { useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Copy, LogIn, Shuffle } from 'lucide-react'
import {
  CARDS, CARD_IDS, AVATARS, HAZARDS, HAZARD_COPIES, KINDS, RELICS,
  DEFAULT_ROUNDS, MAX_ROUNDS, TREASURES, TREASURE_COPIES, TREASURE_DECK, TURN_SECONDS, type CardId, type Kind, type Profile, type View,
} from '../shared/game'
import { item } from '../shared/shop'
import { copy, type Send } from './session'
import { Avatar, Button, Card, Modal } from './ui'

type Close = { close: () => void }
export type ShowCard = (id: CardId, node?: number) => void

export function ProfileModal({ initial, save, close, title = '探险家档案', action = '保存档案', note, pending = false }: Close & {
  initial: Profile; save: (p: Profile) => void | Promise<void>; title?: string; action?: string; note?: string; pending?: boolean
}) {
  const [avatar, pick] = useState(initial.avatar)
  const [value, edit] = useState(initial.name)
  return <Modal title={title} onClose={close}>
    <form onSubmit={e => { e.preventDefault(); if (!pending && value.trim()) void save({ name: value.trim(), avatar }) }}>
      {note && <p className="profile-note">{note}</p>}
      <div className="avatars">{AVATARS.map((name, i) =>
        <button key={i} type="button" onClick={() => pick(i)} aria-label={name} aria-pressed={avatar === i}>
          <Avatar index={i} />{avatar === i && <Check size={18} />}
        </button>)}</div>
      <label htmlFor="nickname">探险家昵称</label>
      <div className="text-field">
        <input id="nickname" maxLength={10} value={value} onChange={e => edit(e.target.value)} placeholder="输入你的昵称" autoComplete="off" autoFocus={!initial.name} />
        <button type="button" aria-label="随机昵称" onClick={() => edit(AVATARS[avatar] + Math.floor(Math.random() * 900 + 100))}><Shuffle size={18} /></button>
      </div>
      <Button disabled={!value.trim() || pending}>{action}</Button>
    </form>
  </Modal>
}

export function JoinModal({ initial, profile, pending, send, close, requireName, save }: Close & {
  initial: string; profile: Profile; pending: boolean; send: Send; requireName: boolean; save: (p: Profile) => void
}) {
  const [code, set] = useState(initial)
  const [name, setName] = useState(requireName ? '' : profile.name)
  const [error, showError] = useState('')
  return <Modal title="加入房间" onClose={close}>
    <form className="join" onSubmit={async e => {
      e.preventDefault()
      const trimmed = name.trim()
      if (requireName && (!trimmed || [...trimmed].length > 10)) return showError('请输入 1 到 10 个字的昵称')
      if (code.length !== 4) return showError('请输入完整的四位房间号')
      const next = requireName ? { ...profile, name: trimmed } : profile
      if (await send({ type: 'join', code, profile: next })) {
        if (requireName) save(next)
        close()
      }
    }}>
      <p>{requireName ? '进入房间前，请先设置你的昵称，再输入好友分享的四位房间号' : '请输入好友分享的四位房间号'}</p>
      {requireName && <>
        <label htmlFor="join-nickname">探险家昵称</label>
        <div className="text-field">
          <input id="join-nickname" maxLength={10} value={name} onChange={e => {
            setName(e.target.value)
            showError('')
          }} placeholder="输入你的昵称" autoComplete="off" autoFocus />
        </div>
      </>}
      <label className="code-entry">
        {Array.from({ length: 4 }, (_, i) => <span key={i} className={i === code.length ? 'cursor' : ''}>{code[i]}</span>)}
        <input autoFocus={!requireName} aria-label="四位房间号" inputMode="text" autoComplete="off" autoCapitalize="characters"
          value={code} onChange={e => {
            set(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4))
            showError('')
          }} />
      </label>
      {error && <div className="inline-error" role="alert">{error}</div>}
      <Button disabled={pending}><LogIn />进入房间</Button>
    </form>
  </Modal>
}

const copiesByValue = new Map<number, number>()
for (const id of TREASURE_DECK) {
  const value = CARDS[id].value
  copiesByValue.set(value, (copiesByValue.get(value) ?? 0) + 1)
}
const treasurePoints = [...new Set(copiesByValue.values())].map(count => {
  const values = [...copiesByValue].filter(([, n]) => n === count).map(([value]) => value)
  return `${values.join('、')} 点各 ${count} 张`
}).join('，')
const hazardNames = HAZARDS.map(id => CARDS[id].label).join('、')
const relicValues = RELICS.map(id => CARDS[id].value).join('、')

const example = [
  ['emerald', '6 人分 5 颗，不够每人一颗，全部留下。', 5],
  ['diamond', '6 人分 7 颗，每人背包放入 1 颗，余下 1 颗与之前的 5 颗合在一起。', 6],
  ['aqua', '3 颗也不够 6 人分。每人背包还是 1 颗，沿途累积到 9 颗。', 9],
  ['undead', '第一次遇到僵尸。2 人回营，平分沿途 9 颗，各取 4 颗。加上背包里的 1 颗，两人各得 5 分。', 1],
  ['spider', '蜘蛛和僵尸是不同的灾难。4 人继续，沿途那 1 颗仍留在原地。', 1],
  ['obsidian', '4 人只分新翻出的 7 颗，每人再得 1 颗，背包里各有 2 颗。余下 3 颗加上原来的 1 颗。', 4],
  ['undead', '僵尸第二次出现。4 人各丢掉背包里的 2 颗，本轮得 0 分。回营的两人各保住 5 分，下一轮僵尸剩 2 张。', 0],
] as const

function Example() {
  const [step, go] = useState(0)
  const [id, text, trail] = example[step]
  return <details className="rule-example" onToggle={e => {
    if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'center' })
  }}>
    <summary>六人分宝示例 · 逐步演示</summary>
    <div className="example-content" aria-live="polite">
      <Card id={id} />
      <div>
        <b>第 {step + 1} 步 · {CARDS[id].name}</b>
        <p>{text}</p>
        <small>{step === example.length - 1 ? '远征结束，沿途宝石清空' : `沿途剩余 ${trail} 颗`}</small>
      </div>
    </div>
    <div className="example-nav">
      <button disabled={!step} onClick={() => go(step - 1)}><ChevronLeft size={16} />上一步</button>
      <span>{step + 1} / {example.length}</span>
      <button onClick={() => go((step + 1) % example.length)}>
        {step + 1 === example.length ? '从头看' : '下一步'}<ChevronRight size={16} />
      </button>
    </div>
  </details>
}

export function Rules({ close, totalRounds }: Close & { totalRounds?: number }) {
  return <Modal title="游戏规则" wide onClose={close}>
    <div className="rules">
      <p><b>可选 · 秘境行商</b>　单人练习或房主在开局前开启商店 DLC，每局 8–10 回合。每轮结束后可用营地钻石购买藏品，神器分数不能消费。购物会减少总分，末轮购物后结算。点击雪花可跨轮保留商品，每轮可付费刷新三次，依次花费 5、10、15 钻。联机时全员就绪或 90 秒后继续。</p>
      <p>前三回合有 6 格，只售原价低于 25 钻的藏品。第 4 回合起有 8 格，低于 20 钻的占 3 格，20 或 25 钻的占 3 格，高于 25 钻的占 2 格。此时起可获得「收藏家橱柜」，再增加 2 个高价槽位。某档缺货时从其余藏品中随机补位。</p>
      <p>探索中打开顶部行囊，在选择行动前使用藏品或安排触发效果。永久藏品最多 5 件，消耗品 3 件，陷阱 2 件。诅咒不可主动丢弃。存入无底洞和绑定同伴可在对应藏品详情中操作。</p>
      <p className="intro">2–8 人同行，{totalRounds ? `本局共 ${totalRounds} 回合` : `关闭商店时每局可选 1–${MAX_ROUNDS} 回合，默认 ${DEFAULT_ROUNDS} 回合`}。每回合远征一次。每颗带回营地的宝石得 1 分，加上带回的神器分值，总分最高者获胜。同分共享胜利。</p>
      <h3>01　看清刚翻开的牌</h3>
      <p>每轮有 {TREASURE_DECK.length} 张宝藏卡，{treasurePoints}。开局时{hazardNames}各 {HAZARD_COPIES} 张。前 {RELICS.length} 轮每轮新增 1 张神器卡，分值依次为 {relicValues} 分。之后不再新增，未翻开的神器仍会洗入下一轮牌堆。</p>
      <div className="rule-cards">
        {(['emerald', 'undead', RELICS[0]] as const).map((id, i) => <div key={id}>
          <Card id={id} /><div><strong>{KINDS[CARDS[id].kind]}</strong>
          <p>{['在场者只分新牌上的宝石。分不尽的留在沿途，不够每人一颗就全部留下。', '每类起初有 3 张。同一轮第二次遇到同类灾难，哪怕中间隔了其他牌，远征也立即终止。', '留在沿途。一次只有一人回营时，才能带走沿途全部神器。多人回营则继续保留。'][i]}</p></div>
        </div>)}
      </div>
      <p>新牌依次放在右侧。青绿色外圈标出你的头像。宝藏卡左上角是原始点数，右上角的小宝石标出还留在这张牌上的数量。路线较长时可以左右拖动，点「最新」回到队伍所在的位置。</p>
      <h3>02　秘密决定，先撤离再翻牌</h3>
      <ul>
        <li><b>返回营地</b>　带回背包里的宝石，并与本次一起撤离的人平分沿途宝石，余数继续留在路上。回营后休息到下一轮。下方队伍按营地累计得分从高到低排列，背包里的宝石暂不计分。</li>
        <li><b>继续探索</b>　回营者结算完毕后，留下的人再翻一张。若灾难重复，仍在场的所有人丢失本轮背包中的宝石，已回营的收获不受影响。</li>
      </ul>
      <Example />
      <h3>03　重整牌堆</h3>
      <p>无论全员回营还是遇到重复灾难，本轮结束后都把翻过的宝藏卡放回牌堆，下一轮重新洗匀全部 {TREASURE_DECK.length} 张宝藏卡。若遇到重复灾难，只移除触发终止的那 1 张灾难卡。已翻开的神器即使无人带走也不再入堆。沿途宝石与遭遇记录清空，已得分数保留。</p>
      <p className="rule-note">红色叹号表示再遇即终止。点开本轮灾难可查看剩余张数。联机每次选择限时 {TURN_SECONDS} 秒，超时自动回营。单人练习不限时。</p>
    </div>
  </Modal>
}

const galleryText = {
  all: `${TREASURE_DECK.length} 张宝藏　·　${HAZARDS.length} 类灾难各 ${HAZARD_COPIES} 张　·　${RELICS.length} 件神器`,
  treasure: `${TREASURES.length} 种卡面，每种 ${TREASURE_COPIES} 张　·　每轮结束后，全部 ${TREASURE_DECK.length} 张宝藏卡重新洗入牌堆`,
  hazard: '开局每类各 3 张，重复出现时移除触发终止的那 1 张。',
  relic: `前 ${RELICS.length} 轮每轮新增 1 张神器卡，未翻开的留到下一轮。独自回营可带走沿途全部神器。`,
}

export function Gallery({ close, inspect }: Close & { inspect: ShowCard }) {
  const [filter, setFilter] = useState<Kind | 'all'>('all')
  return <Modal title="卡牌图鉴" wide onClose={close}>
    <div className="gallery-tabs">
      {(['all', 'treasure', 'relic', 'hazard'] as const).map(k => <button key={k} type="button" aria-pressed={k === filter}
        onClick={() => setFilter(k)}>{k === 'all' ? '全部' : KINDS[k]}</button>)}
    </div>
    <p className="gallery-text">{galleryText[filter]}</p>
    <div className="gallery" data-kind={filter} key={filter}>
      {CARD_IDS.filter(id => filter === 'all' || CARDS[id].kind === filter)
        .map((id, i) => filter === 'relic' ? <figure key={id}>
          <Card id={id} onClick={() => inspect(id)} />
          <figcaption>第 {i + 1} 轮加入</figcaption>
        </figure> : <Card key={id} id={id} onClick={() => inspect(id)} />)}
    </div>
  </Modal>
}

export function Details({ id, node, view, inspect, close }: Close & { id: CardId; node?: number; view?: View|null; inspect: ShowCard }) {
  const traps = view?.market?.traps.filter(t=>t.node===node) ?? []
  const card = CARDS[id]
  const cycle = (step: number) => {
    const ids = CARD_IDS.filter(other => CARDS[other].kind === card.kind)
    inspect(ids[(ids.indexOf(id) + step + ids.length) % ids.length])
  }
  return <Modal title={KINDS[card.kind]} onClose={close}>
    {!!traps.length && <section className="trap-list">
      <h3>第 {node} 张 · 已设置的陷阱</h3>
      {traps.map(t=>{
        const owner=view!.players.find(p=>p.id===t.owner)!
        return <div key={t.owner+'-'+t.id}>
          <img src={'/shop/'+String(t.id).padStart(2,'0')+'.svg'} alt=""/>
          <div><strong>{owner.name}{owner.id===view!.me?'（你）':''} · {item(t.id).name}</strong>
            <p>{item(t.id).effect}</p></div>
        </div>
      })}
    </section>}
    <div className="detail" onKeyDown={e => {
      if (e.key === 'ArrowRight') cycle(1)
      if (e.key === 'ArrowLeft') cycle(-1)
    }}>
      <div className="card-cycle">
        <button className="round" onClick={() => cycle(-1)} aria-label="上一张"><ChevronLeft /></button>
        <Card key={id} id={id} />
        <button className="round" onClick={() => cycle(1)} aria-label="下一张"><ChevronRight /></button>
      </div>
      <h3>{card.kind === 'hazard' ? `${card.label} · 开局共 ${HAZARD_COPIES} 张` :
        card.kind === 'relic' ? `第 ${RELICS.findIndex(other => other === id) + 1} 轮加入 · 价值 ${card.value} 分` :
        `${card.value} 颗宝石 · 同点数每轮 ${copiesByValue.get(card.value)} 张`}</h3>
      <p>{{
        treasure: '在场玩家只分这张牌的宝石，余数留在沿途。不够每人一颗时全部留下，等回营者平分。',
        relic: '未翻开时留在牌堆中，下一轮继续抽取。翻开后留在沿途，独自回营可带走沿途全部神器。轮末仍留在沿途的神器移出本局。',
        hazard: '本轮第二次遇到同类灾难时，仍在场的人丢失背包里的所有宝石。回营者安全。只移除触发终止的那一张灾难牌。',
      }[card.kind]}</p>
    </div>
  </Modal>
}

export function Invite({ code, url, close }: Close & { code: string; url: string }) {
  const [copied, set] = useState(false)
  const link = `${url}/?room=${code}`
  return <Modal title="邀请好友" onClose={close}>
    <div className="invite">
      <p>分享下面的网址，或让好友打开同一网站，输入房间号加入。</p>
      <strong>{code}</strong>
      <input aria-label="邀请链接" readOnly value={link} onFocus={e => e.target.select()} />
      <Button onClick={async () => set(await copy(link))}>{copied ? <Check /> : <Copy />}{copied ? '链接已复制' : '复制邀请链接'}</Button>
      <small>使用公网网址可跨网络联机。使用局域网网址时，好友需接入同一网络。</small>
    </div>
  </Modal>
}

export function ConfirmLeave({ close, leave, playing }: Close & { leave: () => void; playing: boolean }) {
  return <Modal title="离开房间" onClose={close}>
    <p className="leave-note">{playing ? '离开将放弃本局成绩，其他玩家可以继续探险。' : '确定要离开房间，返回首页吗？'}</p>
    <div className="dual">
      <Button variant="jade" onClick={close}>留下</Button>
      <Button onClick={leave}>离开<ArrowRight /></Button>
    </div>
  </Modal>
}
