// 포켓몬 / 기술 / 도구 / 타입 데이터 접근 계층.
// 데이터 원본은 @smogon/calc 의 9세대 데이터 (Champions 메가진화 포함).
import { Generations } from '@smogon/calc';

export const gen = Generations.get(9);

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

export function toID(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export interface SpeciesInfo {
  name: string;
  types: TypeName[];
  baseStats: StatsTable;
  baseSpecies: string;
}

export function getSpecies(name: string): SpeciesInfo | undefined {
  const s = gen.species.get(toID(name) as never);
  if (!s) return undefined;
  return {
    name: s.name,
    types: [...s.types] as TypeName[],
    baseStats: { ...s.baseStats } as StatsTable,
    baseSpecies: s.baseSpecies ?? s.name,
  };
}

export interface MoveInfo {
  name: string;
  type: TypeName;
  category: 'Physical' | 'Special' | 'Status';
  basePower: number;
  priority: number;
}

export function getMove(name: string): MoveInfo | undefined {
  const m = gen.moves.get(toID(name) as never);
  if (!m) return undefined;
  return {
    name: m.name,
    type: m.type as TypeName,
    category: m.category ?? 'Status',
    basePower: m.basePower,
    priority: m.priority ?? 0,
  };
}

export function getItem(name: string) {
  return gen.items.get(toID(name) as never);
}

/** 메가스톤이면 해당 포켓몬의 메가 폼 이름, 아니면 undefined */
export function megaFormFor(speciesName: string, itemName?: string): string | undefined {
  if (!itemName) return undefined;
  const item = getItem(itemName);
  const species = getSpecies(speciesName);
  if (!item?.megaStone || !species) return undefined;
  const map = item.megaStone as Record<string, string>;
  return map[species.name] ?? map[species.baseSpecies];
}

/** 공격 타입 -> 방어 타입(들) 상성 배율 */
export function typeEffectiveness(attack: TypeName, defense: readonly TypeName[]): number {
  const eff = gen.types.get(toID(attack) as never)?.effectiveness as Record<string, number> | undefined;
  if (!eff) return 1;
  return defense.reduce((acc, t) => acc * (eff[t] ?? 1), 1);
}

export function getNatureMods(nature?: string): { plus?: StatID; minus?: StatID } {
  if (!nature) return {};
  const n = gen.natures.get(toID(nature) as never);
  if (!n || n.plus === n.minus) return {};
  return { plus: n.plus as StatID, minus: n.minus as StatID };
}
