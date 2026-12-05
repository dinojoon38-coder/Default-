// 레귤레이션 규칙 검사.
import { getItem, getSpecies, megaFormFor, toID } from './data';
import type { TeamMember } from './parser';
import mdJson from '../data/regulations/M-D.json';

export interface Regulation {
  id: string;
  name: string;
  format: 'singles' | 'doubles';
  period: { start: string; end: string };
  teamSize: number;
  level: number;
  speciesClause: boolean;
  itemClause: boolean;
  maxMegaEvolutions: number;
  /** null 이면 참가 가능 목록 검사를 하지 않음 */
  allowedSpecies: string[] | null;
  bannedSpecies: string[];
  newInRegulation: { species: string[]; megas: string[] };
  verified: boolean;
  notes: string[];
  sources: string[];
}

export const REGULATION_MD = mdJson as Regulation;

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  severity: Severity;
  message: string;
}

export function validateTeam(team: TeamMember[], reg: Regulation): Issue[] {
  const issues: Issue[] = [];

  if (team.length !== reg.teamSize) {
    issues.push({
      severity: team.length > reg.teamSize ? 'error' : 'warning',
      message: `파티는 ${reg.teamSize}마리여야 합니다. (현재 ${team.length}마리)`,
    });
  }

  const allowed = reg.allowedSpecies ? new Set(reg.allowedSpecies.map(toID)) : null;
  const banned = new Set(reg.bannedSpecies.map(toID));
  const seenSpecies = new Map<string, string>();
  const seenItems = new Map<string, string>();
  let megaCount = 0;

  for (const m of team) {
    const species = getSpecies(m.species);
    if (!species) {
      issues.push({ severity: 'error', message: `알 수 없는 포켓몬: "${m.species}"` });
      continue;
    }
    const baseId = toID(species.baseSpecies);

    if (banned.has(toID(species.name)) || banned.has(baseId)) {
      issues.push({ severity: 'error', message: `${species.name}은(는) ${reg.id}에서 사용할 수 없습니다.` });
    } else if (allowed && !allowed.has(toID(species.name)) && !allowed.has(baseId)) {
      issues.push({ severity: 'error', message: `${species.name}은(는) ${reg.id} 참가 가능 목록에 없습니다.` });
    }

    if (reg.speciesClause) {
      const prev = seenSpecies.get(baseId);
      if (prev) {
        issues.push({ severity: 'error', message: `같은 포켓몬은 1마리만 넣을 수 있습니다: ${prev} / ${species.name}` });
      } else {
        seenSpecies.set(baseId, species.name);
      }
    }

    if (m.item) {
      const item = getItem(m.item);
      if (!item) {
        issues.push({ severity: 'warning', message: `알 수 없는 도구: "${m.item}" (${species.name})` });
      }
      const itemId = toID(m.item);
      if (reg.itemClause) {
        const prev = seenItems.get(itemId);
        if (prev) {
          issues.push({ severity: 'error', message: `같은 도구는 1개만 지닐 수 있습니다: ${m.item} (${prev}, ${species.name})` });
        } else {
          seenItems.set(itemId, species.name);
        }
      }
      if (item?.megaStone) {
        if (megaFormFor(m.species, m.item)) megaCount++;
        else issues.push({ severity: 'warning', message: `${m.item}은(는) ${species.name}의 메가스톤이 아닙니다.` });
      }
    } else {
      issues.push({ severity: 'info', message: `${species.name}에게 도구가 없습니다.` });
    }

    if (m.level > reg.level) {
      issues.push({ severity: 'info', message: `${species.name}의 레벨 ${m.level}은(는) 배틀에서 ${reg.level}로 보정됩니다.` });
    }
    if (m.moves.length === 0) {
      issues.push({ severity: 'error', message: `${species.name}에게 기술이 없습니다.` });
    } else if (m.moves.length > 4) {
      issues.push({ severity: 'error', message: `${species.name}의 기술이 4개를 넘습니다.` });
    }
  }

  if (megaCount > reg.maxMegaEvolutions) {
    issues.push({
      severity: 'warning',
      message: `메가스톤을 ${megaCount}마리가 지니고 있습니다. 배틀당 메가진화는 ${reg.maxMegaEvolutions}번만 가능합니다.`,
    });
  }

  return issues;
}
