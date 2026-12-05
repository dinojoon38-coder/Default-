// 레벨 50 데미지 계산기.
// Pokémon Showdown(9세대 / Champions 모드)의 getDamage · modifyDamage 순서를 그대로 따릅니다.
//   1) 위력 보정(4096 단위 곱셈을 이어 붙인 뒤 한 번에 오사오입)
//   2) 공격 실수치: 랭크 → 특성·도구 보정
//   3) 방어 실수치: 랭크 → 날씨·특성·도구 보정
//   4) 기본 데미지 = ⌊⌊⌊22 × 위력 × 공격 ÷ 방어⌋ ÷ 50⌋ + 2
//   5) 날씨 → 급소(×1.5 내림) → 난수(85~100, 16단계) → 자속 → 상성 → 화상 → 최종 보정
// 각 단계의 "오사오입"은 0.5를 내리는 게임식 반올림입니다.
import { ABILITIES, ITEMS, MOVES, TYPE_KO, toID, typeEffectiveness, type Move, type Species, type StatsTable, type TypeName } from './dex';
import { battleForm, calcStats, type TeamMember } from './team';

export type BoostStat = 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type Boosts = Partial<Record<BoostStat, number>>;
export type Status = '' | 'brn' | 'par' | 'psn' | 'tox' | 'slp' | 'frz';
export type Weather = '' | 'sun' | 'rain' | 'sand' | 'snow';
export type Terrain = '' | 'electric' | 'grassy' | 'psychic' | 'misty';

export const WEATHER_KO: Record<Weather, string> = { '': '없음', sun: '쾌청', rain: '비', sand: '모래바람', snow: '설경' };
export const TERRAIN_KO: Record<Terrain, string> = { '': '없음', electric: '일렉트릭필드', grassy: '그래스필드', psychic: '사이코필드', misty: '미스트필드' };
export const STATUS_KO: Record<Status, string> = { '': '없음', brn: '화상', par: '마비', psn: '독', tox: '맹독', slp: '잠듦', frz: '얼음' };

/** 포켓몬 한 마리의 전투 중 상태 (모두 선택) */
export interface CombatState {
  boosts?: Boosts;
  status?: Status;
  /** 현재 HP (%) */
  hpPct?: number;
  /** 타오르는불꽃 발동 후 */
  flashFire?: boolean;
  /** 특성을 적용하지 않음 (특성 미발동 가정) */
  abilityOff?: boolean;
  /** 이 포켓몬 쪽에 깔린 벽 */
  reflect?: boolean;
  lightScreen?: boolean;
  auroraVeil?: boolean;
}

export interface Field {
  weather?: Weather;
  terrain?: Terrain;
  /** 급소에 맞은 경우 */
  crit?: boolean;
  /** false면 등장 시 특성(위협·날씨·필드)을 자동으로 넣지 않음 */
  entry?: boolean;
}

export interface Combatant {
  member: TeamMember;
  form: Species;
  stats: StatsTable;
  itemId?: string;
  abilityId?: string;
  boosts: Boosts;
  status: Status;
  curHp: number;
  flashFire: boolean;
  reflect: boolean;
  lightScreen: boolean;
  auroraVeil: boolean;
}

export function combatant(m: TeamMember, state: CombatState = {}): Combatant | undefined {
  const form = battleForm(m);
  if (!form) return undefined;
  const isMega = form.id !== m.speciesId;
  const stats = calcStats(form, m);
  const hpPct = Math.max(0, Math.min(100, state.hpPct ?? 100));
  return {
    member: m,
    form,
    stats,
    // 서투름이면 도구 효과 없음 (메가스톤 제외)
    itemId: m.abilityId === 'klutz' && !isMega ? undefined : m.itemId,
    // 메가진화하면 메가 폼의 특성이 됩니다.
    abilityId: state.abilityOff ? '' : isMega ? toID(form.abilities[0]) : (m.abilityId ?? toID(form.abilities[0] ?? '')),
    boosts: state.boosts ?? {},
    status: state.status ?? '',
    curHp: hpPct >= 100 ? stats.hp : Math.max(1, Math.floor((stats.hp * hpPct) / 100)),
    flashFire: !!state.flashFire,
    reflect: !!state.reflect,
    lightScreen: !!state.lightScreen,
    auroraVeil: !!state.auroraVeil,
  };
}

// ---------- 게임식 정수 연산 ----------

const tr = Math.trunc;
/** 보정값(4096 = 1배)을 이어 곱하기: (a × b + 2048) >> 12 */
export function chainMods(mods: number[]): number {
  let m = 4096;
  for (const n of mods) m = (m * n + 2048) >> 12;
  return m;
}
/** [우선순위, 보정값] 목록을 우선순위가 높은 순서로 이어 곱하기 */
function chainOrdered(mods: [number, number][]): number {
  return chainMods([...mods].sort((a, b) => b[0] - a[0]).map(([, v]) => v));
}
/** 값 × 보정값을 오사오입 (0.5는 내림) */
export function applyMod(value: number, mod: number): number {
  if (mod === 4096) return value;
  return tr((tr(value * mod) + 2047) / 4096);
}
/** 랭크 보정 (+1 = ×1.5, -1 = ×2/3 …) */
export function boostStat(stat: number, stage = 0): number {
  const s = Math.max(-6, Math.min(6, stage));
  return s >= 0 ? Math.floor((stat * (2 + s)) / 2) : Math.floor((stat * 2) / (2 - s));
}

// ---------- 표 ----------

