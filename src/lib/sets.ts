// 포켓몬별 표준 세트 자동 생성.
// Showdown Champions 랜덤배틀 세트의 기술 후보가 있으면 그것을, 없으면 배울 수 있는 기술 전체를 씁니다.
import {
  ABILITIES, ITEMS, MOVES, RANDOM_SETS, SPECIES, findAbility, learnset, megaFormFor, megaStonesFor, toID,
  typeEffectiveness, TYPES, type Move, type Species, type StatID, type TypeName,
} from './dex';
import { emptySp, type TeamMember } from './team';

export type Role = 'Fast Attacker' | 'Setup Sweeper' | 'Wallbreaker' | 'Bulky Attacker' | 'Bulky Setup' | 'Bulky Support' | 'Fast Support';

export const ROLE_KO: Record<string, string> = {
  'Sample': '내 샘플',
  'Fast Attacker': '고속 어태커',
  'Setup Sweeper': '랭크업 에이스',
  'Wallbreaker': '막이 파괴',
  'Bulky Attacker': '내구 어태커',
  'Bulky Setup': '내구 랭크업',
  'Bulky Support': '내구 서포터',
  'Fast Support': '고속 서포터',
};

export const MOVE_GROUPS: Record<string, string[]> = {
  hazard: ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb', 'stoneaxe', 'ceaselessedge'],
  removal: ['rapidspin', 'defog', 'mortalspin', 'tidyup', 'courtchange'],
  pivot: ['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport', 'chillyreception', 'shedtail'],
  recovery: ['recover', 'roost', 'slackoff', 'softboiled', 'moonlight', 'morningsun', 'synthesis', 'wish', 'strengthsap', 'shoreup', 'milkdrink', 'rest', 'junglehealing', 'healorder', 'lifedew'],
  setup: ['swordsdance', 'nastyplot', 'dragondance', 'calmmind', 'quiverdance', 'bulkup', 'shellsmash', 'shiftgear', 'bellydrum', 'coil', 'victorydance', 'tidyup', 'agility', 'irondefense', 'curse', 'workup', 'growth', 'tailglow', 'geomancy', 'trailblaze', 'flamecharge', 'rapidspin', 'torchsong', 'aquastep'],
  speedControl: ['thunderwave', 'icywind', 'trickroom', 'tailwind', 'electroweb', 'stickyweb', 'nuzzle', 'glare', 'bulldoze', 'rocktomb'],
  status: ['willowisp', 'toxic', 'thunderwave', 'spore', 'sleeppowder', 'yawn', 'glare', 'nuzzle', 'hypnosis', 'toxicthread'],
  disrupt: ['knockoff', 'trick', 'switcheroo', 'encore', 'taunt', 'haze', 'clearsmog', 'roar', 'whirlwind', 'dragontail', 'circlethrow'],
};
const IN = (group: keyof typeof MOVE_GROUPS, id: string) => MOVE_GROUPS[group].includes(id);

const BAD_ATTACKS = new Set(['hyperbeam', 'gigaimpact', 'explosion', 'selfdestruct', 'finalgambit', 'mistyexplosion', 'focuspunch', 'skyattack', 'solarbeam', 'solarblade', 'futuresight', 'meteorbeam', 'dreameater', 'belch', 'lastresort', 'synchronoise', 'steelbeam', 'mindblown', 'shelltrap', 'doomdesire', 'fling', 'naturalgift', 'struggle', 'burnup', 'doubleshock', 'lastrespects', 'ragefist']);
const VARIABLE_POWER: Record<string, number> = {
  lowkick: 70, grassknot: 70, heavyslam: 70, heatcrash: 70, gyroball: 60, electroball: 60,
  seismictoss: 75, nightshade: 75, foulplay: 85, storedpower: 60, punishment: 60,
  acrobatics: 75, weatherball: 70, terrainpulse: 70, hex: 75, bodypress: 80, facade: 70,
  ruination: 75, superfang: 60, crushgrip: 80, wringout: 60, hardpress: 70, waterspout: 110, eruption: 110,
};
const STATUS_VALUE: Record<string, number> = {
  stealthrock: 70, spikes: 45, toxicspikes: 35, stickyweb: 45,
  willowisp: 55, toxic: 50, thunderwave: 45, spore: 75, sleeppowder: 55, yawn: 40, glare: 50,
  rapidspin: 40, defog: 40, mortalspin: 45, courtchange: 30,
  partingshot: 50, teleport: 35, shedtail: 50, chillyreception: 40,
  trickroom: 25, tailwind: 30, encore: 45, taunt: 40, haze: 35, roar: 30, whirlwind: 30,
  substitute: 25, leechseed: 40, painsplit: 45, destinybond: 30, trick: 40, switcheroo: 40,
  healbell: 30, aromatherapy: 30, wish: 50, protect: 5, detect: 5, memento: 25, reflect: 25, lightscreen: 25,
  sunnyday: 20, raindance: 20, sandstorm: 20, snowscape: 20,
};

