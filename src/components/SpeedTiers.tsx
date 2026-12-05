import { useMemo, useState } from 'react';
import type { ThreatInfo } from '../lib/analysis';
import { speedSummary, speedTiers } from '../lib/speedtiers';
import { load, save } from '../lib/storage';
import type { TeamMember } from '../lib/team';

const TOPS = [10, 20, 40];

/** 스피드 라인 비교표 */
export function SpeedTiers({ team, threats }: { team: TeamMember[]; threats: ThreatInfo[] }) {
  const [opt, setOptState] = useState(() => load('md-speed', { top: 20, scarf: false, boost: false }));
  const setOpt = (p: Partial<typeof opt>) => { const n = { ...opt, ...p }; setOptState(n); save('md-speed', n); };
  const rows = useMemo(() => speedTiers(team, threats, opt), [team, threats, opt]);
  const summary = useMemo(() => speedSummary(team, threats, opt.top), [team, threats, opt.top]);
  const max = Math.max(1, ...rows.map((r) => r.speed));
  const total = Math.min(opt.top, threats.length);

  return (
    <div className="speed-tiers">
      <div className="field-bar">
        <label>비교할 상위권
          <select value={opt.top} onChange={(e) => setOpt({ top: Number(e.target.value) })}>
            {TOPS.map((n) => <option key={n} value={n}>상위 {n}마리</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={opt.scarf} onChange={(e) => setOpt({ scarf: e.target.checked })} /> 상대 스카프 최속도 표시</label>
        <label className="check"><input type="checkbox" checked={opt.boost} onChange={(e) => setOpt({ boost: e.target.checked })} /> 내 포켓몬 +1 랭크 표시</label>
      </div>

      <div className="scroll">
        <table className="grid mini">
          <thead><tr><th>내 포켓몬</th><th className="num">스피드</th><th>상위 {total}마리 최속과 비교</th><th>추월 못 하는 상대</th></tr></thead>
          <tbody>
            {summary.map((s, i) => (
              <tr key={i}>
                <td><strong>{s.name}</strong></td>
                <td className="num">{s.speed}</td>
                <td>빠름 {s.faster} · 동속 {s.tie} · 느림 {s.slower.length}</td>
                <td className="small wrap">{s.slower.length === 0 ? '없음' : s.slower.length > 6 ? `${s.slower.slice(0, 6).join(', ')} 외 ${s.slower.length - 6}마리` : s.slower.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="speed-line">
        {rows.map((r) => {
          // 내 포켓몬과 상대가 같은 스피드일 때만 동속 표시
          const tie = rows.some((x) => x.speed === r.speed && x.mine !== r.mine);
          return (
            <div key={r.key} className={`sl-row ${r.mine ? 'mine' : ''}`}>
              <span className="num sl-speed">{r.speed}</span>
              <span className="sl-name">{r.rank ? <span className="muted small">{r.rank}위 </span> : null}{r.name}</span>
              <span className="sl-tier">{r.tier}{tie && <span className="tie"> 동속</span>}</span>
              <div className="bar"><div style={{ width: `${(r.speed / max) * 100}%` }} /></div>
            </div>
          );
        })}
      </div>
      <p className="muted small">
        최속 = 스피드 SP 32 + 스피드 상승 성격, 준속 = SP 32 + 보정 없는 성격. 내 포켓몬은 실수치(스카프·마비 반영)이고,
        「내 샘플」을 환경 예상 세트로 쓰는 상대는 샘플의 실수치로 비교합니다. 동속은 50% 확률로 먼저 움직입니다.
      </p>
    </div>
  );
}
