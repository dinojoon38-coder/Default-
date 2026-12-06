// 실전 배틀 데이터(싱글)의 성격 · SP 배분 · 도구 · 특성 · 기술 사용률.
// 출처: Pokémon Champions Battle Data (https://championsbattledata.com/)
import raw from '../data/generated/battle-singles.json';
import { ITEMS, MOVES, NATURES, SPECIES, STAT_IDS, isAttack, megaFormFor, toID, type Species, type StatID, type StatsTable } from './dex';
import { calcStats, type TeamMember } from './team';

type Pair = [string, number];
interface Entry {
  natures: Pair[];
  /** [H, A, B, C, D, S, %] */
  spreads: number[][];
  items: Pair[];
  abilities: Pair[];
  moves: Pair[];
}
interface BattleData { source: string; url: string; generatedAt: string; season?: string; pokemon: Record<string, Entry> }

export const BATTLE_DATA = raw as unknown as BattleData;
export const BATTLE_SOURCE = { name: BATTLE_DATA.source, url: BATTLE_DATA.url, date: BATTLE_DATA.generatedAt.slice(0, 10), season: BATTLE_DATA.season };

/** 메가 폼은 원래 포켓몬의 데이터를 씀 */
export function battleEntry(speciesId: string): Entry | undefined {
  const s = SPECIES[speciesId];
  if (!s) return undefined;
  return BATTLE_DATA.pokemon[s.id] ?? BATTLE_DATA.pokemon[toID(s.baseSpecies)];
}

export interface Build {
  sp: StatsTable;
  spreadPct: number;
  natureId: string;
  naturePct: number;
  stats: StatsTable;
}

const spOf = (row: number[]): StatsTable => ({ hp: row[0], atk: row[1], def: row[2], spa: row[3], spd: row[4], spe: row[5] });

/**
 * 많이 쓰는 SP 배분마다 가장 어울리는 성격을 붙입니다.
 * 성격과 배분은 따로 집계된 값이라, 올리는 능력치에 투자했고 내리는 능력치에 투자하지 않은 성격 중 사용률이 높은 것을 고릅니다.
 */
export function commonBuilds(form: Species, entry: Entry, limit = 4): Build[] {
  return entry.spreads.slice(0, limit).map((row) => {
    const sp = spOf(row);
    let best: Pair | undefined;
    let bestScore = -1;
    for (const [id, pct] of entry.natures) {
      const n = NATURES[id];
      if (!n) continue;
      const fit = !n.plus ? 0.6 : (sp[n.plus] > 0 ? 1 : 0.15) * (n.minus && sp[n.minus] > 0 ? 0.2 : 1);
      const score = pct * fit;
      if (score > bestScore) { bestScore = score; best = [id, pct]; }
    }
    const natureId = best?.[0] ?? 'hardy';
    const member: TeamMember = { speciesId: form.id, natureId, sp, moveIds: [] };
    return { sp, spreadPct: row[6], natureId, naturePct: best?.[1] ?? 0, stats: calcStats(form, member) };
  });
}

/** 배틀 데이터 1위 조합으로 만든 세트 (mega: 메가스톤을 들려 메가 폼으로) */
export function battleSet(speciesId: string, mega?: string): TeamMember | undefined {
  const s = SPECIES[speciesId];
  const e = battleEntry(speciesId);
  if (!s || !e) return undefined;
  const base = s.mega ? SPECIES[toID(s.baseSpecies)] ?? s : s;
  const stone = mega ?? (s.mega ? e.items.map(([id]) => id).find((id) => megaFormFor(base, id)?.id === s.id) : undefined);
  const nonStone = e.items.map(([id]) => id).find((id) => ITEMS[id] && !ITEMS[id].megaStone);
  const build = commonBuilds(stone ? megaFormFor(base, stone) ?? base : base, e, 1)[0];
  const moves = e.moves.map(([id]) => MOVES[id]).filter((m) => m && isAttack(m)).slice(0, 3).map((m) => m.id);
  const others = e.moves.map(([id]) => id).filter((id) => MOVES[id] && !moves.includes(id));
  return {
    speciesId: base.id,
    itemId: stone ?? nonStone,
    abilityId: e.abilities[0]?.[0],
    natureId: build?.natureId ?? 'hardy',
    sp: build?.sp ?? { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    moveIds: [...moves, ...others].slice(0, 4),
  };
}

/** SP 배분을 짧게: "A32 S32 H2" */
export function spShort(sp: StatsTable): string {
  const L: Record<StatID, string> = { hp: 'H', atk: 'A', def: 'B', spa: 'C', spd: 'D', spe: 'S' };
  return STAT_IDS.filter((s) => sp[s] > 0).sort((a, b) => sp[b] - sp[a]).map((s) => `${L[s]}${sp[s]}`).join(' ');
}
