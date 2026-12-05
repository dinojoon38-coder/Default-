import { useMemo, useState } from 'react';
import type { ThreatInfo } from '../lib/analysis';
import { NATURES, SPECIES } from '../lib/dex';
import { MAX_BASE, TIERS, speedProfile, type LadderRow, type SpeedMon } from '../lib/speedtiers';
import { load, save } from '../lib/storage';
import type { TeamMember } from '../lib/team';

const SHOW = 10;

/** 포켓몬 이름 목록 (사용률 순위권은 굵게, 많으면 접기) */
function MonList({ mons }: { mons: SpeedMon[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? mons : mons.slice(0, SHOW);
  return (
    <span className="mon-list">
      {shown.map((m) => (
        <span key={m.id} className={m.rank ? 'ranked' : ''}>{m.ko}{m.rank ? <small> {m.rank}위</small> : null}</span>
      ))}
      {mons.length > SHOW && (
        <button className="link" onClick={() => setAll(!all)}>{all ? '접기' : `외 ${mons.length - SHOW}마리`}</button>
      )}
    </span>
  );
}

/** 내 줄을 기준으로 위·아래 n줄씩 */
function nearRows(rows: LadderRow[], n: number): LadderRow[] {
  const i = rows.findIndex((r) => r.mine);
  if (i < 0 || !Number.isFinite(n)) return rows;
  return rows.slice(Math.max(0, i - n), i + n + 1);
}

function beat(base: number, label: string) {
  if (base >= MAX_BASE) return <>{label} 기준 <strong>모든 포켓몬</strong> 추월</>;
  if (base <= 0) return <>{label} 기준 추월 없음</>;
  return <>{label} <strong>{base}족</strong> 이하 추월</>;
}

function natureText(m: TeamMember) {
  const n = NATURES[m.natureId];
  if (!n) return '';
  return `${n.ko}${n.plus === 'spe' ? '(스피드↑)' : n.minus === 'spe' ? '(스피드↓)' : ''}`;
}

/** 내 포켓몬마다: 실수치 → 같은 최속·준속 종족값 → 추월 범위 → 격전지 */
export function SpeedTiers({ team, threats }: { team: TeamMember[]; threats: ThreatInfo[] }) {
  const ranking = useMemo(() => threats.map((t) => t.id), [threats]);
  const [allMons, setAllMonsState] = useState(() => load('md-speed-all', false));
  const setAllMons = (v: boolean) => { setAllMonsState(v); save('md-speed-all', v); };
  // 순위권만 볼 때는 넓게 찾은 뒤 위·아래로 가까운 6줄씩만 보여 줌
  const windowSize = allMons ? 10 : 120;
  const NEAR = 6;
  const profiles = useMemo(() => team.map((m) => ({ m, p: speedProfile(m, ranking, windowSize) })), [team, ranking, windowSize]);
  const filterRow = (r: LadderRow): LadderRow => {
    if (allMons) return r;
    const tiers: LadderRow['tiers'] = {};
    for (const [k, v] of Object.entries(r.tiers)) {
      const mons = v!.mons.filter((x) => x.rank);
      if (mons.length) tiers[k as keyof LadderRow['tiers']] = { ...v!, mons };
    }
    return { ...r, tiers };
  };

  return (
    <div className="speed-cards">
      <div className="speed-opts">
        <label className="check"><input type="checkbox" checked={allMons} onChange={(e) => setAllMons(e.target.checked)} /> 격전지에 모든 포켓몬 표시 (끄면 사용률 순위권만, 위·아래 가까운 순서로)</label>
      </div>
      {profiles.map(({ m, p }, i) => p && (
        <div key={i} className="speed-card">
          <div className="sc-head">
            <strong>{p.name}</strong>
            <span className="sc-speed">{p.speed}</span>
          </div>
          <p className="muted small">스피드 SP {p.spSpe} · {natureText(m)}{p.scarf ? ' · 구애스카프 포함' : ''}</p>

          <dl className="sc-list">
            {TIERS.filter((t) => p.slow || t.key === 'fastest' || t.key === 'neutral').map((t) => {
              const hit = p.same[t.key];
              return (
                <div key={t.key} className="sc-item">
                  <dt>{t.label}과 동속</dt>
                  <dd>{hit ? <><strong>{t.label} {hit.base}족</strong> <MonList mons={hit.mons} /></> : <span className="muted">해당 없음</span>}</dd>
                </div>
              );
            })}
            <div className="sc-item">
              <dt>추월 범위</dt>
              <dd>{beat(p.beatFastest, '최속')} · {beat(p.beatNeutral, '준속')}</dd>
            </div>
            {p.slow && (
              <div className="sc-item">
                <dt>트릭룸</dt>
                <dd>최저속 <strong>{p.trickRoomFrom}족</strong> 이상보다 먼저 움직임</dd>
              </div>
            )}
            <div className="sc-item">
              <dt>스피드 변화 시</dt>
              <dd>
                +1 랭크 {p.plusOne.speed} → {beat(p.plusOne.beatFastest, '최속')}
                {p.withScarf && <><br />스카프 {p.withScarf.speed} → {beat(p.withScarf.beatFastest, '최속')}</>}
              </dd>
            </div>
          </dl>

          <details className="sc-ladder" open>
            <summary>{allMons ? `격전지 (실수치 ±${windowSize})` : `격전지 (순위권 중 위·아래로 가까운 ${NEAR}줄씩)`}</summary>
            <div className="ladder">
              {nearRows(p.ladder.map(filterRow).filter((r) => r.mine || Object.keys(r.tiers).length), allMons ? Infinity : NEAR).map((r) => (
                <div key={r.speed} className={`ld-row ${r.mine ? 'mine' : r.speed > p.speed ? 'above' : 'below'}`}>
                  <span className="ld-speed">{r.speed}{r.mine ? ' 나' : ''}</span>
                  <span className="ld-body">
                    {TIERS.filter((t) => r.tiers[t.key]).map((t) => (
                      <span key={t.key} className="ld-tier"><b>{t.label} {r.tiers[t.key]!.base}족</b> <MonList mons={r.tiers[t.key]!.mons} /></span>
                    ))}
                    {r.mine && !Object.keys(r.tiers).length && <span className="muted">같은 실수치의 기준 포켓몬 없음</span>}
                  </span>
                </div>
              ))}
            </div>
          </details>
        </div>
      ))}
      <p className="muted small speed-note">
        최속 = 스피드 SP 32 + 스피드↑ 성격, 준속 = SP 32 + 보정 없는 성격, 무보정 무투자 = SP 0 + 보정 없음, 최저속 = SP 0 + 스피드↓ 성격 (레벨 50). 실수치 100 이하인 포켓몬은 트릭룸용 비교도 보여 줍니다. 굵은 이름은 사용률 순위권({SPECIES[ranking[0]]?.ko} 등 {ranking.length}마리)입니다.
        격전지에서 내 줄(분홍)보다 위(빨간 숫자)는 나보다 빠르고, 아래(초록 숫자)는 느립니다. 같은 줄은 동속(50% 확률로 먼저 움직임)입니다.
      </p>
    </div>
  );
}
