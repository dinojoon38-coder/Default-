// 핵심 포켓몬 1~2마리를 받아 나머지 파티를 채우는 자동 구성기.
// 상성 보완 · 공격 범위 · 환경 상위권 대응 · 역할 분담 · 사용률을 점수화해 빔 서치로 고릅니다.
import { MOVES, SELECTABLE_SPECIES, SPECIES, TYPES, TYPE_KO, josa, typeEffectiveness, type Species, type TypeName } from './dex';
import { battleForm, calcStats, type TeamMember } from './team';
import { MOVE_GROUPS, assignItems, attackPower, generateSet, setVariants, type GeneratedSet } from './sets';
import { defensiveMult, threatInfo, threatScore, type ThreatInfo } from './analysis';
import { STYLE_KO, WANT_TAG_KO, mergeIntents, parseIntent, parseRevision, type Intent, type Revision, type Style, type WantTag } from './intent';

interface Profile {
  key: string;
  set: GeneratedSet;
  base: Species;
  form: Species;
  isMega: boolean;
  def: number[];
  bestOff: number[];
  physical: boolean;
  special: boolean;
  tags: Set<string>;
  speed: number;
  wall: boolean[];
  check: boolean[];
  fastCheck: boolean[];
  faster: boolean[];
  exposed: boolean[];
  strength: number;
  abilityId: string;
  moveIds: string[];
}

const TIER_BONUS: Record<string, number> = { Uber: 2.5, OU: 2.5, '(OU)': 2.2, UUBL: 2, UU: 1.5, RU: 0.6 };

function makeProfile(set: GeneratedSet, threats: ThreatInfo[], usageRank: Map<string, number>): Profile | undefined {
  const base = SPECIES[set.member.speciesId];
  const form = battleForm(set.member);
  if (!base || !form) return undefined;
  const isMega = form !== base;
  const abilityId = isMega ? form.abilities[0]?.toLowerCase().replace(/[^a-z0-9]/g, '') : set.member.abilityId;
  const moves = set.member.moveIds.map((id) => MOVES[id]).filter(Boolean);
  const attacks = moves.filter((m) => attackPower(m) > 0);
  const stats = calcStats(form, set.member);
  const speed = set.member.itemId === 'choicescarf' ? Math.floor(stats.spe * 1.5) : stats.spe;
  const tags = new Set<string>();
  for (const [g, list] of Object.entries(MOVE_GROUPS)) if (moves.some((m) => list.includes(m.id))) tags.add(g);
  if (attacks.some((m) => m.priority > 0)) tags.add('priority');
  if (set.itemPrefs[0] === 'choicescarf') tags.add('scarf');

  const hits = (types: TypeName[]) => attacks.some((m) => typeEffectiveness(m.type, types) > 1);
  const rank = usageRank.get(base.id);
  const bst = Object.values(form.baseStats).reduce((a, b) => a + b, 0);
  const strength = (TIER_BONUS[form.tier] ?? TIER_BONUS[base.tier] ?? 0)
    + (rank ? 3 * Math.max(0, 1 - (rank - 1) / 25) : 0)
    + Math.max(-1.5, Math.min(1.5, (bst - 500) / 80));

  return {
    key: `${base.id}:${form.id}`,
    set, base, form, isMega,
    def: TYPES.map((t) => defensiveMult(form, abilityId, t)),
    bestOff: TYPES.map((t) => Math.max(0, ...attacks.map((m) => typeEffectiveness(m.type, [t])))),
    physical: attacks.some((m) => m.category === 'Physical'),
    special: attacks.some((m) => m.category === 'Special'),
    tags, speed,
    wall: threats.map((t) => t.species.types.every((ty) => defensiveMult(form, abilityId, ty) < 1)
      && t.attackTypes.every((ty) => defensiveMult(form, abilityId, ty) <= 1)),
    check: threats.map((t) => hits(t.species.types)),
    fastCheck: threats.map((t) => speed > t.speed && hits(t.species.types)),
    faster: threats.map((t) => speed > t.speed),
    exposed: threats.map((t) => t.attackTypes.some((ty) => defensiveMult(form, abilityId, ty) > 1)),
    strength,
    abilityId: abilityId ?? '',
    moveIds: set.member.moveIds,
  };
}

interface Ctx {
  threats: ThreatInfo[];
  typeWeight: number[];
  threatWeight: number[];
  styles: Style[];
  /** 이전 추천에 쓰인 포켓몬 (다양성용 감점) */
  avoid: Set<string>;
  coreCount: number;
  /** 수정 요청 */
  want?: Wants;
}

