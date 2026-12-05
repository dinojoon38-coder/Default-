import { useEffect, useState } from 'react';
import { ABILITIES, MOVES, NATURES, SPECIES, STAT_KO, TYPE_KO, type Move } from '../lib/dex';
import { spForKO, spToSurvive, type DefenseNeed, type OffenseNeed } from '../lib/spcalc';
import type { ThreatInfo } from '../lib/analysis';
import {
  BULK_DIVISOR, STATUS_KO, faceOff, TERRAIN_KO, WEATHER_KO, boostStat, bulk, calcDamage, combatant, effectiveSpeed, firepower, movePower,
  type BoostStat, type CombatState, type Combatant, type DamageResult, type Field, type Status, type Terrain, type Weather,
} from '../lib/damage';
import type { TeamMember } from '../lib/team';
import { MemberEditor } from './MemberEditor';
import { SampleChips, SampleManager, type SampleProps } from './SampleManager';
import { STATUS_ABILITIES, cloneMember, defaultCondition, type Sample } from '../lib/samples';
import { load, save } from '../lib/storage';
import { fmt, pctRange } from '../lib/format';

interface Props extends SampleProps {
  team: TeamMember[];
  threats: ThreatInfo[];
}

interface Saved {
  a?: TeamMember;
  b?: TeamMember;
  sa: CombatState;
  sb: CombatState;
  field: Field;
}

const BOOST_STATS: BoostStat[] = ['atk', 'def', 'spa', 'spd', 'spe'];
const STAGES = [6, 5, 4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6];
const clone = cloneMember;

/** 포켓몬 1마리: 세트 + 전투 중 상태 */
function Side({
  label, member, state, team, threats, samples, onSave, onMember, onState,
}: {
  samples: Sample[];
  onSave: (m: TeamMember) => void;
  label: string;
  member?: TeamMember;
  state: CombatState;
  team: TeamMember[];
  threats: ThreatInfo[];
  onMember: (m: TeamMember | undefined) => void;
  onState: (s: CombatState) => void;
}) {
  const c = member ? combatant(member, state) : undefined;
  const set = (patch: Partial<CombatState>) => onState({ ...state, ...patch });
  return (
    <div className="calc-side">
      <h3>{label}</h3>
      <div className="presets">
        <SampleChips samples={samples} onPick={(m) => onMember(clone(m))} />
        {team.length > 0 && <span className="muted small">내 파티</span>}
        {team.map((m, i) => (
          <button key={`t${i}`} className="chip" onClick={() => onMember(clone(m))}>{SPECIES[m.speciesId]?.ko}</button>
        ))}
        <span className="muted small">사용률 상위</span>
        {threats.slice(0, 12).filter((t) => t.member).map((t) => (
          <button key={t.id} className="chip" onClick={() => onMember(clone(t.member!))}>{t.species.ko}</button>
        ))}
      </div>
      <MemberEditor index={label === '포켓몬 A' ? 0 : 1} member={member} onChange={onMember} onSaveSample={onSave} />
      {c && (
        <div className="calc-state">
          <span className="muted small">랭크 변화 (아래 숫자는 랭크 반영 실수치)</span>
          <div className="boosts">
            {BOOST_STATS.map((s) => (
              <label key={s}>{STAT_KO[s]}
                <select value={state.boosts?.[s] ?? 0} onChange={(e) => set({ boosts: { ...state.boosts, [s]: Number(e.target.value) } })}>
                  {STAGES.map((n) => <option key={n} value={n}>{n > 0 ? `+${n}` : n}</option>)}
                </select>
                <span className="stat">{s === 'spe' ? effectiveSpeed(c) : boostStat(c.stats[s], state.boosts?.[s])}</span>
              </label>
            ))}
          </div>
          <div className="fields">
            <label>상태 이상
              <select value={state.status ?? ''} onChange={(e) => set({ status: e.target.value as Status })}>
                {(Object.keys(STATUS_KO) as Status[]).map((s) => <option key={s} value={s}>{STATUS_KO[s]}</option>)}
              </select>
            </label>
            <label>남은 HP (%)
              <input type="number" min={1} max={100} inputMode="numeric" value={state.hpPct ?? 100}
                onChange={(e) => set({ hpPct: Math.max(1, Math.min(100, Number(e.target.value) || 100)) })} />
            </label>
          </div>
          <div className="checks">
            <label><input type="checkbox" checked={!!state.reflect} onChange={(e) => set({ reflect: e.target.checked })} /> 리플렉터</label>
            <label><input type="checkbox" checked={!!state.lightScreen} onChange={(e) => set({ lightScreen: e.target.checked })} /> 빛의장막</label>
            <label><input type="checkbox" checked={!!state.auroraVeil} onChange={(e) => set({ auroraVeil: e.target.checked })} /> 오로라베일</label>
            {member && (combatant(member)?.abilityId ?? '') && (
              <label><input type="checkbox" checked={!state.abilityOff} onChange={(e) => set({ abilityOff: !e.target.checked })} /> 특성 {ABILITIES[combatant(member)!.abilityId!]?.ko ?? ''} 적용</label>
            )}
            {c.abilityId === 'flashfire' && (
              <label><input type="checkbox" checked={!!state.flashFire} onChange={(e) => set({ flashFire: e.target.checked })} /> 타오르는불꽃 발동</label>
            )}
          </div>
          {STATUS_ABILITIES[c.abilityId ?? ''] && <p className="muted small">{ABILITIES[c.abilityId!]?.ko}: {STATUS_ABILITIES[c.abilityId!].text}</p>}
          <p className="muted small">HP {c.curHp}/{c.stats.hp} · 물리 내구력 {fmt(bulk(c).physicalIndex)} · 특수 내구력 {fmt(bulk(c).specialIndex)}</p>
        </div>
      )}
    </div>
  );
}

