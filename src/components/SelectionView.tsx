import { useEffect, useMemo, useState } from 'react';
import { ITEMS, SPECIES } from '../lib/dex';
import type { ThreatInfo } from '../lib/analysis';
import { generateSet } from '../lib/sets';
import { sampleFor, type Sample } from '../lib/samples';
import { duelSentence, explainPick, recommendSelection, verdictOf, type Duel, type Pick3, type SelectionResult } from '../lib/selection';
import { load, save } from '../lib/storage';
import { battleForm, type TeamMember } from '../lib/team';
import { pctRange } from '../lib/format';
import { SpeciesPicker } from './SpeciesPicker';
import { PartyShelf, type PartyProps } from './PartyShelf';
import { PhotoImport } from './PhotoImport';
import { matchingParty, type Slots } from '../lib/parties';
import { learn, type BattleRecord } from '../lib/battlelog';
import { BattleHistory, BattleRecorder } from './BattleRecorder';

interface Props extends PartyProps {
  team: TeamMember[];
  /** 편집 칸 6자리 (저장 파티 불러오기용) */
  slots: Slots;
  setTeam: (t: Slots) => void;
  threats: ThreatInfo[];
  samples: Sample[];
  onEditTeam: () => void;
  records: BattleRecord[];
  onRecordsChange: (next: BattleRecord[]) => void;
}

const nameOf = (m: TeamMember) => (battleForm(m) ?? SPECIES[m.speciesId])?.ko ?? m.speciesId;

function cellClass(d: Duel) {
  if (d.score >= 1) return 's-good';
  if (d.score > 0) return 's-ok';
  if (d.score > -1) return 's-meh';
  return 's-bad';
}

function duelTitle(d: Duel) {
  const a = d.myHit ? `내 ${d.myHit.move.ko}: ${pctRange(d.myHit)} ${d.myHit.ko}` : '내 공격: 없음';
  const b = d.oppHit ? `상대 ${d.oppHit.move.ko}: ${pctRange(d.oppHit)} ${d.oppHit.ko}` : '상대 공격: 없음';
  return `${a}\n${b}\n${d.first === 'me' ? '내가 먼저 움직임' : d.first === 'opp' ? '상대가 먼저 움직임' : '동속'}`;
}