const TYPE_ITEMS: Record<string, TypeName> = {
  charcoal: 'Fire', mysticwater: 'Water', magnet: 'Electric', miracleseed: 'Grass', nevermeltice: 'Ice',
  blackbelt: 'Fighting', poisonbarb: 'Poison', softsand: 'Ground', sharpbeak: 'Flying', twistedspoon: 'Psychic',
  silverpowder: 'Bug', hardstone: 'Rock', spelltag: 'Ghost', dragonfang: 'Dragon', blackglasses: 'Dark',
  metalcoat: 'Steel', fairyfeather: 'Fairy', silkscarf: 'Normal',
};
const RESIST_BERRIES: Record<string, TypeName> = {
  occaberry: 'Fire', passhoberry: 'Water', wacanberry: 'Electric', rindoberry: 'Grass', yacheberry: 'Ice',
  chopleberry: 'Fighting', kebiaberry: 'Poison', shucaberry: 'Ground', cobaberry: 'Flying', payapaberry: 'Psychic',
  tangaberry: 'Bug', chartiberry: 'Rock', kasibberry: 'Ghost', habanberry: 'Dragon', colburberry: 'Dark',
  babiriberry: 'Steel', roseliberry: 'Fairy', chilanberry: 'Normal',
};
const ATE: Record<string, TypeName> = {
  pixilate: 'Fairy', aerilate: 'Flying', refrigerate: 'Ice', galvanize: 'Electric', dragonize: 'Dragon',
};
/** 틀깨기 등으로 무시되는 방어 측 특성 */
const BREAKABLE = new Set([
  'levitate', 'eelevate', 'flashfire', 'waterabsorb', 'voltabsorb', 'lightningrod', 'stormdrain', 'sapsipper',
  'motordrive', 'dryskin', 'eartheater', 'multiscale', 'furcoat', 'thickfat', 'fluffy', 'filter', 'solidrock',
  'heatproof', 'waterbubble', 'purifyingsalt', 'wonderguard', 'soundproof', 'bulletproof', 'punkrock',
  'marvelscale', 'grasspelt', 'sturdy', 'unaware', 'auraguard', 'icescales', 'friendguard', 'disguise',
  'shellarmor', 'battlearmor',
]);
const MOLD_BREAKERS = new Set(['moldbreaker', 'teravolt', 'turboblaze']);
const NO_ATE = new Set(['weatherball', 'terrainpulse', 'judgment', 'multiattack', 'naturalgift', 'technoblast', 'revelationdance']);
const OHKO = new Set(['fissure', 'guillotine', 'horndrill', 'sheercold']);
const HALF_HP = new Set(['superfang', 'naturesmadness', 'ruination']);
/** 계산하지 않는 기술(받은 데미지·파티 구성 등에 따라 정해짐) */
const UNSUPPORTED = new Set(['counter', 'mirrorcoat', 'metalburst', 'comeuppance', 'endeavor', 'finalgambit', 'beatup', 'spitup', 'fling', 'bide']);

/** 2~5회 공격의 횟수별 확률 */
const MULTI_2_5: [number, number][] = [[2, 0.35], [3, 0.35], [4, 0.15], [5, 0.15]];

// ---------- 상황 판단 ----------

function hasType(c: Combatant, t: TypeName) {
  return c.form.types.includes(t);
}

function effectiveWeather(field: Field, a?: Combatant, b?: Combatant): Weather {
  if (a?.abilityId === 'cloudnine' || b?.abilityId === 'cloudnine' || a?.abilityId === 'airlock' || b?.abilityId === 'airlock') return '';
  return field.weather ?? '';
}

export function isGrounded(c: Combatant): boolean {
  if (c.itemId === 'ironball') return true;
  if (hasType(c, 'Flying')) return false;
  if (c.abilityId === 'levitate' || c.abilityId === 'eelevate') return false;
  if (c.itemId === 'airballoon') return false;
  return true;
}

export function weightOf(c: Combatant): number {
  let w = c.form.weightkg ?? 0;
  if (c.abilityId === 'heavymetal') w *= 2;
  if (c.abilityId === 'lightmetal') w = Math.max(0.1, w / 2);
  return w;
}

/** 랭크·도구·특성·마비까지 반영한 스피드 */
export function effectiveSpeed(c: Combatant, field: Field = {}, foe?: Combatant): number {
  const weather = effectiveWeather(field, c, foe);
  const mods: number[] = [];
  const ab = c.abilityId ?? '';
  if ((ab === 'swiftswim' && weather === 'rain') || (ab === 'chlorophyll' && weather === 'sun')
    || (ab === 'sandrush' && weather === 'sand') || (ab === 'slushrush' && weather === 'snow')
    || (ab === 'surgesurfer' && field.terrain === 'electric')) mods.push(8192);
  if (ab === 'quickfeet' && c.status) mods.push(6144);
  if (c.itemId === 'choicescarf') mods.push(6144);
  if (c.itemId === 'ironball') mods.push(2048);
  let spe = applyMod(boostStat(c.stats.spe, c.boosts.spe), chainMods(mods));
  if (c.status === 'par' && ab !== 'quickfeet') spe = tr(spe / 2);
  return spe;
}

interface MoveInfo {
  move: Move;
  type: TypeName;
  category: 'Physical' | 'Special';
  /** 회차별 위력 */
  basePowers: number[];
  /** [타수, 확률] */
  hitCounts: [number, number][];
  parentalBond: boolean;
  notes: string[];
}