export function attackPower(m: Move): number {
  if (m.category === 'Status') return 0;
  if (BAD_ATTACKS.has(m.id)) return 0;
  const bp = m.basePower > 0 ? m.basePower : (VARIABLE_POWER[m.id] ?? 0);
  const acc = m.accuracy > 0 ? m.accuracy / 100 : 1;
  return bp * acc;
}

function attackSide(s: Species): 'Physical' | 'Special' {
  return s.baseStats.atk >= s.baseStats.spa ? 'Physical' : 'Special';
}

function inferRole(s: Species): Role {
  const { hp, def, spd, spe, atk, spa } = s.baseStats;
  const bulk = hp + def + spd;
  const offense = Math.max(atk, spa);
  if (spe >= 95 && offense >= 95) return 'Fast Attacker';
  if (offense >= 110) return 'Wallbreaker';
  if (bulk >= 300 && offense < 90) return 'Bulky Support';
  return 'Bulky Attacker';
}

export interface GeneratedSet {
  member: TeamMember;
  role: string;
  /** 도구 우선순위 (팀 단위에서 도구 중복을 피해 고름) */
  itemPrefs: string[];
}

function chooseMoves(form: Species, base: Species, role: string, pool: string[], locked: string[] = [], attacksOnly = false): string[] {
  const side = attackSide(form);
  const moves = pool.map((id) => MOVES[id]).filter((m): m is Move => !!m);
  const isSetupRole = role.includes('Setup');
  const isSupport = role.includes('Support');
  const chosen: Move[] = locked.map((id) => MOVES[id]).filter((m): m is Move => !!m).slice(0, 4);
  const coveredTypes = new Set<TypeName>();
  const hitsSE = new Set<TypeName>();
  for (const m of chosen) {
    if (m.category === 'Status') continue;
    coveredTypes.add(m.type);
    TYPES.forEach((t) => { if (typeEffectiveness(m.type, [t]) > 1) hitsSE.add(t); });
  }

  const score = (m: Move): number => {
    if (chosen.some((c) => c.id === m.id)) return -1;
    if (m.category === 'Status') {
      let v = STATUS_VALUE[m.id] ?? 0;
      if (IN('setup', m.id)) {
        if (!isSetupRole) return chosen.some((c) => IN('setup', c.id)) ? -1 : 10;
        if (chosen.some((c) => IN('setup', c.id))) return -1;
        // 공격 측면에 맞는 랭크업만
        const physicalSetup = ['swordsdance', 'dragondance', 'bulkup', 'shiftgear', 'bellydrum', 'coil', 'victorydance', 'curse', 'tidyup'];
        const specialSetup = ['nastyplot', 'calmmind', 'quiverdance', 'tailglow', 'geomancy', 'torchsong'];
        if (side === 'Physical' && specialSetup.includes(m.id)) return 5;
        if (side === 'Special' && physicalSetup.includes(m.id)) return 5;
        v = 95;
      }
      if (IN('recovery', m.id)) {
        if (chosen.some((c) => IN('recovery', c.id))) return -1;
        v = isSupport || role.startsWith('Bulky') ? 85 : 35;
      }
      if (IN('hazard', m.id) && chosen.some((c) => IN('hazard', c.id))) return -1;
      if (IN('status', m.id) && chosen.some((c) => IN('status', c.id))) return -1;
      // 잠자기 + 잠꼬대는 한 묶음으로 봄
      if (m.id === 'sleeptalk') return chosen.some((c) => c.id === 'rest') ? 80 : -1;
      const statusCount = chosen.filter((c) => c.category === 'Status' && c.id !== 'sleeptalk').length;
      const statusCap = attacksOnly ? 0 : isSupport ? 3 : isSetupRole ? 2 : 1;
      if (statusCount >= statusCap) return -1;
      if (!isSupport && !isSetupRole) v *= 0.7;
      return v;
    }
    let p = attackPower(m);
    if (p === 0) return -1;
    const stab = form.types.includes(m.type) || base.types.includes(m.type);
    if (stab) p *= 1.5;
    if (m.category !== side) p *= form.baseStats.atk === form.baseStats.spa ? 1 : 0.45;
    if (coveredTypes.has(m.type)) p *= 0.25;
    if (m.priority > 0) p = Math.max(p, 55) + 10;
    if (IN('pivot', m.id)) p += 25;
    if (m.id === 'knockoff') p += 20;
    // 새로 효과가 굉장한 타입 수
    const newSE = TYPES.filter((t) => !hitsSE.has(t) && typeEffectiveness(m.type, [t]) > 1).length;
    p += newSE * 6;
    return p;
  };

  while (chosen.length < 4) {
    // 첫 기술은 자속 공격 보장
    const candidates = chosen.length === 0
      ? moves.filter((m) => m.category !== 'Status' && form.types.includes(m.type) && attackPower(m) > 0)
      : moves;
    const pickFrom = candidates.length ? candidates : moves;
    let best: Move | undefined;
    let bestScore = 0;
    for (const m of pickFrom) {
      const sc = score(m);
      if (sc > bestScore) { bestScore = sc; best = m; }
    }
    if (!best) break;
    chosen.push(best);
    if (best.category !== 'Status') {
      coveredTypes.add(best.type);
      TYPES.forEach((t) => { if (typeEffectiveness(best!.type, [t]) > 1) hitsSE.add(t); });
    }
  }
  return chosen.map((m) => m.id);
}

