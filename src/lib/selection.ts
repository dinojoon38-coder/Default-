// 선출 추천: 상대 6마리를 보고 내 6마리 중 3마리와 선봉을 고릅니다.
// 1:1 대면마다 게임과 같은 데미지 계산으로 "몇 번 때려야 쓰러지는지"와 스피드를 비교합니다.
import { MOVES, SPECIES } from './dex';
import { bestHit, combatant, effectiveSpeed, faceOff, type Combatant, type DamageResult, type Field } from './damage';
import { battleForm, type TeamMember } from './team';
import { defaultCondition } from './samples';

export interface Duel {
  /** +2(매우 유리) ~ -2(매우 불리) */
  score: number;
  myHit?: DamageResult;
  oppHit?: DamageResult;
  /** 내가 먼저 움직임 */
  first: 'me' | 'opp' | 'tie';
  /** 표에 쓰는 짧은 설명 */
  text: string;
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

export function duel(me0: Combatant, opp0: Combatant, field0: Field = {}): Duel {
  // 등장 직후 상태 (위협 · 날씨 · 필드 특성)
  const { a: me, b: opp, field } = faceOff(me0, opp0, field0);
  const myHit = bestHit(me, me.member.moveIds, opp, field);
  const oppHit = bestHit(opp, opp.member.moveIds, me, field);
  const first = movesFirst(me, myHit, opp, oppHit, field);
  const tMe = turnsToKO(myHit);
  const tOpp = turnsToKO(oppHit);
  const speedBonus = first === 'me' ? 0.5 : first === 'opp' ? -0.5 : 0;
  const score = Math.max(-2, Math.min(2, tOpp - tMe + speedBonus));
  const text = `${koShort(myHit)} / ${koShort(oppHit)}${first === 'me' ? ' · 선공' : first === 'opp' ? ' · 후공' : ' · 동속'}`;
  return { score, myHit, oppHit, first, text };
}

export interface Pick3 {
  /** 내 파티 인덱스 3개 */
  members: number[];
  lead: number;
  score: number;
  /** 상대마다 가장 잘 받는 내 포켓몬 */
  answers: { opp: number; me: number; score: number }[];
  notes: string[];
}

export interface SelectionResult {
  matrix: Duel[][];
  picks: Pick3[];
}

const isMegaHolder = (m: TeamMember) => {
  const s = SPECIES[m.speciesId];
  return !!s && battleForm(m)?.id !== s.id;
};

export function recommendSelection(mine: TeamMember[], opps: TeamMember[], field: Field = {}, count = 3): SelectionResult {
  // 독구슬·독폭주처럼 상태 이상이 전제인 세트는 그 상태로 계산
  const withCond = (m: TeamMember) => combatant(m, defaultCondition(m, combatant(m)?.abilityId));
  const me = mine.map(withCond);
  const op = opps.map(withCond);
  const matrix = me.map((a) => op.map((b) => (a && b ? duel(a, b, field) : { score: -2, first: 'tie' as const, text: '-' })));

  const trios: number[][] = [];
  for (let i = 0; i < mine.length; i++)
    for (let j = i + 1; j < mine.length; j++)
      for (let k = j + 1; k < mine.length; k++) trios.push([i, j, k]);

  const picks: Pick3[] = trios.map((trio) => {
    const answers = opps.map((_, o) => {
      const best = trio.reduce((b, i) => (matrix[i][o].score > matrix[b][o].score ? i : b), trio[0]);
      return { opp: o, me: best, score: matrix[best][o].score };
    });
    const avg = answers.reduce((a, x) => a + x.score, 0) / Math.max(1, answers.length);
    const worst = Math.min(...answers.map((x) => x.score));
    // 각 포켓몬이 여러 상대를 맡을 수 있는지 (한 마리에 몰리면 감점)
    const load = trio.map((i) => answers.filter((x) => x.me === i && x.score > 0).length);
    const spread = Math.min(...load) === 0 ? -0.15 : 0.1;
    const megas = trio.filter((i) => isMegaHolder(mine[i])).length;
    const megaPenalty = megas > 1 ? 0.4 * (megas - 1) : 0;
    const score = avg + 0.35 * worst + spread - megaPenalty;
    // 선봉: 상대 전체에 대한 평균이 가장 좋은 포켓몬
    const lead = trio.reduce((b, i) => (mean(matrix[i]) > mean(matrix[b]) ? i : b), trio[0]);
    const notes: string[] = [];
    if (megas > 1) notes.push('메가진화는 1마리만 가능해서 메가스톤을 든 포켓몬이 2마리면 한 마리는 메가 전 모습으로 싸웁니다.');
    const weak = answers.filter((x) => x.score < 0);
    if (weak.length) notes.push(`확실한 답이 없는 상대: ${weak.map((x) => SPECIES[opps[x.opp].speciesId]?.ko).join(', ')}`);
    return { members: trio, lead, score, answers, notes };
  });
  picks.sort((a, b) => b.score - a.score);
  return { matrix, picks: picks.slice(0, count) };
}

const mean = (row: Duel[]) => row.reduce((a, d) => a + d.score, 0) / Math.max(1, row.length);
