import { useMemo, useState } from 'react';
import { MOVES, SPECIES, TYPES, TYPE_KO, findSpecies, typeEffectiveness, type TypeName } from '../lib/dex';
import { analyzeTeam, answersFor, type ThreatInfo } from '../lib/analysis';
import { ROLE_KO } from '../lib/sets';
import type { TeamMember } from '../lib/team';
import type { UsageSnapshot } from '../data/usage';
import { TypeBadge } from './Panels';

interface Props {
  threats: ThreatInfo[];
  usage: UsageSnapshot;
  custom: boolean;
  onSaveRanking: (ids: string[] | null) => void;
  team: TeamMember[];
}

const VERDICT = { good: '유리', ok: '보통', bad: '불리' } as const;

export function MetaView({ threats, usage, custom, onSaveRanking, team }: Props) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [unknown, setUnknown] = useState<string[]>([]);
  const analysis = useMemo(() => analyzeTeam(team, threats), [team, threats]);
  const byId = new Map(analysis.matchups.map((m) => [m.threat.id, m]));
  const teamBases = new Set(team.map((m) => SPECIES[m.speciesId]?.baseSpecies).filter(Boolean) as string[]);

  // 환경 전체에서 많이 쓰이는 공격 타입
  const typeCount = new Map<TypeName, number>();
  threats.forEach((t) => t.attackTypes.forEach((ty) => typeCount.set(ty, (typeCount.get(ty) ?? 0) + 1 / Math.sqrt(t.rank))));
  const topTypes = [...typeCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxType = topTypes[0]?.[1] ?? 1;

  const startEdit = () => {
    setText(threats.map((t) => SPECIES[t.id]?.ko ?? t.id).join('\n'));
    setUnknown([]);
    setEditing(true);
  };
  const save = () => {
    const names = text.split('\n').map((s) => s.trim()).filter(Boolean);
    const ids: string[] = [];
    const bad: string[] = [];
    for (const n of names) {
      const s = findSpecies(n);
      if (s && !s.mega) ids.push(s.id); else bad.push(n);
    }
    setUnknown(bad);
    if (ids.length) { onSaveRanking(ids); setEditing(false); }
  };

  return (
    <div className="view">
      <section>
        <div className="row-between">
          <div>
            <h2>{usage.label}</h2>
            <p className="muted small">
              {custom ? '직접 편집한 목록입니다.' : `${usage.snapshot} 기준 · 출처 `}
              {!custom && usage.sources.map((s, i) => (
                <span key={s.url}>{i > 0 && ', '}<a href={s.url} target="_blank" rel="noreferrer">{s.name}</a> ({s.note})</span>
              ))}
            </p>
          </div>
          <div className="buttons">
            <button onClick={startEdit}>순위 편집</button>
            {custom && <button onClick={() => onSaveRanking(null)}>기본값으로</button>}
          </div>
        </div>
        {editing && (
          <div className="edit-box">
            <p className="muted small">한 줄에 한 마리씩, 순위 순서대로 적어 주세요. 한국어·영어 이름 모두 됩니다. 이 브라우저에 저장됩니다.</p>
            <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
            {unknown.length > 0 && <p className="warn small">알 수 없는 이름: {unknown.join(', ')}</p>}
            <div className="buttons">
              <button className="primary" onClick={save}>저장</button>
              <button onClick={() => setEditing(false)}>취소</button>
            </div>
          </div>
        )}

        <h3>환경에서 자주 보이는 공격 타입</h3>
        <div className="type-bars">
          {topTypes.map(([t, v]) => (
            <div key={t} className="type-bar">
              <TypeBadge type={t} />
              <div className="bar"><div className={`type-${t.toLowerCase()}`} style={{ width: `${(v / maxType) * 100}%` }} /></div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2>상위권 포켓몬 {team.length > 0 && '· 내 파티와의 상성'}</h2>
        {team.length === 0 && <p className="muted small">분석 탭에 파티를 넣으면 순위별 유불리와 대응 후보가 함께 나옵니다.</p>}
        <div className="meta-list">
          {threats.map((t) => {
            const m = byId.get(t.id);
            const answers = m && m.verdict !== 'good' ? answersFor(t, usage.ranking, teamBases, 4) : [];
            return (
              <div key={t.id} className={`meta-row ${m ? `mv-${m.verdict}` : ''}`}>
                <div className="meta-rank">{t.rank}</div>
                <div className="meta-main">
                  <div className="meta-title">
                    <strong>{t.species.ko}</strong>
                    {t.species.types.map((ty) => <TypeBadge key={ty} type={ty} />)}
                    <span className="role-chip">{ROLE_KO[t.role] ?? t.role}</span>
                    <span className="muted small">{t.sample ? `스피드 ${t.speed}` : `최속 ${t.speed}`}</span>
                  </div>
                  <div className="muted small">{t.sample ? '내 샘플 기술' : '예상 기술'}: {t.setMoves.map((id) => MOVES[id]?.ko).join(', ')}</div>
                  {m && (
                    <div className="small">
                      <span className={`verdict v-${m.verdict}`}>{VERDICT[m.verdict]}</span>{' '}
                      받기 {m.walls.join(', ') || '없음'} · 약점 찌르기 {m.checks.join(', ') || '없음'}
                    </div>
                  )}
                  {answers.length > 0 && (
                    <div className="small">대응 후보: {answers.map((a) => a.ko).join(', ')}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <h2>타입 상성표</h2>
        <p className="muted small">가로가 공격 타입, 세로가 방어 타입입니다.</p>
        <TypeChart />
      </section>
    </div>
  );
}

function TypeChart() {
  return (
    <div className="scroll">
      <table className="grid chart">
        <thead>
          <tr><th />{TYPES.map((a) => <th key={a} className="vert">{TYPE_KO[a]}</th>)}</tr>
        </thead>
        <tbody>
          {TYPES.map((d) => (
            <tr key={d}>
              <th><TypeBadge type={d} /></th>
              {TYPES.map((a) => {
                const x = typeEff(a, d);
                return <td key={a} className={`cell ${x > 1 ? 'm-weak' : x === 0 ? 'm-immune' : x < 1 ? 'm-resist' : ''}`}>{x === 1 ? '' : x === 0.5 ? '½' : x}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const typeEff = (a: TypeName, d: TypeName) => typeEffectiveness(a, [d]);
