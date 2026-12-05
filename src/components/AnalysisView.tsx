import { useMemo, useState } from 'react';
import { analyzeTeam, type ThreatInfo } from '../lib/analysis';
import { validateTeam } from '../lib/regulation';
import { exportTeam, importTeam, type TeamMember } from '../lib/team';
import { MemberEditor } from './MemberEditor';
import { MemberDetail } from './MemberDetail';
import { SPECIES } from '../lib/dex';
import { SampleChips, SampleManager, type SampleProps } from './SampleManager';
import { cloneMember } from '../lib/samples';
import { CoverageGrid, DefenseTable, FeedbackList, IssueList, MatchupTable } from './Panels';
import { SpeedTiers } from './SpeedTiers';

interface Props extends SampleProps {
  team: (TeamMember | undefined)[];
  setTeam: (t: (TeamMember | undefined)[]) => void;
  threats: ThreatInfo[];
}

export function AnalysisView({ team, setTeam, threats, samples, onSave, onChange }: Props) {
  const putSample = (m: TeamMember) => {
    const i = team.findIndex((x) => !x);
    if (i < 0) return;
    setTeam(team.map((x, k) => (k === i ? cloneMember(m) : x)));
  };
  const [paste, setPaste] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [copied, setCopied] = useState('');
  const members = useMemo(() => team.filter((m): m is TeamMember => !!m), [team]);
  const issues = useMemo(() => validateTeam(members), [members]);
  const analysis = useMemo(() => analyzeTeam(members, threats), [members, threats]);

  const doImport = () => {
    const r = importTeam(paste);
    setWarnings(r.warnings);
    if (r.team.length) setTeam([...r.team.slice(0, 6), ...Array(Math.max(0, 6 - r.team.length)).fill(undefined)]);
  };
  const copy = async (lang: 'en' | 'ko') => {
    try {
      await navigator.clipboard.writeText(exportTeam(members, lang));
      setCopied(lang === 'en' ? 'Showdown 형식으로 복사했습니다.' : '한국어로 복사했습니다.');
    } catch {
      setPaste(exportTeam(members, lang));
      setCopied('복사가 막혀 있어 아래 칸에 넣었습니다.');
    }
  };

  return (
    <div className="view">
      <section>
        <div className="row-between">
          <h2>파티 편집</h2>
          <div className="buttons">
            <button onClick={() => copy('ko')} disabled={!members.length}>한국어로 복사</button>
            <button onClick={() => copy('en')} disabled={!members.length}>Showdown 형식 복사</button>
            <button onClick={() => setTeam(Array(6).fill(undefined))}>비우기</button>
          </div>
        </div>
        {copied && <p className="ok small">{copied}</p>}
        {samples.length > 0 && (
          <div className="presets">
            <SampleChips samples={samples} onPick={putSample} label={team.some((x) => !x) ? '빈 칸에 샘플 넣기' : '빈 칸이 없습니다'} />
          </div>
        )}
        <div className="editors">
          {team.map((m, i) => (
            <MemberEditor key={i} index={i} member={m} onSaveSample={onSave} onChange={(nm) => setTeam(team.map((x, k) => (k === i ? nm : x)))} />
          ))}
        </div>
        <SampleManager samples={samples} onSave={onSave} onChange={onChange} onUse={putSample} useLabel="빈 칸에 넣기" />
        <details className="import">
          <summary>팀 텍스트 붙여넣기 (Showdown 형식 · 한국어 이름도 가능)</summary>
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} spellCheck={false}
            placeholder={'한카리아스 @ 한카리아스나이트\n특성: 까칠한피부\nSP: 32 공격 / 32 스피드 / 2 HP\n명랑 성격\n- 지진\n- 역린'} />
          <button className="primary" onClick={doImport} disabled={!paste.trim()}>가져오기</button>
          {warnings.length > 0 && <ul className="notes">{warnings.map((w, i) => <li key={i} className="note note-warning">{w}</li>)}</ul>}
        </details>
      </section>

      {members.length > 0 && (
        <>
          <section>
            <h2>레귤레이션 검사</h2>
            <IssueList issues={issues} />
          </section>
          <section>
            <div className="row-between">
              <h2>피드백</h2>
              {analysis.matchups.length > 0 && <span className="score">환경 대응 점수 <strong>{analysis.metaScore}</strong></span>}
            </div>
            <FeedbackList feedback={analysis.feedback} />
          </section>
          <section>
            <h2>방어 상성</h2>
            <p className="muted small">받는 데미지 배율입니다. 빈칸은 등배이고, 메가스톤을 지닌 포켓몬은 메가 폼 기준입니다.</p>
            <DefenseTable rows={analysis.defensive} names={analysis.members.map((r) => r.form.ko)} />
          </section>
          <section>
            <h2>공격 범위</h2>
            <p className="muted small">타입별로 가장 잘 들어가는 배율과 효과가 굉장한 기술을 가진 포켓몬입니다.</p>
            <CoverageGrid rows={analysis.coverage} />
          </section>
          <section>
            <h2>포켓몬별 내구·결정력</h2>
            <p className="muted small">포켓몬마다 펼쳐서 보세요. 사용률 상위 3마리(같은 포켓몬 제외)와 주고받는 피해를 함께 보여 줍니다.</p>
            <div className="detail-list">
              {members.map((m, i) => (
                <div key={i} className="detail-item">
                  <strong>{SPECIES[m.speciesId]?.ko}</strong>
                  <MemberDetail member={m} threats={threats} />
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2>스피드 라인</h2>
            <SpeedTiers team={members} threats={threats} />
          </section>
          <section>
            <h2>사용률 상위권 매치업</h2>
            <p className="muted small">상대는 사용률 순위의 포켓몬을 표준 세트·최속으로 가정합니다.</p>
            <MatchupTable rows={analysis.matchups} />
          </section>
        </>
      )}
    </div>
  );
}
