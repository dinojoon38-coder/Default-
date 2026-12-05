import { SPECIES } from '../lib/dex';
import type { Sample } from '../lib/samples';
import type { TeamMember } from '../lib/team';
import { SetCard } from './SetCard';

export interface SampleProps {
  samples: Sample[];
  onSave: (m: TeamMember) => void;
  onChange: (next: Sample[]) => void;
}

/** 저장한 샘플 목록: 이름 바꾸기, 환경 예상 세트로 쓰기, 삭제 */
export function SampleManager({ samples, onChange, onUse, useLabel }: SampleProps & { onUse?: (m: TeamMember) => void; useLabel?: string }) {
  const patch = (id: string, p: Partial<Sample>) => onChange(samples.map((s) => (s.id === id ? { ...s, ...p } : s)));
  return (
    <details className="samples" open={samples.length > 0 && samples.length <= 6}>
      <summary>내 샘플 {samples.length}개</summary>
      {samples.length === 0 && <p className="muted small">편집 칸의 「샘플로 저장」을 누르면 여기에 저장되고, 다음에 열어도 남아 있습니다.</p>}
      <p className="muted small">「환경 예상 세트로 사용」을 켜 두면 사용률 순위에 있는 같은 포켓몬의 예상 세트 대신 이 샘플로 환경 분석·매치업·피해량을 계산합니다.</p>
      <div className="cards">
        {samples.map((s) => (
          <SetCard key={s.id} member={s.member}>
            <div className="sample-tools">
              <input aria-label="샘플 이름" value={s.name} onChange={(e) => patch(s.id, { name: e.target.value })} />
              <label className="check">
                <input type="checkbox" checked={s.asThreat} onChange={(e) => patch(s.id, { asThreat: e.target.checked })} /> 환경 예상 세트로 사용
              </label>
              <div className="buttons">
                {onUse && <button onClick={() => onUse(s.member)}>{useLabel ?? '불러오기'}</button>}
                <button onClick={() => onChange(samples.filter((x) => x.id !== s.id))}>삭제</button>
              </div>
            </div>
          </SetCard>
        ))}
      </div>
    </details>
  );
}

/** 빠르게 불러오는 샘플 버튼 줄 */
export function SampleChips({ samples, onPick, label = '내 샘플' }: { samples: Sample[]; onPick: (m: TeamMember) => void; label?: string }) {
  if (!samples.length) return null;
  return (
    <>
      <span className="muted small">{label}</span>
      {samples.map((s) => (
        <button key={s.id} className="chip sample" title={SPECIES[s.member.speciesId]?.ko} onClick={() => onPick(s.member)}>{s.name}</button>
      ))}
    </>
  );
}