/** 수정 요청에서 온 파티 조건 */
export interface Wants {
  types: TypeName[];
  resist: TypeName[];
  cover?: TypeName[];
  tags: WantTag[];
  maxMega?: number;
  wantMega?: boolean;
}

/** 요청 조건을 채운 정도 (채우면 크게 가산, 못 채우면 감점) */
function wantScore(team: Profile[], w: Wants): number {
  let s = 0;
  for (const t of w.types) s += team.some((p) => p.form.types.includes(t)) ? 8 : -4;
  for (const t of w.resist) {
    const i = TYPES.indexOf(t);
    const n = team.filter((p) => p.def[i] < 1).length;
    s += n ? 6 + Math.min(n - 1, 1) * 2 : -4;
  }
  for (const t of w.cover ?? []) s += team.some((p) => p.bestOff[TYPES.indexOf(t)] > 1) ? 6 : -4;
  if (w.wantMega) s += team.some((p) => p.isMega) ? 8 : -4;
  for (const tag of w.tags) {
    const ok = tag === 'physical' ? team.some((p) => p.physical && !p.special)
      : tag === 'special' ? team.some((p) => p.special && !p.physical)
        : tag === 'setup' ? team.some((p) => p.tags.has('setup'))
          : team.some((p) => p.tags.has(tag));
    s += ok ? 7 : -3;
  }
  return s;
}

const WEATHER: Partial<Record<Style, { setter: string[]; abuser: string[]; types: TypeName[] }>> = {
  rain: { setter: ['drizzle'], abuser: ['swiftswim', 'raindish', 'dryskin'], types: ['Water'] },
  sun: { setter: ['drought', 'megasol'], abuser: ['chlorophyll', 'solarpower', 'protosynthesis'], types: ['Fire', 'Grass'] },
  sand: { setter: ['sandstream'], abuser: ['sandrush', 'sandforce'], types: ['Rock', 'Ground', 'Steel'] },
  snow: { setter: ['snowwarning'], abuser: ['slushrush', 'icebody'], types: ['Ice'] },
};

function styleScore(team: Profile[], styles: Style[]): number {
  let s = 0;
  for (const st of styles) {
    const w = WEATHER[st];
    if (w) {
      if (team.some((p) => w.setter.includes(p.abilityId))) s += 8;
      s += Math.min(4, team.filter((p) => w.abuser.includes(p.abilityId) || p.form.types.some((t) => w.types.includes(t))).length) * 1.5;
    } else if (st === 'trickroom') {
      if (team.some((p) => p.moveIds.includes('trickroom'))) s += 8;
      s += team.filter((p) => p.form.baseStats.spe <= 60).length * 1.5 - team.filter((p) => p.form.baseStats.spe >= 100).length;
    } else if (st === 'offense') {
      s += team.filter((p) => /Fast|Setup Sweeper|Wallbreaker/.test(p.set.role)).length * 1.2;
    } else if (st === 'balance') {
      s += Math.min(3, team.filter((p) => p.tags.has('pivot')).length) * 1.5 + Math.min(3, team.filter((p) => p.tags.has('recovery')).length);
    } else if (st === 'stall') {
      s += team.filter((p) => p.tags.has('recovery')).length * 1.5 + team.filter((p) => p.set.role === 'Bulky Support').length * 1.5;
    }
  }
  return s;
}

interface Breakdown {
  total: number;
  weakTypes: Set<TypeName>;
  unanswered: Set<TypeName>;
  seTypes: Set<TypeName>;
  threatOk: boolean[];
  tags: Set<string>;
}

