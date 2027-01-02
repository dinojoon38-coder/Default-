import { useMemo, useState } from 'react';
import { analyzeTeam, type ThreatInfo } from '../lib/analysis';
import { validateTeam } from '../lib/regulation';
import { battleForm, exportTeam, importTeam, type TeamMember } from '../lib/team';
import { MemberEditor } from './MemberEditor';
import { MemberDetail } from './MemberDetail';
import { SPECIES } from '../lib/dex';
import { SampleChips, SampleManager, type SampleProps } from './SampleManager';
import { PartyShelf, type PartyProps } from './PartyShelf';
import { PhotoImport } from './PhotoImport';
import { cloneMember } from '../lib/samples';
import { CoverageGrid, DefenseTable, FeedbackList, IssueList, MatchupTable } from './Panels';
import { SpeedTiers } from './SpeedTiers';
import { buildTeam, reviewTeam, reviseTeam, type BuildResult } from '../lib/builder';
import { RevisePanel } from './RevisePanel';
import { STYLE_KO } from '../lib/intent';
import { generateSet } from '../lib/sets';

interface Props extends SampleProps, PartyProps {
  team: (TeamMember | undefined)[];
  setTeam: (t: (TeamMember | undefined)[]) => void;
  threats: ThreatInfo[];
  usageRanking: string[];
}