/** 기술 타입·위력 결정 (위력이 상황에 따라 바뀌는 기술 포함) */
function moveInfo(att: Combatant, m: Move, def: Combatant | undefined, field: Field): MoveInfo | undefined {
  if (m.category === 'Status') return undefined;
  const notes: string[] = [];
  const weather = effectiveWeather(field, att, def);
  let type = m.type;
  let bp = m.basePower;
  const ab = att.abilityId ?? '';
  let ateBoost = false;

  // 타입이 바뀌는 기술
  if (m.id === 'weatherball' && weather) {
    type = ({ sun: 'Fire', rain: 'Water', sand: 'Rock', snow: 'Ice' } as const)[weather];
    bp *= 2;
  }
  if (m.id === 'terrainpulse' && field.terrain && isGrounded(att)) {
    type = ({ electric: 'Electric', grassy: 'Grass', psychic: 'Psychic', misty: 'Fairy' } as const)[field.terrain];
    bp *= 2;
  }
  if (m.id === 'ragingbull') {
    if (att.form.id === 'taurospaldeacombat') type = 'Fighting';
    if (att.form.id === 'taurospaldeablaze') type = 'Fire';
    if (att.form.id === 'taurospaldeaaqua') type = 'Water';
  }
  if (m.id === 'aurawheel' && att.form.baseSpecies === 'Morpeko') type = att.form.id === 'morpekohangry' ? 'Dark' : 'Electric';
  // 타입을 바꾸는 특성
  if (ab === 'normalize' && !NO_ATE.has(m.id)) { type = 'Normal'; ateBoost = true; }
  else if (ATE[ab] && type === 'Normal' && !NO_ATE.has(m.id)) { type = ATE[ab]; ateBoost = true; }
  if (ab === 'liquidvoice' && m.flags?.includes('sound')) type = 'Water';

  // 상황에 따라 위력이 바뀌는 기술
  switch (m.id) {
    case 'acrobatics': if (!att.itemId) bp *= 2; break;
    case 'eruption': case 'waterspout': case 'dragonenergy':
      bp = Math.max(1, tr((150 * att.curHp) / att.stats.hp)); break;
    case 'flail': case 'reversal': {
      const r = tr((48 * att.curHp) / att.stats.hp);
      bp = r <= 1 ? 200 : r <= 4 ? 150 : r <= 9 ? 100 : r <= 16 ? 80 : r <= 32 ? 40 : 20;
      break;
    }
    case 'storedpower': case 'powertrip':
      bp = 20 + 20 * Object.values(att.boosts).reduce((a, b) => a + Math.max(0, b ?? 0), 0); break;
  }
  if (def) {
    switch (m.id) {
      case 'lowkick': case 'grassknot': {
        const w = weightOf(def);
        bp = w >= 200 ? 120 : w >= 100 ? 100 : w >= 50 ? 80 : w >= 25 ? 60 : w >= 10 ? 40 : 20;
        break;
      }
      case 'heavyslam': case 'heatcrash': {
        const r = weightOf(att) / weightOf(def);
        bp = r >= 5 ? 120 : r >= 4 ? 100 : r >= 3 ? 80 : r >= 2 ? 60 : 40;
        break;
      }
      case 'gyroball':
        bp = Math.min(150, tr((25 * effectiveSpeed(def, field, att)) / Math.max(1, effectiveSpeed(att, field, def))) + 1); break;
      case 'electroball': {
        const r = tr(effectiveSpeed(att, field, def) / Math.max(1, effectiveSpeed(def, field, att)));
        bp = r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40;
        break;
      }
      case 'crushgrip': bp = Math.max(1, Math.floor((120 * def.curHp) / def.stats.hp)); break;
      case 'hardpress': bp = Math.max(1, Math.floor((100 * def.curHp) / def.stats.hp)); break;
      case 'hex': case 'infernalparade': if (def.status) bp *= 2; break;
      case 'venoshock': case 'barbbarrage': if (def.status === 'psn' || def.status === 'tox') bp *= 2; break;
      case 'payback':
        if (effectiveSpeed(att, field, def) < effectiveSpeed(def, field, att)) { bp *= 2; notes.push('상대보다 느려 위력 2배'); }
        break;
      case 'boltbeak': case 'fishiousrend':
        if (effectiveSpeed(att, field, def) > effectiveSpeed(def, field, att)) { bp *= 2; notes.push('먼저 공격해 위력 2배'); }
        break;
      case 'risingvoltage': if (field.terrain === 'electric' && isGrounded(def)) bp *= 2; break;
    }
  }

  let hitCounts: [number, number][] = [[1, 1]];
  let basePowers = [bp];
  if (Array.isArray(m.multihit)) {
    if (ab === 'skilllink') hitCounts = [[m.multihit[1], 1]];
    else if (m.multihit[0] === 2 && m.multihit[1] === 5) hitCounts = MULTI_2_5;
    else hitCounts = [[m.multihit[0], 0.5], [m.multihit[1], 0.5]];
  } else if (typeof m.multihit === 'number') {
    hitCounts = [[m.multihit, 1]];
  }
  const maxHits = Math.max(...hitCounts.map(([n]) => n));
  basePowers = Array.from({ length: maxHits }, (_, i) => (m.id === 'tripleaxel' || m.id === 'triplekick' ? bp * (i + 1) : bp));
  const parentalBond = ab === 'parentalbond' && maxHits === 1;
  if (parentalBond) { hitCounts = [[2, 1]]; basePowers = [bp, bp]; notes.push('부자유친: 2번째 공격은 25%'); }
  if (maxHits > 1) {
    notes.push(hitCounts.length > 1
      ? `${hitCounts.map(([n]) => n).join('·')}회 공격 (확률 ${hitCounts.map(([, p]) => `${Math.round(p * 100)}%`).join('·')})`
      : `${maxHits}회 공격`);
  }
  return {
    move: m,
    type,
    category: m.category,
    basePowers,
    hitCounts,
    parentalBond,
    notes: ateBoost || type !== m.type ? [...notes, `${TYPE_KO[type]} 타입으로 바뀜`] : notes,
  };
}

/** 방어 측에서 실제로 작동하는 특성 (틀깨기 등 반영) */
function defenderAbility(att: Combatant, m: Move, def: Combatant): string {
  const ab = def.abilityId ?? '';
  if ((MOLD_BREAKERS.has(att.abilityId ?? '') || m.ignoreAbility) && BREAKABLE.has(ab)) return '';
  return ab;
}

/** 타입 상성 (특성·도구·특수 기술 포함) */
export function effectiveness(att: Combatant, m: Move, type: TypeName, def: Combatant): number {
  const dab = defenderAbility(att, m, def);
  const ab = att.abilityId ?? '';
  let types = def.form.types;
  // 배짱·심안: 노말·격투가 고스트에게 맞음
  if ((ab === 'scrappy' || ab === 'mindseye') && (type === 'Normal' || type === 'Fighting')) types = types.filter((t) => t !== 'Ghost');
  // 쇠구슬을 든 비행 타입은 땅 기술에 맞음
  if (type === 'Ground' && def.itemId === 'ironball') types = types.filter((t) => t !== 'Flying');
  let e = typeEffectiveness(type, types);
  if (m.id === 'freezedry' && types.includes('Water')) e = (e / typeEffectiveness(type, ['Water'])) * 2;
  if (m.id === 'flyingpress') e *= typeEffectiveness('Flying', types);
  if (e === 0) return 0;

  if (type === 'Ground' && m.id !== 'thousandarrows') {
    if (def.itemId === 'airballoon') return 0;
    if ((dab === 'levitate' || dab === 'eelevate') && def.itemId !== 'ironball') return 0;
  }
  const immune: Record<string, TypeName[]> = {
    flashfire: ['Fire'], wellbakedbody: ['Fire'], waterabsorb: ['Water'], stormdrain: ['Water'], dryskin: ['Water'],
    voltabsorb: ['Electric'], lightningrod: ['Electric'], motordrive: ['Electric'], sapsipper: ['Grass'], eartheater: ['Ground'],
  };
  if (immune[dab]?.includes(type)) return 0;
  if (dab === 'bulletproof' && m.flags?.includes('bullet')) return 0;
  if (dab === 'soundproof' && m.flags?.includes('sound')) return 0;
  if (dab === 'wonderguard' && e <= 1) return 0;
  return e;
}

