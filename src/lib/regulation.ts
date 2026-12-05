// 레귤레이션 M-D 싱글 (Showdown "[Gen 9 Champions] BSS Reg M-D" = Flat Rules) 규칙 검사.
import { ITEMS, MOVES, SPECIES, STAT_IDS, josa, learnset, megaFormFor } from './dex';
import { SP_PER_STAT, SP_TOTAL, type TeamMember } from './team';

export const REGULATION = {
  id: 'M-D',
  name: '레귤레이션 M-D',
  format: '싱글배틀 (6마리 중 3마리 선출)',
  period: '2026-12-02 ~ 2027-03-03',
  level: 50,
  teamSize: 6,
  pick: 3,
  rules: [
    '6마리를 등록하고 배틀마다 3마리를 고릅니다.',
    '레벨 50으로 맞춰집니다.',
    '같은 포켓몬은 1마리만 넣을 수 있습니다.',
    '같은 도구는 1개만 지닐 수 있습니다.',
    '환상의 포켓몬과 금지급 전설의 포켓몬은 쓸 수 없습니다.',
    '메가진화는 배틀당 1번만 할 수 있습니다.',
    `스탯 포인트는 능력치당 ${SP_PER_STAT}, 합계 ${SP_TOTAL}까지 줄 수 있습니다. 개체값은 모두 최대입니다.`,
  ],
  source: 'Pokémon Showdown "[Gen 9 Champions] BSS Reg M-D" 포맷 (2026-12-03 소스 기준)',
};

export type Severity = 'error' | 'warning' | 'info';
export interface Issue { severity: Severity; message: string }

export function validateTeam(team: TeamMember[]): Issue[] {
  const issues: Issue[] = [];
  if (team.length !== REGULATION.teamSize) {
    issues.push({
      severity: team.length > REGULATION.teamSize ? 'error' : 'warning',
      message: `파티는 ${REGULATION.teamSize}마리여야 합니다. (현재 ${team.length}마리)`,
    });
  }

  const seenSpecies = new Map<string, string>();
  const seenItems = new Map<string, string>();
  let megaHolders = 0;

  for (const m of team) {
    const s = SPECIES[m.speciesId];
    if (!s) {
      issues.push({ severity: 'error', message: `M-D에서 쓸 수 없는 포켓몬입니다: ${m.speciesId}` });
      continue;
    }
    const prev = seenSpecies.get(s.baseSpecies);
    if (prev) issues.push({ severity: 'error', message: `같은 포켓몬은 1마리만 넣을 수 있습니다: ${prev}, ${s.ko}` });
    else seenSpecies.set(s.baseSpecies, s.ko);

    if (m.itemId) {
      const item = ITEMS[m.itemId];
      const prevItem = seenItems.get(m.itemId);
      if (prevItem) issues.push({ severity: 'error', message: `같은 도구는 1개만 지닐 수 있습니다: ${item?.ko} (${prevItem}, ${s.ko})` });
      else seenItems.set(m.itemId, s.ko);
      if (item?.megaStone) {
        if (megaFormFor(s, m.itemId)) megaHolders++;
        else issues.push({ severity: 'warning', message: `${josa(item.ko, '은는')} ${s.ko}의 메가스톤이 아닙니다.` });
      }
    } else {
      issues.push({ severity: 'info', message: `${s.ko}에게 도구가 없습니다.` });
    }

    if (m.moveIds.length === 0) issues.push({ severity: 'error', message: `${s.ko}에게 기술이 없습니다.` });
    if (m.moveIds.length > 4) issues.push({ severity: 'error', message: `${s.ko}의 기술이 4개를 넘습니다.` });
    const ls = new Set(learnset(m.speciesId));
    for (const id of m.moveIds) {
      if (!ls.has(id)) issues.push({ severity: 'error', message: `${josa(s.ko, '은는')} ${josa(MOVES[id]?.ko ?? id, '을를')} 배우지 못합니다.` });
    }
    if (new Set(m.moveIds).size !== m.moveIds.length) {
      issues.push({ severity: 'error', message: `${s.ko}에게 같은 기술이 중복되어 있습니다.` });
    }

    const total = STAT_IDS.reduce((a, k) => a + m.sp[k], 0);
    if (STAT_IDS.some((k) => m.sp[k] > SP_PER_STAT)) {
      issues.push({ severity: 'error', message: `${s.ko}: 한 능력치에 줄 수 있는 스탯 포인트는 ${SP_PER_STAT}까지입니다.` });
    }
    if (total > SP_TOTAL) {
      issues.push({ severity: 'error', message: `${s.ko}: 스탯 포인트 합계가 ${total}로 ${SP_TOTAL}을 넘습니다.` });
    } else if (total < SP_TOTAL) {
      issues.push({ severity: 'info', message: `${s.ko}: 스탯 포인트가 ${SP_TOTAL - total} 남아 있습니다.` });
    }
  }

  if (megaHolders > 1) {
    issues.push({
      severity: megaHolders > 2 ? 'warning' : 'info',
      message: `메가스톤을 지닌 포켓몬이 ${megaHolders}마리입니다. 메가진화는 배틀당 1번이라 선출한 3마리 중 1마리만 메가진화합니다.`,
    });
  }
  return issues;
}
