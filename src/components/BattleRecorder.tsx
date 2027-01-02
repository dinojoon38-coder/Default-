import { useState } from 'react';
import { SPECIES } from '../lib/dex';
import { battleForm, type TeamMember } from '../lib/team';
import { learn, lessonText, matchupAdj, newRecord, parseFeedback, recordStats, speciesKey, tallyText, type BattleRecord, type Lesson, type Learned, type Outcome } from '../lib/battlelog';
import { recommendSelection, type Pick3 } from '../lib/selection';

const nameOf = (m: TeamMember) => (battleForm(m) ?? SPECIES[m.speciesId])?.ko ?? m.speciesId;
const koOf = (id: string) => SPECIES[id]?.ko ?? id;
const dateText = (t: number) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const lessonKey = (l: Lesson) => `${l.kind}|${l.me}|${l.kind === 'matchup' ? l.opp : ''}`;

interface Props {
  team: TeamMember[];
  opps: TeamMember[];
  top?: Pick3;
  records: BattleRecord[];
  onRecordsChange: (next: BattleRecord[]) => void;
  party?: { id: string; name: string };
  /** 저장 알림 (추천이 바뀌면 이 칸이 새로 그려져도 남도록 부모가 가짐) */
  notice?: { text: string; undo: () => void };
  onNotice: (n: { text: string; undo: () => void } | undefined) => void;
}