interface OffenseCtx {
  info: MoveInfo;
  att: Combatant;
  /** 없으면 상대와 무관한 보정만 */
  def?: Combatant;
  field: Field;
  hit: number;
  gem: boolean;
  crit: boolean;
}

/** 1) 보정된 위력, 2) 보정된 공격 실수치 */
function offense(ctx: OffenseCtx): { bp: number; attack: number; usedGem: boolean } {
  const { info, att, def, field, hit, crit } = ctx;
  const m = info.move;
  const type = info.type;
  const physical = info.category === 'Physical';
  const ab = att.abilityId ?? '';
  const it = att.itemId ?? '';
  const dab = def ? defenderAbility(att, m, def) : '';
  const weather = effectiveWeather(field, att, def);

  // 1) 위력
  let bp = info.basePowers[hit] ?? info.basePowers[0];
  // [Showdown 우선순위, 보정값] — 우선순위가 높은 것부터 곱함
  const bpMods: [number, number][] = [];
  if (m.id === 'facade' && att.status && att.status !== 'slp') bpMods.push([0, 8192]);
  if (def && m.id === 'knockoff' && def.itemId && !ITEMS[def.itemId]?.megaStone) bpMods.push([0, 6144]);
  if (def && m.id === 'brine' && def.curHp * 2 <= def.stats.hp) bpMods.push([0, 8192]);
  if ((m.id === 'solarbeam' || m.id === 'solarblade') && weather && weather !== 'sun') bpMods.push([0, 2048]);
  if (m.id === 'expandingforce' && field.terrain === 'psychic' && isGrounded(att)) bpMods.push([0, 6144]);
  if (isGrounded(att)) {
    if (field.terrain === 'electric' && type === 'Electric') bpMods.push([6, 5325]);
    if (field.terrain === 'grassy' && type === 'Grass') bpMods.push([6, 5325]);
    if (field.terrain === 'psychic' && type === 'Psychic') bpMods.push([6, 5325]);
  }
  if (def && isGrounded(def)) {
    if (field.terrain === 'misty' && type === 'Dragon') bpMods.push([6, 2048]);
    if (field.terrain === 'grassy' && ['earthquake', 'bulldoze', 'magnitude'].includes(m.id)) bpMods.push([6, 2048]);
  }
  if (ab === 'technician' && bp <= 60) bpMods.push([30, 6144]);
  if (ab === 'flareboost' && att.status === 'brn' && !physical) bpMods.push([19, 6144]);
  if (ab === 'toxicboost' && (att.status === 'psn' || att.status === 'tox') && physical) bpMods.push([19, 8192]); // Champions: 2배
  if (ab === 'megalauncher' && m.flags?.includes('pulse')) bpMods.push([19, 6144]);
  if (ab === 'reckless' && m.recoil) bpMods.push([23, 4915]);
  if (ab === 'ironfist' && m.flags?.includes('punch')) bpMods.push([23, 4915]);
  if (ab === 'toughclaws' && m.contact) bpMods.push([21, 5325]);
  if (ab === 'sheerforce' && m.secondary) bpMods.push([21, 5325]);
  if (ab === 'sandforce' && weather === 'sand' && ['Rock', 'Ground', 'Steel'].includes(type)) bpMods.push([21, 5325]);
  if (def && ab === 'analytic' && effectiveSpeed(att, field, def) < effectiveSpeed(def, field, att)) bpMods.push([21, 5325]);
  if (ab === 'strongjaw' && m.flags?.includes('bite')) bpMods.push([19, 6144]);
  if (ab === 'sharpness' && m.flags?.includes('slicing')) bpMods.push([19, 6144]);
  if (ab === 'punkrock' && m.flags?.includes('sound')) bpMods.push([7, 5325]);
  if (ab === 'steelyspirit' && type === 'Steel') bpMods.push([22, 6144]);
  if ((ATE[ab] && type === ATE[ab] && m.type === 'Normal' && !NO_ATE.has(m.id)) || (ab === 'normalize' && !NO_ATE.has(m.id))) bpMods.push([23, 4915]);
  if (dab === 'dryskin' && type === 'Fire') bpMods.push([17, 5120]);
  if (TYPE_ITEMS[it] === type) bpMods.push([15, 4915]);
  if (it === 'muscleband' && physical) bpMods.push([16, 4505]);
  if (it === 'wiseglasses' && !physical) bpMods.push([16, 4505]);
  let usedGem = false;
  if (it === 'normalgem' && type === 'Normal' && ctx.gem) { bpMods.push([14, 5325]); usedGem = true; }
  bp = Math.max(1, applyMod(bp, chainOrdered(bpMods)));

  // 2) 공격 실수치: 랭크 → 보정
  const offSrc = m.offPokemon === 'target' && def ? def : att;
  const offStat: BoostStat = m.offStat ?? (physical ? 'atk' : 'spa');
  let atkBoost = offSrc.boosts[offStat] ?? 0;
  if (dab === 'unaware') atkBoost = 0;
  if (crit && atkBoost < 0) atkBoost = 0;
  let attack = boostStat(offSrc.stats[offStat], atkBoost);
  // 보정은 기술 분류를 따름 (바디프레스·속임수도 물리 공격 보정을 받음)
  // 의욕은 다른 보정과 묶지 않고 바로 곱함
  if (physical && ab === 'hustle') attack = applyMod(attack, 6144);
  const atMods: [number, number][] = [];
  if (physical) {
    if (ab === 'hugepower' || ab === 'purepower') atMods.push([5, 8192]);
    if (ab === 'guts' && att.status) atMods.push([5, 6144]);
    if (it === 'choiceband') atMods.push([1, 6144]);
  } else {
    if (ab === 'solarpower' && weather === 'sun') atMods.push([5, 6144]);
    if (it === 'choicespecs') atMods.push([1, 6144]);
  }
  {
    if (it === 'lightball' && att.form.baseSpecies === 'Pikachu') atMods.push([1, 8192]);
    if (att.flashFire && ab === 'flashfire' && type === 'Fire') atMods.push([5, 6144]);
    if (ab === 'firemane' && type === 'Fire') atMods.push([5, 6144]);
    const pinch: Record<string, TypeName> = { blaze: 'Fire', torrent: 'Water', overgrow: 'Grass', swarm: 'Bug' };
    if (pinch[ab] === type && att.curHp * 3 <= att.stats.hp) atMods.push([5, 6144]);
    if (ab === 'waterbubble' && type === 'Water') atMods.push([0, 8192]);
    if (ab === 'transistor' && type === 'Electric') atMods.push([5, 5325]);
    if (ab === 'dragonsmaw' && type === 'Dragon') atMods.push([5, 6144]);
    // 방어 측 특성이 공격을 낮춤
    if (dab === 'thickfat' && (type === 'Fire' || type === 'Ice')) atMods.push([6, 2048]);
    if (dab === 'heatproof' && type === 'Fire') atMods.push([6, 2048]);
    if (dab === 'waterbubble' && type === 'Fire') atMods.push([5, 2048]);
    if (dab === 'purifyingsalt' && type === 'Ghost') atMods.push([6, 2048]);
  }
  attack = Math.max(1, applyMod(attack, chainOrdered(atMods)));
  return { bp, attack, usedGem };
}

