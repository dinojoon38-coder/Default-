// 사용자가 저장한 샘플 세트
import { ITEMS, SPECIES } from './dex';
import { battleForm, type TeamMember } from './team';

export interface Sample {
  id: string;
  name: string;
  member: TeamMember;
  /** 환경 분석·피드백에서 이 포켓몬의 예상 세트 대신 사용 */
  asThreat: boolean;
}

export const cloneMember = (m: TeamMember): TeamMember => ({ ...m, sp: { ...m.sp }, moveIds: [...m.moveIds] });

export function sampleName(m: TeamMember): string {
  const form = battleForm(m) ?? SPECIES[m.speciesId];
  const item = m.itemId && !ITEMS[m.itemId]?.megaStone ? ` @${ITEMS[m.itemId]?.ko ?? m.itemId}` : '';
  return `${form?.ko ?? m.speciesId}${item}`;
}

export function newSample(m: TeamMember): Sample {
  return { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: sampleName(m), member: cloneMember(m), asThreat: true };
}

/** 사용률 순위의 포켓몬에 해당하는 샘플 (같은 종이면 폼·메가 상관없이) */
export function sampleFor(samples: Sample[], speciesId: string): Sample | undefined {
  const base = SPECIES[speciesId]?.baseSpecies;
  return samples.find((s) => s.asThreat && (s.member.speciesId === speciesId || SPECIES[s.member.speciesId]?.baseSpecies === base));
}

/** 도구에 따라 계산기 상태 이상 기본값 (독구슬·화염구슬) */
export function defaultStatus(m?: TeamMember): '' | 'tox' | 'brn' {
  if (m?.itemId === 'toxicorb') return 'tox';
  if (m?.itemId === 'flameorb') return 'brn';
  return '';
}

// ---------- 조건부 특성·도구 ----------

/** 상태 이상에 따라 효과가 바뀌는 특성 */
export const STATUS_ABILITIES: Record<string, { status: 'tox' | 'brn' | 'any'; text: string }> = {
  toxicboost: { status: 'tox', text: '독·맹독일 때 물리 기술 위력 2배' },
  flareboost: { status: 'brn', text: '화상일 때 특수 기술 위력 1.5배' },
  guts: { status: 'any', text: '상태 이상일 때 공격 1.5배 (화상 감소 무시)' },
  marvelscale: { status: 'any', text: '상태 이상일 때 방어 1.5배' },
  quickfeet: { status: 'any', text: '상태 이상일 때 스피드 1.5배' },
  poisonheal: { status: 'tox', text: '독일 때 매 턴 회복' },
};
/** HP가 1/3 이하일 때 발동 */
export const PINCH_ABILITIES = new Set(['blaze', 'torrent', 'overgrow', 'swarm']);

/** 이 포켓몬의 계산 조건 기본값: 독구슬·화염구슬이면 상태 이상, 상태 특성이면 그 상태 */
export function defaultCondition(m?: TeamMember, abilityId?: string): { status: '' | 'tox' | 'brn' | 'par' | 'psn' } {
  const orb = defaultStatus(m);
  if (orb) return { status: orb };
  const sa = STATUS_ABILITIES[abilityId ?? ''];
  if (sa && sa.status !== 'any' && abilityId !== 'poisonheal') return { status: sa.status };
  return { status: '' };
}
