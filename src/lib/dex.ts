// 생성된 Champions 데이터(src/data/generated) 접근 계층.
import speciesJson from '../data/generated/species.json';
import movesJson from '../data/generated/moves.json';
import itemsJson from '../data/generated/items.json';
import abilitiesJson from '../data/generated/abilities.json';
import naturesJson from '../data/generated/natures.json';
import learnsetsJson from '../data/generated/learnsets.json';
import typechartJson from '../data/generated/typechart.json';
import setsJson from '../data/generated/sets.json';

export const TYPES = [
  'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice',
  'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug',
  'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
] as const;
export type TypeName = (typeof TYPES)[number];

export const TYPE_KO: Record<TypeName, string> = {
  Normal: '노말', Fire: '불꽃', Water: '물', Electric: '전기', Grass: '풀', Ice: '얼음',
  Fighting: '격투', Poison: '독', Ground: '땅', Flying: '비행', Psychic: '에스퍼', Bug: '벌레',
  Rock: '바위', Ghost: '고스트', Dragon: '드래곤', Dark: '악', Steel: '강철', Fairy: '페어리',
};

export type StatID = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type StatsTable = Record<StatID, number>;
export const STAT_IDS: StatID[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
export const STAT_KO: Record<StatID, string> = {
  hp: 'HP', atk: '공격', def: '방어', spa: '특공', spd: '특방', spe: '스피드',
};

export interface Species {
  id: string;
  name: string;
  ko: string;
  num: number;
  types: TypeName[];
  baseStats: StatsTable;
  abilities: string[];
  baseSpecies: string;
  forme?: string;
  mega?: boolean;
  requiredItem?: string;
  otherFormes?: string[];
  tier: string;
  weightkg: number;
}

export interface Move {
  id: string;
  name: string;
  ko: string;
  type: TypeName;
  category: 'Physical' | 'Special' | 'Status';
  basePower: number;
  accuracy: number;
  priority: number;
  contact?: boolean;
  /** punch, bite, slicing, sound, pulse, bullet */
  flags?: string[];
  multihit?: number | [number, number];
  multiaccuracy?: boolean;
  willCrit?: boolean;
  critRatio?: number;
  recoil?: boolean;
  /** 추가 효과가 있음 (우격다짐 대상) */
  secondary?: boolean;
  offStat?: 'def' | 'spd' | 'atk' | 'spa';
  offPokemon?: 'target' | 'source';
  defStat?: 'def' | 'spd';
  ignoreDefensive?: boolean;
  ignoreAbility?: boolean;
  damage?: number | 'level';
}

export interface Item {
  id: string;
  name: string;
  ko: string;
  megaStone?: Record<string, string>;
}

export interface Named { id: string; name: string; ko: string }
export interface Nature extends Named { plus?: StatID; minus?: StatID }

export interface RandomSet {
  role: string;
  movepool: string[];
  abilities: string[];
}

function withIds<T>(table: Record<string, Omit<T, 'id'>>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [id, v] of Object.entries(table)) out[id] = { id, ...v } as T;
  return out;
}

export const SPECIES = withIds<Species>(speciesJson as never);
export const MOVES = withIds<Move>(movesJson as never);
export const ITEMS = withIds<Item>(itemsJson as never);
export const ABILITIES = withIds<Named>(abilitiesJson as never);
export const NATURES = withIds<Nature>(naturesJson as never);
export const LEARNSETS = learnsetsJson as Record<string, string[]>;
export const RANDOM_SETS = setsJson as Record<string, RandomSet[]>;
const TYPECHART = typechartJson as Record<TypeName, Record<TypeName, number>>;

export function toID(text: string | undefined): string {
  return (text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** 한글·영문 공통 검색 키: 소문자, 공백·기호 제거 */
export function normalize(text: string): string {
  return text.toLowerCase().replace(/[\s\-_.'’:()[\]%]/g, '');
}

function buildIndex<T extends Named>(table: Record<string, T>) {
  const idx = new Map<string, T>();
  for (const v of Object.values(table)) {
    idx.set(v.id, v);
    idx.set(normalize(v.name), v);
    idx.set(normalize(v.ko), v);
  }
  return (q: string | undefined): T | undefined => {
    if (!q) return undefined;
    return idx.get(normalize(q)) ?? idx.get(toID(q));
  };
}

export const findSpecies = buildIndex(SPECIES);
export const findMove = buildIndex(MOVES);
export const findItem = buildIndex(ITEMS);
export const findAbility = buildIndex(ABILITIES);
export const findNature = buildIndex(NATURES);

/** 선택 목록에 쓰는 포켓몬 (메가 폼 제외, 도감 번호순) */
export const SELECTABLE_SPECIES = Object.values(SPECIES)
  .filter((s) => !s.mega)
  .sort((a, b) => a.num - b.num || a.id.localeCompare(b.id));

export function searchSpecies(q: string, limit = 12): Species[] {
  const n = normalize(q);
  if (!n) return [];
  const starts: Species[] = [];
  const contains: Species[] = [];
  for (const s of SELECTABLE_SPECIES) {
    const keys = [normalize(s.ko), normalize(s.name)];
    if (keys.some((k) => k.startsWith(n))) starts.push(s);
    else if (keys.some((k) => k.includes(n))) contains.push(s);
  }
  return [...starts, ...contains].slice(0, limit);
}

export function typeEffectiveness(attack: TypeName, defense: readonly TypeName[]): number {
  return defense.reduce((acc, d) => acc * (TYPECHART[d]?.[attack] ?? 1), 1);
}

/** 메가스톤이면 해당 포켓몬의 메가 폼 */
export function megaFormFor(species: Species, itemId?: string): Species | undefined {
  if (!itemId) return undefined;
  const item = ITEMS[itemId];
  if (!item?.megaStone) return undefined;
  const target = item.megaStone[species.name] ?? item.megaStone[species.baseSpecies];
  return target ? SPECIES[toID(target)] : undefined;
}

/** 이 포켓몬이 쓸 수 있는 메가스톤 */
export function megaStonesFor(species: Species): Item[] {
  return (species.otherFormes ?? [])
    .map((f) => SPECIES[f])
    .filter((f): f is Species => !!f?.mega && !!f.requiredItem)
    .map((f) => ITEMS[toID(f.requiredItem)])
    .filter((x): x is Item => !!x);
}

export function learnset(speciesId: string): string[] {
  return LEARNSETS[speciesId] ?? [];
}

export function isAttack(m: Move): boolean {
  return m.category !== 'Status';
}

export function itemLabel(id?: string): string {
  return id ? (ITEMS[id]?.ko ?? id) : '없음';
}

/** 받침에 맞는 조사: josa('히드런', '은는') → '히드런은' */
export function josa(word: string, pair: '은는' | '이가' | '을를' | '와과'): string {
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  let batchim: boolean;
  if (code >= 0 && code <= 11171) batchim = code % 28 !== 0;
  else batchim = /[013678lmnLMN]$/.test(last); // 숫자·영문 끝은 대략적으로
  const [withB, withoutB] = pair === '은는' ? ['은', '는'] : pair === '이가' ? ['이', '가'] : pair === '을를' ? ['을', '를'] : ['과', '와'];
  return word + (batchim ? withB : withoutB);
}
