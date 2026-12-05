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