function evaluate(team: Profile[], ctx: Ctx): Breakdown {
  let s = 0;
  const weakTypes = new Set<TypeName>();
  const unanswered = new Set<TypeName>();
  TYPES.forEach((t, i) => {
    let weak = 0; let answers = 0;
    for (const p of team) { if (p.def[i] > 1) weak++; else if (p.def[i] < 1) answers++; }
    const w = ctx.typeWeight[i];
    if (weak >= 3) s -= w * 3 * (weak - 2);
    if (answers === 0 && weak >= 2) s -= w * 4;
    else if (answers === 0 && weak === 1) s -= w * 1.2;
    s += Math.min(answers, 2) * 0.3;
    if (weak > 0) weakTypes.add(t);
    if (answers === 0 && weak > 0) unanswered.add(t);
  });

  const seTypes = new Set<TypeName>();
  TYPES.forEach((t, i) => {
    const best = Math.max(0, ...team.map((p) => p.bestOff[i]));
    if (best > 1) { s += 1; seTypes.add(t); } else if (best < 1) s -= 3;
  });

  const threatOk = ctx.threats.map((_, i) => {
    const walls = team.some((p) => p.wall[i]);
    const checks = team.some((p) => p.check[i]);
    const fastCheck = team.some((p) => p.fastCheck[i]);
    const exposed = team.filter((p) => p.exposed[i]).length;
    const sc = threatScore(walls, checks, fastCheck, exposed);
    s += ctx.threatWeight[i] * (sc >= 1.5 ? sc : sc - 3);
    return sc >= 3;
  });

  const tags = new Set<string>();
  team.forEach((p) => p.tags.forEach((t) => tags.add(t)));
  if (tags.has('hazard')) s += 3;
  if (tags.has('removal')) s += 1;
  if (tags.has('pivot')) s += 1.5;
  if (tags.has('recovery')) s += 1;
  if (tags.has('priority') || tags.has('scarf') || tags.has('speedControl')) s += 2;
  const hazardSetters = team.filter((p) => p.tags.has('hazard')).length;
  if (hazardSetters > 2) s -= 2;
  const phys = team.filter((p) => p.physical).length;
  const spec = team.filter((p) => p.special).length;
  if (phys && spec) s += 3;
  if (phys >= 5 || spec >= 5) s -= 2;
  const bulky = team.filter((p) => p.set.role.startsWith('Bulky')).length;
  if (team.length >= 5 && bulky === 0) s -= 2;

  s += team.reduce((a, p) => a + p.strength, 0);
  s += styleScore(team, ctx.styles);
  s -= team.slice(ctx.coreCount).filter((p) => ctx.avoid.has(p.base.baseSpecies)).length * 4;
  if (ctx.want) s += wantScore(team, ctx.want);
  // 메가진화는 배틀당 1번이지만 3마리 선출이라 메가 후보 2마리가 무난
  const megas = team.filter((p) => p.isMega).length;
  if (megas > maxMega(ctx)) s -= 100;
  else if (team.length >= 5 && ctx.want?.maxMega === undefined) s += megas === 2 ? 4 : megas === 1 ? 1.5 : 0;
  return { total: s, weakTypes, unanswered, seTypes, threatOk, tags };
}


/** prev 파티에 p를 더했을 때 좋아진 점 */
function describeAdd(prev: Profile[], p: Profile, before: Breakdown, after: Breakdown, ctx: Ctx, usageRank: Map<string, number>, fallback = '전체 균형 점수가 가장 높은 선택'): string[] {
  const reasons: string[] = [];
  const { threats, styles } = ctx;
  if (ctx.want) {
    const w = ctx.want;
    const got: string[] = [];
    for (const t of w.types) if (p.form.types.includes(t) && !prev.some((q) => q.form.types.includes(t))) got.push(`${TYPE_KO[t]} 타입`);
    for (const t of w.resist) if (p.def[TYPES.indexOf(t)] < 1 && !prev.some((q) => q.def[TYPES.indexOf(t)] < 1)) got.push(`${TYPE_KO[t]} 공격 받기`);
    for (const t of w.cover ?? []) if (p.bestOff[TYPES.indexOf(t)] > 1 && !prev.some((q) => q.bestOff[TYPES.indexOf(t)] > 1)) got.push(`${TYPE_KO[t]} 약점 찌르기`);
    if (w.wantMega && p.isMega && !prev.some((q) => q.isMega)) got.push('메가진화 후보');
    for (const tag of w.tags) {
      const hasTag = (q: Profile) => (tag === 'physical' ? q.physical && !q.special : tag === 'special' ? q.special && !q.physical : q.tags.has(tag));
      if (hasTag(p) && !prev.some(hasTag)) got.push(WANT_TAG_KO[tag]);
    }
    if (got.length) reasons.push(`요청 반영: ${got.join(', ')}`);
  }
  if (p.isMega) reasons.push('메가진화 후보');
  const covered = [...before.unanswered].filter((t) => !after.unanswered.has(t));
  if (covered.length) {
    const victims = prev.filter((q) => covered.some((t) => q.def[TYPES.indexOf(t)] > 1)).map((q) => q.form.ko);
    reasons.push(`${[...new Set(victims)].slice(0, 2).join('·')}의 약점 ${josa(covered.map((t) => TYPE_KO[t]).join('·'), '을를')} 받아 줌`);
  }
  const newSE = [...after.seTypes].filter((t) => !before.seTypes.has(t));
  if (newSE.length) reasons.push(`${newSE.map((t) => TYPE_KO[t]).join('·')} 타입 약점 찌르기 추가`);
  const newThreats = threats.filter((_, k) => after.threatOk[k] && !before.threatOk[k]);
  const newTargets = newThreats.filter((t) => t.targeted);
  if (newTargets.length) reasons.push(`지목한 상대 ${newTargets.map((t) => t.species.ko).join(', ')} 대응`);
  const newRanked = newThreats.filter((t) => !t.targeted);
  if (newRanked.length) reasons.push(`환경 ${newRanked.slice(0, 3).map((t) => `${t.rank}위 ${t.species.ko}`).join(', ')} 대응`);
  const styleGain = styleScore([...prev, p], styles) - styleScore(prev, styles);
  if (styleGain >= 3) reasons.push(`${styles.map((st) => STYLE_KO[st]).join('·')} 구성에 맞음`);
  const newTags = [...after.tags].filter((t) => !before.tags.has(t) && TAG_KO[t]);
  if (newTags.length) reasons.push(`${newTags.map((t) => TAG_KO[t]).join(', ')} 역할`);
  const rank = usageRank.get(p.base.id);
  if (rank) reasons.push(`현재 사용률 ${rank}위`);
  if (reasons.length === (p.isMega ? 1 : 0)) reasons.push(fallback);
  return reasons;
}

