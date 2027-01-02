// 선출 추천: 상대 6마리를 보고 내 6마리 중 3마리와 선봉을 고릅니다.
// 1:1 대면마다 게임과 같은 데미지 계산으로 "몇 번 때려야 쓰러지는지"와 스피드를 비교합니다.
import { MOVES, SPECIES, josa } from './dex';
import { bestHit, combatant, effectiveSpeed, faceOff, type Combatant, type DamageResult, type Field } from './damage';
import { battleForm, type TeamMember } from './team';
import { defaultCondition } from './samples';
import { bringRate, leadAdj, leadRate, matchupAdj, tallyText, trioAdj, type Learned, type Tally } from './battlelog';

export interface Duel {
  /** +2(매우 유리) ~ -2(매우 불리) */
  score: number;
  myHit?: DamageResult;
  oppHit?: DamageResult;
  /** 내가 먼저 움직임 */
  first: 'me' | 'opp' | 'tie';
  /** 표에 쓰는 짧은 설명 */
  text: string;
  /** 실제 스피드 (스카프·랭크 등 반영) */
  mySpeed?: number;
  oppSpeed?: number;
  /** 행동 순서를 정한 선공기 */
  priorityBy?: 'me' | 'opp';
  /** 위협·날씨 등 자동 반영 내용 */
  notes?: string[];
  /** 내 기록으로 고친 만큼 (계산 점수 + adj = score) */
  learned?: { adj: number; tally: Tally; base: number };
}

/** 쓰러뜨리는 데 드는 기대 타수 (난수 n타면 실패 확률만큼 1타 추가) */
function turnsToKO(h?: DamageResult): number {
  if (!h || !h.koN) return 6;
  return h.koN + (1 - h.koChance);
}

function koShort(h?: DamageResult): string {
  if (!h || h.max === 0) return '피해 없음';
  if (!h.koN) return '5타 이상';
  return h.koChance >= 0.99995 ? `확${h.koN}` : `난${h.koN}`;
}

/** 선공기 사용 시 먼저 움직이는지 */
function movesFirst(me: Combatant, hit: DamageResult | undefined, opp: Combatant, oppHit: DamageResult | undefined, field: Field): 'me' | 'opp' | 'tie' {
  const pm = hit ? MOVES[hit.move.id]?.priority ?? 0 : 0;
  const po = oppHit ? MOVES[oppHit.move.id]?.priority ?? 0 : 0;
  if (pm !== po) return pm > po ? 'me' : 'opp';
  const a = effectiveSpeed(me, field, opp);
  const b = effectiveSpeed(opp, field, me);
  return a > b ? 'me' : a < b ? 'opp' : 'tie';
}

/** 나온 첫 턴에만 쓸 수 있는 기술 */
const FIRST_TURN_ONLY = new Set(['firstimpression', 'fakeout']);

/** 가장 아픈 공격. 첫 턴 전용 기술은 그것만으로 1타가 날 때만 씀 */
function hitFor(att: Combatant, def: Combatant, field: Field): DamageResult | undefined {
  const all = bestHit(att, att.member.moveIds, def, field);
  if (!all || !FIRST_TURN_ONLY.has(all.move.id) || all.koN === 1) return all;
  return bestHit(att, att.member.moveIds.filter((id) => !FIRST_TURN_ONLY.has(id)), def, field) ?? all;
}

export function duel(me0: Combatant, opp0: Combatant, field0: Field = {}): Duel {
  // 등장 직후 상태 (위협 · 날씨 · 필드 특성)
  const { a: me, b: opp, field } = faceOff(me0, opp0, field0);
  const myHit = hitFor(me, opp, field);
  const oppHit = hitFor(opp, me, field);
  const first = movesFirst(me, myHit, opp, oppHit, field);
  const pm = myHit ? MOVES[myHit.move.id]?.priority ?? 0 : 0;
  const po = oppHit ? MOVES[oppHit.move.id]?.priority ?? 0 : 0;
  const tMe = turnsToKO(myHit);
  const tOpp = turnsToKO(oppHit);
  const speedBonus = first === 'me' ? 0.5 : first === 'opp' ? -0.5 : 0;
  const score = Math.max(-2, Math.min(2, tOpp - tMe + speedBonus));
  const text = `${koShort(myHit)} / ${koShort(oppHit)}${first === 'me' ? ' · 선공' : first === 'opp' ? ' · 후공' : ' · 동속'}`;
  const notes = faceOff(me0, opp0, field0).notes;
  return {
    score, myHit, oppHit, first, text,
    mySpeed: effectiveSpeed(me, field, opp), oppSpeed: effectiveSpeed(opp, field, me),
    priorityBy: pm !== po ? (pm > po ? 'me' : 'opp') : undefined,
    notes,
  };
}

