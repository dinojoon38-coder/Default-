// 게임 결과·피드백 기록과, 그 기록으로 선출 추천을 고치는 학습.
// 배운 것은 모두 "포켓몬 단위" 숫자라서 어떤 파티·상대에도 그대로 씁니다.
import { SPECIES, toID } from './dex';

export type Outcome = 'win' | 'loss';

/** 피드백에서 읽은 교훈 */
export type Lesson =
  | { kind: 'matchup'; me: string; opp: string; outcome: Outcome; text?: string }
  | { kind: 'lead'; me: string; outcome: Outcome; text?: string };

export interface BattleRecord {
  id: string;
  at: number;
  partyId?: string;
  partyName?: string;
  /** 내 6마리 (species id) */
  mine: string[];
  /** 상대 6마리 */
  oppTeam: string[];
  /** 내가 낸 3마리와 선봉 */
  picked: string[];
  lead?: string;
  /** 상대가 실제로 낸 포켓몬·선봉 (본 만큼) */
  oppPicked: string[];
  oppLead?: string;
  result: Outcome;
  /** 그때 1순위 추천 (추천대로 냈는지 보려고) */
  recommended?: string[];
  feedback?: string;
  lessons: Lesson[];
}

/** 같은 포켓몬이면 메가/기본 폼을 하나로 */
export function speciesKey(id: string): string {
  const s = SPECIES[id];
  return s?.mega ? toID(s.baseSpecies) : id;
}

const koName = (id: string) => SPECIES[id]?.ko ?? id;
/** 문장에서 찾을 이름들: 「야도킹 (가라르)」 → 야도킹 (가라르), 야도킹 / 메가 폼 → 기본 이름 */
function namesOf(id: string): string[] {
  const s = SPECIES[id];
  if (!s) return [];
  const out = new Set<string>([s.ko, s.ko.replace(/\s*\(.*\)$/, '')]);
  const base = SPECIES[toID(s.baseSpecies)];
  if (base) out.add(base.ko.replace(/\s*\(.*\)$/, ''));
  return [...out].filter((x) => x.length >= 2).sort((a, b) => b.length - a.length);
}

// 지는 말을 먼저 봄 (「원킬 당함」에 「원킬」이 들어 있음)
const LOSS = /(졌|짐(?![작승])|밀렸|밀림|밀려|당했|당함|당하|잡혔|잡힘|털렸|털림|못\s?이기|못\s?이김|못\s?잡|못\s?버|못\s?받|불리|약했|약함|안\s?됐|안\s?됨|안\s?통|죽었|죽음|쓰러졌|녹았|녹음|패배|답이\s?없|답\s?없|별로|최악|손해)/;
const WIN = /(이겼|이김|이기|잡았|잡음|잡아|압도|유리|강했|강함|원킬|털었|털어|쓰러뜨|녹였|승리|카운터|잘\s?받|버텼|버팀|좋았|좋음|최고|이득|씹었|씹음)/;

function polarity(s: string): Outcome | undefined {
  if (LOSS.test(s)) return 'loss';
  if (WIN.test(s)) return 'win';
  return undefined;
}

interface Mention { id: string; side: 'me' | 'opp'; at: number; end: number }

function mentions(sentence: string, mine: string[], opps: string[]): Mention[] {
  // 긴 이름부터 찾고, 이미 잡힌 자리와 겹치면 건너뜀 (「메가보만다」 안의 「보만다」 중복 방지)
  const ids = [...new Set([...mine, ...opps])];
  const names = ids.flatMap((id) => namesOf(id).map((name) => ({ id, name }))).sort((a, b) => b.name.length - a.name.length);
  const hits: { id: string; at: number; end: number }[] = [];
  for (const { id, name } of names) {
    let from = 0;
    for (;;) {
      const at = sentence.indexOf(name, from);
      if (at < 0) break;
      from = at + name.length;
      if (hits.some((h) => at < h.end && at + name.length > h.at)) continue;
      hits.push({ id, at, end: at + name.length });
    }
  }
  hits.sort((a, b) => a.at - b.at);
  const seen = new Map<string, 'me' | 'opp'>();
  return hits.map((h) => {
    const inMine = mine.includes(h.id);
    const inOpp = opps.includes(h.id);
    let side: 'me' | 'opp';
    if (inMine && !inOpp) side = 'me';
    else if (inOpp && !inMine) side = 'opp';
    else {
      // 양쪽에 다 있으면: 「상대 X」는 상대, 「내 X」는 나, 아니면 처음 나온 쪽이 나
      const before = sentence.slice(Math.max(0, h.at - 4), h.at);
      const prev = seen.get(h.id);
      side = /상대/.test(before) ? 'opp' : /(내|우리|나의)\s*$/.test(before) ? 'me' : prev ? (prev === 'me' ? 'opp' : 'me') : 'me';
    }
    seen.set(h.id, side);
    return { id: h.id, side, at: h.at, end: h.end };
  });
}