/** 자동 세트 후보 전체 */
function makePool(profile: (s: GeneratedSet) => Profile | undefined, skip: (sp: Species) => boolean): Profile[] {
  const pool: Profile[] = [];
  for (const sp of SELECTABLE_SPECIES) {
    if (skip(sp) || sp.tier === 'NFE' || sp.tier === 'LC') continue;
    for (const set of setVariants(sp.id)) {
      if (set.member.moveIds.length < 2) continue;
      const p = profile(set);
      if (p) pool.push(p);
    }
  }
  return pool;
}

export const MAX_MEGA = 2;
const maxMega = (ctx: Ctx) => Math.min(MAX_MEGA, ctx.want?.maxMega ?? MAX_MEGA);

/** 핵심 포켓몬 입력. 도구·특성·성격·기술은 넣지 않으면 자동 */
export interface CoreInput {
  speciesId: string;
  itemId?: string;
  abilityId?: string;
  natureId?: string;
  moveIds?: string[];
  /** 이 포켓몬을 쓰고 싶은 이유 (자유 서술) */
  note?: string;
  /** 저장한 샘플: 있으면 도구·특성·성격·SP·기술을 그대로 씀 */
  member?: TeamMember;
  sampleName?: string;
  /** 수정 전 파티에서 그대로 둔 포켓몬 */
  kept?: boolean;
}

/** 핵심 포켓몬의 고정 도구 (직접 지정 또는 샘플의 도구) */
export const coreItem = (c: CoreInput) => c.member?.itemId ?? c.itemId;

export interface BuildOptions {
  cores: CoreInput[];
  threats: ThreatInfo[];
  usageRanking: string[];
  exclude?: string[];
  /** 이전 추천에 쓰인 포켓몬은 감점 */
  avoid?: Set<string>;
  /** 수정 요청 조건 */
  want?: Wants;
  extraStyles?: Style[];
  extraTargets?: string[];
}

export interface Alternative { speciesId: string; ko: string; megaStoneId?: string }

export interface Pick {
  set: GeneratedSet;
  isCore: boolean;
  /** 사용자가 고정한 도구 */
  lockedItem?: string;
  reasons: string[];
  alternatives: Alternative[];
}

export interface BuildResult {
  picks: Pick[];
  score: number;
  intents: Intent[];
  styles: Style[];
  targets: string[];
}

const TAG_KO: Record<string, string> = {
  hazard: '해저드 설치', removal: '해저드 제거', pivot: '교체 기술', recovery: '회복',
  priority: '선공기', scarf: '구애스카프', speedControl: '스피드 컨트롤', setup: '랭크업',
};

const megaCount = (team: Profile[]) => team.filter((p) => p.isMega).length;

function megaStoneOf(p: Profile): string | undefined {
  return p.isMega ? p.set.member.itemId : undefined;
}

