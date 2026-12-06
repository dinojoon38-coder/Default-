// 파티 분석: 방어 상성, 공격 범위, 역할, 스피드, 환경 매치업, 피드백.
import {
  MOVES, SELECTABLE_SPECIES, SPECIES, TYPES, TYPE_KO, isAttack, josa, toID, typeEffectiveness,
  type Move, type Species, type StatsTable, type TypeName,
} from './dex';
import { battleForm, calcStats, maxSpeed, type TeamMember } from './team';
import { MOVE_GROUPS, attackPower, generateSet } from './sets';

export interface Resolved {
  member: TeamMember;
  base: Species;
  form: Species;
  isMega: boolean;
  moves: Move[];
  stats: StatsTable;
  /** 메가진화 후라면 메가 폼의 특성 */
  abilityId: string;
}

export function resolve(m: TeamMember): Resolved | undefined {
  const base = SPECIES[m.speciesId];
  const form = battleForm(m);
  if (!base || !form) return undefined;
  const isMega = form !== base;
  const abilityId = isMega ? toID(form.abilities[0]) : (m.abilityId ?? toID(base.abilities[0]));
  return {
    member: m, base, form, isMega,
    moves: m.moveIds.map((id) => MOVES[id]).filter((x): x is Move => !!x),
    stats: calcStats(form, m),
    abilityId,
  };
}

export function speedOf(r: Resolved): number {
  return r.member.itemId === 'choicescarf' ? Math.floor(r.stats.spe * 1.5) : r.stats.spe;
}

// ---------- 방어 ----------

const ABILITY_IMMUNE: Record<string, TypeName[]> = {
  levitate: ['Ground'], eartheater: ['Ground'], flashfire: ['Fire'], wellbakedbody: ['Fire'],
  waterabsorb: ['Water'], stormdrain: ['Water'], dryskin: ['Water'], voltabsorb: ['Electric'],
  lightningrod: ['Electric'], motordrive: ['Electric'], sapsipper: ['Grass'],
};
const ABILITY_HALVE: Record<string, TypeName[]> = {
  thickfat: ['Fire', 'Ice'], heatproof: ['Fire'], waterbubble: ['Fire'], purifyingsalt: ['Ghost'], fluffy: ['Fire'],
};

export function defensiveMult(form: Species, abilityId: string | undefined, attack: TypeName): number {
  let mult = typeEffectiveness(attack, form.types);
  const ab = abilityId ?? '';
  if (ABILITY_IMMUNE[ab]?.includes(attack)) return 0;
  if (ABILITY_HALVE[ab]?.includes(attack)) mult *= 0.5;
  if (ab === 'dryskin' && attack === 'Fire') mult *= 1.25;
  if ((ab === 'filter' || ab === 'solidrock' || ab === 'prismarmor') && mult > 1) mult *= 0.75;
  if (ab === 'wonderguard' && mult <= 1) return 0;
  return mult;
}

export interface DefensiveRow { type: TypeName; mults: number[]; weak: number; resist: number; immune: number }

export function defensiveTable(team: Resolved[]): DefensiveRow[] {
  return TYPES.map((type) => {
    const mults = team.map((r) => defensiveMult(r.form, r.abilityId, type));
    return {
      type, mults,
      weak: mults.filter((x) => x > 1).length,
      resist: mults.filter((x) => x > 0 && x < 1).length,
      immune: mults.filter((x) => x === 0).length,
    };
  });
}

// ---------- 공격 범위 ----------

export interface CoverageRow { type: TypeName; best: number; hitters: string[] }

export function coverageTable(team: Resolved[]): CoverageRow[] {
  return TYPES.map((def) => {
    let best = 0;
    const hitters: string[] = [];
    for (const r of team) {
      const own = Math.max(0, ...r.moves.filter((m) => attackPower(m) > 0).map((m) => typeEffectiveness(m.type, [def])));
      best = Math.max(best, own);
      if (own > 1) hitters.push(r.form.ko);
    }
    return { type: def, best, hitters };
  });
}