export function SelectionView({ team, slots, setTeam, threats, samples, onEditTeam, records, onRecordsChange, ...partyProps }: Props) {
  const learned = useMemo(() => learn(records), [records]);
  const [useLearned, setUseLearned] = useState(true);
  const [notice, setNotice] = useState<{ text: string; undo: () => void } | undefined>();
  const [oppIds, setOppIds] = useState<(string | undefined)[]>(() => {
    const saved = load<(string | null)[]>('md-opp', []).map((x) => (x && SPECIES[x] ? x : undefined));
    return [...saved, ...Array(6).fill(undefined)].slice(0, 6);
  });
  useEffect(() => { save('md-opp', oppIds.map((x) => x ?? null)); }, [oppIds]);

  // 상대 세트: 내 샘플 > 사용률 예상 세트 > 자동 세트
  const opps = useMemo(() => oppIds.map((id) => {
    if (!id) return undefined;
    const fromSample = sampleFor(samples, id)?.member;
    if (fromSample) return { member: fromSample, source: '내 샘플' };
    const t = threats.find((x) => x.id === id || SPECIES[x.id]?.baseSpecies === SPECIES[id]?.baseSpecies);
    if (t?.member && t.member.speciesId === id) return { member: t.member, source: '예상 세트' };
    const g = generateSet(id, { mega: true })?.member;
    return g ? { member: g, source: '예상 세트' } : undefined;
  }), [oppIds, samples, threats]);

  const oppList = opps.filter((x): x is { member: TeamMember; source: string } => !!x);
  const result = useMemo(
    () => (team.length >= 3 && oppList.length ? recommendSelection(team, oppList.map((x) => x.member), {}, 3, useLearned ? learned : undefined) : undefined),
    [team, oppList, learned, useLearned],
  );

  const [cell, setCell] = useState<[number, number] | undefined>();

  const addOpp = (id: string) => {
    if (oppIds.includes(id)) return;
    const i = oppIds.findIndex((x) => !x);
    if (i >= 0) setOppIds(oppIds.map((x, k) => (k === i ? id : x)));
  };

  return (
    <div className="view">
      <section>
        <h2>선출 추천</h2>
        <p className="muted">
          상대 6마리를 넣으면 「분석·피드백」 탭의 내 파티 중 어떤 3마리를 낼지와 선봉을 추천합니다.
          1:1 대면마다 게임과 같은 데미지 계산으로 서로 몇 번 때려야 쓰러지는지와 누가 먼저 움직이는지(선공기 포함)를 따집니다.
          상대 세트는 「내 샘플」에 저장한 세트가 있으면 그것을, 없으면 예상 세트를 씁니다.
        </p>
        <h3>내 파티</h3>
        <PartyShelf {...partyProps} team={slots} setTeam={setTeam} compact />
        <PhotoImport {...partyProps} team={slots} setTeam={setTeam} collapsed />
        <div className="my-party">
          {team.map((m, i) => <span key={i} className="chip static">{nameOf(m)}{m.itemId ? <span className="muted small"> · {ITEMS[m.itemId]?.ko ?? m.itemId}</span> : null}</span>)}
          {team.length === 0 && <span className="muted small">비어 있어요.</span>}
          <button className="chip" onClick={onEditTeam}>편집하러 가기 →</button>
        </div>
        {team.length < 3 && <p className="warn">저장한 파티를 불러오거나 「분석·피드백」 탭에서 내 파티를 3마리 이상 넣어 주세요.</p>}
        <h3>상대 파티</h3>
        <div className="presets">
          <span className="muted small">사용률 상위</span>
          {threats.slice(0, 18).map((t) => (
            <button key={t.id} className={`chip ${oppIds.includes(t.id) ? 'on' : ''}`} onClick={() => addOpp(t.id)}>{t.species.ko}</button>
          ))}
          <button className="chip" onClick={() => setOppIds(threats.slice(0, 6).map((x) => x.id))}>상위 6마리로 채우기</button>
          <button className="chip" onClick={() => setOppIds(Array(6).fill(undefined))}>비우기</button>
        </div>
        <div className="opp-grid">
          {oppIds.map((id, i) => (
            <div key={i} className="opp-slot">
              <span className="slot">{i + 1}</span>
              <SpeciesPicker value={id} placeholder="상대 포켓몬" onChange={(nid) => setOppIds(oppIds.map((x, k) => (k === i ? nid : x)))} />
              {opps[i] && <span className="muted small">{nameOf(opps[i]!.member)} · {opps[i]!.source}</span>}
            </div>
          ))}
        </div>
      </section>

      {result && (
        <>
          <section>
            <h2>추천 선출</h2>
            <p className="muted small">
              내 6마리 중 3마리 조합을 모두 따져, 상대 6마리 각각에 가장 잘 맞서는 내 포켓몬의 대면 점수(압승 +2 ~ 매우 불리 -2)가 높고,
              가장 나쁜 대면도 덜 나쁘고, 셋이 상대를 고르게 나눠 맡는 조합을 골랐습니다.
            </p>
            {learned.games > 0 && (
              <label className="check small">
                <input type="checkbox" checked={useLearned} onChange={(e) => setUseLearned(e.target.checked)} /> 내 기록 {learned.games}판 반영
              </label>
            )}
            <div className="pick-list">
              {result.picks.map((p, k) => (
                <PickCard key={p.members.join()} rank={k} pick={p} result={result} team={team} opps={oppList.map((x) => x.member)} />
              ))}
            </div>
          </section>

          <section>
            <h2>대면표</h2>
            <p className="muted small">
              칸의 글자는 「내가 쓰러뜨리는 타수 / 상대가 나를 쓰러뜨리는 타수 · 행동 순서」입니다. 확1 = 확정 1타, 난2 = 난수 2타.
              칸을 누르면 표 아래에 기술·피해 %·스피드 비교가 나옵니다.
            </p>
            <div className="scroll">
              <table className="grid duel">
                <thead>
                  <tr>
                    <th>내 포켓몬 \ 상대</th>
                    {oppList.map((o, j) => <th key={j}>{nameOf(o.member)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {team.map((m, i) => (
                    <tr key={i}>
                      <th>{nameOf(m)}</th>
                      {result.matrix[i].map((d, j) => (
                        <td
                          key={j}
                          className={`${cellClass(d)} ${cell && cell[0] === i && cell[1] === j ? 'picked' : ''} ${d.learned ? 'learned' : ''}`}
                          title={duelTitle(d) + (d.learned ? `\n내 기록 ${d.learned.tally.wins}승 ${d.learned.tally.losses}패 → ${d.learned.adj > 0 ? '+' : ''}${d.learned.adj.toFixed(2)}` : '')}
                          onClick={() => setCell([i, j])}
                        >{d.text}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {cell && result.matrix[cell[0]]?.[cell[1]] && oppList[cell[1]] && (
              <div className="duel-detail">
                <strong>{nameOf(team[cell[0]])} vs {nameOf(oppList[cell[1]].member)}</strong>
                <span className={`verdict ${cellClass(result.matrix[cell[0]][cell[1]])}`}>{verdictOf(result.matrix[cell[0]][cell[1]].score)}</span>
                <p className="small">{duelSentence(result.matrix[cell[0]][cell[1]], nameOf(team[cell[0]]), nameOf(oppList[cell[1]].member))}</p>
                {(result.matrix[cell[0]][cell[1]].notes ?? []).length > 0 && <p className="muted small">자동 반영: {result.matrix[cell[0]][cell[1]].notes!.join(' · ')}</p>}
                {result.matrix[cell[0]][cell[1]].learned && (() => { const l = result.matrix[cell[0]][cell[1]].learned!; return <p className="small learned-note">내 기록 {l.tally.wins}승 {l.tally.losses}패{l.tally.explicit ? ` (피드백 ${l.tally.explicit}번)` : ''} 반영: 계산상 {verdictOf(l.base)} → {verdictOf(result.matrix[cell[0]][cell[1]].score)}</p>; })()}
              </div>
            )}
            <p className="muted small">반영하지 않는 것: 교체, 랭크업·상태 이상 기술, 스텔스록 같은 설치 데미지, 회복. 실제 선출은 상대의 선출 경향과 함께 판단하세요.</p>
          </section>
          <BattleRecorder
            key={`${team.map((m) => m.speciesId).join()}|${oppList.map((x) => x.member.speciesId).join()}|${result.picks[0]?.members.join()}`}
            team={team} opps={oppList.map((x) => x.member)} top={result.picks[0]}
            records={records} onRecordsChange={onRecordsChange} notice={notice} onNotice={setNotice}
            party={(() => { const p = matchingParty(partyProps.parties, slots); return p && { id: p.id, name: p.name }; })()}
          />
        </>
      )}
      <BattleHistory team={team} records={records} onRecordsChange={onRecordsChange} learned={learned} />
    </div>
  );
}

function PickCard({ rank, pick, result, team, opps }: { rank: number; pick: Pick3; result: SelectionResult; team: TeamMember[]; opps: TeamMember[] }) {
  const mine = team.map(nameOf);
  const oppNames = opps.map(nameOf);
  const ex = explainPick(pick, result.matrix, mine, oppNames);
  return (
    <div className={`card pick ${rank === 0 ? 'best' : ''}`}>
      <div className="card-head">
        <strong>추천 {rank + 1}</strong>
        <span className="muted small">점수 {pick.score.toFixed(2)}</span>
      </div>
      <p className="pick-names">
        {pick.members.map((i) => (
          <span key={i} className={i === pick.lead ? 'lead' : ''}>{mine[i]}{i === pick.lead && ' (선봉)'}</span>
        ))}
      </p>
      <p className="muted small">{ex.summary}</p>
      {pick.history.length > 0 && (
        <ul className="pick-history small">{pick.history.map((h) => <li key={h}>📒 {h}</li>)}</ul>
      )}
      <details open={rank === 0}>
        <summary>왜 이 3마리인가요?</summary>
        <h4>역할 분담</h4>
        <ul className="reasons">
          {ex.roles.map((r) => <li key={r.me}><strong>{mine[r.me]}</strong>: {r.text}</li>)}
        </ul>
        <h4>선봉: {mine[pick.lead]}</h4>
        <p className="small">{ex.lead.text}</p>
        <h4>상대별 대응</h4>
        <ul className="answers">
          {ex.answers.map((a) => (
            <li key={a.opp} className={a.score < 0 ? 'bad' : ''}>
              <div className="ans-head">
                <span>{oppNames[a.opp]} → <strong>{mine[a.me]}</strong></span>
                <span className={`verdict ${a.score >= 1 ? 's-good' : a.score > 0 ? 's-ok' : a.score > -1 ? 's-meh' : 's-bad'}`}>{a.verdict}</span>
              </div>
              <p className="small">{a.detail}</p>
              {a.backup !== undefined && <p className="muted small">보조: {mine[a.backup]}도 유리 ({result.matrix[a.backup][a.opp].text})</p>}
              {a.notes.length > 0 && <p className="muted small">자동 반영: {a.notes.join(' · ')}</p>}
            </li>
          ))}
        </ul>
        {ex.risks.length > 0 && (
          <>
            <h4>조심할 상대</h4>
            <ul className="reasons">{ex.risks.map((r) => <li key={r} className="bad">{r}</li>)}</ul>
          </>
        )}
        {pick.notes.filter((n) => !n.startsWith('확실한 답이 없는')).map((n) => <p key={n} className="muted small">{n}</p>)}
        {ex.excluded.length > 0 && (
          <>
            <h4>뺀 포켓몬</h4>
            <ul className="reasons">{ex.excluded.map((e) => <li key={e.me}><strong>{mine[e.me]}</strong>: {e.text}</li>)}</ul>
          </>
        )}
      </details>
    </div>
  );
}