/** 게임 결과·피드백 입력 */
export function BattleRecorder({ team, opps, top, records, onRecordsChange, party, notice, onNotice }: Props) {
  const [picked, setPicked] = useState<number[]>(top?.members ?? []);
  const [lead, setLead] = useState<number | undefined>(top?.lead);
  const [oppPicked, setOppPicked] = useState<number[]>([]);
  const [oppLead, setOppLead] = useState<number | undefined>();
  const [result, setResult] = useState<Outcome | undefined>();
  const [feedback, setFeedback] = useState('');
  const [dropped, setDropped] = useState<string[]>([]);
  const [manual, setManual] = useState<Lesson[]>([]);
  const [mMe, setMMe] = useState(0);
  const [mOpp, setMOpp] = useState(0);

  const mineIds = team.map((m) => m.speciesId);
  const oppIds = opps.map((m) => m.speciesId);
  const parsed = parseFeedback(feedback, mineIds, oppIds);
  const lessons = [...manual, ...parsed.filter((l) => !manual.some((m) => lessonKey(m) === lessonKey(l)))].filter((l) => !dropped.includes(lessonKey(l)));

  const toggle = (list: number[], i: number, max: number) => (list.includes(i) ? list.filter((x) => x !== i) : list.length >= max ? list : [...list, i]);

  const save = () => {
    if (!result || picked.length === 0) return;
    const rec = newRecord({
      partyId: party?.id, partyName: party?.name,
      mine: mineIds, oppTeam: oppIds,
      picked: picked.map((i) => mineIds[i]),
      lead: lead !== undefined && picked.includes(lead) ? mineIds[lead] : undefined,
      oppPicked: oppPicked.map((j) => oppIds[j]),
      oppLead: oppLead !== undefined ? oppIds[oppLead] : undefined,
      result,
      recommended: top?.members.map((i) => mineIds[i]),
      feedback: feedback.trim() || undefined,
      lessons,
    });
    const next = [rec, ...records];
    // 이번 기록으로 같은 상대에게 추천이 어떻게 바뀌는지
    const before = top ? top.members.map((i) => nameOf(team[i])).join('·') : '';
    const after = recommendSelection(team, opps, {}, 1, learn(next)).picks[0];
    const afterText = after ? after.members.map((i) => nameOf(team[i])).join('·') : '';
    const prev = records;
    onRecordsChange(next);
    onNotice({
      text: `${result === 'win' ? '승리' : '패배'} 기록을 저장했어요${lessons.length ? ` (교훈 ${lessons.length}개)` : ''}. `
        + (after && before && afterText !== before ? `이 상대에게 1순위 추천이 ${before} → ${afterText}(으)로 바뀌었어요.` : '다음 추천부터 반영돼요.'),
      undo: () => { onRecordsChange(prev); onNotice(undefined); },
    });
    setFeedback(''); setResult(undefined); setManual([]); setDropped([]); setOppPicked([]); setOppLead(undefined);
  };

  return (
    <section className="recorder">
      <h2>게임 결과 기록</h2>
      <p className="muted small">
        판이 끝나면 낸 포켓몬·결과·느낀 점을 남겨 주세요. 적은 대면(「드래펄트가 보만다한테 밀렸다」)은 그 대면 점수를 직접 고치고,
        승패는 서로 낸 포켓몬끼리의 대면과 3마리 조합 점수에 조금씩 반영돼요. 상대가 낸 포켓몬을 남기면 상대가 자주 내는 포켓몬을 더 크게 봐요.
      </p>

      <h4>내가 낸 3마리 <span className="muted small">(누르면 바뀜 · ★ 선봉)</span></h4>
      <div className="presets">
        {team.map((m, i) => (
          <button key={i} className={`chip ${picked.includes(i) ? 'on' : ''}`} onClick={() => { const n = toggle(picked, i, 3); setPicked(n); if (lead !== undefined && !n.includes(lead)) setLead(n[0]); }}>
            {nameOf(m)}
          </button>
        ))}
      </div>
      {picked.length > 0 && (
        <div className="presets">
          <span className="muted small">선봉</span>
          {picked.map((i) => <button key={i} className={`chip ${lead === i ? 'on' : ''}`} onClick={() => setLead(i)}>★ {nameOf(team[i])}</button>)}
        </div>
      )}

      <h4>상대가 낸 포켓몬 <span className="muted small">(본 만큼 · 선택)</span></h4>
      <div className="presets">
        {opps.map((m, j) => (
          <button key={j} className={`chip ${oppPicked.includes(j) ? 'on' : ''}`} onClick={() => { const n = toggle(oppPicked, j, 3); setOppPicked(n); if (oppLead !== undefined && !n.includes(oppLead)) setOppLead(undefined); }}>
            {nameOf(m)}
          </button>
        ))}
      </div>
      {oppPicked.length > 0 && (
        <div className="presets">
          <span className="muted small">상대 선봉</span>
          {oppPicked.map((j) => <button key={j} className={`chip ${oppLead === j ? 'on' : ''}`} onClick={() => setOppLead(oppLead === j ? undefined : j)}>★ {nameOf(opps[j])}</button>)}
        </div>
      )}

      <h4>결과</h4>
      <div className="presets">
        <button className={`chip result-win ${result === 'win' ? 'on' : ''}`} onClick={() => setResult('win')}>승리</button>
        <button className={`chip result-loss ${result === 'loss' ? 'on' : ''}`} onClick={() => setResult('loss')}>패배</button>
      </div>

      <h4>피드백 <span className="muted small">(선택)</span></h4>
      <textarea className="feedback-box" value={feedback} onChange={(e) => setFeedback(e.target.value)}
        placeholder={'예) 드래펄트가 보만다한테 밀렸다. 히드런은 누리레느로 잡았음. 선봉 아머까오 좋았다'} />
      {lessons.length > 0 && (
        <div className="lessons">
          <span className="muted small">이렇게 기억할게요 (× 누르면 빼기)</span>
          {lessons.map((l) => (
            <span key={lessonKey(l)} className={`chip static lesson ${l.outcome}`} title={l.text}>
              {lessonText(l)}
              <button className="x" aria-label="빼기" onClick={() => { setDropped([...dropped, lessonKey(l)]); setManual(manual.filter((m) => lessonKey(m) !== lessonKey(l))); }}>×</button>
            </span>
          ))}
        </div>
      )}
      {feedback.trim() && parsed.length === 0 && (
        <p className="muted small">글에서 대면을 찾지 못했어요. 「내 포켓몬 + 상대 포켓몬 + 이겼다/밀렸다」처럼 적거나 아래에서 직접 추가해 주세요. 글은 기록에 그대로 남아요.</p>
      )}
      <div className="manual-lesson">
        <span className="muted small">대면 직접 추가</span>
        <select value={mMe} onChange={(e) => setMMe(Number(e.target.value))} aria-label="내 포켓몬">{team.map((m, i) => <option key={i} value={i}>{nameOf(m)}</option>)}</select>
        <span className="muted small">vs</span>
        <select value={mOpp} onChange={(e) => setMOpp(Number(e.target.value))} aria-label="상대 포켓몬">{opps.map((m, j) => <option key={j} value={j}>{nameOf(m)}</option>)}</select>
        {(['win', 'loss'] as const).map((o) => (
          <button key={o} className="chip" onClick={() => {
            const l: Lesson = { kind: 'matchup', me: mineIds[mMe], opp: oppIds[mOpp], outcome: o };
            setManual([...manual.filter((m) => lessonKey(m) !== lessonKey(l)), l]);
            setDropped(dropped.filter((k) => k !== lessonKey(l)));
          }}>{o === 'win' ? '유리했음' : '불리했음'}</button>
        ))}
      </div>

      <div className="buttons">
        <button className="primary" disabled={!result || picked.length === 0} onClick={save}>기록 저장</button>
        {!result && <span className="muted small">승리/패배를 골라 주세요.</span>}
      </div>
      {notice && <p className="ok small party-msg">{notice.text}<button className="chip" onClick={notice.undo}>되돌리기</button></p>}
    </section>
  );
}