// ---------- 역할 ----------

const ROLE_LABEL: Record<string, string> = {
  hazard: '해저드 설치', removal: '해저드 제거', pivot: '교체 기술', recovery: '회복',
  setup: '랭크업', speedControl: '스피드 컨트롤', status: '상태이상', disrupt: '방해',
};

export interface MemberRoles { style: '물리' | '특수' | '혼합' | '보조'; tags: string[]; priority: string[] }

export function rolesOf(r: Resolved): MemberRoles {
  const ids = new Set(r.member.moveIds);
  const tags = Object.entries(MOVE_GROUPS).filter(([, list]) => list.some((id) => ids.has(id))).map(([k]) => ROLE_LABEL[k]);
  const atk = r.moves.filter((m) => attackPower(m) > 0);
  const phys = atk.some((m) => m.category === 'Physical');
  const spec = atk.some((m) => m.category === 'Special');
  const style = !atk.length ? '보조' : phys && spec ? '혼합' : phys ? '물리' : '특수';
  const priority = atk.filter((m) => m.priority > 0).map((m) => m.ko);
  if (priority.length) tags.push('선공기');
  if (r.member.itemId === 'choicescarf') tags.push('스카프');
  const { hp, def, spd } = r.form.baseStats;
  if (hp + def + spd >= 300) tags.push('내구형');
  return { style, tags, priority };
}

// ---------- 환경(위협) 매치업 ----------

export interface ThreatInfo {
  id: string;
  rank: number;
  species: Species;
  /** 위협이 쓸 것으로 예상하는 공격 타입 (자속 + 예상 세트 기술) */
  attackTypes: TypeName[];
  setMoves: string[];
  role: string;
  speed: number;
  /** 데미지 계산용 예상 세트 */
  member?: TeamMember;
  /** 사용자가 직접 지목한 상대 */
  targeted?: boolean;
  /** 사용자 샘플 세트 사용 중 */
  sample?: boolean;
}

/** override: 사용자가 저장한 샘플을 예상 세트 대신 사용 */
export function threatInfo(id: string, rank: number, override?: TeamMember): ThreatInfo | undefined {
  const sp = SPECIES[id];
  if (!sp) return undefined;
  const set = override ? undefined : generateSet(id, { mega: true });
  const member = override ?? set?.member;
  const form = member?.itemId ? (battleForm(member) ?? sp) : (override ? SPECIES[override.speciesId] ?? sp : sp);
  const setMoves = member?.moveIds ?? [];
  const attackTypes = new Set<TypeName>(form.types);
  for (const id2 of setMoves) {
    const m = MOVES[id2];
    if (m && attackPower(m) > 0) attackTypes.add(m.type);
  }
  const speed = override
    ? Math.floor(calcStats(form, override).spe * (override.itemId === 'choicescarf' ? 1.5 : 1))
    : maxSpeed(form);
  return { id, rank, species: form, attackTypes: [...attackTypes], setMoves, role: set?.role ?? 'Sample', speed, member, sample: !!override };
}

/** 위협 대응 점수: 받아주기 1.5 + 약점 찌르기 1 + 먼저 약점 찌르기 1.5 − 약점 노출 4마리 이상 1 */
export function threatScore(wall: boolean, check: boolean, fastCheck: boolean, exposed: number): number {
  return (wall ? 1.5 : 0) + (check ? 1 : 0) + (fastCheck ? 1.5 : 0) - (exposed >= 4 ? 1 : 0);
}

export interface Matchup {
  threat: ThreatInfo;
  /** 위협의 자속 공격을 모두 반감 이하로 받는 아군 */
  walls: string[];
  /** 위협에게 효과가 굉장한 공격을 가진 아군 */
  checks: string[];
  /** 위협 최속보다 빠른 아군 */
  faster: string[];
  /** 위협이 효과가 굉장한 공격을 할 수 있는 아군 수 */
  exposed: number;
  score: number;
  verdict: 'good' | 'ok' | 'bad';
}