export interface Pick3 {
  /** 내 파티 인덱스 3개 */
  members: number[];
  lead: number;
  score: number;
  /** 상대마다 가장 잘 받는 내 포켓몬 */
  answers: { opp: number; me: number; score: number }[];
  notes: string[];
  /** 점수 구성 */
  breakdown: { avg: number; worst: number; spread: number; megaPenalty: number; trio: number };
  /** 기록에서 반영한 내용 */
  history: string[];
}

export interface SelectionResult {
  matrix: Duel[][];
  picks: Pick3[];
}

const isMegaHolder = (m: TeamMember) => {
  const s = SPECIES[m.speciesId];
  return !!s && battleForm(m)?.id !== s.id;
};

export function recommendSelection(mine: TeamMember[], opps: TeamMember[], field: Field = {}, count = 3, learned?: Learned): SelectionResult {
  // 독구슬·독폭주처럼 상태 이상이 전제인 세트는 그 상태로 계산
  const withCond = (m: TeamMember) => combatant(m, defaultCondition(m, combatant(m)?.abilityId));
  const me = mine.map(withCond);
  const op = opps.map(withCond);
  const matrix: Duel[][] = me.map((a, i) => op.map((b, j) => {
    const d: Duel = a && b ? duel(a, b, field) : { score: -2, first: 'tie', text: '-' };
    // 내 기록 반영: 직접 적은 피드백과 판 결과로 이 대면 점수를 고침
    const { adj, t: tally } = matchupAdj(learned, mine[i].speciesId, opps[j].speciesId);
    if (tally && adj) {
      const base = d.score;
      d.score = Math.max(-2, Math.min(2, base + adj));
      d.learned = { adj, tally, base };
    }
    return d;
  }));

  // 상대가 실제로 낼 확률 (기록이 없으면 모두 같게)
  const weight = opps.map((o) => bringRate(learned, o.speciesId) ?? 0.5);
  const leadP = opps.map((o) => leadRate(learned, o.speciesId));
  const hasLeadData = leadP.some((x) => x !== undefined);
  const wmean = (row: Duel[]) => row.reduce((a, d, j) => a + d.score * weight[j], 0) / Math.max(1e-9, weight.reduce((a, w) => a + w, 0));
  const leadScore = (i: number) => {
    let v = wmean(matrix[i]);
    if (hasLeadData) {
      const ps = leadP.map((p) => p ?? 1 / 6);
      const tot = ps.reduce((a, p) => a + p, 0);
      v = 0.5 * v + 0.5 * matrix[i].reduce((a, d, j) => a + d.score * ps[j], 0) / tot;
    }
    return v + leadAdj(learned, mine[i].speciesId).adj;
  };

  const trios: number[][] = [];
  for (let i = 0; i < mine.length; i++)
    for (let j = i + 1; j < mine.length; j++)
      for (let k = j + 1; k < mine.length; k++) trios.push([i, j, k]);

  const picks: Pick3[] = trios.map((trio) => {
    const answers = opps.map((_, o) => {
      const best = trio.reduce((b, i) => (matrix[i][o].score > matrix[b][o].score ? i : b), trio[0]);
      return { opp: o, me: best, score: matrix[best][o].score };
    });
    const wsum = answers.reduce((a, x) => a + weight[x.opp], 0);
    const avg = answers.reduce((a, x) => a + x.score * weight[x.opp], 0) / Math.max(1e-9, wsum);
    // 가장 나쁜 대면: 거의 안 나오는 상대(확률 25% 미만)는 빼고 봄
    const likely = answers.filter((x) => weight[x.opp] >= 0.25);
    const worst = Math.min(...(likely.length ? likely : answers).map((x) => x.score));
    // 각 포켓몬이 여러 상대를 맡을 수 있는지 (한 마리에 몰리면 감점)
    const load = trio.map((i) => answers.filter((x) => x.me === i && x.score > 0).length);
    const spread = Math.min(...load) === 0 ? -0.15 : 0.1;
    const megas = trio.filter((i) => isMegaHolder(mine[i])).length;
    const megaPenalty = megas > 1 ? 0.4 * (megas - 1) : 0;
    const tr = trioAdj(learned, trio.map((i) => mine[i].speciesId));
    const score = avg + 0.35 * worst + spread - megaPenalty + tr.adj;
    // 선봉: 상대 전체(기록이 있으면 상대가 자주 내는 선봉 위주)에 대한 점수가 가장 좋은 포켓몬
    const lead = trio.reduce((b, i) => (leadScore(i) > leadScore(b) ? i : b), trio[0]);
    const notes: string[] = [];
    if (megas > 1) notes.push('메가진화는 1마리만 가능해서 메가스톤을 든 포켓몬이 2마리면 한 마리는 메가 전 모습으로 싸웁니다.');
    const weak = answers.filter((x) => x.score < 0);
    if (weak.length) notes.push(`확실한 답이 없는 상대: ${weak.map((x) => SPECIES[opps[x.opp].speciesId]?.ko).join(', ')}`);

    const history: string[] = [];
    const ko = (m: TeamMember) => (battleForm(m) ?? SPECIES[m.speciesId])?.ko ?? m.speciesId;
    if (tr.t) history.push(`이 3마리 조합 기록 ${tallyText(tr.t)} → 조합 점수 ${tr.adj >= 0 ? '+' : ''}${tr.adj.toFixed(2)}`);
    for (const i of trio) for (let j = 0; j < opps.length; j++) {
      const l = matrix[i][j].learned;
      if (l && (verdictOf(l.base) !== verdictOf(matrix[i][j].score) || Math.abs(l.adj) >= 0.4)) history.push(`${ko(mine[i])} vs ${ko(opps[j])}: 기록 ${tallyText(l.tally)}${l.tally.explicit ? ` (피드백 ${l.tally.explicit}번)` : ''} → ${verdictOf(l.base) === verdictOf(matrix[i][j].score) ? `대면 ${verdictOf(l.base)} (기록으로 ${l.adj > 0 ? '더 확실해짐' : '덜 확실해짐'})` : `대면 ${verdictOf(l.base)}에서 ${verdictOf(matrix[i][j].score)}`}`);
    }
    const la = leadAdj(learned, mine[lead].speciesId);
    if (la.t && Math.abs(la.adj) >= 0.1) history.push(`선봉 ${ko(mine[lead])} 기록 ${tallyText(la.t)}`);
    const rare = opps.map((o, j) => ({ o, w: weight[j] })).filter((x) => bringRate(learned, x.o.speciesId) !== undefined && (x.w <= 0.3 || x.w >= 0.7));
    for (const x of rare) history.push(`${ko(x.o)}: 기록상 낼 확률 ${Math.round(x.w * 100)}% → ${x.w >= 0.7 ? '더 크게' : '덜'} 반영`);
    return { members: trio, lead, score, answers, notes, breakdown: { avg, worst, spread, megaPenalty, trio: tr.adj }, history };
  });
  picks.sort((a, b) => b.score - a.score);
  return { matrix, picks: picks.slice(0, count) };
}


