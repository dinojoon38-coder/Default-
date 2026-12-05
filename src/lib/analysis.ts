// 파티 분석: 방어 상성, 공격 범위, 역할, 스피드, 피드백.
import {
  TYPES, TYPE_KO, getMove, getNatureMods, getSpecies, megaFormFor, toID, typeEffectiveness,
  type MoveInfo, type SpeciesInfo, type StatID, type StatsTable, type TypeName,
} from './data';
import type { TeamMember } from './parser';

// ---------- 개별 포켓몬 정리 ----------

export interface ResolvedMember {
  member: TeamMember;
  species: SpeciesInfo;
  /** 메가스톤을 지녔다면 메가 폼, 아니면 undefined */
  mega?: SpeciesInfo;
  /** 분석에 쓰는 폼 (메가가 있으면 메가 폼) */
  form: SpeciesInfo;
  moves: MoveInfo[];
  stats: StatsTable;
  ability: string;
}

export function calcStat(stat: StatID, base: number, iv: number, ev: number, level: number, mult = 1): number {
  const core = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100);
  if (stat === 'hp') return base === 1 ? 1 : core + level + 10;
  return Math.floor((core + 5) * mult);
}

export function calcStats(form: SpeciesInfo, m: TeamMember): StatsTable {
  const { plus, minus } = getNatureMods(m.nature);
  const out = {} as StatsTable;
  for (const s of ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as StatID[]) {
    const mult = s === plus ? 1.1 : s === minus ? 0.9 : 1;
    out[s] = calcStat(s, form.baseStats[s], m.ivs[s], m.evs[s], m.level, mult);
  }
  return out;
}

export function resolveMember(m: TeamMember): ResolvedMember | undefined {
  const species = getSpecies(m.species);
  if (!species) return undefined;
  const megaName = megaFormFor(m.species, m.item);
  const mega = megaName ? getSpecies(megaName) : undefined;
  const form = mega ?? species;
  const moves = m.moves.map(getMove).filter((x): x is MoveInfo => !!x);
  // 메가진화 후에는 특성이 바뀌므로 paste 의 특성은 메가 전 특성으로 취급
  const ability = mega ? '' : (m.ability ?? '');
  return { member: m, species, mega, form, moves, stats: calcStats(form, m), ability };
}

// ---------- 방어 상성 ----------

const ABILITY_IMMUNE: Record<string, TypeName[]> = {
  levitate: ['Ground'], eartheater: ['Ground'],
  flashfire: ['Fire'], wellbakedbody: ['Fire'],
  waterabsorb: ['Water'], stormdrain: ['Water'], dryskin: ['Water'],
  voltabsorb: ['Electric'], lightningrod: ['Electric'], motordrive: ['Electric'],
  sapsipper: ['Grass'],
};
const ABILITY_HALVE: Record<string, TypeName[]> = {
  thickfat: ['Fire', 'Ice'], heatproof: ['Fire'], waterbubble: ['Fire'], purifyingsalt: ['Ghost'],
};

export function defensiveMultiplier(r: ResolvedMember, attack: TypeName): number {
  let mult = typeEffectiveness(attack, r.form.types);
  const ab = toID(r.ability);
  if (ABILITY_IMMUNE[ab]?.includes(attack)) return 0;
  if (ABILITY_HALVE[ab]?.includes(attack)) mult *= 0.5;
  if (ab === 'dryskin' && attack === 'Fire') mult *= 1.25;
  return mult;
}

export interface DefensiveRow {
  type: TypeName;
  multipliers: number[];
  weak: number;
  resist: number;
  immune: number;
}

export function defensiveTable(team: ResolvedMember[]): DefensiveRow[] {
  return TYPES.map((type) => {
    const multipliers = team.map((r) => defensiveMultiplier(r, type));
    return {
      type,
      multipliers,
      weak: multipliers.filter((x) => x > 1).length,
      resist: multipliers.filter((x) => x < 1 && x > 0).length,
      immune: multipliers.filter((x) => x === 0).length,
    };
  });
}

// ---------- 공격 범위 ----------

/** 고정 데미지 등 위력 0이지만 공격으로 치는 기술 */
const FIXED_DAMAGE = new Set(['seismictoss', 'nightshade', 'superfang', 'ruination', 'finalgambit']);

export function isAttack(m: MoveInfo): boolean {
  return m.category !== 'Status' && (m.basePower > 0 || FIXED_DAMAGE.has(toID(m.name)));
}

export interface CoverageRow {
  type: TypeName;
  best: number;
  /** 효과가 굉장한 기술을 가진 포켓몬 */
  hitters: string[];
}

export function offensiveCoverage(team: ResolvedMember[]): CoverageRow[] {
  return TYPES.map((def) => {
    let best = 0;
    const hitters: string[] = [];
    for (const r of team) {
      let own = 0;
      for (const mv of r.moves.filter(isAttack)) {
        own = Math.max(own, typeEffectiveness(mv.type, [def]));
      }
      best = Math.max(best, own);
      if (own > 1) hitters.push(r.form.name);
    }
    return { type: def, best, hitters };
  });
}