export function matchup(team: Resolved[], t: ThreatInfo): Matchup {
  const walls: string[] = [];
  const checks: string[] = [];
  const faster: string[] = [];
  let exposed = 0;
  const stab = t.species.types;
  for (const r of team) {
    if (stab.every((ty) => defensiveMult(r.form, r.abilityId, ty) < 1)
      && t.attackTypes.every((ty) => defensiveMult(r.form, r.abilityId, ty) <= 1)) walls.push(r.form.ko);
    if (r.moves.some((m) => attackPower(m) > 0 && typeEffectiveness(m.type, t.species.types) > 1)) checks.push(r.form.ko);
    if (speedOf(r) > t.speed) faster.push(r.form.ko);
    if (t.attackTypes.some((ty) => defensiveMult(r.form, r.abilityId, ty) > 1)) exposed++;
  }
  const fastCheck = team.some((r) => speedOf(r) > t.speed && r.moves.some((m) => attackPower(m) > 0 && typeEffectiveness(m.type, t.species.types) > 1));
  const score = threatScore(walls.length > 0, checks.length > 0, fastCheck, exposed);
  const verdict = score >= 3 ? 'good' : score >= 1.5 ? 'ok' : 'bad';
  return { threat: t, walls, checks, faster, exposed, score, verdict };
}

// ---------- 피드백 ----------

export type FeedbackLevel = 'critical' | 'warning' | 'tip' | 'good';
export interface Feedback {
  level: FeedbackLevel;
  message: string;
  /** 이 피드백을 고치는 수정 요청 문장 (수정 칸에 넣을 수 있음) */
  fix?: string;
}

export interface TeamAnalysis {
  members: Resolved[];
  roles: MemberRoles[];
  defensive: DefensiveRow[];
  coverage: CoverageRow[];
  speed: { name: string; speed: number; scarf: boolean }[];
  matchups: Matchup[];
  metaScore: number;
  feedback: Feedback[];
}