// ---------- 추천 이유 ----------

const pctText = (h: DamageResult) => `${h.minPct.toFixed(1)}~${h.maxPct.toFixed(1)}%`;

/** 한 대면을 한 문장으로: 누가 무엇으로 몇 타, 상대는 몇 타, 누가 먼저 */
export function duelSentence(d: Duel, meName: string, oppName: string): string {
  const parts: string[] = [];
  if (d.myHit && d.myHit.max > 0) parts.push(`${meName}의 ${d.myHit.move.ko} ${pctText(d.myHit)} → ${d.myHit.ko}`);
  else parts.push(`${josa(meName, '은는')} 유효한 공격이 없음`);
  if (d.oppHit && d.oppHit.max > 0) parts.push(`${oppName}의 ${d.oppHit.move.ko} ${pctText(d.oppHit)} → ${d.oppHit.ko}`);
  else parts.push(`${oppName}의 공격은 거의 통하지 않음`);
  let order: string;
  if (d.priorityBy) order = d.priorityBy === 'me' ? `선공기(${d.myHit?.move.ko})로 먼저 공격` : `상대가 선공기(${d.oppHit?.move.ko})로 먼저 공격`;
  else if (d.first === 'me') order = `스피드 ${d.mySpeed} > ${d.oppSpeed}로 먼저 공격`;
  else if (d.first === 'opp') order = `스피드 ${d.mySpeed} < ${d.oppSpeed}로 상대가 먼저`;
  else order = `스피드 ${d.mySpeed} 동속 (선후공 50%)`;
  parts.push(order);
  return parts.join(' · ');
}

/** 대면 결과를 한 단어로 */
export function verdictOf(score: number): string {
  if (score >= 1.5) return '압승';
  if (score >= 0.5) return '유리';
  if (score > -0.5) return '호각';
  if (score > -1.5) return '불리';
  return '매우 불리';
}

export interface PickExplain {
  /** 선봉 이유 */
  lead: { wins: string[]; losses: string[]; text: string };
  /** 멤버별 담당 상대 */
  roles: { me: number; opps: number[]; text: string }[];
  /** 상대별 대응 (주 대응 + 보조) */
  answers: { opp: number; me: number; backup?: number; score: number; verdict: string; detail: string; notes: string[] }[];
  /** 조심할 상대와 대처 */
  risks: string[];
  /** 고르지 않은 내 포켓몬과 이유 */
  excluded: { me: number; text: string }[];
  /** 점수 설명 */
  summary: string;
}

