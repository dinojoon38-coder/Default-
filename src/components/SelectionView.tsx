import { useEffect, useMemo, useState } from 'react';
import { SPECIES } from '../lib/dex';
import type { ThreatInfo } from '../lib/analysis';
import { generateSet } from '../lib/sets';
import { sampleFor, type Sample } from '../lib/samples';
import { recommendSelection, type Duel } from '../lib/selection';
import { load, save } from '../lib/storage';
import { battleForm, type TeamMember } from '../lib/team';
import { pctRange } from '../lib/format';
import { SpeciesPicker } from './SpeciesPicker';

interface Props {
  team: TeamMember[];
  threats: ThreatInfo[];
  samples: Sample[];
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

export function SelectionView({ team, threats, samples }: Props) {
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
    () => (team.length >= 3 && oppList.length ? recommendSelection(team, oppList.map((x) => x.member)) : undefined),
    [team, oppList],
  );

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
        {team.length < 3 && <p className="warn">「분석·피드백」 탭에서 내 파티를 3마리 이상 넣어 주세요.</p>}
        <h3>상대 파티</h3>
        <div className="presets">
          <span className="muted small">사용률 상위</span>
          {threats.slice(0, 18).map((t) => (
            <button key={t.id} className={`chip ${oppIds.includes(t.id) ? 'on' : ''}`} onClick={() => addOpp(t.id)}>{t.species.ko}</button>
          ))}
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
            <div className="cards">
              {result.picks.map((p, k) => (
                <div key={p.members.join()} className="card pick">
                  <div className="card-head">
                    <strong>추천 {k + 1}</strong>
                    <span className="muted small">점수 {p.score.toFixed(2)}</span>
                  </div>
                  <p className="pick-names">
                    {p.members.map((i) => (
                      <span key={i} className={i === p.lead ? 'lead' : ''}>{nameOf(team[i])}{i === p.lead && ' (선봉)'}</span>
                    ))}
                  </p>
                  <ul className="reasons">
                    {p.answers.map((a) => (
                      <li key={a.opp} className={a.score < 0 ? 'bad' : ''}>
                        {nameOf(oppList[a.opp].member)} → {nameOf(team[a.me])} <span className="muted small">({result.matrix[a.me][a.opp].text})</span>
                      </li>
                    ))}
                  </ul>
                  {p.notes.map((n) => <p key={n} className="muted small">{n}</p>)}
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2>대면표</h2>
            <p className="muted small">
              칸의 글자는 「내가 쓰러뜨리는 타수 / 상대가 나를 쓰러뜨리는 타수 · 행동 순서」입니다. 확1 = 확정 1타, 난2 = 난수 2타.
              칸에 마우스를 올리면(휴대폰은 길게 누르면) 기술과 피해 %가 보입니다.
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
                        <td key={j} className={cellClass(d)} title={duelTitle(d)}>{d.text}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">반영하지 않는 것: 교체, 랭크업·상태 이상 기술, 스텔스록 같은 설치 데미지, 회복. 실제 선출은 상대의 선출 경향과 함께 판단하세요.</p>
          </section>
        </>
      )}
    </div>
  );
}