export function buildTeam(opts: BuildOptions): BuildResult {
  const usageRank = new Map(opts.usageRanking.map((id, i) => [id, i + 1]));
  const intents = opts.cores.map((c) => parseIntent(c.note ?? '', c.speciesId));
  const merged = mergeIntents(intents);
  const styles = [...new Set([...merged.styles, ...(opts.extraStyles ?? [])])];
  const targets = [...new Set([...merged.targets, ...(opts.extraTargets ?? [])])];

  // 지목한 상대는 순위와 상관없이 가장 높은 가중치
  const threats: ThreatInfo[] = opts.threats.map((t) => (targets.includes(t.id) ? { ...t, targeted: true } : t));
  for (const id of targets) {
    if (!threats.some((t) => t.id === id)) {
      const info = threatInfo(id, threats.length + 1);
      if (info) threats.push({ ...info, targeted: true });
    }
  }
  const typeWeight = TYPES.map((t) => 1 + 0.12 * threats.slice(0, 12).filter((th) => th.attackTypes.includes(t)).length);
  const threatWeight = threats.map((t) => (t.targeted ? 4 : 1.2 / Math.sqrt(t.rank)));
  const ctx: Ctx = { threats, typeWeight, threatWeight, styles, avoid: opts.avoid ?? new Set(), coreCount: opts.cores.length, want: opts.want };
  const profile = (s: GeneratedSet) => makeProfile(s, threats, usageRank);

  // 핵심 포켓몬: 직접 정한 값 > 설명글에서 읽은 값 > 자동. 도구가 없으면 메가 없음/메가스톤별 변형을 모두 시도
  const coreVariants = opts.cores.map((c, i) => {
    const it = intents[i];
    if (c.member) {
      // 샘플은 그대로. 역할(점수 계산용)만 같은 구성의 자동 세트에서 빌려 옴
      const m = c.member;
      const role = generateSet(m.speciesId, { itemId: m.itemId, abilityId: m.abilityId, natureId: m.natureId, moveIds: m.moveIds })?.role ?? 'Sample';
      const p = profile({ member: { ...m, sp: { ...m.sp }, moveIds: [...m.moveIds] }, role, itemPrefs: [] });
      return p ? [p] : [];
    }
    const moveIds = [...new Set([...(c.moveIds ?? []), ...it.lockMoves])].slice(0, 4);
    const variants = setVariants(c.speciesId, {
      itemId: c.itemId ?? it.lockItem,
      abilityId: c.abilityId ?? it.lockAbility,
      natureId: c.natureId,
      moveIds,
      role: it.role,
    }).map(profile).filter((x): x is Profile => !!x);
    const filtered = it.mega === undefined ? variants : variants.filter((v) => v.isMega === it.mega);
    return filtered.length ? filtered : variants;
  });
  let starts: Profile[][] = [[]];
  for (const variants of coreVariants) {
    starts = starts.flatMap((team) => variants.map((v) => [...team, v]));
  }
  starts = starts.filter((t) => megaCount(t) <= maxMega(ctx) && new Set(t.map((p) => p.set.member.itemId).filter(Boolean)).size === t.filter((p) => p.set.member.itemId).length);
  if (!starts.length) starts = [coreVariants.map((v) => v[0]).filter(Boolean)];
  const coreCount = opts.cores.length;
  const coreBases = new Set(starts[0].map((p) => p.base.baseSpecies));
  const exclude = new Set(opts.exclude ?? []);

  const pool = makePool(profile, (sp) => coreBases.has(sp.baseSpecies) || exclude.has(sp.id) || exclude.has(sp.baseSpecies));

  // 빔 서치
  const BEAM = 8;
  let beam: Profile[][] = starts
    .map((t) => ({ t, score: evaluate(t, ctx).total }))
    .sort((a, b) => b.score - a.score)
    .slice(0, BEAM)
    .map((x) => x.t);
  while (beam[0].length < 6) {
    const next: { team: Profile[]; score: number }[] = [];
    const seen = new Set<string>();
    for (const team of beam) {
      const bases = new Set(team.map((p) => p.base.baseSpecies));
      const usedStones = new Set(team.map(megaStoneOf).filter(Boolean));
      const megas = megaCount(team);
      for (const cand of pool) {
        if (bases.has(cand.base.baseSpecies)) continue;
        if (cand.isMega && (megas >= maxMega(ctx) || usedStones.has(megaStoneOf(cand)))) continue;
        const t2 = [...team, cand];
        const sig = t2.map((p) => p.key).sort().join('|');
        if (seen.has(sig)) continue;
        seen.add(sig);
        next.push({ team: t2, score: evaluate(t2, ctx).total });
      }
    }
    if (!next.length) break;
    next.sort((a, b) => b.score - a.score);
    beam = next.slice(0, BEAM).map((x) => x.team);
  }
  const best = beam[0];

  // 설명: 핵심부터 순서대로 추가하며 무엇이 좋아졌는지 기록
  const picks: Pick[] = [];
  for (let i = 0; i < best.length; i++) {
    const p = best[i];
    const before = evaluate(best.slice(0, i), ctx);
    const after = evaluate(best.slice(0, i + 1), ctx);
    const reasons: string[] = [];
    if (i < coreCount) {
      const c = opts.cores[i];
      reasons.push(c.kept ? '수정 전 파티에서 그대로 유지' : c.member ? `직접 고른 핵심 포켓몬 · 내 샘플 「${c.sampleName ?? '샘플'}」 그대로` : '직접 고른 핵심 포켓몬');
      if (p.isMega && !coreItem(opts.cores[i])) reasons.push(`메가진화가 파티 균형에 더 좋아 ${p.form.ko}로 구성`);
    } else {
      reasons.push(...describeAdd(best.slice(0, i), p, before, after, ctx, usageRank));
    }

    // 대안: 이 자리를 바꿨을 때 점수가 높은 후보
    const alternatives: Alternative[] = [];
    if (i >= coreCount) {
      const others = best.filter((_, k) => k !== i);
      const bases = new Set(others.map((q) => q.base.baseSpecies));
      const usedStones = new Set(others.map(megaStoneOf).filter(Boolean));
      const megas = megaCount(others);
      const scored = pool
        .filter((c) => !bases.has(c.base.baseSpecies) && c.base.id !== p.base.id
          && !(c.isMega && (megas >= maxMega(ctx) || usedStones.has(megaStoneOf(c)))))
        .map((c) => ({ c, score: evaluate([...others, c], ctx).total }))
        .sort((a, b) => b.score - a.score);
      const used = new Set<string>();
      for (const { c } of scored) {
        if (used.has(c.base.id)) continue;
        used.add(c.base.id);
        alternatives.push({ speciesId: c.base.id, ko: c.form.ko, megaStoneId: megaStoneOf(c) });
        if (alternatives.length >= 3) break;
      }
    }
    picks.push({ set: p.set, isCore: i < coreCount, lockedItem: i < coreCount ? coreItem(opts.cores[i]) : undefined, reasons, alternatives });
  }

  // 도구 최종 배정: 고정 도구와 메가스톤은 그대로, 나머지는 중복 없이
  const fixed = picks.map((pk) => pk.lockedItem ?? (best[picks.indexOf(pk)].isMega ? pk.set.member.itemId : undefined));
  assignItems(picks.map((pk) => pk.set), fixed);

  return { picks, score: Math.round(evaluate(best, ctx).total), intents, styles, targets };
}