// ---------- 역할 ----------

const MOVE_ROLES: Record<string, string[]> = {
  '해저드 설치': ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb', 'stoneaxe', 'ceaselessedge'],
  '해저드 제거': ['rapidspin', 'defog', 'mortalspin', 'tidyup', 'courtchange'],
  '교체 기술(피벗)': ['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport', 'chillyreception', 'shedtail'],
  '회복': ['recover', 'roost', 'slackoff', 'softboiled', 'moonlight', 'morningsun', 'synthesis', 'wish', 'strengthsap', 'shoreup', 'milkdrink', 'rest', 'junglehealing'],
  '랭크업': ['swordsdance', 'nastyplot', 'dragondance', 'calmmind', 'quiverdance', 'bulkup', 'shellsmash', 'shiftgear', 'bellydrum', 'coil', 'victorydance', 'tidyup', 'agility', 'irondefense', 'curse'],
  '스피드 컨트롤': ['thunderwave', 'icywind', 'trickroom', 'tailwind', 'electroweb', 'stickyweb', 'nuzzle', 'glare'],
  '상태이상': ['willowisp', 'toxic', 'thunderwave', 'spore', 'sleeppowder', 'yawn', 'glare', 'nuzzle', 'hypnosis'],
  '도구 방해': ['knockoff', 'trick', 'switcheroo'],
  '날씨·필드': ['raindance', 'sunnyday', 'sandstorm', 'snowscape', 'electricterrain', 'grassyterrain', 'psychicterrain', 'mistyterrain'],
};

export interface MemberRoles {
  name: string;
  attackStyle: '물리' | '특수' | '혼합' | '보조';
  roles: string[];
  priorityMoves: string[];
}

export function memberRoles(r: ResolvedMember): MemberRoles {
  const ids = new Set(r.moves.map((m) => toID(m.name)));
  const roles = Object.entries(MOVE_ROLES)
    .filter(([, list]) => list.some((id) => ids.has(id)))
    .map(([role]) => role);
  const attacks = r.moves.filter(isAttack);
  const phys = attacks.filter((m) => m.category === 'Physical').length;
  const spec = attacks.filter((m) => m.category === 'Special').length;
  const attackStyle = attacks.length === 0 ? '보조' : phys && spec ? '혼합' : phys ? '물리' : '특수';
  const priorityMoves = attacks.filter((m) => m.priority > 0).map((m) => m.name);
  if (priorityMoves.length) roles.push('선공기');
  const { hp, def, spd } = r.form.baseStats;
  if (hp + def + spd >= 300) roles.push('내구형');
  return { name: r.form.name, attackStyle, roles, priorityMoves };
}

// ---------- 스피드 ----------

export interface SpeedEntry {
  name: string;
  speed: number;
  scarf: boolean;
  effective: number;
}

export function speedTiers(team: ResolvedMember[]): SpeedEntry[] {
  return team
    .map((r) => {
      const scarf = toID(r.member.item ?? '') === 'choicescarf';
      const speed = r.stats.spe;
      return { name: r.form.name, speed, scarf, effective: scarf ? Math.floor(speed * 1.5) : speed };
    })
    .sort((a, b) => b.effective - a.effective);
}

// ---------- 위협(환경) 매치업 ----------

export interface ThreatMatchup {
  threat: string;
  types: TypeName[];
  /** 위협의 자속 타입 공격을 반감 이하로 받는 아군 */
  safeSwitchIns: string[];
  /** 위협에게 효과가 굉장한 공격을 가진 아군 */
  checks: string[];
  /** 위협보다 빠른 아군 (스카프 포함, 위협은 최속 가정) */
  outspeeders: string[];
  verdict: 'good' | 'ok' | 'bad';
}

export function threatMatchup(team: ResolvedMember[], threatName: string): ThreatMatchup | undefined {
  const threat = getSpecies(threatName);
  if (!threat) return undefined;
  // 위협의 최대 스피드: 개체값 31, 노력치 252, 성격 보정 1.1, 레벨 50
  const threatSpeed = calcStat('spe', threat.baseStats.spe, 31, 252, 50, 1.1);
  const safeSwitchIns: string[] = [];
  const checks: string[] = [];
  const outspeeders: string[] = [];
  for (const r of team) {
    if (threat.types.every((t) => defensiveMultiplier(r, t) < 1)) safeSwitchIns.push(r.form.name);
    if (r.moves.filter(isAttack).some((m) => typeEffectiveness(m.type, threat.types) > 1)) checks.push(r.form.name);
    const mySpeed = toID(r.member.item ?? '') === 'choicescarf' ? Math.floor(r.stats.spe * 1.5) : r.stats.spe;
    if (mySpeed > threatSpeed) outspeeders.push(r.form.name);
  }
  const score = (safeSwitchIns.length > 0 ? 1 : 0) + (checks.length > 0 ? 1 : 0) + (outspeeders.length > 0 ? 1 : 0);
  const verdict = score >= 2 ? 'good' : score === 1 ? 'ok' : 'bad';
  return { threat: threat.name, types: threat.types, safeSwitchIns, checks, outspeeders, verdict };
}

