import { useEffect, useMemo, useState } from 'react';
import { ABILITIES, ITEMS, MOVES, NATURES, SELECTABLE_SPECIES, SPECIES, STAT_IDS, STAT_KO, TYPES, megaFormFor, megaStonesFor, normalize, toID, type Species, type StatID } from '../lib/dex';
import { defensiveMult, type ThreatInfo } from '../lib/analysis';
import { BATTLE_SOURCE, battleEntry, battleSet, commonBuilds, spShort, type Build } from '../lib/battledata';
import { BULK_DIVISOR, applyMod, bestHit, combatant, effectiveSpeed, faceOff } from '../lib/damage';
import { fastestOf, neutralOf, slowestOf, zeroOf } from '../lib/speedtiers';
import { battleForm, type TeamMember } from '../lib/team';
import { fmt, pctRange } from '../lib/format';
import { load, save } from '../lib/storage';
import { TypeBadge } from './Panels';
import { QuickFirepower } from './QuickFirepower';

interface Props {
  team: TeamMember[];
  threats: ThreatInfo[];
}

// 초성 검색: "ㅎㅋㄹ" → 한카리아스
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const initials = (s: string) => [...s].map((c) => {
  const code = c.charCodeAt(0) - 0xac00;
  return code >= 0 && code < 11172 ? CHO[Math.floor(code / 588)] : c;
}).join('');
const isChosung = (q: string) => /^[ㄱ-ㅎ]+$/.test(q);

function search(q: string): Species[] {
  const n = normalize(q);
  if (!n) return [];
  const hits: { s: Species; score: number }[] = [];
  for (const s of SELECTABLE_SPECIES) {
    const ko = normalize(s.ko);
    const keys = isChosung(n) ? [initials(ko)] : [ko, normalize(s.name)];
    const score = keys.some((k) => k.startsWith(n)) ? 0 : keys.some((k) => k.includes(n)) ? 1 : -1;
    if (score >= 0) hits.push({ s, score });
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, 8).map((h) => h.s);
}


/** 실수치 → 같은 값이 되는 이름 (최속·준속·무보정·최저속) */
function speedLabel(base: number, speed: number): string {
  if (speed === fastestOf(base)) return '최속';
  if (speed === neutralOf(base)) return '준속';
  if (speed === zeroOf(base)) return '무보정 무투자';
  if (speed === slowestOf(base)) return '최저속';
  return '';
}

const bulkOf = (b: Build) => ({ phys: Math.round((b.stats.hp * b.stats.def) / BULK_DIVISOR), spec: Math.round((b.stats.hp * b.stats.spd) / BULK_DIVISOR) });