/** 서로 다른 파티 여러 개: 앞선 추천에 나온 포켓몬은 감점해 다른 조합을 찾음 */
export function buildTeams(opts: BuildOptions, count = 3): BuildResult[] {
  const results: BuildResult[] = [];
  const avoid = new Set<string>();
  const seen = new Set<string>();
  for (let k = 0; k < count + 2 && results.length < count; k++) {
    const r = buildTeam({ ...opts, avoid: new Set(avoid) });
    const sig = r.picks.map((p) => p.set.member.speciesId).sort().join('|');
    r.picks.slice(opts.cores.length).forEach((p) => {
      const b = SPECIES[p.set.member.speciesId]?.baseSpecies;
      if (b) avoid.add(b);
    });
    if (seen.has(sig)) continue;
    seen.add(sig);
    results.push(r);
  }
  return results;
}

// ---------- 직접 짠 파티 평가 ----------

export interface MemberReview {
  /** 이 포켓몬이 빠지면 잃는 것 */
  reasons: string[];
  /** 파티 점수 기여 (빠졌을 때 줄어드는 점수) */
  contribution: number;
  /** 기여가 가장 낮은 자리 */
  weakest: boolean;
  /** 이 자리를 바꾸면 점수가 오르는 후보 */
  alternatives: (Alternative & { gain: number })[];
}

export interface TeamReview {
  members: MemberReview[];
  styles: Style[];
  score: number;
}