/**
 * 피드백 글 → 교훈.
 * 「드래펄트가 보만다한테 밀렸다」 → 드래펄트 vs 보만다 패
 * 「상대 히드런은 누리레느로 잡았다」 → 누리레느 vs 히드런 승 (문장 앞에 나온 쪽이 주어)
 * 「선봉 드래펄트 좋았음」 → 선봉 드래펄트 승
 */
export function parseFeedback(text: string, mine: string[], opps: string[]): Lesson[] {
  const out: Lesson[] = [];
  const sentences = text
    .replace(/\r/g, '')
    .split(/[\n.!?。,，;]+|(?<=[았었했였고])고\s+|(?<=는데|지만|는데요)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const s of sentences) {
    const pol = polarity(s);
    if (!pol) continue;
    const ms = mentions(s, mine, opps);
    const me = ms.find((m) => m.side === 'me');
    const opp = ms.find((m) => m.side === 'opp');
    if (me && opp) {
      // 「A가 B를/에게/한테 …」: 먼저 나온 쪽이 주어. 주어가 상대면 결과를 뒤집음
      // 조사로 먼저 판단: 「이/가/은/는」이 붙은 쪽이 주어, 「한테/에게/을/를」은 상대 쪽, 「로/으로」는 도구(=나)
      const after = (m: Mention) => s.slice(m.end, m.end + 3);
      const subj = (m: Mention) => /^(이|가)(?![랑])/.test(after(m));
      const topic = (m: Mention) => /^(은|는|도)/.test(after(m));
      const obj = (m: Mention) => /^(한테|에게|을|를|에|상대로|전)/.test(after(m));
      let subjectIsMe: boolean;
      if (/^(으로|로)/.test(after(me))) subjectIsMe = true; // 「B를 A로 잡았다」
      else if (subj(me) !== subj(opp)) subjectIsMe = subj(me);
      else if (obj(me) !== obj(opp)) subjectIsMe = obj(opp);
      else if (topic(me) !== topic(opp)) subjectIsMe = topic(me);
      else subjectIsMe = me.at < opp.at;
      const outcome: Outcome = subjectIsMe ? pol : pol === 'win' ? 'loss' : 'win';
      if (!out.some((l) => l.kind === 'matchup' && l.me === me.id && l.opp === opp.id)) out.push({ kind: 'matchup', me: me.id, opp: opp.id, outcome, text: s });
    } else if (me && /선봉|선발|리드/.test(s)) {
      if (!out.some((l) => l.kind === 'lead' && l.me === me.id)) out.push({ kind: 'lead', me: me.id, outcome: pol, text: s });
    }
  }
  return out;
}

export function lessonText(l: Lesson): string {
  const o = l.outcome === 'win' ? '유리' : '불리';
  return l.kind === 'matchup' ? `내 ${koName(l.me)} vs 상대 ${koName(l.opp)}: ${o}` : `선봉 ${koName(l.me)}: ${l.outcome === 'win' ? '좋음' : '별로'}`;
}

// ---------- 학습 ----------

export interface Tally { wins: number; losses: number; /** 가중치 합 */ n: number; /** 승 +1, 패 -1의 가중 합 */ sum: number; explicit: number }
const emptyTally = (): Tally => ({ wins: 0, losses: 0, n: 0, sum: 0, explicit: 0 });

export interface Learned {
  games: number;
  /** me|opp → 대면 기록 */
  matchups: Record<string, Tally>;
  /** 선봉 기록 */
  leads: Record<string, Tally>;
  /** 정렬한 3마리 → 기록 */
  trios: Record<string, Tally>;
  /** 상대 포켓몬: 상대 파티에 있던 판(낸 것까지 본 판만) / 실제로 낸 판 / 선봉으로 낸 판 */
  opp: Record<string, { seen: number; brought: number; led: number }>;
}

/** 직접 적은 교훈 1, 판 결과로 추정한 대면은 0.25 */
const W_EXPLICIT = 1;
const W_IMPLICIT = 0.25;

function add(t: Record<string, Tally>, key: string, outcome: Outcome, w: number, explicit = false) {
  const x = (t[key] ??= emptyTally());
  x.n += w;
  x.sum += outcome === 'win' ? w : -w;
  if (outcome === 'win') x.wins += 1; else x.losses += 1;
  if (explicit) x.explicit += 1;
}

export const pairKey = (me: string, opp: string) => `${speciesKey(me)}|${speciesKey(opp)}`;
export const trioKey = (ids: string[]) => ids.map(speciesKey).sort().join('+');