function Results({ att, def, field }: { att: Combatant; def: Combatant; field: Field }) {
  const attacks = att.member.moveIds.map((id) => MOVES[id]).filter((m) => m && m.category !== 'Status');
  const rows = attacks.map((m) => ({ m, d: calcDamage(att, m, def, field) }));
  return (
    <div className="calc-results">
      <h3>{att.form.ko} → {def.form.ko}</h3>
      {rows.length === 0 && <p className="muted small">공격 기술을 넣어 주세요.</p>}
      {rows.map(({ m, d }) => (
        <div key={m.id} className={`calc-row ${d && d.koN === 1 ? 'ko' : ''}`}>
          <div className="calc-line">
            <strong>{m.ko}</strong>
            <span className="muted small">{TYPE_KO[d?.type ?? m.type]}·{m.category === 'Physical' ? '물리' : '특수'} · 위력 {movePower(m, att) || '-'} · 결정력 {fmt(firepower(att, m, field))}</span>
          </div>
          {d ? <DamageLine d={d} /> : <p className="muted small">이 기술은 계산하지 않습니다 (일격필살·받은 데미지 반사 등).</p>}
          {d && d.max > 0 && <SpNeedPanel att={att} def={def} m={m} field={field} koN={d.koN} />}
        </div>
      ))}
    </div>
  );
}

/** 필요 SP 역산 (열 때만 계산) */
function SpNeedPanel({ att, def, m, field, koN }: { att: Combatant; def: Combatant; m: Move; field: Field; koN: number }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="sp-need" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>필요 SP 계산</summary>
      {open && <SpNeedBody att={att} def={def} m={m} field={field} koN={koN} />}
    </details>
  );
}

function SpNeedBody({ att, def, m, field, koN }: { att: Combatant; def: Combatant; m: Move; field: Field; koN: number }) {
  const goals = [1, 2, 3].filter((n) => n <= Math.max(2, koN));
  const off = goals.map((n) => spForKO(att, m, def, field, n)).filter((x): x is OffenseNeed => !!x);
  const dfn = [1, 2].map((n) => spToSurvive(def, m, att, field, n)).filter((x): x is DefenseNeed => !!x);
  const cur = att.member.sp;
  return (
    <div className="sp-need-body">
      <p className="small"><strong>{att.form.ko}</strong> 공격 쪽 (지금 {STAT_KO[off[0]?.stat ?? 'atk']} SP {off[0] ? cur[off[0].stat] : '-'})</p>
      {off.length === 0 && <p className="muted small">상대 능력치나 고정 데미지를 쓰는 기술이라 SP로 바뀌지 않습니다.</p>}
      <ul className="small">
        {offLines(off).map((line, k) => <li key={k}>{line}</li>)}
      </ul>
      <p className="small"><strong>{def.form.ko}</strong> 방어 쪽 (지금 HP SP {def.member.sp.hp} · {STAT_KO[dfn[0]?.stat ?? 'def']} SP {dfn[0] ? def.member.sp[dfn[0].stat] : '-'})</p>
      <ul className="small">
        {dfn.map((d) => (
          <li key={d.n}>
            {d.n}번 맞고 확정으로 버티기: {d.total === null
              ? 'HP·방어 SP를 어떻게 나눠도 불가'
              : d.total === 0
                ? 'SP 없이도 버팀'
                : <><strong>HP {d.hp} + {STAT_KO[d.stat]} {d.def}</strong> (합 {d.total}){d.already ? ' · 지금 SP로도 버팀' : ''}{!d.fits && <span className="warn-text"> · 다른 SP를 줄여야 함</span>}</>}
          </li>
        ))}
      </ul>
      <p className="muted small">현재 성격·도구·랭크·날씨 그대로, 16단계 난수 모두에서 성립하는 최소값입니다. 버티기는 HP와 방어 SP의 합이 가장 작은 조합입니다.</p>
    </div>
  );
}