const NATURE_BY: Record<string, string> = {
  'Physical-fast': 'jolly', 'Special-fast': 'timid',
  'Physical-power': 'adamant', 'Special-power': 'modest',
  'def': 'impish', 'spd': 'careful', 'def-special': 'bold', 'spd-special': 'calm',
};

export interface SetOptions {
  /** true면 첫 번째 메가스톤 사용 */
  mega?: boolean;
  /** 사용할 메가스톤 */
  megaStoneId?: string;
  /** 고정할 도구 (메가스톤이면 메가진화) */
  itemId?: string;
  abilityId?: string;
  natureId?: string;
  /** 고정할 기술 (나머지는 자동) */
  moveIds?: string[];
  /** 원하는 역할 */
  role?: string;
}

const cache = new Map<string, GeneratedSet | undefined>();

/** 표준 세트 생성 (결과는 복사본이라 수정해도 됨) */
export function generateSet(speciesId: string, opts: SetOptions = {}): GeneratedSet | undefined {
  const key = JSON.stringify([speciesId, opts.mega ?? false, opts.megaStoneId ?? '', opts.itemId ?? '', opts.abilityId ?? '', opts.natureId ?? '', opts.moveIds ?? [], opts.role ?? '']);
  if (!cache.has(key)) cache.set(key, makeSet(speciesId, opts));
  const s = cache.get(key);
  return s && { ...s, itemPrefs: [...s.itemPrefs], member: { ...s.member, sp: { ...s.member.sp }, moveIds: [...s.member.moveIds] } };
}

/** 이 포켓몬의 세트 변형: 메가 없음 + 메가스톤마다 하나씩 */
export function setVariants(speciesId: string, opts: SetOptions = {}): GeneratedSet[] {
  const base = SPECIES[speciesId];
  if (!base) return [];
  if (opts.itemId) return [generateSet(speciesId, opts)].filter((x): x is GeneratedSet => !!x);
  return [generateSet(speciesId, opts), ...megaStonesFor(base).map((st) => generateSet(speciesId, { ...opts, megaStoneId: st.id }))]
    .filter((x): x is GeneratedSet => !!x);
}

