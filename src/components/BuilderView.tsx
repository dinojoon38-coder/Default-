import { useState } from 'react';
import { SPECIES, megaStonesFor } from '../lib/dex';
import { buildTeam, type BuildResult, type CoreChoice } from '../lib/builder';
import type { ThreatInfo } from '../lib/analysis';
import { assignItems, generateSet } from '../lib/sets';
import type { TeamMember } from '../lib/team';
import { SpeciesPicker } from './SpeciesPicker';
import { SetCard } from './SetCard';

interface Props {
  threats: ThreatInfo[];
  usageRanking: string[];
  onUseTeam: (team: TeamMember[]) => void;
}

export function BuilderView({ threats, usageRanking, onUseTeam }: Props) {
  const [cores, setCores] = useState<(CoreChoice | undefined)[]>([undefined, undefined]);
  const [useMega, setUseMega] = useState(true);
  const [result, setResult] = useState<BuildResult>();
  const [busy, setBusy] = useState(false);

  const chosen = cores.filter((c): c is CoreChoice => !!c);
  const sameBase = chosen.length === 2 && SPECIES[chosen[0].speciesId]?.baseSpecies === SPECIES[chosen[1].speciesId]?.baseSpecies;
  const twoMegas = chosen.filter((c) => c.mega).length > 1;

  const run = () => {
    setBusy(true);
    setTimeout(() => {
      setResult(buildTeam({ cores: chosen, useMega, threats, usageRanking }));
      setBusy(false);
    }, 10);
  };

  const replace = (slot: number, speciesId: string, mega: boolean) => {
    if (!result) return;
    const set = generateSet(speciesId, { mega });
    if (!set) return;
    const picks = result.picks.map((p, i) => (i === slot ? { ...p, set, reasons: ['직접 바꾼 포켓몬'], alternatives: [] } : p));
    const fixed = picks.map((p, i) => (i === slot ? undefined : p.set.member.itemId));
    assignItems(picks.map((p) => p.set), fixed);
    setResult({ ...result, picks });
  };

  return (
    <div className="view">
      <section className="band-lite">
        <h2>파티 자동 구성</h2>
        <p className="muted">쓰고 싶은 포켓몬을 1~2마리 고르면, 약점 보완 · 공격 범위 · 사용률 상위권 대응 · 역할 분담을 따져 나머지 4~5마리를 채웁니다.</p>
        <div className="cores">
          {cores.map((c, i) => {
            const sp = c ? SPECIES[c.speciesId] : undefined;
            const stones = sp ? megaStonesFor(sp) : [];
            return (
              <div key={i} className="core">
                <span className="core-label">핵심 {i + 1}{i === 1 && ' (선택)'}</span>
                <SpeciesPicker
                  value={c?.speciesId}
                  onChange={(id) => setCores(cores.map((x, k) => (k === i ? (id ? { speciesId: id, mega: false } : undefined) : x)))}
                />
                {stones.length > 0 && (
                  <label className="check">
                    <input type="checkbox" checked={!!c?.mega} onChange={(e) => setCores(cores.map((x, k) => (k === i && x ? { ...x, mega: e.target.checked } : x)))} />
                    메가진화 ({stones.map((s) => s.ko).join(', ')})
                  </label>
                )}
              </div>
            );
          })}
        </div>
        <label className="check">
          <input type="checkbox" checked={useMega} onChange={(e) => setUseMega(e.target.checked)} />
          나머지 자리에도 메가진화 포켓몬 추천 (팀당 1마리)
        </label>
        {sameBase && <p className="warn">같은 포켓몬을 두 번 고를 수 없습니다.</p>}
        {twoMegas && <p className="warn">메가진화는 배틀당 1번이라 핵심 중 1마리만 메가로 고르세요.</p>}
        <button className="primary" disabled={!chosen.length || sameBase || twoMegas || busy} onClick={run}>
          {busy ? '구성 중…' : '파티 짜기'}
        </button>
      </section>

      {result && (
        <section>
          <div className="row-between">
            <h2>추천 파티</h2>
            <button className="primary" onClick={() => onUseTeam(result.picks.map((p) => p.set.member))}>이 파티 분석하기 →</button>
          </div>
          <div className="cards">
            {result.picks.map((p, i) => (
              <SetCard key={i} member={p.set.member} role={p.set.role}>
                <ul className="reasons">
                  {p.reasons.map((r, k) => <li key={k}>{r}</li>)}
                </ul>
                {p.alternatives.length > 0 && (
                  <div className="alts">
                    <span className="muted small">다른 후보</span>
                    {p.alternatives.map((a) => (
                      <button key={a.speciesId + a.mega} className="chip" onClick={() => replace(i, a.speciesId, a.mega)}>{a.ko}</button>
                    ))}
                  </div>
                )}
              </SetCard>
            ))}
          </div>
          <p className="muted small">세트는 Showdown Champions 데이터와 기술 위력·타입 범위로 자동 구성한 기본형입니다. 분석 화면에서 기술·도구·SP를 바꿀 수 있습니다.</p>
        </section>
      )}
    </div>
  );
}