// ---------- 1타 데미지 (난수 16단계) ----------

interface HitCtx {
  info: MoveInfo;
  att: Combatant;
  def: Combatant;
  field: Field;
  hit: number;
  /** 이 공격 직전 방어 측 HP가 가득 차 있음 */
  defFull: boolean;
  /** 반감 열매를 아직 안 먹음 */
  berry: boolean;
  /** 노말주얼을 아직 안 씀 */
  gem: boolean;
}

interface HitResult {
  rolls: number[];
  eff: number;
  usedBerry: boolean;
  usedGem: boolean;
}

function hitDamage(ctx: HitCtx): HitResult {
  const { info, att, def, field, hit } = ctx;
  const m = info.move;
  const type = info.type;
  const physical = info.category === 'Physical';
  const ab = att.abilityId ?? '';
  const dab = defenderAbility(att, m, def);
  const weather = effectiveWeather(field, att, def);
  const eff = effectiveness(att, m, type, def);
  const zero = { rolls: Array(16).fill(0), eff, usedBerry: false, usedGem: false };
  if (eff === 0) return zero;

  // 고정 데미지
  if (m.damage === 'level' || typeof m.damage === 'number') {
    const d = m.damage === 'level' ? 50 : m.damage;
    return { rolls: Array(16).fill(d), eff, usedBerry: false, usedGem: false };
  }
  if (HALF_HP.has(m.id)) {
    return { rolls: Array(16).fill(Math.max(1, tr(def.curHp / 2))), eff, usedBerry: false, usedGem: false };
  }

  const crit = (!!field.crit || !!m.willCrit || (ab === 'merciless' && (def.status === 'psn' || def.status === 'tox')))
    && dab !== 'shellarmor' && dab !== 'battlearmor';
  const stab = hasType(att, type) || ab === 'protean' || ab === 'libero';
  const it = att.itemId ?? '';
  const { bp, attack, usedGem } = offense({ info, att, def, field, hit, gem: ctx.gem, crit });

  // 3) 방어 실수치
  const defStat: 'def' | 'spd' = m.defStat ?? (physical ? 'def' : 'spd');
  let defBoost = def.boosts[defStat] ?? 0;
  if (m.ignoreDefensive || ab === 'unaware') defBoost = 0;
  if (crit && defBoost > 0) defBoost = 0;
  let defense = boostStat(def.stats[defStat], defBoost);
  // 모래바람·설경 보정은 다른 보정과 묶지 않고 먼저 곱함
  if (defStat === 'spd' && weather === 'sand' && hasType(def, 'Rock')) defense = applyMod(defense, 6144);
  if (defStat === 'def' && weather === 'snow' && hasType(def, 'Ice')) defense = applyMod(defense, 6144);
  const dfMods: [number, number][] = [];
  if (defStat === 'spd' && def.itemId === 'assaultvest') dfMods.push([1, 6144]);
  if (defStat === 'def' && dab === 'furcoat') dfMods.push([6, 8192]);
  if (defStat === 'def' && dab === 'marvelscale' && def.status) dfMods.push([6, 6144]);
  if (defStat === 'def' && dab === 'grasspelt' && field.terrain === 'grassy') dfMods.push([6, 6144]);
  defense = Math.max(1, applyMod(defense, chainOrdered(dfMods)));

  // 4) 기본 데미지
  let base = tr(tr(tr(22 * bp * attack) / defense) / 50) + 2;
  if (info.parentalBond && hit === 1) base = applyMod(base, 1024);

  // 5) 날씨 → 급소
  const wx = ab === 'megasol' ? 'sun' : weather;
  if (wx === 'sun' && type === 'Fire') base = applyMod(base, 6144);
  if (wx === 'sun' && type === 'Water') base = applyMod(base, 2048);
  if (wx === 'rain' && type === 'Water') base = applyMod(base, 6144);
  if (wx === 'rain' && type === 'Fire') base = applyMod(base, 2048);
  if (crit) base = tr(base * 1.5);

  // 최종 보정
  const fin: number[] = [];
  const screen = physical ? (def.reflect || def.auroraVeil) : (def.lightScreen || def.auroraVeil);
  if (screen && !crit && ab !== 'infiltrator') fin.push(2048);
  if (ctx.defFull && (dab === 'multiscale' || def.abilityId === 'shadowshield')) fin.push(2048);
  if (crit && ab === 'sniper') fin.push(6144);
  if (eff < 1 && ab === 'tintedlens') fin.push(8192);
  if (dab === 'fluffy' && m.contact) fin.push(2048);
  if (dab === 'fluffy' && type === 'Fire') fin.push(8192);
  if (dab === 'punkrock' && m.flags?.includes('sound')) fin.push(2048);
  if (dab === 'icescales' && !physical) fin.push(2048);
  if (dab === 'auraguard' && m.contact) fin.push(2048);
  if (eff > 1 && (dab === 'filter' || dab === 'solidrock' || def.abilityId === 'prismarmor')) fin.push(3072);
  if (eff > 1 && it === 'expertbelt') fin.push(4915);
  if (it === 'lifeorb') fin.push(5324);
  let usedBerry = false;
  const berry = RESIST_BERRIES[def.itemId ?? ''];
  if (ctx.berry && berry === type && (eff > 1 || berry === 'Normal') && att.abilityId !== 'unnerve') {
    fin.push(def.abilityId === 'ripen' ? 1024 : 2048);
    usedBerry = true;
  }
  const finalMod = chainMods(fin);
  const burned = physical && att.status === 'brn' && ab !== 'guts' && m.id !== 'facade';

  const rolls: number[] = [];
  for (let r = 0; r < 16; r++) {
    let d = tr(tr(base * (85 + r)) / 100);
    if (stab) d = applyMod(d, ab === 'adaptability' ? 8192 : 6144);
    if (eff > 1) d = d * eff;
    else if (eff < 1) for (let x = eff; x < 1; x *= 2) d = tr(d / 2);
    if (burned) d = applyMod(d, 2048);
    d = applyMod(d, finalMod);
    rolls.push(Math.max(1, d % 65536));
  }
  return { rolls, eff, usedBerry, usedGem };
}

