import { TYPE_KO, type TypeName } from '../lib/data';
import type {
  CoverageRow, DefensiveRow, Feedback, MemberRoles, ResolvedMember, SpeedEntry, ThreatMatchup,
} from '../lib/analysis';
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
        <li key={k} className={`note note-${i.severity}`}>
          <span className="tag">{ISSUE_LABEL[i.severity]}</span>
          {i.message}
        </li>
      ))}
    </ul>
  );
}

export function FeedbackList({ feedback }: { feedback: Feedback[] }) {
  return (
    <ul className="notes">
      {feedback.map((f, k) => (
        <li key={k} className={`note note-${f.level}`}>
          <span className="tag">{FEEDBACK_LABEL[f.level]}</span>
          {f.message}
        </li>
      ))}
    </ul>
  );
}

export function MemberCards({ members, roles }: { members: ResolvedMember[]; roles: MemberRoles[] }) {
  return (
    <div className="cards">
      {members.map((m, i) => (
        <div key={i} className="card">
          <div className="card-head">
            <strong>{m.form.name}</strong>
            {m.mega && <span className="mega">MEGA</span>}
          </div>
          <div className="types">{m.form.types.map((t) => <TypeBadge key={t} type={t} />)}</div>
          <div className="muted">{m.member.item ?? '도구 없음'}{m.ability && ` · ${m.ability}`}</div>
          <div className="stats">
            H{m.stats.hp} A{m.stats.atk} B{m.stats.def} C{m.stats.spa} D{m.stats.spd} S{m.stats.spe}
          </div>
          <div className="roles">
            <span className="role role-style">{roles[i].attackStyle}</span>
            {roles[i].roles.map((r) => <span key={r} className="role">{r}</span>)}
          </div>
        </div>
      ))}
    </div>
  );
}

function multLabel(x: number): string {
  if (x === 0) return '0';
  if (x === 0.25) return '¼';
  if (x === 0.5) return '½';
  if (x === 1) return '';
  return `${x}`;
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
    <div className="table-wrap">
      <table className="grid">
        <thead>
          <tr>
            <th>공격 타입</th>
            {names.map((n) => <th key={n} className="name-col">{n}</th>)}
            <th>약점</th>
            <th>반감·무효</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const answers = r.resist + r.immune;
            const danger = r.weak >= 3 || (r.weak >= 2 && answers === 0);
            return (
              <tr key={r.type} className={danger ? 'row-danger' : ''}>
                <td><TypeBadge type={r.type} /></td>
                {r.multipliers.map((x, i) => <td key={i} className={`cell ${multClass(x)}`}>{multLabel(x)}</td>)}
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

export function CoverageTable({ rows }: { rows: CoverageRow[] }) {
  return (
    <div className="coverage">
      {rows.map((r) => (
        <div key={r.type} className={`cov ${r.best > 1 ? 'cov-good' : r.best === 1 ? 'cov-neutral' : 'cov-bad'}`}>
          <TypeBadge type={r.type} />
          <span className="cov-best">×{r.best}</span>
          <span className="cov-who">{r.hitters.join(', ') || '-'}</span>
        </div>
      ))}
    </div>
  );
}

export function SpeedList({ entries }: { entries: SpeedEntry[] }) {
  const max = Math.max(1, ...entries.map((e) => e.effective));
  return (
    <div className="speed">
      {entries.map((e) => (
        <div key={e.name} className="speed-row">
          <span className="speed-name">{e.name}</span>
          <div className="bar"><div style={{ width: `${(e.effective / max) * 100}%` }} /></div>
          <span className="num">{e.effective}{e.scarf && ` (스카프, 원래 ${e.speed})`}</span>
        </div>
      ))}
    </div>
  );
}

const VERDICT = { good: '유리', ok: '보통', bad: '불리' } as const;

export function ThreatTable({ rows }: { rows: ThreatMatchup[] }) {
  return (
    <div className="table-wrap">
      <table className="grid threats">
        <thead>
          <tr>
            <th>상대</th><th>타입</th><th>안전하게 받기</th><th>약점 찌르기</th><th>최속보다 빠름</th><th>판정</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.threat}>
              <td><strong>{t.threat}</strong></td>
              <td>{t.types.map((x) => <TypeBadge key={x} type={x} />)}</td>
              <td>{t.safeSwitchIns.join(', ') || '-'}</td>
              <td>{t.checks.join(', ') || '-'}</td>
              <td>{t.outspeeders.join(', ') || '-'}</td>
              <td><span className={`verdict v-${t.verdict}`}>{VERDICT[t.verdict]}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
