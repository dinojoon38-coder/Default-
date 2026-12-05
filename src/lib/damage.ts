// 레벨 50 데미지 계산 (주요 도구·특성 보정 포함한 간이 계산기).
import { MOVES, toID, type Move, type Species, type StatsTable } from './dex';
import { defensiveMult } from './analysis';
import { battleForm, calcStats, type TeamMember } from './team';

export interface Combatant {
  form: Species;
  stats: StatsTable;
  itemId?: string;
  abilityId?: string;
}

export function combatant(m: TeamMember): Combatant | undefined {
  const form = battleForm(m);
  if (!form) return undefined;
  const isMega = form.id !== m.speciesId;
  return {
    form,
    stats: calcStats(form, m),
    itemId: m.itemId,
    abilityId: isMega ? toID(form.abilities[0]) : m.abilityId,
  };
}

const TYPE_ITEMS: Record<string, string> = {
  charcoal: 'Fire', mysticwater: 'Water', magnet: 'Electric', miracleseed: 'Grass', nevermeltice: 'Ice',
  blackbelt: 'Fighting', poisonbarb: 'Poison', softsand: 'Ground', sharpbeak: 'Flying', twistedspoon: 'Psychic',
  silverpowder: 'Bug', hardstone: 'Rock', spelltag: 'Ghost', dragonfang: 'Dragon', blackglasses: 'Dark',
  metalcoat: 'Steel', fairyfeather: 'Fairy', silkscarf: 'Normal',
};
const VARIABLE_POWER: Record<string, number> = {
  lowkick: 80, grassknot: 80, heavyslam: 80, heatcrash: 80, gyroball: 60, electroball: 60, foulplay: 95,
  storedpower: 60, acrobatics: 110, weatherball: 50, terrainpulse: 50, hex: 65, facade: 70, crushgrip: 100,
  hardpress: 60, waterspout: 150, eruption: 150, punishment: 60, wringout: 60,
};
const FIXED_DAMAGE: Record<string, number> = { seismictoss: 50, nightshade: 50 };

export function movePower(m: Move): number {
  return m.basePower > 0 ? m.basePower : (VARIABLE_POWER[m.id] ?? 0);
}

function attackMods(att: Combatant, m: Move): { stat: number; power: number; mult: number } {
  const physical = m.category === 'Physical';
  let stat = physical ? att.stats.atk : att.stats.spa;
  if (m.id === 'bodypress') stat = att.stats.def;
  let power = movePower(m);
  let mult = 1;
  const ab = att.abilityId ?? '';
  const it = att.itemId ?? '';
  if (physical && (ab === 'hugepower' || ab === 'purepower')) stat *= 2;
  if (physical && it === 'choiceband') stat = Math.floor(stat * 1.5);
  if (!physical && it === 'choicespecs') stat = Math.floor(stat * 1.5);
  if (ab === 'technician' && power <= 60) power = Math.floor(power * 1.5);
  if (ab === 'toughclaws' && m.contact) mult *= 1.3;
  if (ab === 'sheerforce') mult *= 1.3;
  if (ab === 'ironfist' && /punch/.test(m.id)) mult *= 1.2;
  if (ab === 'strongjaw' && /fang|bite|crunch|jaw/.test(m.id)) mult *= 1.5;
  if (ab === 'sharpness' && /slash|cut|blade|razor|cutter|axe|sword|psychocut|leafblade|nightslash|xscissor|aquacutter|ceaselessedge/.test(m.id)) mult *= 1.5;
  if (it === 'lifeorb') mult *= 1.3;
  if (TYPE_ITEMS[it] === m.type) mult *= 1.2;
  return { stat, power, mult };
}

function stabOf(att: Combatant, m: Move): number {
  if (!att.form.types.includes(m.type)) return 1;
  return att.abilityId === 'adaptability' ? 2 : 1.5;
}

/** 결정력: 공격 실수치 × 위력 × 자속 × 도구·특성 보정 */
export function firepower(att: Combatant, m: Move): number {
  if (m.category === 'Status') return 0;
  const { stat, power, mult } = attackMods(att, m);
  return Math.round(stat * power * stabOf(att, m) * mult);
}

/** 물리·특수 내구: HP × 방어(특방) (돌격조끼 반영) */
export function bulk(c: Combatant): { physical: number; special: number } {
  const spd = c.itemId === 'assaultvest' ? Math.floor(c.stats.spd * 1.5) : c.stats.spd;
  const def = c.abilityId === 'furcoat' ? c.stats.def * 2 : c.stats.def;
  return { physical: c.stats.hp * def, special: c.stats.hp * spd };
}

export interface DamageResult {
  min: number;
  max: number;
  minPct: number;
  maxPct: number;
  eff: number;
  ko: string;
}

export function calcDamage(att: Combatant, m: Move, def: Combatant): DamageResult | undefined {
  if (m.category === 'Status') return undefined;
  const hp = def.stats.hp;
  const eff = defensiveMult(def.form, def.abilityId, m.type);
  let min: number;
  let max: number;
  if (FIXED_DAMAGE[m.id] !== undefined) {
    min = max = eff === 0 ? 0 : FIXED_DAMAGE[m.id];
  } else {
    const { stat, power, mult } = attackMods(att, m);
    if (power === 0) return undefined;
    let d = m.category === 'Physical' ? def.stats.def : def.stats.spd;
    if (m.category === 'Special' && def.itemId === 'assaultvest') d = Math.floor(d * 1.5);
    if (m.category === 'Physical' && def.abilityId === 'furcoat') d *= 2;
    const base = Math.floor(Math.floor((Math.floor((2 * 50) / 5 + 2) * power * stat) / d) / 50) + 2;
    let other = mult * stabOf(att, m) * eff;
    if (att.itemId === 'expertbelt' && eff > 1) other *= 1.2;
    if ((def.abilityId === 'multiscale' || def.abilityId === 'shadowshield')) other *= 0.5;
    max = Math.floor(base * other);
    min = Math.floor(Math.floor(base * 0.85) * other);
  }
  const minPct = Math.round((min / hp) * 1000) / 10;
  const maxPct = Math.round((max / hp) * 1000) / 10;
  return { min, max, minPct, maxPct, eff, ko: koText(min, max, hp) };
}

function koText(min: number, max: number, hp: number): string {
  if (max <= 0) return '효과 없음';
  const sure = Math.ceil(hp / Math.max(1, min));
  const maybe = Math.ceil(hp / max);
  if (sure === maybe) return `확정 ${sure}타`;
  return `난수 ${maybe}타`;
}

/** 이 포켓몬의 공격 기술 중 상대에게 가장 아픈 것 */
export function bestHit(att: Combatant, moveIds: string[], def: Combatant): { move: Move; dmg: DamageResult } | undefined {
  let best: { move: Move; dmg: DamageResult } | undefined;
  for (const id of moveIds) {
    const m = MOVES[id];
    if (!m) continue;
    const dmg = calcDamage(att, m, def);
    if (dmg && (!best || dmg.max > best.dmg.max)) best = { move: m, dmg };
  }
  return best;
}