function makeSet(speciesId: string, opts: SetOptions): GeneratedSet | undefined {
  const base = SPECIES[speciesId];
  if (!base || base.mega) return undefined;
  const fixedItem = opts.itemId && ITEMS[opts.itemId] ? opts.itemId : undefined;
  let megaStone = undefined as (typeof ITEMS)[string] | undefined;
  if (fixedItem) megaStone = megaFormFor(base, fixedItem) ? ITEMS[fixedItem] : undefined;
  else if (opts.megaStoneId) megaStone = megaFormFor(base, opts.megaStoneId) ? ITEMS[opts.megaStoneId] : undefined;
  else if (opts.mega) megaStone = megaStonesFor(base)[0];
  const form = (megaStone && megaFormFor(base, megaStone.id)) || base;

  const randomSets = RANDOM_SETS[form.id] ?? RANDOM_SETS[speciesId] ?? [];
  const rset = randomSets[0];
  const locked = (opts.moveIds ?? []).filter((id) => MOVES[id]);
  let role: string = rset?.role ?? inferRole(form);
  let pool = rset && rset.movepool.length >= 4 ? rset.movepool : learnset(speciesId);
  if (opts.role && opts.role !== role) {
    role = opts.role;
    const match = randomSets.find((r) => r.role === opts.role);
    pool = match && match.movepool.length >= 4 ? match.movepool : learnset(speciesId);
  }
  // 랭크업 기술을 직접 넣었으면 랭크업 에이스로 구성
  if (locked.some((id) => IN('setup', id)) && !role.includes('Setup')) {
    role = form.baseStats.spe >= 80 ? 'Setup Sweeper' : 'Bulky Setup';
    pool = randomSets.find((r) => r.role.includes('Setup'))?.movepool ?? learnset(speciesId);
  }
  if (role === 'Fast Support' && form.baseStats.spe < 80) role = 'Bulky Support';
  // 랭크업 역할에서 쓸 랭크업 기술이 후보에 없으면 배울 수 있는 기술 전체에서 찾음
  if (role.includes('Setup') && !pool.some((id) => IN('setup', id))) pool = learnset(speciesId);
  let moveIds = chooseMoves(form, base, role, [...new Set([...pool, ...locked])], locked, !!fixedItem?.startsWith('choice'));
  // 후보만으로 4개가 안 차면 배울 수 있는 기술로 나머지를 채움
  if (moveIds.length < 4) {
    moveIds = chooseMoves(form, base, role, [...new Set([...moveIds, ...pool, ...learnset(speciesId)])], moveIds, !!fixedItem?.startsWith('choice'));
  }
  // 랭크업 역할인데 랭크업 기술이 없으면 일반 어태커로
  if (role.includes('Setup') && !moveIds.some((id) => IN('setup', id))) {
    role = form.baseStats.spe >= 80 ? 'Fast Attacker' : 'Bulky Attacker';
  }

  const side = attackSide(form);
  const atkStat: StatID = side === 'Physical' ? 'atk' : 'spa';
  const sp = emptySp();
  let natureId: string;
  const isFast = role.startsWith('Fast') || role === 'Setup Sweeper' || (role === 'Wallbreaker' && form.baseStats.spe >= 80);
  if (role.includes('Support') && !role.startsWith('Fast')) {
    const weakSide: StatID = form.baseStats.def <= form.baseStats.spd ? 'def' : 'spd';
    sp.hp = 32; sp[weakSide] = 32; sp[weakSide === 'def' ? 'spd' : 'def'] = 2;
    const key = side === 'Special' ? `${weakSide}-special` : weakSide;
    natureId = NATURE_BY[key];
  } else if (isFast) {
    sp[atkStat] = 32; sp.spe = 32; sp.hp = 2;
    natureId = NATURE_BY[`${side}-fast`];
  } else {
    sp.hp = 32; sp[atkStat] = 32; sp.def = 2;
    natureId = NATURE_BY[`${side}-power`];
  }

  if (opts.natureId) natureId = opts.natureId;
  const abilityName = RANDOM_SETS[speciesId]?.[0]?.abilities[0] ?? base.abilities[0];
  const abilityId = opts.abilityId ?? findAbility(abilityName)?.id ?? toID(abilityName);

  const statusMoves = moveIds.filter((id) => MOVES[id]?.category === 'Status').length;
  const prefs: string[] = [];
  if (fixedItem) prefs.push(fixedItem);
  if (megaStone) prefs.push(megaStone.id);
  if (role.includes('Setup')) prefs.push('lifeorb', 'lumberry', 'sitrusberry', 'weaknesspolicy', 'leftovers');
  else if (role === 'Fast Attacker') prefs.push(statusMoves === 0 ? 'choicescarf' : 'lifeorb', 'focussash', 'lifeorb', side === 'Physical' ? 'choiceband' : 'choicespecs', 'expertbelt');
  else if (role === 'Wallbreaker') prefs.push(statusMoves === 0 ? (side === 'Physical' ? 'choiceband' : 'choicespecs') : 'lifeorb', 'lifeorb', 'expertbelt', 'choicescarf');
  else if (role === 'Bulky Attacker') prefs.push(statusMoves === 0 ? 'assaultvest' : 'leftovers', 'leftovers', 'sitrusberry', 'rockyhelmet', 'shellbell');
  else if (role === 'Fast Support') prefs.push('focussash', 'lifeorb', 'expertbelt', 'leftovers');
  else prefs.push('leftovers', 'rockyhelmet', 'sitrusberry', 'lightclay', 'mentalherb', 'shedshell');
  prefs.push('sitrusberry', 'leftovers', 'focussash', 'expertbelt', 'lumberry', 'quickclaw', 'shellbell', 'scopelens', 'kingsrock', 'brightpowder', 'whiteherb', 'mentalherb');

  return {
    member: {
      speciesId,
      abilityId: ABILITIES[abilityId] ? abilityId : undefined,
      natureId,
      sp,
      moveIds,
      itemId: fixedItem ?? megaStone?.id,
    },
    role,
    itemPrefs: [...new Set(prefs)].filter((id) => ITEMS[id] && (id === fixedItem || !(statusMoves > 0 && id.startsWith('choice')))),
  };
}

/** 팀 전체에 도구 중복 없이 도구 배정 */
export function assignItems(sets: GeneratedSet[], fixed: (string | undefined)[] = []): void {
  const used = new Set(fixed.filter(Boolean) as string[]);
  sets.forEach((s, i) => {
    if (fixed[i]) { s.member.itemId = fixed[i]; return; }
    const pick = s.itemPrefs.find((id) => !used.has(id));
    s.member.itemId = pick;
    if (pick) used.add(pick);
  });
}