// ---------- 피드백 ----------

export type FeedbackLevel = 'critical' | 'warning' | 'good' | 'tip';

export interface Feedback {
  level: FeedbackLevel;
  message: string;
}

export interface TeamAnalysis {
  members: ResolvedMember[];
  defensive: DefensiveRow[];
  coverage: CoverageRow[];
  roles: MemberRoles[];
  speed: SpeedEntry[];
  feedback: Feedback[];
}

export function analyzeTeam(team: TeamMember[]): TeamAnalysis {
  const members = team.map(resolveMember).filter((x): x is ResolvedMember => !!x);
  const defensive = defensiveTable(members);
  const coverage = offensiveCoverage(members);
  const roles = members.map(memberRoles);
  const speed = speedTiers(members);
  const feedback: Feedback[] = [];
  if (members.length === 0) return { members, defensive, coverage, roles, speed, feedback };

  // 방어 상성
  for (const row of defensive) {
    const ko = TYPE_KO[row.type];
    const answers = row.resist + row.immune;
    if (row.weak >= 3 && answers === 0) {
      feedback.push({ level: 'critical', message: `${ko} 타입 약점이 ${row.weak}마리에 겹치는데, 받아줄 포켓몬이 없습니다.` });
    } else if (row.weak >= 3) {
      feedback.push({ level: 'warning', message: `${ko} 타입 약점이 ${row.weak}마리에 겹칩니다. (반감/무효 ${answers}마리)` });
    } else if (row.weak >= 2 && answers === 0) {
      feedback.push({ level: 'warning', message: `${ko} 타입을 반감하거나 무효로 하는 포켓몬이 없습니다. (약점 ${row.weak}마리)` });
    }
  }

  // 공격 범위
  const unhittable = coverage.filter((c) => c.best < 1).map((c) => TYPE_KO[c.type]);
  if (unhittable.length) {
    feedback.push({ level: 'critical', message: `${unhittable.join(', ')} 타입에게 등배 이상으로 들어가는 공격이 없습니다.` });
  }
  const neutralOnly = coverage.filter((c) => c.best === 1).map((c) => TYPE_KO[c.type]);
  if (neutralOnly.length >= 4) {
    feedback.push({ level: 'tip', message: `${neutralOnly.join(', ')} 타입은 효과가 굉장한 기술이 없습니다. 견제 기술을 고려해 보세요.` });
  }

  // 역할 구성
  const has = (role: string) => roles.some((r) => r.roles.includes(role));
  const phys = roles.filter((r) => r.attackStyle === '물리' || r.attackStyle === '혼합').length;
  const spec = roles.filter((r) => r.attackStyle === '특수' || r.attackStyle === '혼합').length;
  if (phys === 0) feedback.push({ level: 'warning', message: '물리 어태커가 없습니다. 특수 막이 한 마리에 막힐 수 있습니다.' });
  else if (spec === 0) feedback.push({ level: 'warning', message: '특수 어태커가 없습니다. 물리 막이 한 마리에 막힐 수 있습니다.' });
  else feedback.push({ level: 'good', message: `물리 ${phys}마리 · 특수 ${spec}마리로 공격 균형이 잡혀 있습니다.` });

  if (!has('해저드 설치')) feedback.push({ level: 'tip', message: '스텔스록 같은 해저드 설치 기술이 없습니다. 싱글에서는 교체 압박 수단이 됩니다.' });
  if (!has('교체 기술(피벗)')) feedback.push({ level: 'tip', message: '유턴·볼트체인지 같은 교체 기술이 없어 상대에 맞춘 교체가 어렵습니다.' });
  if (!has('회복')) feedback.push({ level: 'tip', message: '회복 기술을 가진 포켓몬이 없어 장기전에 약할 수 있습니다.' });
  if (!has('선공기') && !has('스피드 컨트롤') && !team.some((m) => toID(m.item ?? '') === 'choicescarf')) {
    feedback.push({ level: 'warning', message: '선공기·스피드 컨트롤·구애스카프가 없어 빠른 상대에게 일방적으로 맞을 수 있습니다.' });
  }

  // 메가진화
  const megas = members.filter((m) => m.mega);
  if (megas.length === 0) feedback.push({ level: 'tip', message: '메가진화 포켓몬이 없습니다. 배틀당 1번 쓸 수 있는 메가진화를 활용해 보세요.' });
  else if (megas.length === 1) feedback.push({ level: 'good', message: `메가진화 담당: ${megas[0].form.name}` });

  // 성격·노력치 미입력
  for (const m of members) {
    const total = Object.values(m.member.evs).reduce((a, b) => a + b, 0);
    if (total === 0) feedback.push({ level: 'tip', message: `${m.form.name}의 노력치가 입력되지 않아 실수치가 낮게 계산됩니다.` });
  }

  const order: FeedbackLevel[] = ['critical', 'warning', 'tip', 'good'];
  feedback.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  return { members, defensive, coverage, roles, speed, feedback };
}