export function QuickSearch({ team, threats }: Props) {
  const [query, setQuery] = useState('');
  const [id, setId] = useState<string | undefined>(() => load<string | null>('md-quick', null) ?? undefined);
  const [recent, setRecent] = useState<string[]>(() => load<string[]>('md-quick-recent', []).filter((x) => SPECIES[x]));
  const [stone, setStone] = useState<string | undefined>();
  useEffect(() => { save('md-quick', id ?? null); }, [id]);

  const results = useMemo(() => search(query), [query]);
  const pick = (sid: string) => {
    const e = battleEntry(sid);
    const base = SPECIES[sid];
    // 메가스톤 사용률이 가장 높으면 메가 폼부터 보여 줌
    const topStone = e?.items.find(([it]) => base && megaFormFor(base, it));
    const firstItem = e?.items[0]?.[0];
    setStone(topStone && topStone[0] === firstItem ? topStone[0] : undefined);
    setId(sid);
    setQuery('');
    const next = [sid, ...recent.filter((x) => x !== sid)].slice(0, 10);
    setRecent(next);
    save('md-quick-recent', next);
  };

  const base = id ? SPECIES[id] : undefined;
  const form = base ? (stone ? megaFormFor(base, stone) ?? base : base) : undefined;
  const entry = id ? battleEntry(id) : undefined;
  const builds = form && entry ? commonBuilds(form, entry, 5) : [];
  const stones = base ? megaStonesFor(base) : [];
  const stonePct = (st: string) => entry?.items.find(([it]) => it === st)?.[1];

  return (
    <div className="view">
      <section className="quick-head">
        <h2>빠른 검색</h2>
        <div className="picker">
          <input
            type="search"
            value={query}
            autoFocus
            placeholder="포켓몬 이름 또는 초성 (예: 한카, ㅎㅋㄹ)"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) pick(results[0].id); }}
          />
          {query && (
            <ul className="suggest">
              {results.length === 0 && <li className="muted">찾는 포켓몬이 없습니다.</li>}
              {results.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => pick(s.id)}>
                    <span>{s.ko}</span>
                    <span className="types">{s.types.map((t) => <TypeBadge key={t} type={t} />)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="presets">
          {recent.length > 0 && <span className="muted small">최근</span>}
          {recent.map((r) => <button key={r} className={`chip ${r === id ? 'on' : ''}`} onClick={() => pick(r)}>{SPECIES[r]?.ko}</button>)}
        </div>
        <div className="presets">
          <span className="muted small">사용률 상위</span>
          {threats.slice(0, 18).map((t) => {
            const sid = SPECIES[t.id]?.mega ? toID(SPECIES[t.id].baseSpecies) : t.id;
            return <button key={t.id} className={`chip ${sid === id ? 'on' : ''}`} onClick={() => pick(sid)}>{SPECIES[sid]?.ko ?? t.species.ko}</button>;
          })}
        </div>
      </section>

      {base && form && (
        <>
          <section>
            <div className="quick-title">
              <h2>{form.ko}</h2>
              <span className="types">{form.types.map((t) => <TypeBadge key={t} type={t} />)}</span>
            </div>
            {stones.length > 0 && (
              <div className="presets">
                <button className={`chip ${!stone ? 'on' : ''}`} onClick={() => setStone(undefined)}>{base.ko}</button>
                {stones.map((st) => (
                  <button key={st.id} className={`chip ${stone === st.id ? 'on' : ''}`} onClick={() => setStone(st.id)}>
                    {megaFormFor(base, st.id)?.ko}{stonePct(st.id) !== undefined && <span className="muted small"> {stonePct(st.id)}%</span>}
                  </button>
                ))}
              </div>
            )}
            <BaseStats form={form} />
            <Weakness form={form} abilityId={stone ? toID(form.abilities[0]) : entry?.abilities[0]?.[0] ?? toID(form.abilities[0])} />
          </section>

          <SpeedBox form={form} builds={builds} team={team} scarfPct={entry?.items.find(([it]) => it === 'choicescarf')?.[1]} />

          <section>
            <h3>내구 · 많이 쓰는 배분</h3>
            {!entry && <p className="muted small">배틀 데이터에 아직 없는 포켓몬입니다. 아래는 기준값입니다.</p>}
            <div className="scroll">
              <table className="grid mini quick-builds">
                <thead>
                  <tr><th>배분 (사용률)</th><th>성격</th><th className="num">H</th><th className="num">A</th><th className="num">B</th><th className="num">C</th><th className="num">D</th><th className="num">S</th><th className="num">물리 내구</th><th className="num">특수 내구</th></tr>
                </thead>
                <tbody>
                  {builds.map((b, k) => {
                    const bk = bulkOf(b);
                    return (
                      <tr key={k}>
                        <td>{spShort(b.sp) || '무투자'} <span className="muted small">{b.spreadPct}%</span></td>
                        <td>{NATURES[b.natureId]?.ko}</td>
                        {STAT_IDS.map((s) => <td key={s} className={`num ${b.sp[s] > 0 ? 'invested' : ''}`}>{b.stats[s]}</td>)}
                        <td className="num">{fmt(bk.phys)}</td>
                        <td className="num">{fmt(bk.spec)}</td>
                      </tr>
                    );
                  })}
                  <ReferenceRows form={form} />
                </tbody>
              </table>
            </div>
            <p className="muted small">
              내구력 = HP × 방어(특방) ÷ {BULK_DIVISOR}. 진하게 표시한 칸은 SP를 넣은 능력치입니다. 성격과 SP 배분은 따로 집계돼서, 배분마다 그 배분과 맞는 성격 중 가장 많이 쓰는 것을 붙였습니다.
            </p>
          </section>

          <QuickFirepower key={`${id}-${stone ?? ''}`} id={id!} stone={stone} team={team} />
          {entry && <UsageBox entry={entry} />}
          {team.length > 0 && <VsTeam id={id!} stone={stone} team={team} />}

          <p className="muted small source">
            배틀 데이터 출처: <a href={BATTLE_SOURCE.url} target="_blank" rel="noreferrer">{BATTLE_SOURCE.name}</a> (싱글, {BATTLE_SOURCE.season} 시즌, {BATTLE_SOURCE.date} 기준)
          </p>
        </>
      )}
    </div>
  );
}

function BaseStats({ form }: { form: Species }) {
  const total = STAT_IDS.reduce((a, s) => a + form.baseStats[s], 0);
  return (
    <div className="base-stats">
      {STAT_IDS.map((s) => (
        <div key={s} className="bs-row">
          <span className="muted small">{STAT_KO[s]}</span>
          <span className="bs-bar"><span style={{ width: `${Math.min(100, (form.baseStats[s] / 180) * 100)}%` }} /></span>
          <strong>{form.baseStats[s]}</strong>
        </div>
      ))}
      <p className="muted small">종족값 합계 {total}</p>
    </div>
  );
}

function Weakness({ form, abilityId }: { form: Species; abilityId?: string }) {
  const groups: [string, number[]][] = [['4배', [4]], ['2배', [2]], ['½', [0.5]], ['¼', [0.25]], ['무효', [0]]];
  const mult = TYPES.map((t) => ({ t, m: defensiveMult(form, abilityId, t) }));
  return (
    <div className="weak-grid">
      {groups.map(([label, ms]) => {
        const list = mult.filter((x) => ms.includes(x.m));
        if (!list.length) return null;
        return (
          <div key={label} className={`weak-row w-${label}`}>
            <span className="weak-label">{label}</span>
            <span className="types">{list.map((x) => <TypeBadge key={x.t} type={x.t} />)}</span>
          </div>
        );
      })}
      {abilityId && ABILITIES[abilityId] && <p className="muted small">특성 {ABILITIES[abilityId].ko} 기준</p>}
    </div>
  );
}

function ReferenceRows({ form }: { form: Species }) {
  const mk = (label: string, sp: Partial<Record<StatID, number>>, natureId: string) => {
    const m: TeamMember = { speciesId: form.id, natureId, sp: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...sp }, moveIds: [] };
    const c = combatant(m);
    if (!c) return null;
    const st = c.stats;
    return (
      <tr key={label} className="ref">
        <td>{label}</td><td>{NATURES[natureId]?.ko}</td>
        {STAT_IDS.map((s) => <td key={s} className="num">{st[s]}</td>)}
        <td className="num">{fmt(Math.round((st.hp * st.def) / BULK_DIVISOR))}</td>
        <td className="num">{fmt(Math.round((st.hp * st.spd) / BULK_DIVISOR))}</td>
      </tr>
    );
  };
  return (
    <>
      {mk('참고: 무투자', {}, 'hardy')}
      {mk('참고: H32 B32 (방어↑)', { hp: 32, def: 32 }, 'bold')}
      {mk('참고: H32 D32 (특방↑)', { hp: 32, spd: 32 }, 'calm')}
    </>
  );
}

