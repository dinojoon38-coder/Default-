import { TYPE_KO, type TypeName } from '../lib/dex';
import type { CoverageRow, DefensiveRow, Feedback, Matchup } from '../lib/analysis';
import type { Issue } from '../lib/regulation';

export function TypeBadge({ type }: { type: TypeName }) {
  return <span className={`type type-${type.toLowerCase()}`}>{TYPE_KO[type]}</span>;
}

const ISSUE_LABEL = { error: '규칙 위반', warning: '주의', info: '참고' } as const;
const FEEDBACK_LABEL = { critical: '심각', warning: '주의', tip: '제안', good: '좋음' } as const;

export function IssueList({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) return <p className="ok">규칙 위반이 없습니다.</p>;
  return (
    <ul className="notes">
      {issues.map((i, k) => (
        <li key={k} className={`note note-${i.severity}`}><span className="tag">{ISSUE_LABEL[i.severity]}</span>{i.message}</li>
      ))}
    </ul>
  );
}

export function FeedbackList({ feedback, onFix, added }: { feedback: Feedback[]; onFix?: (fix: string) => void; added?: string }) {
  return (
    <ul className="notes">
      {feedback.map((f, k) => (
        <li key={k} className={`note note-${f.level}`}>
          <span className="tag">{FEEDBACK_LABEL[f.level]}</span>{f.message}
          {onFix && f.fix && f.level !== 'good' && (
            <button className="chip fix" onClick={() => onFix(f.fix!)} disabled={!!added?.includes(f.fix)}>
              {added?.includes(f.fix) ? '요청에 넣음 ✓' : `고쳐 줘: ${f.fix}`}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function multLabel(x: number): string {
  if (x === 0) return '0';
  if (x === 0.25) return '¼';
  if (x === 0.5) return '½';
  if (x === 1) return '';
  return `×${Number(x.toFixed(2))}`;
}
function multClass(x: number): string {
  if (x === 0) return 'm-immune';
  if (x < 1) return 'm-resist';
  if (x >= 4) return 'm-weak4';
  if (x > 1) return 'm-weak';
  return '';
}

export function DefenseTable({ rows, names }: { rows: DefensiveRow[]; names: string[] }) {
  return (
    <div className="scroll">
      <table className="grid">
        <thead>
          <tr>
            <th>공격 타입</th>
            {names.map((n, i) => <th key={i} className="name-col">{n}</th>)}
            <th className="num">약점</th>
            <th className="num">반감·무효</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const answers = r.resist + r.immune;
            const danger = r.weak >= 3 || (r.weak >= 2 && answers === 0);
            return (
              <tr key={r.type} className={danger ? 'row-danger' : ''}>
                <td><TypeBadge type={r.type} /></td>
                {r.mults.map((x, i) => <td key={i} className={`cell ${multClass(x)}`}>{multLabel(x)}</td>)}
                <td className="num">{r.weak}</td>
                <td className="num">{answers}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CoverageGrid({ rows }: { rows: CoverageRow[] }) {
  return (
    <div className="coverage">
      {rows.map((r) => (
        <div key={r.type} className={`cov ${r.best > 1 ? 'cov-good' : r.best === 1 ? 'cov-neutral' : 'cov-bad'}`}>
          <TypeBadge type={r.type} />
          <span className="cov-best">×{r.best}</span>
          <span className="cov-who">{r.hitters.join(', ') || '없음'}</span>
        </div>
      ))}
    </div>
  );
}

export function SpeedList({ entries }: { entries: { name: string; speed: number; scarf: boolean }[] }) {
  const max = Math.max(1, ...entries.map((e) => e.speed));
  return (
    <div className="speed">
      {entries.map((e, i) => (
        <div key={i} className="speed-row">
          <span className="speed-name">{e.name}</span>
          <div className="bar"><div style={{ width: `${(e.speed / max) * 100}%` }} /></div>
          <span className="num">{e.speed}{e.scarf && ' (스카프)'}</span>
        </div>
      ))}
    </div>
  );
}

const VERDICT = { good: '유리', ok: '보통', bad: '불리' } as const;

export function MatchupTable({ rows }: { rows: Matchup[] }) {
  return (
    <div className="scroll">
      <table className="grid stack">
        <thead>
          <tr><th>순위</th><th>상대</th><th>받아줄 포켓몬</th><th>약점 찌르기</th><th>최속보다 빠름</th><th>판정</th></tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.threat.id}>
              <td className="num">{m.threat.rank}</td>
              <td><strong>{m.threat.species.ko}</strong> {m.threat.species.types.map((t) => <TypeBadge key={t} type={t} />)}</td>
              <td>{m.walls.join(', ') || '-'}</td>
              <td>{m.checks.join(', ') || '-'}</td>
              <td>{m.faster.join(', ') || '-'}</td>
              <td><span className={`verdict v-${m.verdict}`}>{VERDICT[m.verdict]}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