/** 지난 기록과 배운 것 */
export function BattleHistory({ team, records, onRecordsChange, learned }: { team: TeamMember[]; records: BattleRecord[]; onRecordsChange: (n: BattleRecord[]) => void; learned: Learned }) {
  const stats = recordStats(records);
  const mineKeys = new Set(team.map((m) => speciesKey(m.speciesId)));
  // 지금 파티와 관련된 배운 대면 (보정이 큰 순)
  const lessons = Object.entries(learned.matchups)
    .map(([k, t]) => { const [me, opp] = k.split('|'); return { me, opp, t, adj: matchupAdj(learned, me, opp).adj }; })
    .filter((x) => mineKeys.has(x.me) && Math.abs(x.adj) >= 0.1)
    .sort((a, b) => Math.abs(b.adj) - Math.abs(a.adj))
    .slice(0, 12);
  const oppSeen = Object.entries(learned.opp).filter(([, x]) => x.seen >= 2).sort((a, b) => b[1].seen - a[1].seen).slice(0, 10);
  if (!records.length) return null;
  return (
    <section className="history">
      <h2>내 기록 <span className="muted small">{stats.total}판 {stats.wins}승 {stats.losses}패 (승률 {Math.round((stats.wins / stats.total) * 100)}%)</span></h2>
      {stats.followed > 0 && <p className="small">1순위 추천대로 낸 판: {stats.followed}판 {stats.followedWins}승 · 다르게 낸 판: {stats.total - stats.followed}판 {stats.wins - stats.followedWins}승</p>}
      {lessons.length > 0 && (
        <>
          <h4>배운 대면 (지금 파티)</h4>
          <ul className="reasons">
            {lessons.map((x) => (
              <li key={x.me + x.opp} className={x.adj < 0 ? 'bad' : ''}>
                <strong>{koOf(x.me)}</strong> vs {koOf(x.opp)}: {tallyText(x.t)}{x.t.explicit ? ` · 피드백 ${x.t.explicit}번` : ''} → 대면 점수 {x.adj > 0 ? '+' : ''}{x.adj.toFixed(2)} ({x.adj > 0 ? '유리' : '불리'} 쪽으로)
              </li>
            ))}
          </ul>
        </>
      )}
      {oppSeen.length > 0 && (
        <>
          <h4>상대가 실제로 내는 비율</h4>
          <p className="small">{oppSeen.map(([k, x]) => `${koOf(k)} ${x.brought}/${x.seen}${x.led ? ` (선봉 ${x.led})` : ''}`).join(' · ')}</p>
        </>
      )}
      <details>
        <summary>지난 판 {records.length}개</summary>
        <ul className="record-list">
          {records.map((r) => (
            <li key={r.id} className={r.result}>
              <div className="ans-head">
                <span><strong className={`verdict ${r.result === 'win' ? 's-good' : 's-bad'}`}>{r.result === 'win' ? '승' : '패'}</strong> {dateText(r.at)}{r.partyName ? ` · ${r.partyName}` : ''}</span>
                <button className="chip" onClick={() => onRecordsChange(records.filter((x) => x.id !== r.id))}>삭제</button>
              </div>
              <p className="small">낸 포켓몬: {r.picked.map((id) => (id === r.lead ? `★${koOf(id)}` : koOf(id))).join(' · ')}{r.oppPicked.length ? ` / 상대: ${r.oppPicked.map((id) => (id === r.oppLead ? `★${koOf(id)}` : koOf(id))).join(' · ')}` : ''}</p>
              <p className="muted small">상대 파티: {r.oppTeam.map(koOf).join(' · ')}</p>
              {r.feedback && <p className="small">“{r.feedback}”</p>}
              {r.lessons.length > 0 && <p className="muted small">교훈: {r.lessons.map(lessonText).join(' / ')}</p>}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
