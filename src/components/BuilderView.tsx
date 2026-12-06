import { useEffect, useMemo, useState } from 'react';
import { load, save } from '../lib/storage';
import {
  ABILITIES, ITEMS, MOVES, NATURES, SPECIES, STAT_KO, TYPE_KO, findAbility, learnset, megaFormFor, toID,
} from '../lib/dex';
import { MAX_MEGA, buildTeams, coreItem, reviseTeam, type BuildResult, type CoreInput } from '../lib/builder';
import { parseRevision } from '../lib/intent';
import { cloneMember, type Sample } from '../lib/samples';
import { analyzeTeam } from '../lib/analysis';
import { parseIntent } from '../lib/intent';
import { MemberDetail } from './MemberDetail';
import type { ThreatInfo } from '../lib/analysis';
import { assignItems, generateSet } from '../lib/sets';
import type { TeamMember } from '../lib/team';
import { SpeciesPicker } from './SpeciesPicker';
import { SetCard } from './SetCard';

interface Props {
  threats: ThreatInfo[];
  usageRanking: string[];
  onUseTeam: (team: TeamMember[]) => void;
  samples: Sample[];
}

/** 핵심 자리에 넣은 샘플 요약 */
function SampleCore({ core, onClear }: { core: CoreInput; onClear: () => void }) {
  const m = core.member!;
  const nature = NATURES[m.natureId];
  const sp = (Object.keys(m.sp) as (keyof typeof m.sp)[]).filter((k) => m.sp[k] > 0).map((k) => `${STAT_KO[k]} ${m.sp[k]}`).join(' · ');
  return (
    <div className="sample-core">
      <div className="row-between">
        <strong>내 샘플 「{core.sampleName}」 사용</strong>
        <button className="chip" onClick={onClear}>샘플 빼고 자동으로</button>
      </div>
      <p className="muted small">
        {[m.itemId && (ITEMS[m.itemId]?.ko ?? m.itemId), m.abilityId && (ABILITIES[m.abilityId]?.ko ?? m.abilityId), nature?.ko].filter(Boolean).join(' · ')}
        {sp && <><br />SP {sp}</>}
        <br />{m.moveIds.map((id) => MOVES[id]?.ko ?? id).join(' / ')}
      </p>
      <p className="muted small">도구·특성·성격·SP·기술을 샘플 그대로 쓰고, 나머지 자리만 자동으로 채웁니다.</p>
    </div>
  );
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

/** 쓰고 싶은 이유 입력 + 이해한 내용 미리보기 */
function NoteBox({ core, onChange }: { core: CoreInput; onChange: (c: CoreInput) => void }) {
  const intent = useMemo(() => parseIntent(core.note ?? '', core.speciesId), [core.note, core.speciesId]);
  return (
    <div className="note-box">
      <label className="muted small" htmlFor={`note-${core.speciesId}`}>이 포켓몬을 쓰고 싶은 이유 (선택)</label>
      <textarea
        id={`note-${core.speciesId}`}
        rows={3}
        value={core.note ?? ''}
        placeholder="예: 비 파티 에이스로 쓰고 싶어요. 누리레느 잡으려고 넣었고, 파도타기는 꼭 넣고 싶어요."
        onChange={(e) => onChange({ ...core, note: e.target.value })}
      />
      {intent.understood.length > 0 && (
        <div className="understood">
          <span className="muted small">이렇게 반영할게요</span>
          {intent.understood.map((u) => <span key={u} className="chip static">{u}</span>)}
        </div>
      )}
      {(core.note ?? '').trim() && intent.understood.length === 0 && (
        <p className="muted small">아직 반영할 내용을 찾지 못했습니다. 역할(에이스, 막이, 기점), 파티 종류(비·모래·트릭룸·대면), 잡고 싶은 상대, 기술·도구 이름을 적어 보세요.</p>
      )}
    </div>
  );
}

export function BuilderView({ threats, usageRanking, onUseTeam, samples }: Props) {
  // 고른 포켓몬·쓰고 싶은 이유·세부 설정은 저장해 두었다가 다시 열 때 그대로 보여 줌
  const [cores, setCores] = useState<(CoreInput | undefined)[]>(() => {
    const saved = load<(CoreInput | null)[]>('md-build', []);
    const valid = saved.map((c) => (c && SPECIES[c.speciesId] ? c : undefined));
    return [valid[0], valid[1]];
  });
  useEffect(() => { save('md-build', cores.map((c) => c ?? null)); }, [cores]);
  const [results, setResults] = useState<BuildResult[]>([]);
  const [sel, setSel] = useState(0);
  // 일부 수정: 자리별 유지 여부, 요청글, 되돌리기용 이전 버전
  const [keep, setKeep] = useState<boolean[]>([]);
  const [request, setRequest] = useState('');
  const [history, setHistory] = useState<Record<number, BuildResult[]>>({});
  const [reviseMsg, setReviseMsg] = useState('');
  const [replaced, setReplaced] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  const chosen = cores.filter((c): c is CoreInput => !!c);
  const sameBase = chosen.length === 2 && SPECIES[chosen[0].speciesId]?.baseSpecies === SPECIES[chosen[1].speciesId]?.baseSpecies;
  const sameItem = chosen.length === 2 && !!coreItem(chosen[0]) && coreItem(chosen[0]) === coreItem(chosen[1]);
  const result = results[sel];

  const scores = useMemo(
    () => results.map((r) => analyzeTeam(r.picks.map((p) => p.set.member), threats).metaScore),
    [results, threats],
  );

  const run = () => {
    setBusy(true);
    setTimeout(() => {
      setResults(buildTeams({ cores: chosen, threats, usageRanking }, 3));
      setSel(0);
      setKeep([]); setHistory({}); setReviseMsg(''); setReplaced([]);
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
    setResults(results.map((r, k) => (k === sel ? { ...r, picks } : r)));
  };

  const selectTab = (k: number) => { setSel(k); setKeep([]); setReviseMsg(''); setReplaced([]); };
  const preview = useMemo(
    () => (result && request.trim() ? parseRevision(request, result.picks.map((p) => p.set.member)) : undefined),
    [request, result],
  );
  const revise = () => {
    if (!result) return;
    setBusy(true);
    setTimeout(() => {
      const out = reviseTeam(result, keep, request, threats, usageRanking);
      setBusy(false);
      if (!out.result) { setReviseMsg(out.message ?? ''); return; }
      setHistory({ ...history, [sel]: [...(history[sel] ?? []), result] });
      setResults(results.map((r, k) => (k === sel ? out.result! : r)));
      const newCount = out.result.picks.length - (result.picks.length - out.replaced.length);
      setReplaced(out.result.picks.map((_, i) => i).slice(out.result.picks.length - newCount));
      const nameOf = (m: TeamMember) => (megaFormFor(SPECIES[m.speciesId], m.itemId) ?? SPECIES[m.speciesId])?.ko;
      const parts: string[] = [];
      if (out.replaced.length) parts.push(`${out.replaced.length}자리를 다시 골랐습니다: ${out.replaced.map((i) => nameOf(result.picks[i].set.member)).join(', ')} → ${out.result.picks.slice(out.result.picks.length - newCount).map((p) => nameOf(p.set.member)).join(', ')}`);
      if (out.demega?.length) parts.push(`${out.demega.map((i) => SPECIES[result.picks[i].set.member.speciesId]?.ko).join(', ')}: 메가진화 없는 세트로 바꿨습니다`);
      setReviseMsg(parts.join(' · '));
      setKeep([]);
    }, 10);
  };
  const undo = () => {
    const h = history[sel];
    if (!h?.length) return;
    setResults(results.map((r, k) => (k === sel ? h[h.length - 1] : r)));
    setHistory({ ...history, [sel]: h.slice(0, -1) });
    setKeep([]); setReplaced([]); setReviseMsg('수정 전으로 되돌렸습니다.');
  };

  const megaNames = result?.picks
    .map((p) => SPECIES[p.set.member.speciesId] && megaFormFor(SPECIES[p.set.member.speciesId], p.set.member.itemId))
    .filter(Boolean).map((f) => f!.ko) ?? [];

  return (
    <div className="view">
      <section>
        <h2>파티 자동 구성</h2>
        <p className="muted">
          쓰고 싶은 포켓몬을 1~2마리 고르고, 원하면 쓰고 싶은 이유를 적어 주세요. 약점 보완 · 공격 범위 · 사용률 상위권 대응 · 역할 분담에
          적어 준 내용까지 반영해 서로 다른 파티를 3개 만듭니다. 메가진화 포켓몬도 후보이며 메가 후보는 최대 {MAX_MEGA}마리까지 넣습니다.
        </p>
        <div className="cores">
          {cores.map((c, i) => (
            <div key={i} className="core">
              <span className="core-label">핵심 {i + 1}{i === 1 && ' (선택)'}</span>
              <SpeciesPicker
                value={c?.speciesId}
                onChange={(id) => setCores(cores.map((x, k) => (k === i ? (id ? { speciesId: id, note: x?.note } : undefined) : x)))}
              />
              {samples.length > 0 && (
                <div className="presets">
                  <span className="muted small">내 샘플로 넣기</span>
                  {(c ? [...samples].sort((a, b) => Number(SPECIES[b.member.speciesId]?.baseSpecies === SPECIES[c.speciesId]?.baseSpecies) - Number(SPECIES[a.member.speciesId]?.baseSpecies === SPECIES[c.speciesId]?.baseSpecies)) : samples).map((sm) => (
                    <button
                      key={sm.id}
                      className={`chip sample ${c?.member && c.sampleName === sm.name && c.speciesId === sm.member.speciesId ? 'on' : ''}`}
                      title={SPECIES[sm.member.speciesId]?.ko}
                      onClick={() => setCores(cores.map((x, k) => (k === i ? { speciesId: sm.member.speciesId, member: cloneMember(sm.member), sampleName: sm.name, note: x?.note } : x)))}
                    >{sm.name}</button>
                  ))}
                </div>
              )}
              {c?.member && <SampleCore core={c} onClear={() => setCores(cores.map((x, k) => (k === i ? { speciesId: c.speciesId, note: c.note } : x)))} />}
              {c && <NoteBox core={c} onChange={(nc) => setCores(cores.map((x, k) => (k === i ? nc : x)))} />}
              {c && !c.member && <CoreDetails core={c} onChange={(nc) => setCores(cores.map((x, k) => (k === i ? nc : x)))} />}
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
          <div className="result-tabs" role="tablist">
            {results.map((r, k) => (
              <button key={k} role="tab" aria-selected={k === sel} className={k === sel ? 'active' : ''} onClick={() => selectTab(k)}>
                <span className="rt-title">파티 {String.fromCharCode(65 + k)} <span className="rt-score">환경 대응 {scores[k]}점</span></span>
                <span className="rt-names">{r.picks.filter((p) => !p.isCore).map((p) => SPECIES[p.set.member.speciesId]?.ko).join(' · ')}</span>
              </button>
            ))}
          </div>
          <div className="row-between">
            <div>
              <h2>파티 {String.fromCharCode(65 + sel)}</h2>
              {megaNames.length > 0 && <p className="muted small">메가진화 후보: {megaNames.join(', ')} · 배틀마다 선출한 포켓몬 중 1마리만 메가진화</p>}
              {result.intents.some((it) => it.understood.length > 0) && (
                <p className="muted small">
                  반영한 요청: {[...result.intents.flatMap((i) => i.understood)].join(' · ')}
                </p>
              )}
            </div>
            <button className="primary" onClick={() => onUseTeam(result.picks.map((p) => p.set.member))}>이 파티 분석하기 →</button>
          </div>
          <div className="cards">
            {result.picks.map((p, i) => (
              <SetCard
                key={`${sel}-${i}-${p.set.member.speciesId}`}
                member={p.set.member}
                role={p.set.role}
                className={`${keep[i] === false ? 'to-change' : ''} ${replaced.includes(i) ? 'fresh' : ''}`}
                head={
                  <button
                    className={`chip keep-toggle ${keep[i] === false ? 'on' : ''}`}
                    aria-pressed={keep[i] === false}
                    title="다시 짤 때 이 포켓몬을 바꿀지 정합니다"
                    onClick={() => { const next = result.picks.map((_, k) => keep[k] !== false); next[i] = !next[i]; setKeep(next); }}
                  >{keep[i] === false ? '바꾸기 ✓' : '바꾸기'}</button>
                }
              >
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
                <MemberDetail member={p.set.member} threats={threats} />
              </SetCard>
            ))}
          </div>
          <div className="revise">
            <h3>일부만 수정하기</h3>
            <p className="muted small">
              바꾸고 싶은 포켓몬의 「바꾸기」를 누르거나, 원하는 내용을 적어 주세요. 나머지 포켓몬은 세트까지 그대로 두고 바꿀 자리만 다시 고릅니다.
              요청만 적으면 파티에 덜 보탬이 되는 자리부터 바꿉니다.
            </p>
            <textarea
              rows={3}
              value={request}
              placeholder="예: 아머까오 빼고 물 타입 하나 넣어줘. 땅 공격 받아 줄 포켓몬이랑 선공기 있었으면 좋겠고, 메가는 하나만."
              onChange={(e) => setRequest(e.target.value)}
            />
            {preview && preview.understood.length > 0 && (
              <div className="understood">
                <span className="muted small">이렇게 반영할게요</span>
                {preview.understood.map((x) => <span key={x} className="chip static">{x}</span>)}
              </div>
            )}
            {preview && request.trim() && preview.understood.length === 0 && (
              <p className="muted small">아직 반영할 내용을 찾지 못했습니다. 포켓몬 이름 + 빼/넣어, 「○○ 타입」, 「○○ 약점·받아 줄」, 선공기·회복·유턴·스텔스록·스카프, 메가 하나만, 비·트릭룸 같은 구성, 「○○ 잡을」을 적어 보세요.</p>
            )}
            <div className="buttons">
              <button className="primary" disabled={busy || (!request.trim() && !keep.some((k) => k === false))} onClick={revise}>
                {busy ? '다시 짜는 중…' : `다시 짜기${keep.filter((k) => k === false).length ? ` (${keep.filter((k) => k === false).length}자리)` : ''}`}
              </button>
              {(history[sel]?.length ?? 0) > 0 && <button onClick={undo}>되돌리기</button>}
            </div>
            {reviseMsg && <p className="ok small">{reviseMsg}</p>}
          </div>
          <p className="muted small">세트는 Showdown Champions 데이터와 기술 위력·타입 범위로 자동 구성한 기본형입니다. 분석 탭에서 기술·도구·SP를 바꿀 수 있습니다.</p>
        </section>
      )}
    </div>
  );
}