/** 파티에서 읽히는 구성 (날씨 특성, 트릭룸) */
function detectStyles(team: Profile[]): Style[] {
  const styles: Style[] = [];
  for (const [st, w] of Object.entries(WEATHER) as [Style, NonNullable<(typeof WEATHER)[Style]>][]) {
    if (team.some((p) => w.setter.includes(p.abilityId))) styles.push(st);
  }
  if (team.some((p) => p.moveIds.includes('trickroom'))) styles.push('trickroom');
  return styles;
}

/**
 * 직접 짠 파티를 파티 짜기와 같은 기준으로 평가합니다.
 * 한 마리씩 빼 보고 무엇을 잃는지(=그 포켓몬의 역할)와, 그 자리를 바꾸면 점수가 오르는 후보를 찾습니다.
 */
export function reviewTeam(members: TeamMember[], threats: ThreatInfo[], usageRanking: string[]): TeamReview | undefined {
  const usageRank = new Map(usageRanking.map((id, i) => [id, i + 1]));
  const typeWeight = TYPES.map((t) => 1 + 0.12 * threats.slice(0, 12).filter((th) => th.attackTypes.includes(t)).length);
  const threatWeight = threats.map((t) => 1.2 / Math.sqrt(t.rank));
  const profile = (s: GeneratedSet) => makeProfile(s, threats, usageRank);
  const team = members.map((m) => {
    const role = generateSet(m.speciesId, { itemId: m.itemId, abilityId: m.abilityId, natureId: m.natureId, moveIds: m.moveIds })?.role ?? 'Sample';
    return profile({ member: m, role, itemPrefs: [] });
  }).filter((x): x is Profile => !!x);
  if (team.length < 2) return undefined;
  const ctx: Ctx = { threats, typeWeight, threatWeight, styles: detectStyles(team), avoid: new Set(), coreCount: team.length };
  const full = evaluate(team, ctx);
  const bases = new Set(team.map((p) => p.base.baseSpecies));
  const pool = makePool(profile, (sp) => bases.has(sp.baseSpecies));

  const reviews = team.map((p, i) => {
    const others = team.filter((_, k) => k !== i);
    const without = evaluate(others, ctx);
    const reasons = describeAdd(others, p, without, full, ctx, usageRank, '빠져도 크게 달라지지 않는 자리');
    const megas = megaCount(others);
    const stones = new Set(others.map(megaStoneOf).filter(Boolean));
    const otherItems = new Set(others.map((q) => q.set.member.itemId).filter(Boolean));
    const scored = pool
      .filter((c) => !(c.isMega && (megas >= MAX_MEGA || stones.has(megaStoneOf(c)))) && !(c.isMega && otherItems.has(c.set.member.itemId)))
      .map((c) => ({ c, gain: evaluate([...others, c], ctx).total - full.total }))
      .filter((x) => x.gain > 0.5)
      .sort((a, b) => b.gain - a.gain);
    const alternatives: MemberReview['alternatives'] = [];
    const seen = new Set<string>();
    for (const { c, gain } of scored) {
      if (seen.has(c.base.id)) continue;
      seen.add(c.base.id);
      alternatives.push({ speciesId: c.base.id, ko: c.form.ko, megaStoneId: megaStoneOf(c), gain: Math.round(gain) });
      if (alternatives.length >= 3) break;
    }
    return { reasons, contribution: full.total - without.total, weakest: false, alternatives };
  });
  const min = Math.min(...reviews.map((r) => r.contribution));
  const weakest = reviews.findIndex((r) => r.contribution === min);
  if (team.length >= 4 && weakest >= 0) reviews[weakest].weakest = true;
  return { members: reviews, styles: ctx.styles, score: Math.round(full.total) };
}

// ---------- 추천 파티 일부 수정 ----------

export interface ReviseOutcome {
  result?: BuildResult;
  revision: Revision;
  /** 실제로 다시 고른 자리 (수정 전 순서) */
  replaced: number[];
  /** 메가 없는 세트로 바꾼 핵심 자리 */
  demega?: number[];
  message?: string;
}

/**
 * 추천받은 파티에서 keep=true인 포켓몬은 세트 그대로 두고, 나머지 자리를 요청에 맞춰 다시 고릅니다.
 * 요청이 있는데 바꿀 자리가 모자라면 파티 기여가 가장 낮은 포켓몬부터 바꿉니다.
 */
