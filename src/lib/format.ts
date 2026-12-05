import type { DamageResult } from './damage';

export const fmt = (n: number) => n.toLocaleString('ko-KR');
export const pctRange = (d: DamageResult) => `${d.minPct}~${d.maxPct}%`;
/** 마우스를 올리면 보이는 난수 16단계 */
export const rollsTitle = (d: DamageResult) =>
  d.rolls.map((r, i) => `${d.rolls.length > 1 ? `${i + 1}회째 ` : ''}${r.join(', ')}`).join('\n');
