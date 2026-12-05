// 스피드 비교: 내 포켓몬 실수치가 최속·준속 몇 족과 같은지, 어디까지 추월하는지, 근처(격전지)에 누가 있는지.
// Champions 레벨 50: 최속 = ⌊(종족값 + 32 + 20) × 1.1⌋, 준속 = 종족값 + 52
import { SPECIES, type Species } from './dex';
import { applyMod, combatant, effectiveSpeed } from './damage';
import { SP_PER_STAT, calcStat, type TeamMember } from './team';

export const fastestOf = (base: number) => calcStat('spe', base, SP_PER_STAT, 1.1);
export const neutralOf = (base: number) => calcStat('spe', base, SP_PER_STAT, 1);
/** 무보정 무투자 (SP 0, 보정 없는 성격) */
export const zeroOf = (base: number) => calcStat('spe', base, 0, 1);
/** 최저속 (SP 0, 스피드↓ 성격) — 트릭룸용 */
export const slowestOf = (base: number) => calcStat('spe', base, 0, 0.9);

export type TierKey = 'fastest' | 'neutral' | 'zero' | 'slowest';
export const TIERS: { key: TierKey; label: string; f: (b: number) => number }[] = [
  { key: 'fastest', label: '최속', f: fastestOf },
  { key: 'neutral', label: '준속', f: neutralOf },
  { key: 'zero', label: '무보정 무투자', f: zeroOf },
  { key: 'slowest', label: '최저속', f: slowestOf },
];
/** 참가 가능한 포켓몬 중 가장 높은 스피드 종족값 */
export const MAX_BASE = Math.max(...Object.values(SPECIES).map((s) => s.baseStats.spe));

export interface SpeedMon {
  id: string;
  ko: string;
  base: number;
  /** 사용률 순위 (없으면 순위 밖) */
  rank?: number;
}

/** 참가 가능한 모든 포켓몬(메가 포함) */
const POOL: Species[] = Object.values(SPECIES);

function monsWithBase(base: number, rankOf: Map<string, number>): SpeedMon[] {
  return POOL.filter((s) => s.baseStats.spe === base)
    .map((s) => ({ id: s.id, ko: s.ko, base, rank: rankOf.get(s.id) ?? (s.mega ? rankOf.get(`base:${s.baseSpecies}`) : undefined) }))
    .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || a.ko.localeCompare(b.ko, 'ko'));
}

/** 실수치 speed와 같아지는 종족값 (없으면 undefined) */
function baseFor(speed: number, f: (b: number) => number): number | undefined {
  for (let b = 1; b <= 255; b++) if (f(b) === speed) return b;
  return undefined;
}
/** speed보다 느린 가장 높은 종족값 (= 이 종족값 이하는 모두 추월) */
function beatUpTo(speed: number, f: (b: number) => number): number {
  let best = 0;
  for (let b = 1; b <= 255; b++) if (f(b) < speed) best = b;
  return best;
}
/** speed보다 느린(트릭룸에서 먼저 움직이게 되는) 최저속 종족값의 하한: 이 종족값 이상은 트릭룸에서 나보다 늦음 */
function trickRoomFrom(speed: number): number {
  for (let b = 1; b <= 255; b++) if (slowestOf(b) > speed) return b;
  return 256;
}

export interface TierHit { base: number; mons: SpeedMon[] }

export interface LadderRow {
  speed: number;
  tiers: Partial<Record<TierKey, TierHit>>;
  mine: boolean;
}

export interface SpeedProfile {
  name: string;
  speed: number;
  spSpe: number;
  scarf: boolean;
  /** 같은 실수치가 되는 종족값 (최속·준속·무보정 무투자·최저속) */
  same: Partial<Record<TierKey, TierHit>>;
  /** 트릭룸: 최저속 n족 이상에게는 먼저 움직임 */
  trickRoomFrom: number;
  /** 느린 포켓몬 (트릭룸 비교가 의미 있음) */
  slow: boolean;
  /** 최속 n족 이하 · 준속 n족 이하는 모두 추월 */
  beatFastest: number;
  beatNeutral: number;
  /** +1 랭크 / 스카프 (안 들었을 때) 실수치와 추월 범위 */
  plusOne: { speed: number; beatFastest: number };
  withScarf?: { speed: number; beatFastest: number };
  ladder: LadderRow[];
}

function rowFor(speed: number, rankOf: Map<string, number>, mine: boolean, keys: TierKey[]): LadderRow {
  const tiers: Partial<Record<TierKey, TierHit>> = {};
  for (const t of TIERS) {
    if (!keys.includes(t.key)) continue;
    const base = baseFor(speed, t.f);
    if (base === undefined) continue;
    const mons = monsWithBase(base, rankOf);
    if (mons.length) tiers[t.key] = { base, mons };
  }
  return { speed, mine, tiers };
}

/** 느린 포켓몬 기준: 이 실수치 이하면 무투자·최저속 비교도 함께 */
export const SLOW_LINE = 100;

export function speedProfile(m: TeamMember, ranking: string[], window = 10): SpeedProfile | undefined {
  const c = combatant(m);
  if (!c) return undefined;
  const rankOf = new Map<string, number>(ranking.map((id, i) => [id, i + 1]));
  // 순위권 포켓몬의 메가 폼도 순위권으로 표시
  ranking.forEach((id, i) => { const b = SPECIES[id]?.baseSpecies; if (b && !rankOf.has(`base:${b}`)) rankOf.set(`base:${b}`, i + 1); });
  const speed = effectiveSpeed(c);
  const scarf = m.itemId === 'choicescarf';
  const slow = speed <= SLOW_LINE;
  const keys: TierKey[] = slow ? ['fastest', 'neutral', 'zero', 'slowest'] : ['fastest', 'neutral'];
  const same = rowFor(speed, rankOf, true, keys);
  const plus = combatant(m, { boosts: { spe: 1 } });
  const plusSpeed = plus ? effectiveSpeed(plus) : speed;
  const ladder: LadderRow[] = [];
  for (let v = speed + window; v >= speed - window; v--) {
    const r = rowFor(v, rankOf, v === speed, keys);
    if (r.mine || Object.keys(r.tiers).length) ladder.push(r);
  }
  const scarfSpeed = applyMod(speed, 6144);
  return {
    name: c.form.ko,
    speed,
    spSpe: m.sp.spe,
    scarf,
    same: same.tiers,
    trickRoomFrom: trickRoomFrom(speed),
    slow,
    beatFastest: beatUpTo(speed, fastestOf),
    beatNeutral: beatUpTo(speed, neutralOf),
    plusOne: { speed: plusSpeed, beatFastest: beatUpTo(plusSpeed, fastestOf) },
    withScarf: scarf ? undefined : { speed: scarfSpeed, beatFastest: beatUpTo(scarfSpeed, fastestOf) },
    ladder,
  };
}
