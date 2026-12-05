// 스피드 라인: 내 포켓몬 실수치와 사용률 상위권의 최속·준속·스카프 스피드를 한 줄로 정렬
import { applyMod, combatant, effectiveSpeed } from './damage';
import type { ThreatInfo } from './analysis';
import { battleForm, calcStat, SP_PER_STAT, type TeamMember } from './team';
import { SPECIES } from './dex';

export interface SpeedEntry {
  key: string;
  speed: number;
  name: string;
  /** 최속, 준속, 스카프 최속, 실수치 … */
  tier: string;
  mine: boolean;
  rank?: number;
}

export interface SpeedOptions {
  top: number;
  /** 상위권 전부 스카프 최속도 표시 (예상 세트가 스카프면 항상 표시) */
  scarf: boolean;
  /** 내 포켓몬 +1 랭크 줄 추가 */
  boost: boolean;
}

const scarfOf = (s: number) => applyMod(s, 6144);

export function speedTiers(team: TeamMember[], threats: ThreatInfo[], o: SpeedOptions): SpeedEntry[] {
  const out: SpeedEntry[] = [];
  team.forEach((m, i) => {
    const c = combatant(m);
    if (!c) return;
    const spe = effectiveSpeed(c);
    const scarf = m.itemId === 'choicescarf';
    out.push({ key: `m${i}`, speed: spe, name: c.form.ko, tier: scarf ? '내 포켓몬 · 스카프' : '내 포켓몬', mine: true });
    if (o.boost) {
      const b = combatant(m, { boosts: { spe: 1 } });
      if (b) out.push({ key: `m${i}+1`, speed: effectiveSpeed(b), name: c.form.ko, tier: '내 포켓몬 · +1 랭크', mine: true });
    }
  });
  for (const t of threats.slice(0, o.top)) {
    const form = t.member ? (battleForm(t.member) ?? t.species) : t.species;
    const base = form.baseStats.spe;
    if (t.sample && t.member) {
      const c = combatant(t.member);
      if (c) out.push({ key: `t${t.id}s`, speed: effectiveSpeed(c), name: form.ko, tier: '내 샘플', mine: false, rank: t.rank });
      continue;
    }
    const fastest = calcStat('spe', base, SP_PER_STAT, 1.1);
    out.push({ key: `t${t.id}f`, speed: fastest, name: form.ko, tier: '최속', mine: false, rank: t.rank });
    out.push({ key: `t${t.id}n`, speed: calcStat('spe', base, SP_PER_STAT, 1), name: form.ko, tier: '준속', mine: false, rank: t.rank });
    if (o.scarf || t.member?.itemId === 'choicescarf') {
      out.push({ key: `t${t.id}c`, speed: scarfOf(fastest), name: form.ko, tier: '스카프 최속', mine: false, rank: t.rank });
    }
  }
  return out.sort((a, b) => b.speed - a.speed || Number(b.mine) - Number(a.mine));
}

export interface SpeedSummary {
  name: string;
  speed: number;
  /** 상위권 최속보다 빠른 수 / 동속 / 느린 수 */
  faster: number;
  tie: number;
  slower: string[];
}

/** 내 포켓몬마다 상위권 최속(샘플이면 실수치)과 비교 */
export function speedSummary(team: TeamMember[], threats: ThreatInfo[], top: number): SpeedSummary[] {
  const foes = threats.slice(0, top).map((t) => {
    const form = t.member ? (battleForm(t.member) ?? t.species) : t.species;
    const c = t.sample && t.member ? combatant(t.member) : undefined;
    return { name: form.ko, base: SPECIES[t.id]?.baseSpecies, speed: c ? effectiveSpeed(c) : calcStat('spe', form.baseStats.spe, SP_PER_STAT, 1.1) };
  });
  return team.map((m) => {
    const c = combatant(m);
    const spe = c ? effectiveSpeed(c) : 0;
    const others = foes.filter((f) => f.base !== SPECIES[m.speciesId]?.baseSpecies);
    return {
      name: c?.form.ko ?? m.speciesId,
      speed: spe,
      faster: others.filter((f) => spe > f.speed).length,
      tie: others.filter((f) => spe === f.speed).length,
      slower: others.filter((f) => spe < f.speed).map((f) => f.name),
    };
  });
}