/** 공격 쪽 결과를 짧게: 불가한 목표는 한 줄로 묶음 */
function offLines(off: OffenseNeed[]): React.ReactNode[] {
  const lines: React.ReactNode[] = [];
  const impossible = off.filter((o) => o.sp === null);
  if (impossible.length) {
    const o = impossible[impossible.length - 1];
    lines.push(<>확정 {impossible.map((x) => x.n).join('·')}타: SP 32로도 불가{o.boostedNature && o.boostedSp !== null && o.boostedSp !== undefined
      ? <> · {NATURES[o.boostedNature].ko} 성격이면 확정 {o.n}타에 {STAT_KO[o.stat]} SP {o.boostedSp}</>
      : null}</>);
  }
  const possible = off.filter((o) => o.sp !== null);
  for (const o of possible) {
    lines.push(<>확정 {o.n}타: {o.sp === 0 ? 'SP 없이도 가능' : <><strong>{STAT_KO[o.stat]} SP {o.sp}</strong> 이상</>}{!o.fits && <span className="warn-text"> · 다른 SP를 줄여야 함</span>}</>);
    if (o.sp === 0) break; // 그 이상 타수는 당연히 가능
  }
  return lines;
}

function DamageLine({ d }: { d: DamageResult }) {
  if (d.max === 0) return <p><strong>효과 없음</strong></p>;
  return (
    <>
      <p className="calc-dmg">
        <strong>{d.min}~{d.max}</strong> ({pctRange(d)}) · <strong>{d.ko}</strong>
        {d.eff !== 1 && <span className="muted small"> · 상성 ×{d.eff}</span>}
      </p>
      {d.notes.length > 0 && <p className="muted small">{d.notes.join(' · ')}</p>}
      <details className="rolls">
        <summary>난수 16단계 보기</summary>
        {d.rolls.map((r, i) => (
          <p key={i} className="small mono">{d.rolls.length > 1 ? `${i + 1}회째: ` : ''}{r.join(', ')}</p>
        ))}
      </details>
    </>
  );
}