export function reviseTeam(prev: BuildResult, keep: boolean[], request: string, threats: ThreatInfo[], usageRanking: string[]): ReviseOutcome {
  const members = prev.picks.map((p) => p.set.member);
  const revision = parseRevision(request, members);
  const kept = members.map((_, i) => keep[i] !== false && !revision.remove.includes(members[i].speciesId));
  const wantsSomething = revision.types.length + revision.resist.length + revision.cover.length + revision.tags.length
    + revision.styles.length + revision.targets.length + (revision.wantMega ? 1 : 0) > 0;
  // 바꾸지 않을 포켓몬: 직접 고른 핵심, 요청글에서 「유지」한 포켓몬
  const guarded = (i: number) => prev.picks[i].isCore || revision.keep.includes(members[i].speciesId);
  const isMega = (m: TeamMember) => battleForm(m)?.id !== m.speciesId;

  // 메가 수 제한: 남긴 메가가 너무 많으면 핵심이 아닌 메가부터 바꾸고, 핵심은 메가 없는 세트로
  const demega = members.map(() => false);
  if (revision.maxMega !== undefined) {
    const megaIdx = members.map((m, i) => (kept[i] && isMega(m) ? i : -1)).filter((i) => i >= 0)
      .sort((a, b) => Number(guarded(a)) - Number(guarded(b)) || b - a);
    while (megaIdx.length > revision.maxMega) {
      const i = megaIdx.shift()!;
      if (guarded(i)) demega[i] = true; else kept[i] = false;
    }
  }

  // 바꿀 자리 수: 넣을 포켓몬 수, 조건 요청이 있으면 최소 1자리
  const need = revision.add.length + (wantsSomething && revision.add.length === 0 ? 1 : 0);
  // 빈 자리(6마리 미만)도 새로 채울 자리
  let open = kept.filter((k) => !k).length + Math.max(0, 6 - members.length);
  if (open < need) {
    const review = reviewTeam(members, threats, usageRanking);
    const order = members.map((_, i) => i)
      .filter((i) => kept[i] && !guarded(i))
      .sort((a, b) => (review?.members[a]?.contribution ?? 0) - (review?.members[b]?.contribution ?? 0));
    for (const i of order) { if (open >= need) break; kept[i] = false; open++; }
  }
  if (open === 0 && !demega.some(Boolean)) {
    return { revision, replaced: [], message: '바꿀 포켓몬의 「바꾸기」를 누르거나, 원하는 내용을 적어 주세요.' };
  }

  const cores: CoreInput[] = [
    ...members.map((m, i): CoreInput | undefined => (!kept[i] ? undefined : demega[i] ? { speciesId: m.speciesId, kept: true } : { speciesId: m.speciesId, member: m, kept: true }))
      .filter((c): c is CoreInput => !!c),
    ...revision.add.map((id) => ({ speciesId: id })),
  ].slice(0, 6);
  const exclude = members.filter((_, i) => !kept[i]).map((m) => SPECIES[m.speciesId]?.baseSpecies ?? m.speciesId);
  const result = buildTeam({
    cores,
    threats,
    usageRanking,
    exclude,
    want: { types: revision.types, resist: revision.resist, cover: revision.cover, tags: revision.tags, maxMega: revision.maxMega, wantMega: revision.wantMega },
    extraStyles: [...prev.styles, ...revision.styles],
    extraTargets: [...prev.targets, ...revision.targets],
  });
  // 처음 넣은 이유 해석은 그대로 보여 줌
  result.intents = prev.intents;
  // 남긴 포켓몬: 원래 핵심이었는지 그대로, 이유는 원래 것 유지
  const keptIdx = kept.map((k, i) => (k ? i : -1)).filter((i) => i >= 0);
  keptIdx.forEach((orig, j) => {
    const p = result.picks[j];
    if (!p) return;
    p.isCore = prev.picks[orig].isCore;
    p.reasons = demega[orig] ? ['직접 고른 핵심 포켓몬', '요청대로 메가진화 없는 세트로 변경']
      : prev.picks[orig].isCore ? prev.picks[orig].reasons : ['수정 전 파티에서 그대로 유지'];
  });
  // 새로 넣은 포켓몬의 이유 표시
  const added = new Set(revision.add);
  result.picks.forEach((p) => { if (p.isCore && added.has(p.set.member.speciesId)) p.reasons[0] = '요청해서 넣은 포켓몬'; });
  return { result, revision, replaced: kept.map((k, i) => (k ? -1 : i)).filter((i) => i >= 0), demega: demega.map((d, i) => (d ? i : -1)).filter((i) => i >= 0) };
}