export function AnalysisView({ team, setTeam, threats, usageRanking, samples, onSave, onChange, ...partyProps }: Props) {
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
  const review = useMemo(() => reviewTeam(members, threats, usageRanking), [members, threats, usageRanking]);

  // 교체 후보로 바꾸기: 자동 세트, 도구는 나머지와 겹치지 않게
  const replaceWith = (slot: number, speciesId: string, megaStoneId?: string) => {
    const g = generateSet(speciesId, { megaStoneId });
    if (!g) return;
    const used = new Set(team.filter((x, k) => x && k !== slot).map((x) => x!.itemId).filter(Boolean));
    const m = cloneMember(g.member);
    if (!megaStoneId) m.itemId = g.itemPrefs.find((id) => !used.has(id));
    setTeam(team.map((x, k) => (k === slot ? m : x)));
  };
  const slotOf = (i: number) => team.indexOf(members[i]);

  // 피드백을 보고 수정 요청
  const [request, setRequest] = useState('');
  const [keep, setKeep] = useState<boolean[]>([]);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<(TeamMember | undefined)[][]>([]);
  const [reviseMsg, setReviseMsg] = useState('');
  const [fresh, setFresh] = useState<string[]>([]);
  const addFix = (fix: string) => setRequest((r) => (r.trim() ? `${r.trim().replace(/[.,]$/, '')}, ${fix}` : fix));
  const toggleKeep = (i: number) => { const next = members.map((_, k) => keep[k] !== false); next[i] = !next[i]; setKeep(next); };
  const baseOf = (m: TeamMember) => SPECIES[m.speciesId]?.baseSpecies ?? m.speciesId;
  const nameOf = (m: TeamMember) => (battleForm(m) ?? SPECIES[m.speciesId])?.ko ?? m.speciesId;
  const runRevise = () => {
    setBusy(true);
    setTimeout(() => {
      const prev: BuildResult = {
        picks: members.map((m) => ({ set: { member: m, role: '', itemPrefs: [] }, isCore: false, reasons: [], alternatives: [] })),
        score: 0, intents: [], styles: [], targets: [],
      };
      const out = reviseTeam(prev, keep, request, threats, usageRanking);
      setBusy(false);
      if (!out.result) { setReviseMsg(out.message ?? ''); return; }
      const picks = out.result.picks.map((p) => p.set.member);
      // 남긴 포켓몬은 원래 칸에, 새 포켓몬은 비운 칸부터
      const used = new Set<number>();
      const slots = team.map((x) => {
        if (!x) return undefined;
        const k = picks.findIndex((p, j) => !used.has(j) && baseOf(p) === baseOf(x));
        if (k < 0) return undefined;
        used.add(k);
        return picks[k] === x ? x : cloneMember(picks[k]);
      });
      const added = picks.filter((_, j) => !used.has(j)).map(cloneMember);
      const next = slots.map((x) => x ?? added.shift());
      setHistory([...history, team]);
      setTeam(next);
      setKeep([]);
      setFresh(picks.filter((_, j) => !used.has(j)).map((m) => m.speciesId));
      const parts: string[] = [];
      const gone = out.replaced.map((i) => nameOf(members[i]));
      const newNames = picks.filter((_, j) => !used.has(j)).map(nameOf);
      newNames.forEach((n, k) => parts.push(`${gone[k] ?? '빈 칸'} → ${n}`));
      if (out.demega?.length) parts.push(`${out.demega.map((i) => SPECIES[members[i].speciesId]?.ko).join(', ')}: 메가진화 없는 세트로 변경`);
      setReviseMsg(parts.length ? `수정했습니다: ${parts.join(' · ')}. 새로 들어온 포켓몬은 자동 세트이니 편집 칸에서 다듬어 주세요.` : '바뀐 포켓몬이 없습니다.');
    }, 10);
  };
  const undoRevise = () => {
    if (!history.length) return;
    setTeam(history[history.length - 1]);
    setHistory(history.slice(0, -1));
    setKeep([]); setFresh([]); setReviseMsg('수정 전으로 되돌렸습니다.');
  };
  // 빈 칸 채우기: 지금 파티를 그대로 핵심으로 두고 「파티 짜기」와 같은 방식으로 나머지를 고름
  const [filling, setFilling] = useState(false);
  const fillEmpty = () => {
    setFilling(true);
    setTimeout(() => {
      const r = buildTeam({ cores: members.map((m) => ({ speciesId: m.speciesId, member: m, sampleName: '내 파티' })), threats, usageRanking });
      const added = r.picks.slice(members.length).map((pk) => cloneMember(pk.set.member));
      setTeam([...members, ...added, ...Array(6).fill(undefined)].slice(0, 6));
      setFilling(false);
    }, 10);
  };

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
        <PartyShelf {...partyProps} team={team} setTeam={setTeam} />
        <PhotoImport {...partyProps} team={team} setTeam={setTeam} />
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
            <FeedbackList feedback={analysis.feedback} onFix={addFix} added={request} />
            <RevisePanel
              title="피드백 보고 수정 요청하기"
              intro={<>피드백의 「고쳐 줘」를 누르면 요청이 이 칸에 들어갑니다. 직접 적어도 되고, 아래 「포켓몬별 역할」 카드의 「바꾸기」로 바꿀 포켓몬을 고를 수도 있습니다. 바꾸지 않은 포켓몬은 세트까지 그대로 두고, 고른 자리(없으면 파티에 덜 보탬이 되는 자리)만 다시 고릅니다.{members.length < 6 && ' 빈 칸도 함께 채웁니다.'}</>}
              placeholder="예: 땅 공격 받아 줄 포켓몬이랑 선공기 있었으면. 한카리아스는 유지, 아머까오는 빼줘."
              members={members}
              request={request}
              setRequest={setRequest}
              marked={keep.filter((k) => k === false).length}
              busy={busy}
              onRun={runRevise}
              canUndo={history.length > 0}
              onUndo={undoRevise}
              message={reviseMsg}
            />
          </section>
          {review && (
            <section>
              <h2>포켓몬별 역할 · 교체 후보</h2>
              <p className="muted small">
                「파티 짜기」와 같은 기준(상성 보완 · 공격 범위 · 사용률 상위권 대응 · 역할 분담)으로 한 마리씩 빼 보고 그 포켓몬이 맡는 역할을 찾았습니다.
                교체 후보는 그 자리를 바꾸면 파티 점수가 오르는 포켓몬(자동 세트)이고, 누르면 바로 바뀝니다.
                {review.styles.length > 0 && <> 읽힌 구성: {review.styles.map((st) => STYLE_KO[st]).join(' · ')}.</>}
              </p>
              {members.length < 6 && (
                <p>
                  <button className="primary" disabled={filling} onClick={fillEmpty}>{filling ? '고르는 중…' : `빈 칸 ${6 - members.length}자리 자동으로 채우기`}</button>
                  <span className="muted small"> 지금 넣은 포켓몬은 그대로 두고 「파티 짜기」와 같은 방식으로 나머지를 고릅니다.</span>
                </p>
              )}
              <div className="cards">
                {members.map((m, i) => {
                  const r = review.members[i];
                  if (!r) return null;
                  return (
                    <div key={i} className={`card review ${r.weakest ? 'weak' : ''} ${keep[i] === false ? 'to-change' : ''} ${fresh.includes(m.speciesId) ? 'fresh' : ''}`}>
                      <div className="card-head">
                        <strong>{(battleForm(m) ?? SPECIES[m.speciesId])?.ko}</strong>
                        {r.weakest && <span className="badge">기여도 가장 낮음</span>}
                        {fresh.includes(m.speciesId) && <span className="badge new">새로 들어옴</span>}
                        <button className={`chip keep-toggle ${keep[i] === false ? 'on' : ''}`} aria-pressed={keep[i] === false} onClick={() => toggleKeep(i)}>
                          {keep[i] === false ? '바꾸기 ✓' : '바꾸기'}
                        </button>
                      </div>
                      <ul className="reasons">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                      {r.alternatives.length > 0 ? (
                        <div className="alts">
                          <span className="muted small">바꾸면 좋아지는 후보</span>
                          {r.alternatives.map((a) => (
                            <button key={a.speciesId + (a.megaStoneId ?? '')} className="chip" title={`파티 점수 +${a.gain}`} onClick={() => replaceWith(slotOf(i), a.speciesId, a.megaStoneId)}>
                              {a.ko} <span className="muted small">+{a.gain}</span>
                            </button>
                          ))}
                        </div>
                      ) : <p className="muted small">이 자리를 바꿔서 더 좋아지는 후보가 없습니다.</p>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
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