export function learn(records: BattleRecord[]): Learned {
  const L: Learned = { games: records.length, matchups: {}, leads: {}, trios: {}, opp: {} };
  for (const r of records) {
    for (const l of r.lessons ?? []) {
      if (l.kind === 'matchup') add(L.matchups, pairKey(l.me, l.opp), l.outcome, W_EXPLICIT, true);
      else add(L.leads, speciesKey(l.me), l.outcome, W_EXPLICIT, true);
    }
    // 판 결과: 서로 낸 포켓몬끼리 조금씩 (직접 적은 교훈이 있는 대면은 건너뜀)
    const told = new Set((r.lessons ?? []).filter((l) => l.kind === 'matchup').map((l) => pairKey((l as { me: string }).me, (l as { opp: string }).opp)));
    for (const me of r.picked) for (const o of r.oppPicked) if (!told.has(pairKey(me, o))) add(L.matchups, pairKey(me, o), r.result, W_IMPLICIT);
    if (r.lead && !(r.lessons ?? []).some((l) => l.kind === 'lead' && speciesKey(l.me) === speciesKey(r.lead!))) add(L.leads, speciesKey(r.lead), r.result, W_IMPLICIT);
    if (r.picked.length === 3) add(L.trios, trioKey(r.picked), r.result, 1);
    if (r.oppPicked.length) {
      for (const o of r.oppTeam) {
        const k = speciesKey(o);
        const x = (L.opp[k] ??= { seen: 0, brought: 0, led: 0 });
        x.seen += 1;
        if (r.oppPicked.some((p) => speciesKey(p) === k)) x.brought += 1;
        if (r.oppLead && speciesKey(r.oppLead) === k) x.led += 1;
      }
    }
  }
  return L;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 대면 점수 보정 (-1.2 ~ +1.2). 한 번 「졌다」고 적으면 약 -0.5 */
export function matchupAdj(L: Learned | undefined, me: string, opp: string): { adj: number; t?: Tally } {
  const t = L?.matchups[pairKey(me, opp)];
  if (!t || !t.n) return { adj: 0 };
  return { adj: clamp((1.2 * t.sum) / (t.n + 1.5), -1.2, 1.2), t };
}

export function leadAdj(L: Learned | undefined, me: string): { adj: number; t?: Tally } {
  const t = L?.leads[speciesKey(me)];
  if (!t || !t.n) return { adj: 0 };
  return { adj: clamp((0.8 * t.sum) / (t.n + 1.5), -0.8, 0.8), t };
}

export function trioAdj(L: Learned | undefined, ids: string[]): { adj: number; t?: Tally } {
  const t = L?.trios[trioKey(ids)];
  if (!t || !t.n) return { adj: 0 };
  return { adj: clamp((0.3 * t.sum) / (t.n + 2), -0.3, 0.3), t };
}

/** 상대가 이 포켓몬을 낼 확률 (기록이 없으면 undefined). 3/6 = 0.5가 기본 */
export function bringRate(L: Learned | undefined, opp: string): number | undefined {
  const x = L?.opp[speciesKey(opp)];
  if (!x || !x.seen) return undefined;
  return (x.brought + 1) / (x.seen + 2);
}
export function leadRate(L: Learned | undefined, opp: string): number | undefined {
  const x = L?.opp[speciesKey(opp)];
  if (!x || !x.seen) return undefined;
  return (x.led + 1 / 6) / (x.seen + 1);
}

export const tallyText = (t: Tally) => `${t.wins}승 ${t.losses}패`;

export function newRecord(r: Omit<BattleRecord, 'id' | 'at'>, now = Date.now()): BattleRecord {
  return { ...r, id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: now };
}

export function loadRecords(raw: unknown): BattleRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r): r is BattleRecord => !!r && typeof r.id === 'string' && Array.isArray(r.picked) && (r.result === 'win' || r.result === 'loss'))
    .map((r) => ({ ...r, oppPicked: Array.isArray(r.oppPicked) ? r.oppPicked : [], lessons: Array.isArray(r.lessons) ? r.lessons : [], oppTeam: Array.isArray(r.oppTeam) ? r.oppTeam : [], mine: Array.isArray(r.mine) ? r.mine : [] }));
}

/** 기록 요약: 전체·추천대로 낸 판 */
export function recordStats(records: BattleRecord[]) {
  const w = records.filter((r) => r.result === 'win').length;
  const followed = records.filter((r) => r.recommended?.length === 3 && trioKey(r.recommended) === trioKey(r.picked));
  const fw = followed.filter((r) => r.result === 'win').length;
  return { total: records.length, wins: w, losses: records.length - w, followed: followed.length, followedWins: fw };
}
