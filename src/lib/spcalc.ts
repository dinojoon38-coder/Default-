// SP 역산: 원하는 결과(확정 n타 / 확정 n타 버티기)에 필요한 최소 SP.
// 데미지는 게임과 같은 계산(damage.ts)을 SP를 바꿔 가며 다시 돌려 찾습니다.
import type { Move, StatID } from './dex';
import { NATURES } from './dex';
import { SURE, combatant, koChances, type CombatState, type Combatant, type Field } from './damage';
import { SP_PER_STAT, SP_TOTAL, type TeamMember } from './team';

/** 계산기 상태를 그대로 둔 채 세트만 바꾸기 위한 상태 복원 */
export function stateOf(c: Combatant): CombatState {
  return {
    boosts: c.boosts,
    status: c.status,
    hpPct: c.curHp >= c.stats.hp ? 100 : (c.curHp / c.stats.hp) * 100,
    flashFire: c.flashFire,
    reflect: c.reflect,
    lightScreen: c.lightScreen,
    auroraVeil: c.auroraVeil,
    abilityOff: c.abilityId === '',
  };
}

function withSp(c: Combatant, patch: Partial<Record<StatID, number>>, natureId?: string): Combatant | undefined {
  const m: TeamMember = { ...c.member, sp: { ...c.member.sp, ...patch }, natureId: natureId ?? c.member.natureId };
  return combatant(m, stateOf(c));
}

const spTotal = (m: TeamMember) => Object.values(m.sp).reduce((a, b) => a + b, 0);

/** 이 기술의 공격에 쓰이는 능력치 (속임수처럼 상대 능력치를 쓰면 undefined) */
export function offenseStat(m: Move): StatID | undefined {
  if (m.offPokemon === 'target') return undefined;
  if (m.offStat) return m.offStat;
  return m.category === 'Physical' ? 'atk' : 'spa';
}

export interface OffenseNeed {
  n: number;
  stat: StatID;
  /** 필요한 SP (현재 성격 기준). null이면 32로도 불가 */
  sp: number | null;
  /** 현재 성격으로 불가할 때 보정 성격이면 필요한 SP */
  boostedSp?: number | null;
  boostedNature?: string;
  /** 다른 능력치를 그대로 두고 남는 SP 안에서 가능한지 */
  fits: boolean;
}

const sureWithin = (p: number[] | undefined, n: number) => !!p && p[n - 1] >= SURE;

function minSp(test: (sp: number) => boolean): number | null {
  if (!test(SP_PER_STAT)) return null;
  let lo = 0;
  let hi = SP_PER_STAT;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (test(mid)) hi = mid; else lo = mid + 1;
  }
  return lo;
}

/** 공격 측: 확정 n타에 필요한 최소 SP */
export function spForKO(att: Combatant, m: Move, def: Combatant, field: Field, n: number): OffenseNeed | undefined {
  const stat = offenseStat(m);
  if (!stat || m.damage !== undefined) return undefined;
  const test = (natureId?: string) => (sp: number) => {
    const c = withSp(att, { [stat]: sp }, natureId);
    return !!c && sureWithin(koChances(c, m, def, field, n), n);
  };
  const sp = minSp(test());
  const free = SP_TOTAL - (spTotal(att.member) - att.member.sp[stat]);
  const out: OffenseNeed = { n, stat, sp, fits: sp !== null && sp <= free };
  const nature = NATURES[att.member.natureId];
  if (sp === null && nature?.plus !== stat) {
    const boosted = Object.values(NATURES).find((x) => x.plus === stat && x.minus === (stat === 'atk' ? 'spa' : stat === 'spa' ? 'atk' : 'spa'))
      ?? Object.values(NATURES).find((x) => x.plus === stat);
    if (boosted) {
      out.boostedNature = boosted.id;
      out.boostedSp = minSp(test(boosted.id));
    }
  }
  return out;
}

export interface DefenseNeed {
  n: number;
  stat: 'def' | 'spd';
  /** 필요한 HP·방어(특방) SP. null이면 불가 */
  hp: number | null;
  def: number | null;
  total: number | null;
  /** 지금 이미 버팀 */
  already: boolean;
  /** 다른 능력치를 그대로 두고 남는 SP 안에서 가능한지 */
  fits: boolean;
}

/** 방어 측: n번 맞아도 확정으로 버티는 HP·방어 SP 조합 중 합이 가장 작은 것 */
export function spToSurvive(def: Combatant, m: Move, att: Combatant, field: Field, n: number): DefenseNeed | undefined {
  if (m.category === 'Status') return undefined;
  const stat: 'def' | 'spd' = m.defStat ?? (m.category === 'Physical' ? 'def' : 'spd');
  const survives = (hp: number, d: number) => {
    const c = withSp(def, { hp, [stat]: d });
    const p = c && koChances(att, m, c, field, n);
    return !!p && p[n - 1] === 0;
  };
  const cur = def.member.sp;
  const already = survives(cur.hp, cur[stat]);
  const budget = SP_TOTAL - (spTotal(def.member) - cur.hp - cur[stat]);
  let best: { hp: number; def: number } | undefined;
  for (let hp = 0; hp <= SP_PER_STAT; hp++) {
    const d = minSp((x) => survives(hp, x));
    if (d === null) continue;
    // 합이 같으면 HP를 더 쓰는 쪽(물리·특수 모두에 도움)
    if (!best || hp + d < best.hp + best.def || (hp + d === best.hp + best.def && hp > best.hp)) best = { hp, def: d };
  }
  return {
    n, stat, already,
    hp: best?.hp ?? null,
    def: best?.def ?? null,
    total: best ? best.hp + best.def : null,
    fits: !!best && best.hp + best.def <= budget,
  };
}