export function CalcView({ team, threats, samples, onSave, onChange }: Props) {
  const [init] = useState<Saved>(() => {
    const saved = load<Saved | null>('md-calc', null);
    if (saved && (saved.a || saved.b)) return { sa: {}, sb: {}, field: {}, ...saved };
    const a = clone(team[0] ?? threats[0]?.member ?? { speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 }, moveIds: ['earthquake'] });
    const t = threats.find((x) => x.member && x.member.speciesId !== a.speciesId);
    const b = t?.member ? clone(t.member) : undefined;
    return { a, b, sa: defaultCondition(a, combatant(a)?.abilityId), sb: defaultCondition(b, b && combatant(b)?.abilityId), field: {} };
  });
  const [a, setA] = useState<TeamMember | undefined>(init.a);
  const [b, setB] = useState<TeamMember | undefined>(init.b);
  const [sa, setSa] = useState<CombatState>(init.sa);
  const [sb, setSb] = useState<CombatState>(init.sb);
  const [field, setField] = useState<Field>(init.field);

  // 입력한 내용은 바로 저장 (다음에 열어도 그대로)
  useEffect(() => { save('md-calc', { a, b, sa, sb, field }); }, [a, b, sa, sb, field]);

  /** 포켓몬을 바꾸면 상태는 초기화하되, 벽은 유지하고 독구슬·화염구슬이면 상태 이상을 미리 넣음 */
  const resetState = (m: TeamMember | undefined, prev: CombatState, prevMember?: TeamMember): CombatState => {
    const sameSpecies = m && prevMember && m.speciesId === prevMember.speciesId;
    const base = sameSpecies ? prev : { reflect: prev.reflect, lightScreen: prev.lightScreen, auroraVeil: prev.auroraVeil };
    const status = m ? defaultCondition(m, combatant(m)?.abilityId).status : '';
    if (!sameSpecies) return { ...base, status };
    if (m?.itemId !== prevMember?.itemId && status) return { ...base, status };
    return base;
  };

  const ca = a ? combatant(a, sa) : undefined;
  const cb = b ? combatant(b, sb) : undefined;
  const fo = ca && cb ? faceOff(ca, cb, field) : undefined;

  const swap = () => { setA(b); setB(a); setSa(sb); setSb(sa); };

  return (
    <div className="view">
      <section>
        <h2>데미지 계산</h2>
        <p className="muted">
          게임과 같은 방식으로 계산합니다: 위력·공격·방어 보정은 4096 단위로 이어 곱하고, 단계마다 오사오입(0.5는 내림)하며, 난수는 85~100%의 16단계입니다.
          「난수 n타」 옆의 %는 16단계 난수(연속기는 타수 확률까지)를 모두 따져 n번 안에 쓰러뜨릴 확률입니다.
        </p>
        <div className="field-bar">
          <label>날씨
            <select value={field.weather ?? 'auto'} onChange={(e) => setField({ ...field, weather: e.target.value === 'auto' ? undefined : e.target.value as Weather })}>
              <option value="auto">자동 (특성)</option>
              {(Object.keys(WEATHER_KO) as Weather[]).map((w) => <option key={w} value={w}>{WEATHER_KO[w]}</option>)}
            </select>
          </label>
          <label>필드
            <select value={field.terrain ?? 'auto'} onChange={(e) => setField({ ...field, terrain: e.target.value === 'auto' ? undefined : e.target.value as Terrain })}>
              <option value="auto">자동 (특성)</option>
              {(Object.keys(TERRAIN_KO) as Terrain[]).map((t) => <option key={t} value={t}>{TERRAIN_KO[t]}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={!!field.crit} onChange={(e) => setField({ ...field, crit: e.target.checked })} /> 급소</label>
          <label className="check"><input type="checkbox" checked={field.entry !== false} onChange={(e) => setField({ ...field, entry: e.target.checked })} /> 등장 특성 반영 (위협·날씨·필드)</label>
          <button className="chip" onClick={swap}>A ⇄ B 바꾸기</button>
        </div>
        {fo && fo.notes.length > 0 && <p className="muted small">자동 반영: {fo.notes.join(' · ')}</p>}
      </section>

      <section className="calc-grid">
        <Side label="포켓몬 A" member={a} state={sa} team={team} threats={threats} samples={samples} onSave={onSave} onMember={(m) => { setSa(resetState(m, sa, a)); setA(m); }} onState={setSa} />
        <Side label="포켓몬 B" member={b} state={sb} team={team} threats={threats} samples={samples} onSave={onSave} onMember={(m) => { setSb(resetState(m, sb, b)); setB(m); }} onState={setSb} />
      </section>

      {ca && cb && (
        <section className="calc-grid">
          <Results att={fo!.a} def={fo!.b} field={fo!.field} />
          <Results att={fo!.b} def={fo!.a} field={fo!.field} />
        </section>
      )}
      <section>
        <SampleManager samples={samples} onSave={onSave} onChange={onChange} />
      </section>
      <section>
        <p className="muted small">
          결정력 = 공격(특공) 실수치 × 위력 × 자속 × 특성·도구·날씨 보정 · 내구력 = HP × 방어(특방) ÷ {BULK_DIVISOR}.
          반영하는 것: 타입 상성, 자속(적응력 2배), 날씨, 필드, 급소(랭크·벽 무시), 랭크, 화상, 벽, 주요 특성(천하장사·테크니션·스킨 계열·멀티스케일·필터 등)과 도구(구애·생명의구슬·달인의띠·반감 열매·돌격조끼 등), 위력이 변하는 기술(로킥·헤비봄버·자이로볼·분출 등), 연속기와 부자유친.
          반영하지 않는 것: 탈(따라큐), 남은 HP 회복(먹다남은음식·열매), 날씨·상태 이상 데미지, 더블배틀 전용 효과.
        </p>
      </section>
    </div>
  );
}
