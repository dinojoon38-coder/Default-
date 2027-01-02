// 저장해 둔 내 파티 (여러 개). 분석·피드백 탭에서 저장하고, 어느 탭에서든 불러옵니다.
import { SPECIES } from './dex';
import { battleForm, importTeam, type TeamMember } from './team';
import { cloneMember } from './samples';
import type { SeedParty } from '../data/seedParties';

export interface SavedParty {
  id: string;
  name: string;
  /** 6칸 (빈 칸은 null) */
  members: (TeamMember | null)[];
  savedAt: number;
}

export type Slots = (TeamMember | undefined)[];

const koOf = (m: TeamMember) => (battleForm(m) ?? SPECIES[m.speciesId])?.ko ?? m.speciesId;

/** 기본 이름: 앞 세 마리 이름 */
export function partyName(team: Slots): string {
  const names = team.filter((m): m is TeamMember => !!m).map(koOf);
  if (!names.length) return '빈 파티';
  return names.slice(0, 3).join('·') + (names.length > 3 ? ` 외 ${names.length - 3}` : '');
}

const toStored = (team: Slots): (TeamMember | null)[] =>
  [...team, ...Array(6).fill(undefined)].slice(0, 6).map((m) => (m ? cloneMember(m) : null));

export function newParty(team: Slots, name?: string, now = Date.now()): SavedParty {
  return {
    id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: name?.trim() || partyName(team),
    members: toStored(team),
    savedAt: now,
  };
}

/** 같은 파티를 덮어쓰기 (이름은 유지) */
export function overwriteParty(p: SavedParty, team: Slots, now = Date.now()): SavedParty {
  return { ...p, members: toStored(team), savedAt: now };
}

/** 저장한 파티를 편집 칸 6자리로 (없는 포켓몬은 빈 칸) */
export function partySlots(p: SavedParty): Slots {
  return [...p.members, ...Array(6).fill(null)].slice(0, 6).map((m) => (m && SPECIES[m.speciesId] ? cloneMember(m) : undefined));
}

const key = (team: Slots) => JSON.stringify(toStored(team));

/** 지금 편집 중인 파티와 내용이 같은 저장 파티 */
export function matchingParty(parties: SavedParty[], team: Slots): SavedParty | undefined {
  const k = key(team);
  return parties.find((p) => key(partySlots(p)) === k);
}

export function partyMembers(p: SavedParty): string[] {
  return p.members.filter((m): m is TeamMember => !!m && !!SPECIES[m.speciesId]).map(koOf);
}

export function loadParties(raw: unknown): SavedParty[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((p): p is SavedParty => !!p && typeof p.id === 'string' && Array.isArray(p.members));
}

/** 아직 넣은 적 없는 기본 파티를 목록 앞에 추가. seeded = 이미 넣은 적 있는 id */
export function withSeeds(parties: SavedParty[], seeds: SeedParty[], seeded: string[], now = Date.now()): { parties: SavedParty[]; seeded: string[] } {
  const todo = seeds.filter((s) => !seeded.includes(s.id) && !parties.some((p) => p.id === s.id));
  if (!todo.length) return { parties, seeded };
  const added = todo.map((s) => ({ ...newParty(importTeam(s.text).team, s.name, now), id: s.id }));
  return { parties: [...added, ...parties], seeded: [...seeded, ...todo.map((s) => s.id)] };
}

/** 복제 */
export function copyParty(p: SavedParty, now = Date.now()): SavedParty {
  return { ...newParty(partySlots(p), `${p.name} 복사본`, now) };
}
