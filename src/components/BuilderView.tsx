import { useMemo, useState } from 'react';
import {
  ABILITIES, ITEMS, MOVES, NATURES, SPECIES, STAT_KO, TYPE_KO, findAbility, learnset, megaFormFor, toID,
} from '../lib/dex';
import { MAX_MEGA, buildTeam, type BuildResult, type CoreInput } from '../lib/builder';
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

const ITEM_OPTIONS = Object.values(ITEMS).filter((i) => !i.megaStone).sort((a, b) => a.ko.localeCompare(b.ko, 'ko'));
const NATURE_OPTIONS = Object.values(NATURES).map((n) => ({
  id: n.id,
  label: n.plus ? `${n.ko} (${STAT_KO[n.plus]}↑ ${STAT_KO[n.minus!]}↓)` : `${n.ko} (변화 없음)`,
}));

/** 핵심 포켓몬 1마리의 선택 입력 (비워 두면 자동) */
function CoreDetails({ core, onChange }: { core: CoreInput; onChange: (c: CoreInput) => void }) {
  const species = SPECIES[core.speciesId];
  const moveOptions = useMemo(
    () => learnset(core.speciesId).map((id) => MOVES[id]).filter(Boolean).sort((a, b) => a.ko.localeCompare(b.ko, 'ko')),
    [core.speciesId],
  );
  if (!species) return null;
  const stones = Object.values(ITEMS).filter((i) => i.megaStone && megaFormFor(species, i.id));
  const abilityIds = species.abilities.map((a) => findAbility(a)?.id ?? toID(a));
  const moves = core.moveIds ?? [];
  const set = (patch: Partial<CoreInput>) => onChange({ ...core, ...patch });
  const filled = [core.itemId, core.abilityId, core.natureId, ...moves].filter(Boolean).length;

  return (
    <details className="core-details">
      <summary>세부 설정 (선택){filled > 0 && <span className="filled">{filled}개 지정</span>}</summary>
      <p className="muted small">비워 둔 칸은 자동으로 정합니다. 도구를 비워 두면 메가진화 여부도 자동으로 고릅니다.</p>
      <div className="fields">
        <label className="wide">도구
          <select value={core.itemId ?? ''} onChange={(e) => set({ itemId: e.target.value || undefined })}>
            <option value="">자동</option>
            {stones.length > 0 && (
              <optgroup label="메가스톤">
                {stones.map((st) => <option key={st.id} value={st.id}>{st.ko} → {megaFormFor(species, st.id)?.ko}</option>)}
              </optgroup>
            )}
            <optgroup label="일반 도구">
              {ITEM_OPTIONS.map((it) => <option key={it.id} value={it.id}>{it.ko}</option>)}
            </optgroup>
          </select>
        </label>
        <label>특성
          <select value={core.abilityId ?? ''} onChange={(e) => set({ abilityId: e.target.value || undefined })}>
            <option value="">자동</option>
            {abilityIds.map((id) => <option key={id} value={id}>{ABILITIES[id]?.ko ?? id}</option>)}
          </select>
        </label>
        <label>성격
          <select value={core.natureId ?? ''} onChange={(e) => set({ natureId: e.target.value || undefined })}>
            <option value="">자동</option>
            {NATURE_OPTIONS.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
        </label>
      </div>
      <div className="moves">
        {[0, 1, 2, 3].map((i) => (
          <select
            key={i}
            aria-label={`기술 ${i + 1}`}
            value={moves[i] ?? ''}
            onChange={(e) => {
              const next = [...moves];
              next[i] = e.target.value;
              set({ moveIds: next.map((x) => x ?? '').filter((x, k, arr) => x && arr.indexOf(x) === k) });
            }}
          >
            <option value="">기술 {i + 1}: 자동</option>
            {moveOptions.map((m) => <option key={m.id} value={m.id}>{m.ko} · {TYPE_KO[m.type]}</option>)}
          </select>
        ))}
      </div>
    </details>
  );
}

export function BuilderView({ threats, usageRanking, onUseTeam }: Props) {
  const [cores, setCores] = useState<(CoreInput | undefined)[]>([undefined, undefined]);
  const [result, setResult] = useState<BuildResult>();
  const [busy, setBusy] = useState(false);

  const chosen = cores.filter((c): c is CoreInput => !!c);
  const sameBase = chosen.length === 2 && SPECIES[chosen[0].speciesId]?.baseSpecies === SPECIES[chosen[1].speciesId]?.baseSpecies;
  const sameItem = chosen.length === 2 && !!chosen[0].itemId && chosen[0].itemId === chosen[1].itemId;

  const run = () => {
    setBusy(true);
    setTimeout(() => {
      setResult(buildTeam({ cores: chosen, threats, usageRanking }));
      setBusy(false);
    }, 10);
  };

  const replace = (slot: number, speciesId: string, megaStoneId?: string) => {
    if (!result) return;
    const set = generateSet(speciesId, { megaStoneId });
    if (!set) return;
    const picks = result.picks.map((p, i) => (i === slot ? { ...p, set, reasons: ['직접 바꾼 포켓몬'], alternatives: [] } : p));
    const fixed = picks.map((p, i) => (i === slot ? megaStoneId : p.set.member.itemId));
    assignItems(picks.map((p) => p.set), fixed);
    setResult({ ...result, picks });
  };

  const megaNames = result?.picks
    .map((p) => SPECIES[p.set.member.speciesId] && megaFormFor(SPECIES[p.set.member.speciesId], p.set.member.itemId))
    .filter(Boolean).map((f) => f!.ko) ?? [];

  return (
    <div className="view">
      <section>
        <h2>파티 자동 구성</h2>
        <p className="muted">
          쓰고 싶은 포켓몬을 1~2마리 고르면, 약점 보완 · 공격 범위 · 사용률 상위권 대응 · 역할 분담을 따져 나머지를 채웁니다.
          메가진화 포켓몬도 후보에 포함하며, 선출 폭을 위해 메가 후보를 최대 {MAX_MEGA}마리까지 넣습니다.
        </p>
        <div className="cores">
          {cores.map((c, i) => (
            <div key={i} className="core">
              <span className="core-label">핵심 {i + 1}{i === 1 && ' (선택)'}</span>
              <SpeciesPicker
                value={c?.speciesId}
                onChange={(id) => setCores(cores.map((x, k) => (k === i ? (id ? { speciesId: id } : undefined) : x)))}
              />
              {c && <CoreDetails core={c} onChange={(nc) => setCores(cores.map((x, k) => (k === i ? nc : x)))} />}
            </div>
          ))}
        </div>
        {sameBase && <p className="warn">같은 포켓몬을 두 번 고를 수 없습니다.</p>}
        {sameItem && <p className="warn">두 핵심 포켓몬에게 같은 도구를 줄 수 없습니다.</p>}
        <button className="primary" disabled={!chosen.length || sameBase || sameItem || busy} onClick={run}>
          {busy ? '구성 중…' : '파티 짜기'}
        </button>
      </section>

      {result && (
        <section>
          <div className="row-between">
            <div>
              <h2>추천 파티</h2>
              {megaNames.length > 0 && <p className="muted small">메가진화 후보: {megaNames.join(', ')} · 배틀마다 선출한 포켓몬 중 1마리만 메가진화</p>}
            </div>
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
                      <button key={a.speciesId + (a.megaStoneId ?? '')} className="chip" onClick={() => replace(i, a.speciesId, a.megaStoneId)}>{a.ko}</button>
                    ))}
                  </div>
                )}
              </SetCard>
            ))}
          </div>
          <p className="muted small">세트는 Showdown Champions 데이터와 기술 위력·타입 범위로 자동 구성한 기본형입니다. 분석 탭에서 기술·도구·SP를 바꿀 수 있습니다.</p>
        </section>
      )}
    </div>
  );
}