export function analyzeTeam(team: TeamMember[], threats: ThreatInfo[]): TeamAnalysis {
  const members = team.map(resolve).filter((x): x is Resolved => !!x);
  const roles = members.map(rolesOf);
  const defensive = defensiveTable(members);
  const coverage = coverageTable(members);
  const speed = members
    .map((r) => ({ name: r.form.ko, speed: speedOf(r), scarf: r.member.itemId === 'choicescarf' }))
    .sort((a, b) => b.speed - a.speed);
  const matchups = members.length ? threats.map((t) => matchup(members, t)) : [];
  const weights = matchups.map((m) => 1 / Math.sqrt(m.threat.rank));
  const wsum = weights.reduce((a, b) => a + b, 0) || 1;
  const metaScore = Math.round((matchups.reduce((a, m, i) => a + weights[i] * (m.verdict === 'good' ? 1 : m.verdict === 'ok' ? 0.5 : 0), 0) / wsum) * 100);
  const feedback: Feedback[] = [];
  if (!members.length) return { members, roles, defensive, coverage, speed, matchups, metaScore, feedback };

  // 환경 기준 공격 타입 빈도
  const typeFreq = new Map<TypeName, string[]>();
  for (const t of threats.slice(0, 12)) for (const ty of t.species.types) typeFreq.set(ty, [...(typeFreq.get(ty) ?? []), t.species.ko]);

  for (const row of defensive) {
    const ko = TYPE_KO[row.type];
    const answers = row.resist + row.immune;
    const users = typeFreq.get(row.type);
    const metaNote = users?.length ? ` 환경 상위권의 ${josa(users.slice(0, 3).join('·'), '이가')} 이 타입을 씁니다.` : '';
    if (row.weak >= 3 && answers === 0) feedback.push({ level: 'critical', message: `${ko} 약점이 ${row.weak}마리에 겹치는데 받아줄 포켓몬이 없습니다.${metaNote}`, fix: `${ko} 공격 받아 줄 포켓몬` });
    else if (row.weak >= 3) feedback.push({ level: 'warning', message: `${ko} 약점이 ${row.weak}마리에 겹칩니다. (반감·무효 ${answers}마리)${metaNote}`, fix: `${ko} 공격 받아 줄 포켓몬` });
    else if (row.weak >= 2 && answers === 0) feedback.push({ level: 'warning', message: `${ko} 타입을 반감하거나 무효로 하는 포켓몬이 없습니다.${metaNote}`, fix: `${ko} 공격 받아 줄 포켓몬` });
  }

  for (const r of members) {
    const quad = TYPES.filter((ty) => defensiveMult(r.form, r.abilityId, ty) >= 4);
    if (quad.length) feedback.push({ level: 'tip', message: `${josa(r.form.ko, '은는')} ${quad.map((ty) => TYPE_KO[ty]).join('·')} 4배 약점이 있어 해당 타입 상대로는 내보내지 않는 편이 안전합니다.` });
  }

  const unhittable = coverage.filter((c) => c.best < 1).map((c) => TYPE_KO[c.type]);
  if (unhittable.length) feedback.push({ level: 'critical', message: `${unhittable.join(', ')} 타입에게 등배 이상으로 들어가는 공격이 없습니다.`, fix: `${unhittable.join('·')} 타입 약점 찌르기` });

  const bad = matchups.filter((m) => m.verdict === 'bad');
  for (const m of bad.slice(0, 5)) {
    feedback.push({
      level: m.threat.rank <= 5 ? 'critical' : 'warning',
      message: `사용률 ${m.threat.rank}위 ${m.threat.species.ko}에게 대응 수단이 부족합니다. (받아줄 포켓몬 ${m.walls.length}, 약점 찌르기 ${m.checks.length})`,
      fix: `${m.threat.species.ko} 잡을 수 있게`,
    });
  }

  const has = (tag: string) => roles.some((r) => r.tags.includes(tag));
  const phys = roles.filter((r) => r.style === '물리' || r.style === '혼합').length;
  const spec = roles.filter((r) => r.style === '특수' || r.style === '혼합').length;
  if (phys === 0) feedback.push({ level: 'warning', message: '물리 어태커가 없습니다. 특수 막이 한 마리에 막힐 수 있습니다.', fix: '물리 어태커 하나' });
  else if (spec === 0) feedback.push({ level: 'warning', message: '특수 어태커가 없습니다. 물리 막이 한 마리에 막힐 수 있습니다.', fix: '특수 어태커 하나' });
  else feedback.push({ level: 'good', message: `물리 ${phys}마리, 특수 ${spec}마리로 공격 균형이 잡혀 있습니다.` });

  if (!has('선공기') && !has('스피드 컨트롤') && !has('스카프')) {
    feedback.push({ level: 'warning', message: '선공기, 스피드 컨트롤, 구애스카프가 없어 빠른 상대에게 먼저 맞기 쉽습니다.', fix: '선공기 있는 포켓몬' });
  }
  if (!has('해저드 설치')) feedback.push({ level: 'tip', message: '3마리 선출 싱글에서는 스텔스록이 교체마다 피해를 줘 특히 유용합니다.', fix: '스텔스록 쓰는 포켓몬' });
  if (!has('교체 기술')) feedback.push({ level: 'tip', message: '유턴·볼트체인지 같은 교체 기술이 있으면 유리한 포켓몬으로 바꾸기 쉽습니다.', fix: '유턴이나 볼트체인지 쓰는 포켓몬' });
  if (!has('회복')) feedback.push({ level: 'tip', message: '회복 기술이 없어 장기전에서 버티기 어렵습니다.', fix: '회복 기술 있는 포켓몬' });

  const megas = members.filter((r) => r.isMega);
  if (megas.length === 0) feedback.push({ level: 'tip', message: '메가진화 포켓몬이 없습니다. 1~2마리 넣으면 선출할 때마다 메가진화를 쓸 수 있습니다.', fix: '메가진화 포켓몬 넣어줘' });
  else if (megas.length === 1) feedback.push({ level: 'tip', message: `메가진화 후보가 ${josa(megas[0].form.ko, '이가')} 유일합니다. 이 포켓몬을 선출하지 않는 판에는 메가진화를 못 하니 2마리 정도가 무난합니다.` });
  else if (megas.length === 2) feedback.push({ level: 'good', message: `메가진화 후보 2마리(${megas.map((m) => m.form.ko).join(', ')})로 선출 폭이 넓습니다.` });
  else feedback.push({ level: 'warning', message: `메가스톤을 ${megas.length}마리가 지니고 있습니다. 메가진화는 배틀당 1번이라 도구 칸이 낭비되기 쉽습니다.`, fix: '메가는 둘만' });

  const good = matchups.filter((m) => m.verdict === 'good').length;
  if (matchups.length) {
    feedback.push({ level: metaScore >= 75 ? 'good' : metaScore >= 50 ? 'tip' : 'warning', message: `사용률 상위 ${matchups.length}마리 중 ${good}마리에게 유리합니다. (환경 대응 점수 ${metaScore}점)` });
  }

  for (const r of members) {
    const total = Object.values(r.member.sp).reduce((a, b) => a + b, 0);
    if (total === 0) feedback.push({ level: 'tip', message: `${r.form.ko}의 스탯 포인트가 비어 있습니다.` });
    if (!r.member.abilityId && !r.isMega) feedback.push({ level: 'tip', message: `${r.form.ko}의 특성을 정해 주세요.` });
    const atkMoves = r.moves.filter(isAttack);
    if (r.member.itemId?.startsWith('choice') && atkMoves.length < r.moves.length) {
      feedback.push({ level: 'warning', message: `${josa(r.form.ko, '은는')} 구애 도구를 지녔는데 변화 기술이 있습니다.` });
    }
  }

  const order: FeedbackLevel[] = ['critical', 'warning', 'tip', 'good'];
  feedback.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  return { members, roles, defensive, coverage, speed, matchups, metaScore, feedback };
}