export function explainPick(pick: Pick3, matrix: Duel[][], mine: string[], opps: string[]): PickExplain {
  const trio = pick.members;
  const oppIdx = opps.map((_, j) => j);
  const lead = pick.lead;
  const leadWins = oppIdx.filter((j) => matrix[lead][j].score > 0).map((j) => opps[j]);
  const leadLosses = oppIdx.filter((j) => matrix[lead][j].score < 0).map((j) => opps[j]);
  const leadText = `상대 ${opps.length}마리 중 ${leadWins.length}마리에게 유리하고 ${leadLosses.length}마리에게 불리해 평균 대면이 가장 좋습니다.`
    + (leadLosses.length ? ` 불리한 ${josa(leadLosses.join(', '), '이가')} 선봉이면 바로 교체를 생각하세요.` : ' 어떤 상대가 나와도 크게 밀리지 않습니다.');

  const answers = pick.answers.map((a) => {
    const others = trio.filter((i) => i !== a.me).sort((x, y) => matrix[y][a.opp].score - matrix[x][a.opp].score);
    const backup = others[0] !== undefined && matrix[others[0]][a.opp].score > 0 ? others[0] : undefined;
    const d = matrix[a.me][a.opp];
    return { opp: a.opp, me: a.me, backup, score: a.score, verdict: verdictOf(a.score), detail: duelSentence(d, mine[a.me], opps[a.opp]), notes: d.notes ?? [] };
  });

  const roles = trio.map((i) => {
    const o = answers.filter((a) => a.me === i && a.score > 0).map((a) => a.opp);
    const text = o.length ? `${o.map((j) => opps[j]).join(', ')} 담당` : '확실히 맡는 상대는 없지만 다른 둘이 불리할 때 받아 주는 역할';
    return { me: i, opps: o, text };
  });

  const risks: string[] = [];
  for (const a of answers.filter((x) => x.score < 0)) {
    const d = matrix[a.me][a.opp];
    const threatMove = d.oppHit && d.oppHit.max > 0 ? `${d.oppHit.move.ko}` : '';
    // 상대 기술을 가장 적게 맞는 멤버 (교체로 받기)
    const tank = trio.map((i) => ({ i, pct: matrix[i][a.opp].oppHit?.maxPct ?? 0 })).sort((x, y) => x.pct - y.pct)[0];
    risks.push(`${opps[a.opp]}: 셋 중 가장 나은 ${mine[a.me]}도 「${a.verdict}」입니다.${threatMove ? ` ${threatMove}에 주의하고,` : ''} 교체로 받는다면 ${mine[tank.i]}(최대 ${tank.pct.toFixed(0)}%)가 가장 덜 아픕니다.`);
  }

  const excluded = mine.map((_, i) => i).filter((i) => !trio.includes(i)).map((i) => {
    const wins = oppIdx.filter((j) => matrix[i][j].score > 0);
    const better = wins.filter((j) => pick.answers.find((a) => a.opp === j)!.score >= matrix[i][j].score);
    const losses = oppIdx.filter((j) => matrix[i][j].score < 0).map((j) => opps[j]);
    let text: string;
    if (!wins.length) text = '상대 파티 누구에게도 확실히 유리하지 않습니다.';
    else if (better.length === wins.length) text = `유리한 상대(${wins.map((j) => opps[j]).join(', ')})는 고른 3마리가 같거나 더 잘 맡습니다.`;
    else text = `${wins.filter((j) => !better.includes(j)).map((j) => opps[j]).join(', ')}에게는 가장 강하지만 불리한 상대가 ${losses.length}마리로 많아 조합 점수가 낮습니다.`;
    if (losses.length && wins.length && better.length === wins.length) text += ` 불리: ${losses.join(', ')}.`;
    return { me: i, text };
  });

  const b = pick.breakdown;
  const summary = `상대별 가장 좋은 대면의 평균 ${b.avg.toFixed(2)}, 가장 나쁜 대면 ${b.worst.toFixed(2)}`
    + `${b.spread > 0 ? ', 셋이 고르게 상대를 나눠 맡음' : ', 한두 마리에 부담이 몰림'}`
    + `${b.megaPenalty ? `, 메가스톤 중복 감점 -${b.megaPenalty.toFixed(1)}` : ''}.`;

  return { lead: { wins: leadWins, losses: leadLosses, text: leadText }, roles, answers, risks, excluded, summary };
}