// ---------- 결과 ----------

export interface DamageResult {
  move: Move;
  type: TypeName;
  /** 1회 사용 기준 최소·최대 데미지 */
  min: number;
  max: number;
  /** 최대 HP 대비 % */
  minPct: number;
  maxPct: number;
  eff: number;
  /** 1회째 공격의 난수 16단계 (연속기는 회차별) */
  rolls: number[][];
  /** n번 사용해서 쓰러뜨릴 확률 */
  koN: number;
  koChance: number;
  ko: string;
  notes: string[];
}

type Dist = Map<number, number>;

function addTo(dist: Dist, d: number, p: number) {
  dist.set(d, (dist.get(d) ?? 0) + p);
}

/** 1번 사용했을 때의 데미지 분포 */
function perUseDistribution(info: MoveInfo, att: Combatant, def: Combatant, field: Field, first: boolean, cap: number): { dist: Dist; perHit: number[][]; eff: number; min: number; max: number } {
  const maxHits = Math.max(...info.hitCounts.map(([n]) => n));
  const perHit: number[][] = [];
  let berry = !!RESIST_BERRIES[def.itemId ?? ''] && first;
  let gem = att.itemId === 'normalgem' && first;
  let eff = 1;
  for (let h = 0; h < maxHits; h++) {
    const r = hitDamage({ info, att, def, field, hit: h, defFull: first && h === 0 && def.curHp === def.stats.hp, berry, gem });
    if (r.usedBerry) berry = false;
    if (r.usedGem) gem = false;
    if (h === 0) eff = r.eff;
    perHit.push(r.rolls);
  }
  // 기합의띠·옹골참: HP가 가득일 때 1회째 공격으로는 1 남음
  const sash = first && def.curHp === def.stats.hp
    && (def.itemId === 'focussash' || defenderAbility(att, info.move, def) === 'sturdy');

  const dist: Dist = new Map();
  let min = Infinity;
  let max = 0;
  for (const [hits, p] of info.hitCounts) {
    let cur: Dist = new Map([[0, 1]]);
    for (let h = 0; h < hits; h++) {
      const next: Dist = new Map();
      for (const [sum, q] of cur) {
        for (const d0 of perHit[h]) {
          const d = sash && h === 0 ? Math.min(d0, def.curHp - 1) : d0;
          addTo(next, Math.min(cap, sum + d), q / 16);
        }
      }
      cur = next;
    }
    for (const [d, q] of cur) addTo(dist, d, q * p);
    min = Math.min(min, perHit.slice(0, hits).reduce((a, r) => a + r[0], 0));
    max = Math.max(max, perHit.slice(0, hits).reduce((a, r) => a + r[15], 0));
  }
  return { dist, perHit, eff, min, max };
}

function convolve(a: Dist, b: Dist, cap: number): Dist {
  const out: Dist = new Map();
  for (const [x, p] of a) {
    if (x >= cap) { addTo(out, cap, p); continue; }
    for (const [y, q] of b) addTo(out, Math.min(cap, x + y), p * q);
  }
  return out;
}

const koProb = (d: Dist, hp: number) => [...d].reduce((a, [x, p]) => (x >= hp ? a + p : a), 0);