// ---------- 대응 후보 ----------

/** 위협의 자속 공격을 반감 이하로 받으면서 약점을 찌를 수 있는 포켓몬 (사용률·티어 순) */
export function answersFor(t: ThreatInfo, usageRanking: string[], exclude: Set<string>, limit = 5): Species[] {
  const rank = new Map(usageRanking.map((id, i) => [id, i]));
  const tierScore: Record<string, number> = { Uber: 0, OU: 0, '(OU)': 1, UUBL: 1, UU: 2, RU: 3 };
  const out: { s: Species; score: number }[] = [];
  for (const s of SELECTABLE_SPECIES) {
    if (exclude.has(s.baseSpecies) || s.baseSpecies === t.species.baseSpecies) continue;
    const set = generateSet(s.id);
    if (!set) continue;
    const ab = set.member.abilityId;
    const walls = t.species.types.every((ty) => defensiveMult(s, ab, ty) < 1);
    if (!walls) continue;
    const hits = set.member.moveIds.some((id) => {
      const m = MOVES[id];
      return m && attackPower(m) > 0 && typeEffectiveness(m.type, t.species.types) > 1;
    });
    if (!hits) continue;
    const r = rank.get(s.id);
    out.push({ s, score: (r !== undefined ? r - 100 : 0) + (tierScore[s.tier] ?? 5) * 10 });
  }
  return out.sort((a, b) => a.score - b.score).slice(0, limit).map((x) => x.s);
}