function SpeedBox({ form, builds, team, scarfPct }: { form: Species; builds: Build[]; team: TeamMember[]; scarfPct?: number }) {
  const b = form.baseStats.spe;
  const tiers = [
    { label: '최속', v: fastestOf(b) },
    { label: '준속', v: neutralOf(b) },
    { label: '무보정 무투자', v: zeroOf(b) },
    { label: '최저속', v: slowestOf(b) },
  ];
  // 배틀 데이터에서 많이 쓰는 스피드 (배분 사용률 합)
  const dist = new Map<number, number>();
  for (const x of builds) dist.set(x.stats.spe, (dist.get(x.stats.spe) ?? 0) + x.spreadPct);
  const common = [...dist.entries()].sort((a, c) => c[1] - a[1]);
  const mine = team.map((m) => {
    const c = combatant(m);
    return c ? { name: (battleForm(m) ?? SPECIES[m.speciesId])?.ko, speed: effectiveSpeed(c) } : undefined;
  }).filter((x): x is { name: string; speed: number } => !!x);
  const ref = common[0]?.[0] ?? fastestOf(b);
  return (
    <section>
      <h3>스피드 <span className="muted small">종족값 {b}</span></h3>
      <div className="speed-tiers">
        {tiers.map((t) => (
          <div key={t.label} className={`st ${common.some(([v]) => v === t.v) ? 'used' : ''}`}>
            <span className="muted small">{t.label}</span><strong>{t.v}</strong>
          </div>
        ))}
        <div className="st"><span className="muted small">최속 스카프·+1{scarfPct !== undefined && ` (스카프 ${scarfPct}%)`}</span><strong>{applyMod(fastestOf(b), 6144)}</strong></div>
        <div className="st"><span className="muted small">최속 +2랭크</span><strong>{fastestOf(b) * 2}</strong></div>
      </div>
      {common.length > 0 && (
        <p className="small">
          실전에서 많이 쓰는 스피드: {common.slice(0, 3).map(([v, p]) => `${v}${speedLabel(b, v) ? `(${speedLabel(b, v)})` : ''} ${Math.round(p)}%`).join(' · ')}
        </p>
      )}
      {mine.length > 0 && (
        <ul className="vs-speed">
          {mine.map((m) => (
            <li key={m.name} className={m.speed > ref ? 'faster' : m.speed < ref ? 'slower' : 'tie'}>
              <strong>{m.name}</strong> {m.speed} · {m.speed > ref ? '내가 빠름' : m.speed < ref ? '상대가 빠름' : '동속'}
              <span className="muted small"> (상대 {ref} 기준)</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function UsageBox({ entry }: { entry: NonNullable<ReturnType<typeof battleEntry>> }) {
  const row = (label: string, list: [string, number][], name: (id: string) => string | undefined) => (
    <div className="usage-row">
      <span className="muted small">{label}</span>
      {list.map(([x, p]) => <span key={x} className="chip static">{name(x) ?? x} <span className="muted small">{p}%</span></span>)}
    </div>
  );
  return (
    <section>
      <h3>실전 사용률</h3>
      {row('성격', entry.natures, (x) => NATURES[x]?.ko)}
      {row('도구', entry.items, (x) => ITEMS[x]?.ko)}
      {row('특성', entry.abilities, (x) => ABILITIES[x]?.ko)}
      {row('기술', entry.moves, (x) => MOVES[x]?.ko)}
    </section>
  );
}

function VsTeam({ id, stone, team }: { id: string; stone?: string; team: TeamMember[] }) {
  const set = battleSet(id, stone);
  const opp = set ? combatant(set) : undefined;
  if (!set || !opp) return null;
  return (
    <section>
      <h3>내 파티와 주고받는 피해</h3>
      <p className="muted small">
        상대는 실전 1위 조합: {NATURES[set.natureId]?.ko} · {spShort(set.sp)} · {set.itemId ? ITEMS[set.itemId]?.ko : '도구 없음'} · {set.moveIds.map((m) => MOVES[m]?.ko).join(', ')}
      </p>
      <div className="scroll">
        <table className="grid mini">
          <thead><tr><th>내 포켓몬</th><th>내가 주는 피해</th><th>받는 피해</th></tr></thead>
          <tbody>
            {team.map((m, i) => {
              const c = combatant(m);
              if (!c) return null;
              const fo = faceOff(c, opp);
              const mine = bestHit(fo.a, m.moveIds, fo.b, fo.field);
              const theirs = bestHit(fo.b, set.moveIds, fo.a, fo.field);
              return (
                <tr key={i}>
                  <td>{(battleForm(m) ?? SPECIES[m.speciesId])?.ko}</td>
                  <td className={mine && mine.koN === 1 ? 'ko' : ''}>{mine && mine.max > 0 ? <>{mine.move.ko} {pctRange(mine)}<br /><span className="muted small">{mine.ko}</span></> : '-'}</td>
                  <td>{theirs && theirs.max > 0 ? <>{theirs.move.ko} {pctRange(theirs)}<br /><span className="muted small">{theirs.ko}</span></> : '-'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
