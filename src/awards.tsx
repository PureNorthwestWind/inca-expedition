import { Crown, Sun } from 'lucide-react'
import type { Player } from '../shared/game'
import { Avatar, Ornament } from './ui'

export type Placement = { player: Player; rank: number }

function GoldShower() {
  return <div className="gold-shower" aria-hidden="true">
    {Array.from({ length: 42 }, (_, i) => <i key={i} style={{
      left: `${(i * 37 + 2) % 100}%`,
      animationDelay: `${750 + i * 137 % 850}ms`,
      animationDuration: `${1250 + i * 113 % 950}ms`,
    }} />)}
  </div>
}

export function Awards({ ranking, me, rounds }: { ranking: Placement[]; me: string; rounds: number }) {
  const winners = ranking.filter(p => p.rank === 1).length
  const others = ranking.slice(3)
  return <>
    <GoldShower />
    <Ornament><h2>远征总排行榜</h2></Ornament>
    <div className="honour-line">共 {rounds} 回合　·　{winners > 1 ? `${winners} 人并列冠军` : `${ranking.length} 位探险家`}</div>
    <ol className="podium" aria-label="颁奖台">
      {ranking.slice(0, 3).map(({ player: p, rank }) => (
        <li key={p.id} className="prize" data-rank={rank}>
          <div className="portrait">
            {rank === 1 && <Crown className="winner-crown" aria-label="冠军" />}
            <Avatar index={p.avatar} />
            {p.id === me && <span className="self-tag">你</span>}
          </div>
          <b className="prize-name" title={p.name}>{p.name}</b>
          <div className="prize-score"><b>{p.score}</b> 分</div>
          <div className="plinth"><span aria-label={`第 ${rank} 名`}>{rank}</span></div>
        </li>
      ))}
    </ol>
    {others.length > 0 && <ol className="finishers" aria-label="其余探险家排名">
      {others.map(({ player: p, rank }) =>
        <li key={p.id} className={p.id === me ? 'mine' : ''} data-rank={rank}>
          <span className="place" aria-label={`第 ${rank} 名`}>{rank}</span>
          <Avatar index={p.avatar} />
          <b className="finisher-name" title={p.name}>{p.name}</b>
          {p.id === me && <span className="self-tag">你</span>}
          <span className="relic-total">{p.relics.length > 0 && <><Sun size={15} />神器 × {p.relics.length}</>}</span>
          <span className="final-score"><b>{p.score}</b> 分</span>
        </li>
      )}
    </ol>}
  </>
}