export function calcDamage(att: Combatant, m: Move, def: Combatant, field: Field = {}): DamageResult | undefined {
  if (m.category === 'Status' || OHKO.has(m.id) || UNSUPPORTED.has(m.id)) return undefined;
  const info = moveInfo(att, m, def, field);
  if (!info) return undefined;
  if (info.basePowers[0] === 0 && m.damage === undefined && !HALF_HP.has(m.id)) return undefined;

  const hp = def.curHp;
  const first = perUseDistribution(info, att, def, field, true, hp);
  const notes = [...info.notes];
  if (first.eff === 0) {
    return { move: m, type: info.type, min: 0, max: 0, minPct: 0, maxPct: 0, eff: 0, rolls: first.perHit, koN: 0, koChance: 0, ko: '효과 없음', notes };
  }
  // 2번째 사용부터는 멀티스케일·반감 열매·기합의띠가 이미 소모된 상태
  const later = perUseDistribution(info, att, def, field, false, hp).dist;

  let total = first.dist;
  let koN = 0;
  let koChance = 0;
  for (let n = 1; n <= 10; n++) {
    if (n > 1) total = convolve(total, later, hp);
    const p = koProb(total, hp);
    if (p > 0) { koN = n; koChance = p; break; }
  }
  let ko: string;
  if (HALF_HP.has(m.id)) ko = '남은 HP의 절반';
  else if (!koN) ko = '10타 이상';
  else if (koChance >= SURE) ko = `확정 ${koN}타`;
  else ko = `난수 ${koN}타 (${formatPct(koChance)})`;

  const dab = defenderAbility(att, m, def);
  if (def.curHp === def.stats.hp && (dab === 'multiscale' || def.abilityId === 'shadowshield')) notes.push('멀티스케일 반영');
  if (def.curHp === def.stats.hp && (def.itemId === 'focussash' || dab === 'sturdy')) notes.push('기합의띠·옹골참 반영');
  if (RESIST_BERRIES[def.itemId ?? ''] === info.type && first.eff > 1) notes.push('반감 열매 반영(1회째)');
  if (dab === 'disguise') notes.push('탈은 반영하지 않음');
  const pct = (x: number) => Math.round((x / def.stats.hp) * 1000) / 10;
  return {
    move: m, type: info.type,
    min: first.min, max: first.max, minPct: pct(first.min), maxPct: pct(first.max),
    eff: first.eff, rolls: first.perHit, koN, koChance, ko, notes,
  };
}

/**
 * n번 사용해서 쓰러뜨릴 확률 [1회, 2회, …, maxN회]. 계산하지 않는 기술은 undefined.
 */
export function koChances(att: Combatant, m: Move, def: Combatant, field: Field = {}, maxN = 4): number[] | undefined {
  if (m.category === 'Status' || OHKO.has(m.id) || UNSUPPORTED.has(m.id) || HALF_HP.has(m.id)) return undefined;
  const info = moveInfo(att, m, def, field);
  if (!info) return undefined;
  if (info.basePowers[0] === 0 && m.damage === undefined) return undefined;
  const hp = def.curHp;
  const first = perUseDistribution(info, att, def, field, true, hp);
  if (first.eff === 0) return Array(maxN).fill(0);
  const later = maxN > 1 ? perUseDistribution(info, att, def, field, false, hp).dist : new Map<number, number>();
  const out: number[] = [];
  let total = first.dist;
  for (let n = 1; n <= maxN; n++) {
    if (n > 1) total = convolve(total, later, hp);
    out.push(koProb(total, hp));
  }
  return out;
}

export const SURE = 0.99995;

export function formatPct(p: number) {
  const v = p * 100;
  return `${v >= 10 ? v.toFixed(1) : v.toFixed(2).replace(/0$/, '')}%`;
}

/** 이 포켓몬의 공격 기술 중 상대에게 가장 아픈 것 */
export function bestHit(att: Combatant, moveIds: string[], def: Combatant, field: Field = {}): DamageResult | undefined {
  let best: DamageResult | undefined;
  for (const id of moveIds) {
    const m = MOVES[id];
    if (!m) continue;
    const dmg = calcDamage(att, m, def, field);
    if (dmg && (!best || dmg.max > best.max)) best = dmg;
  }
  return best;
}

// ---------- 결정력 · 내구력 ----------

/** 표시용 위력 (상대가 정해지지 않은 상태) */
export function movePower(m: Move, att?: Combatant): number {
  if (m.category === 'Status') return 0;
  if (att) {
    const info = moveInfo(att, m, undefined, {});
    if (info) return info.basePowers[0];
  }
  return m.basePower;
}

/**
 * 결정력 = 공격 실수치 × 위력 × 자속 보정 × 특성·도구·날씨 보정 (상대와 무관한 보정만)
 * 위력·공격 보정은 게임과 같은 4096 단위로 계산합니다. 연속기는 기대 타수만큼 더합니다.
 */
export function firepower(att: Combatant, m: Move, field: Field = {}): number {
  const info = moveInfo(att, m, undefined, field);
  if (!info || m.damage !== undefined || HALF_HP.has(m.id) || info.basePowers[0] === 0) return 0;
  const ab = att.abilityId ?? '';
  const type = info.type;
  let total = 0;
  for (const [hits, p] of info.hitCounts) {
    let sum = 0;
    for (let h = 0; h < hits; h++) {
      const o = offense({ info, att, field, hit: h, gem: h === 0, crit: false });
      sum += o.bp * o.attack;
    }
    total += sum * p;
  }
  let mult = hasType(att, type) || ab === 'protean' || ab === 'libero' ? (ab === 'adaptability' ? 2 : 1.5) : 1;
  const wx = ab === 'megasol' ? 'sun' : effectiveWeather(field, att);
  if ((wx === 'sun' && type === 'Fire') || (wx === 'rain' && type === 'Water')) mult *= 1.5;
  if ((wx === 'sun' && type === 'Water') || (wx === 'rain' && type === 'Fire')) mult *= 0.5;
  if (att.itemId === 'lifeorb') mult *= 5324 / 4096;
  if (info.category === 'Physical' && att.status === 'brn' && ab !== 'guts' && m.id !== 'facade') mult *= 0.5;
  return Math.round(total * mult);
}

/** 나무위키식 내구력 보정치: HP × 방어 ÷ 0.411 */
export const BULK_DIVISOR = 0.411;

export interface Bulk {
  /** HP × 방어(특방) */
  physical: number;
  special: number;
  /** HP × 방어 ÷ 0.411 — 결정력과 비교하는 내구력 */
  physicalIndex: number;
  specialIndex: number;
  def: number;
  spd: number;
}

