import { useMemo, useState } from 'react';
import { ITEMS, MOVES, NATURES, SPECIES, TYPE_KO, isAttack, learnset, megaFormFor, normalize, type StatsTable } from '../lib/dex';
import { battleEntry, commonBuilds, spShort } from '../lib/battledata';
import { STATUS_KO, WEATHER_SETTERS, TERRAIN_SETTERS, calcDamage, combatant, faceOff, firepower, movePower, type Field, type Status } from '../lib/damage';
import { STATUS_ABILITIES, defaultCondition } from '../lib/samples';
import { battleForm, type TeamMember } from '../lib/team';
import { fmt, pctRange, rollsTitle } from '../lib/format';
import { load, save } from '../lib/storage';
import { TypeBadge } from './Panels';

interface Props {
  /** 기본 폼 id */
  id: string;
  /** 메가스톤 (메가 폼을 볼 때) */
  stone?: string;
  team: TeamMember[];
}

interface BuildOpt { key: string; label: string; natureId: string; sp: StatsTable }

/** 위력에 영향을 주는 도구만 고를 수 있게 */
const DAMAGE_ITEMS = ['choiceband', 'choicespecs', 'lifeorb', 'expertbelt', 'muscleband', 'wiseglasses'];

/** 빠른 검색: 기술을 넣어 결정력과 내 파티에 주는 피해를 바로 확인 */
export function QuickFirepower({ id, stone, team }: Props) {
  const base = SPECIES[id];
  const form = base ? (stone ? megaFormFor(base, stone) ?? base : base) : undefined;
  const entry = battleEntry(id);

  // 기술: 포켓몬마다 기억. 처음엔 실전 사용률 상위 공격 기술 4개
  const [saved, setSaved] = useState<Record<string, string[]>>(() => load('md-quick-moves', {}));
  const defaults = useMemo(
    () => (entry?.moves ?? []).map(([m]) => MOVES[m]).filter((m) => m && isAttack(m)).slice(0, 4).map((m) => m.id),
    [entry],
  );
  const moves = saved[id] ?? defaults;
  const setMoves = (list: string[]) => { const next = { ...saved, [id]: list }; setSaved(next); save('md-quick-moves', next); };

  // 배분: 실전 상위 배분 + 공격 최대
  const builds: BuildOpt[] = useMemo(() => {
    if (!form) return [];
    const list: BuildOpt[] = (entry ? commonBuilds(form, entry, 4) : []).map((b, k) => ({
      key: `b${k}`, label: `${k + 1}위 ${spShort(b.sp)} ${NATURES[b.natureId]?.ko} (${b.spreadPct}%)`, natureId: b.natureId, sp: b.sp,
    }));
    list.push({ key: 'maxA', label: '공격 최대 (A32 S32 · 고집)', natureId: 'adamant', sp: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 } });
    list.push({ key: 'maxC', label: '특공 최대 (C32 S32 · 조심)', natureId: 'modest', sp: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 } });
    return list;
  }, [form, entry]);
  const [buildKey, setBuildKey] = useState('b0');
  const build = builds.find((b) => b.key === buildKey) ?? builds[0];

  // 도구: 메가 폼이면 메가스톤 고정. 아니면 사용률 상위 도구 중 화력 도구 + 없음
  const itemChoices = useMemo(() => {
    const used = (entry?.items ?? []).map(([it, p]) => ({ id: it, pct: p })).filter((x) => ITEMS[x.id] && !ITEMS[x.id].megaStone);
    const extra = DAMAGE_ITEMS.filter((it) => !used.some((u) => u.id === it)).map((it) => ({ id: it, pct: undefined as number | undefined }));
    return [...used, ...extra];
  }, [entry]);
  const [itemSel, setItemSel] = useState<string | undefined>();
  const itemId = stone ?? itemSel ?? itemChoices[0]?.id;
  const [abilityOff, setAbilityOff] = useState(false);
  const [statusSel, setStatusSel] = useState<Status | undefined>();

  const [query, setQuery] = useState('');
  const learn = useMemo(() => learnset(id).map((m) => MOVES[m]).filter((m) => m && isAttack(m)), [id]);
  const found = useMemo(() => {
    const n = normalize(query);
    if (!n) return [];
    return learn.filter((m) => normalize(m.ko).includes(n) || normalize(m.name).includes(n))
      .sort((a, b) => Number(!normalize(a.ko).startsWith(n)) - Number(!normalize(b.ko).startsWith(n)))
      .slice(0, 8);
  }, [query, learn]);
  const add = (mid: string) => { if (!moves.includes(mid)) setMoves([...moves, mid]); setQuery(''); };

  if (!base || !form || !build) return null;
  const member: TeamMember = {
    speciesId: base.id, natureId: build.natureId, sp: build.sp, itemId,
    abilityId: entry?.abilities[0]?.[0], moveIds: moves,
  };
  const raw = combatant(member);
  if (!raw) return null;
  // 독폭주·독구슬처럼 상태 이상이 전제면 그 상태가 기본
  const status = statusSel ?? defaultCondition(member, raw.abilityId).status;
  const me = combatant(member, { abilityOff, status });
  if (!me) return null;
  const statusRelevant = !!STATUS_ABILITIES[raw.abilityId ?? ''] || moves.includes('facade') || itemId === 'toxicorb' || itemId === 'flameorb';
  const ownField: Field = { weather: WEATHER_SETTERS[me.abilityId ?? ''], terrain: TERRAIN_SETTERS[me.abilityId ?? ''] };
  const foes = team.map((m) => ({ m, c: combatant(m) })).filter((x): x is { m: TeamMember; c: NonNullable<ReturnType<typeof combatant>> } => !!x.c);

  return (
    <section>
      <h3>기술별 결정력</h3>
      <div className="qf-controls">
        <label>배분
          <select value={build.key} onChange={(e) => setBuildKey(e.target.value)}>
            {builds.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
          </select>
        </label>
        <label>도구
          {stone ? <span className="chip static">{ITEMS[stone]?.ko}</span> : (
            <select value={itemId ?? ''} onChange={(e) => setItemSel(e.target.value)}>
              <option value="">없음</option>
              {itemChoices.map((x) => <option key={x.id} value={x.id}>{ITEMS[x.id]?.ko}{x.pct !== undefined ? ` (${x.pct}%)` : ''}</option>)}
            </select>
          )}
        </label>
        {me.abilityId !== undefined && (member.abilityId || stone) && (
          <label className="check"><input type="checkbox" checked={!abilityOff} onChange={(e) => setAbilityOff(!e.target.checked)} /> 특성 적용</label>
        )}
        {statusRelevant && (
          <label>상태 이상
            <select value={status} onChange={(e) => setStatusSel(e.target.value as Status)}>
              {(['', 'tox', 'psn', 'brn', 'par'] as Status[]).map((x) => <option key={x} value={x}>{STATUS_KO[x]}</option>)}
            </select>
          </label>
        )}
      </div>
      <p className="muted small">
        실수치 공격 {me.stats.atk} · 특공 {me.stats.spa} · 스피드 {me.stats.spe}
      </p>

      <div className="picker qf-search">
        <input
          type="search"
          value={query}
          placeholder={`${base.ko}의 기술 추가 (예: ${MOVES[learn[0]?.id]?.ko ?? '지진'})`}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) add(found[0].id); }}
        />
        {query && (
          <ul className="suggest">
            {found.length === 0 && <li className="muted">배우는 공격 기술 중에 없습니다.</li>}
            {found.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => add(m.id)}>
                  <span>{m.ko}</span>
                  <span className="muted small">{m.category === 'Physical' ? '물리' : '특수'} · 위력 {m.basePower || '-'}</span>
                  <TypeBadge type={m.type} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="presets">
        {moves.length > 0 && <button className="chip" onClick={() => setMoves([])}>모두 지우기</button>}
        {saved[id] && <button className="chip" onClick={() => { const next = { ...saved }; delete next[id]; setSaved(next); save('md-quick-moves', next); }}>실전 상위 기술로</button>}
      </div>

      {moves.length > 0 && (
        <div className="scroll">
          <table className="grid mini qf-table">
            <thead>
              <tr>
                <th>기술</th><th className="num">위력</th><th className="num">결정력</th>
                {foes.map(({ m }, i) => <th key={i} className="num">vs {(battleForm(m) ?? SPECIES[m.speciesId])?.ko}</th>)}
                <th />
              </tr>
            </thead>
            <tbody>
              {moves.map((mid) => {
                const mv = MOVES[mid];
                if (!mv) return null;
                const fp = firepower(me, mv, ownField);
                return (
                  <tr key={mid}>
                    <td>{mv.ko}<br /><span className="muted small">{TYPE_KO[mv.type]}·{mv.category === 'Physical' ? '물리' : '특수'}</span></td>
                    <td className="num">{movePower(mv, me) || '-'}{mv.id === 'facade' && me.status && me.status !== 'slp' ? '×2' : ''}</td>
                    <td className="num"><strong>{fp ? fmt(fp) : '-'}</strong></td>
                    {foes.map(({ c }, i) => {
                      const fo = faceOff(me, c);
                      const d = calcDamage(fo.a, mv, fo.b, fo.field);
                      return (
                        <td key={i} className={`num ${d && d.koN === 1 ? 'ko' : ''}`} title={d ? rollsTitle(d) : undefined}>
                          {d ? (d.max === 0 ? '무효' : <>{pctRange(d)}<br /><span className="muted small">{d.ko}</span></>) : '-'}
                        </td>
                      );
                    })}
                    <td><button className="ghost" aria-label={`${mv.ko} 빼기`} onClick={() => setMoves(moves.filter((x) => x !== mid))}>✕</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">
        결정력 = 공격(특공) 실수치 × 위력 × 자속 × 특성·도구 보정. 오른쪽은 내 파티(분석 탭의 세트)에게 주는 피해이고, 위협·날씨 같은 등장 특성도 반영합니다.
        {form.id !== base.id && ` ${form.ko}의 특성으로 계산합니다.`}
      </p>
    </section>
  );
}
