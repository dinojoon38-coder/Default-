import { useMemo, useState } from 'react';
import { parseTeam } from './lib/parser';
import { analyzeTeam, threatMatchup, type ThreatMatchup } from './lib/analysis';
import { REGULATION_MD, validateTeam } from './lib/regulation';
import { getSpecies } from './lib/data';
import { DEFAULT_THREATS, SAMPLE_TEAM } from './data/sampleTeam';
import {
  CoverageTable, DefenseTable, FeedbackList, IssueList, MemberCards, SpeedList, ThreatTable,
} from './components/Panels';

export default function App() {
  const [paste, setPaste] = useState(SAMPLE_TEAM);
  const [threatText, setThreatText] = useState(DEFAULT_THREATS.join('\n'));
  const reg = REGULATION_MD;

  const team = useMemo(() => parseTeam(paste), [paste]);
  const issues = useMemo(() => validateTeam(team, reg), [team, reg]);
  const analysis = useMemo(() => analyzeTeam(team), [team]);

  const threatNames = threatText.split('\n').map((s) => s.trim()).filter(Boolean);
  const unknownThreats = threatNames.filter((n) => !getSpecies(n));
  const threats = threatNames
    .map((n) => threatMatchup(analysis.members, n))
    .filter((x): x is ThreatMatchup => !!x);

  const names = analysis.members.map((m) => m.form.name);

  return (
    <div className="app">
      <header>
        <h1>포켓몬 챔피언스 파티 빌더</h1>
        <p className="muted">
          {reg.name} · 싱글배틀 · 레벨 {reg.level} · {reg.period.start} ~ {reg.period.end}
        </p>
      </header>

      {!reg.verified && (
        <div className="banner">
          레귤레이션 데이터가 아직 공식 공지로 확인되지 않았습니다.
          {reg.allowedSpecies === null && ' 참가 가능 포켓몬 목록이 비어 있어 목록 검사는 건너뜁니다.'}
        </div>
      )}

      <div className="layout">
        <aside className="input">
          <h2>파티 입력</h2>
          <p className="muted small">Pokémon Showdown 형식으로 붙여넣으세요. 포켓몬·기술 이름은 영어로 입력합니다.</p>
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} spellCheck={false} />
          <div className="buttons">
            <button onClick={() => setPaste(SAMPLE_TEAM)}>예시 팀</button>
            <button onClick={() => setPaste('')}>비우기</button>
          </div>
        </aside>

        <main>
          <section>
            <h2>레귤레이션 검사</h2>
            <IssueList issues={issues} />
          </section>

          {analysis.members.length > 0 && (
            <>
              <section>
                <h2>파티 구성</h2>
                <MemberCards members={analysis.members} roles={analysis.roles} />
              </section>

              <section>
                <h2>피드백</h2>
                <FeedbackList feedback={analysis.feedback} />
              </section>

              <section>
                <h2>방어 상성</h2>
                <p className="muted small">숫자는 받는 데미지 배율입니다. 빈칸은 등배입니다. 메가스톤을 지닌 포켓몬은 메가 폼 기준으로 계산합니다.</p>
                <DefenseTable rows={analysis.defensive} names={names} />
              </section>

              <section>
                <h2>공격 범위</h2>
                <p className="muted small">각 타입(단일 타입 기준)에게 가장 잘 들어가는 공격 배율과, 효과가 굉장한 기술을 가진 포켓몬입니다.</p>
                <CoverageTable rows={analysis.coverage} />
              </section>

              <section>
                <h2>스피드</h2>
                <SpeedList entries={analysis.speed} />
              </section>

              <section>
                <h2>환경 분석</h2>
                <p className="muted small">
                  상대할 포켓몬을 한 줄에 하나씩 입력하세요. 기본값은 M-D에 새로 추가된 포켓몬이며, 사용률 순위는 아닙니다.
                </p>
                <textarea className="threat-input" value={threatText} onChange={(e) => setThreatText(e.target.value)} spellCheck={false} />
                {unknownThreats.length > 0 && <p className="warn small">알 수 없는 이름: {unknownThreats.join(', ')}</p>}
                <ThreatTable rows={threats} />
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