/** 내구: 랭크·돌격조끼·퍼코트·이상한비늘·날씨 반영 */
export function bulk(c: Combatant, field: Field = {}): Bulk {
  const weather = effectiveWeather(field, c);
  const defMods: number[] = [];
  const spdMods: number[] = [];
  if (c.itemId === 'assaultvest') spdMods.push(6144);
  if (c.abilityId === 'furcoat') defMods.push(8192);
  if (c.abilityId === 'marvelscale' && c.status) defMods.push(6144);
  if (c.abilityId === 'grasspelt' && field.terrain === 'grassy') defMods.push(6144);
  let def = boostStat(c.stats.def, c.boosts.def);
  let spd = boostStat(c.stats.spd, c.boosts.spd);
  if (weather === 'snow' && hasType(c, 'Ice')) def = applyMod(def, 6144);
  if (weather === 'sand' && hasType(c, 'Rock')) spd = applyMod(spd, 6144);
  def = applyMod(def, chainMods(defMods));
  spd = applyMod(spd, chainMods(spdMods));
  const physical = c.stats.hp * def;
  const special = c.stats.hp * spd;
  return {
    physical, special, def, spd,
    physicalIndex: Math.round(physical / BULK_DIVISOR),
    specialIndex: Math.round(special / BULK_DIVISOR),
  };
}

// ---------- 등장 시 특성 (위협 · 날씨 · 필드) ----------

export const WEATHER_SETTERS: Record<string, Weather> = {
  drought: 'sun', orichalcumpulse: 'sun', drizzle: 'rain', sandstream: 'sand', snowwarning: 'snow',
};
export const TERRAIN_SETTERS: Record<string, Terrain> = {
  electricsurge: 'electric', hadronengine: 'electric', grassysurge: 'grassy', psychicsurge: 'psychic', mistysurge: 'misty',
};
/** 위협이 통하지 않는 특성 (9세대 기준) */
const INTIMIDATE_IMMUNE = new Set(['clearbody', 'whitesmoke', 'fullmetalbody', 'hypercutter', 'innerfocus', 'owntempo', 'oblivious', 'scrappy', 'mirrorarmor']);

const abKo = (id: string) => ABILITIES[id]?.ko ?? id;
/** 받침에 맞게 '으로/로' */
const ro = (w: string) => {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  const jong = c >= 0 && c < 11172 ? c % 28 : 0;
  return w + (jong === 0 || jong === 8 ? '로' : '으로');
};

/** target이 source의 위협을 받았을 때의 랭크 변화와 설명 */
export function intimidateEffect(target: Combatant, source: Combatant): { boosts: Boosts; text: string } | undefined {
  if (source.abilityId !== 'intimidate') return undefined;
  const ab = target.abilityId ?? '';
  const who = target.form.ko;
  if (target.itemId === 'clearamulet') return { boosts: {}, text: `${who}: ${ro(ITEMS.clearamulet?.ko ?? '클리어참')} 위협 무효` };
  if (ab === 'guarddog') return { boosts: { atk: 1 }, text: `${who}: ${ro(abKo('guarddog'))} 공격 +1` };
  if (INTIMIDATE_IMMUNE.has(ab)) return { boosts: {}, text: `${who}: ${ro(abKo(ab))} 위협 무효` };
  if (ab === 'contrary') return { boosts: { atk: 1 }, text: `${who}: ${ro(abKo(ab))} 공격 +1` };
  if (ab === 'defiant') return { boosts: { atk: 1 }, text: `${who}: 위협 -1, ${abKo(ab)} +2 → 공격 +1` };
  if (ab === 'competitive') return { boosts: { atk: -1, spa: 2 }, text: `${who}: 위협으로 공격 -1, ${ro(abKo(ab))} 특공 +2` };
  if (ab === 'rattled') return { boosts: { atk: -1, spe: 1 }, text: `${who}: 위협으로 공격 -1, ${ro(abKo(ab))} 스피드 +1` };
  if (ab === 'simple') return { boosts: { atk: -2 }, text: `${who}: ${ro(abKo(ab))} 공격 -2` };
  return { boosts: { atk: -1 }, text: `${who}: ${ro(abKo('intimidate'))} 공격 -1` };
}

const addBoosts = (a: Boosts, b: Boosts): Boosts => {
  const out: Boosts = { ...a };
  for (const [k, v] of Object.entries(b) as [BoostStat, number][]) out[k] = Math.max(-6, Math.min(6, (out[k] ?? 0) + v));
  return out;
};

export interface Matchup { a: Combatant; b: Combatant; field: Field; notes: string[] }

/**
 * 두 포켓몬이 마주했을 때(메가진화 포함 등장 직후)의 상태.
 * 위협 랭크 변화, 날씨·필드 특성(field.weather/terrain가 비어 있을 때만)을 넣습니다. 둘 다 날씨를 부르면 늦게 움직이는 쪽 날씨가 남습니다.
 */
export function faceOff(a: Combatant, b: Combatant, field: Field = {}): Matchup {
  if (field.entry === false) return { a, b, field, notes: [] };
  const notes: string[] = [];
  const ia = intimidateEffect(a, b);
  const ib = intimidateEffect(b, a);
  const na = ia ? { ...a, boosts: addBoosts(a.boosts, ia.boosts) } : a;
  const nb = ib ? { ...b, boosts: addBoosts(b.boosts, ib.boosts) } : b;
  if (ia) notes.push(ia.text);
  if (ib) notes.push(ib.text);
  const f: Field = { ...field };
  // 느린 쪽이 나중에 발동
  const order = effectiveSpeed(a) >= effectiveSpeed(b) ? [a, b] : [b, a];
  if (field.weather === undefined) {
    for (const c of order) { const w = WEATHER_SETTERS[c.abilityId ?? '']; if (w) f.weather = w; }
    if (f.weather) notes.push(`${order.filter((c) => WEATHER_SETTERS[c.abilityId ?? '']).map((c) => c.form.ko).pop()}의 특성으로 ${WEATHER_KO[f.weather]}`);
  }
  if (field.terrain === undefined) {
    for (const c of order) { const t = TERRAIN_SETTERS[c.abilityId ?? '']; if (t) f.terrain = t; }
    if (f.terrain) notes.push(`${order.filter((c) => TERRAIN_SETTERS[c.abilityId ?? '']).map((c) => c.form.ko).pop()}의 특성으로 ${TERRAIN_KO[f.terrain]}`);
  }
  return { a: na, b: nb, field: f, notes };
}
