import { useMemo } from 'react';
import { parseRevision } from '../lib/intent';
import type { TeamMember } from '../lib/team';

interface Props {
  title: string;
  intro: React.ReactNode;
  placeholder: string;
  members: TeamMember[];
  request: string;
  setRequest: (s: string) => void;
  /** 「바꾸기」로 고른 자리 수 */
  marked: number;
  busy: boolean;
  onRun: () => void;
  canUndo: boolean;
  onUndo: () => void;
  message: string;
  /** 빈 칸이 있어 요청 없이도 실행 가능 */
  allowEmpty?: boolean;
}

/** 파티 일부 수정 요청 칸 (파티 짜기 · 분석 탭 공용) */
export function RevisePanel(p: Props) {
  const preview = useMemo(() => (p.request.trim() ? parseRevision(p.request, p.members) : undefined), [p.request, p.members]);
  return (
    <div className="revise">
      <h3>{p.title}</h3>
      <p className="muted small">{p.intro}</p>
      <textarea rows={3} value={p.request} placeholder={p.placeholder} onChange={(e) => p.setRequest(e.target.value)} />
      {preview && preview.understood.length > 0 && (
        <div className="understood">
          <span className="muted small">이렇게 반영할게요</span>
          {preview.understood.map((x) => <span key={x} className="chip static">{x}</span>)}
        </div>
      )}
      {preview && preview.understood.length === 0 && (
        <p className="muted small">
          아직 반영할 내용을 찾지 못했습니다. 포켓몬 이름 + 빼/넣어/유지, 「○○ 타입」, 「○○ 공격 받아 줄」, 「○○ 타입 약점 찌르기」,
          선공기·회복·유턴·스텔스록·스카프·물리/특수 어태커, 메가 하나만·메가 넣어줘, 비·트릭룸 같은 구성, 「○○ 잡을」을 적어 보세요.
        </p>
      )}
      <div className="buttons">
        <button className="primary" disabled={p.busy || (!p.request.trim() && !p.marked && !p.allowEmpty)} onClick={p.onRun}>
          {p.busy ? '다시 짜는 중…' : `다시 짜기${p.marked ? ` (${p.marked}자리)` : ''}`}
        </button>
        {p.canUndo && <button onClick={p.onUndo}>되돌리기</button>}
      </div>
      {p.message && <p className="ok small">{p.message}</p>}
    </div>
  );
}
