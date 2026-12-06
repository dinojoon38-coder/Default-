// 핵심 포켓몬을 "왜 쓰고 싶은지" 적은 글을 구성 조건으로 바꿉니다.
// 키워드 기반이며, 이해한 내용을 목록으로 돌려줘 화면에 보여 줍니다.
import {
  ABILITIES, ITEMS, MOVES, SELECTABLE_SPECIES, SPECIES, TYPE_KO, findAbility, learnset, megaFormFor, normalize, toID, type TypeName,
} from './dex';
import type { TeamMember } from './team';

export type Style = 'rain' | 'sun' | 'sand' | 'snow' | 'trickroom' | 'offense' | 'balance' | 'stall';

export const STYLE_KO: Record<Style, string> = {
  rain: '비 파티', sun: '쾌청 파티', sand: '모래바람 파티', snow: '설경 파티',
  trickroom: '트릭룸 파티', offense: '공격적인 대면 파티', balance: '교체 중심 사이클 파티', stall: '굳히기(내구) 파티',
};

export type RoleWish = 'Setup Sweeper' | 'Bulky Setup' | 'Fast Attacker' | 'Wallbreaker' | 'Bulky Support' | 'Fast Support' | 'Bulky Attacker';

export interface Intent {
  role?: RoleWish;
  wantsScarf?: boolean;
  /** true: 메가진화 원함, false: 메가 안 씀 */
  mega?: boolean;
  lockItem?: string;
  lockAbility?: string;
  lockMoves: string[];
  styles: Style[];
  /** 잡고 싶은 상대 */
  targets: string[];
  understood: string[];
}

const NEGATIONS = ['보다', '말고', '아니', '싫', '없이', '안 ', '빼고', '대신'];

/** 단어가 부정 표현 없이 쓰였는지 ("사이클보다", "메가 말고" 등은 제외) */
const has = (text: string, words: string[]) => words.some((w) => {
  let from = 0;
  for (;;) {
    const at = text.indexOf(w, from);
    if (at < 0) return false;
    const after = text.slice(at + w.length, at + w.length + 4);
    if (!NEGATIONS.some((n) => after.startsWith(n) || after.startsWith(` ${n}`))) return true;
    from = at + w.length;
  }
});

const STYLE_WORDS: Record<Style, string[]> = {
  rain: ['비파티', '비 파티', '레인', '비오는', '비 내리', '잔비', '비를'],
  sun: ['쾌청', '햇살', '해 파티', '썬파티', '선파티', '맑음', '가뭄'],
  sand: ['모래', '샌드'],
  snow: ['설경', '눈파티', '눈 파티', '싸라기', '스노우', '눈보라'],
  trickroom: ['트릭룸', '트룸'],
  offense: ['대면', '공격적', '빠르게 밀', '빠른 템포', '하이퍼', '공격 위주', '빌드업 없이'],
  balance: ['사이클', '순환', '교체 위주', '교체하며', '밸런스'],
  stall: ['굳히기', '스톨', '내구 위주', '독 굳히기', '받고 버티'],
};

function findTargets(text: string, self: string): { ids: string[]; names: string[] } {
  // "X 잡으려고 / X 견제 / X 카운터 / X 상대로 / X 저격 / X 대처"
  const triggers = ['잡', '견제', '카운터', '상대로', '상대하', '저격', '대처', '막으', '막기', '대응', '이기', '때문'];
  const ids: string[] = [];
  const names: string[] = [];
  const n = normalize(text);
  for (const s of SELECTABLE_SPECIES) {
    if (s.baseSpecies === SPECIES[self]?.baseSpecies) continue;
    const key = normalize(s.ko);
    if (key.length < 2) continue;
    const at = n.indexOf(key);
    if (at < 0) continue;
    const after = n.slice(at + key.length, at + key.length + 8);
    if (triggers.some((t) => after.includes(t))) {
      ids.push(s.id);
      names.push(s.ko);
    }
  }
  return { ids, names };
}

export function parseIntent(text: string, speciesId: string): Intent {
  const intent: Intent = { lockMoves: [], styles: [], targets: [], understood: [] };
  const raw = text.trim();
  if (!raw) return intent;
  const t = raw.replace(/\s+/g, ' ');
  const n = normalize(t);
  const species = SPECIES[speciesId];
  const u = intent.understood;

  // 메가진화
  if (has(t, ['메가 말고', '메가 안', '메가없이', '메가 없이', '메가진화 안', '노메가'])) {
    intent.mega = false;
    u.push('메가진화 없이');
  } else if (has(t, ['메가'])) {
    intent.mega = true;
    u.push('메가진화로 사용');
  }

  // 역할
  if (has(t, ['스카프'])) { intent.wantsScarf = true; intent.role = 'Fast Attacker'; u.push('구애스카프 고속 어태커'); }
  else if (has(t, ['에이스', '스윕', '랭크업', '쌓고', '쌓아', '빌드업', '일타'])) { intent.role = 'Setup Sweeper'; u.push('에이스(랭크업 가능하면 랭크업)'); }
  else if (has(t, ['막이파괴', '막이 파괴', '화력', '결정력', '뚫', '안경', '머리띠'])) { intent.role = 'Wallbreaker'; u.push('막이 파괴(고화력)'); }
  else if (has(t, ['기점', '스텔스록', '스텔록', '압정', '선봉', '리드'])) { intent.role = 'Fast Support'; u.push('기점 마련(선봉 서포터)'); }
  else if (has(t, ['막이', '받이', '탱커', '탱', '받아', '내구', '물리막이', '특수막이'])) { intent.role = 'Bulky Support'; u.push('막이(받아내는 역할)'); }
  else if (has(t, ['유턴', '볼트체인지', '피벗', '교체 역할'])) { intent.role = 'Bulky Attacker'; u.push('교체 기술로 흐름 잡기'); }

  // 기술·도구·특성 언급
  if (species) {
    const learnable = learnset(speciesId).map((id) => MOVES[id]).filter(Boolean).sort((a, b) => b.ko.length - a.ko.length);
    for (const m of learnable) {
      const key = normalize(m.ko);
      if (key.length >= 2 && n.includes(key) && !intent.lockMoves.some((x) => normalize(MOVES[x].ko).includes(key))) {
        intent.lockMoves.push(m.id);
      }
    }
    intent.lockMoves = intent.lockMoves.slice(0, 4);
    if (intent.lockMoves.length) u.push(`기술 고정: ${intent.lockMoves.map((id) => MOVES[id].ko).join(', ')}`);

    const items = Object.values(ITEMS).sort((a, b) => b.ko.length - a.ko.length);
    for (const it of items) {
      const key = normalize(it.ko);
      if (key.length < 3 || !n.includes(key)) continue;
      if (it.megaStone && !megaFormFor(species, it.id)) continue;
      intent.lockItem = it.id;
      u.push(`도구 고정: ${it.ko}`);
      break;
    }
    if (!intent.lockItem && intent.wantsScarf) { intent.lockItem = 'choicescarf'; }
    if (!intent.lockItem && has(t, ['안경']) && ITEMS.choicespecs) { intent.lockItem = 'choicespecs'; u.push('도구 고정: 구애안경'); }
    if (!intent.lockItem && has(t, ['머리띠']) && ITEMS.choiceband) { intent.lockItem = 'choiceband'; u.push('도구 고정: 구애머리띠'); }

    for (const a of species.abilities) {
      const ab = ABILITIES[findAbility(a)?.id ?? toID(a)];
      if (ab && n.includes(normalize(ab.ko))) { intent.lockAbility = ab.id; u.push(`특성 고정: ${ab.ko}`); }
    }
  }

  // 파티 스타일
  for (const [style, words] of Object.entries(STYLE_WORDS) as [Style, string[]][]) {
    if (has(t, words)) { intent.styles.push(style); u.push(STYLE_KO[style]); }
  }

  // 잡고 싶은 상대
  const targets = findTargets(t, speciesId);
  intent.targets = targets.ids;
  if (targets.names.length) u.push(`특히 대응할 상대: ${targets.names.join(', ')}`);

  return intent;
}

/** 여러 핵심 포켓몬의 의도를 합친 파티 전체 조건 */
export function mergeIntents(intents: Intent[]): { styles: Style[]; targets: string[] } {
  return {
    styles: [...new Set(intents.flatMap((i) => i.styles))],
    targets: [...new Set(intents.flatMap((i) => i.targets))],
  };
}

// ---------- 추천 파티 수정 요청 ----------

export type WantTag = 'hazard' | 'removal' | 'pivot' | 'recovery' | 'priority' | 'scarf' | 'speedControl' | 'setup' | 'physical' | 'special';

export const WANT_TAG_KO: Record<WantTag, string> = {
  hazard: '설치기(스텔스록 등)', removal: '설치기 제거', pivot: '교체 기술(유턴·볼트체인지)', recovery: '회복 기술',
  priority: '선공기', scarf: '구애스카프', speedControl: '스피드 컨트롤', setup: '랭크업 에이스',
  physical: '물리 어태커', special: '특수 어태커',
};

const TAG_WORDS: Record<WantTag, string[]> = {
  hazard: ['스텔스록', '스텔록', '압정', '설치기', '독압정'],
  removal: ['고속스핀', '안개제거', '설치기 제거', '청소'],
  pivot: ['유턴', '볼트체인지', '퀵턴', '교체기', '교체 기술', '피벗'],
  recovery: ['회복'],
  priority: ['선공기', '선제기'],
  scarf: ['스카프'],
  speedControl: ['스피드 컨트롤', '스피드 조절', '전기자석파', '스피드 싸움'],
  setup: ['랭크업', '칼춤', '용의춤', '용춤', '나비춤', '에이스'],
  physical: ['물리 어태커', '물리 공격', '물리형', '물리 딜러'],
  special: ['특수 어태커', '특수 공격', '특수형', '특수 딜러'],
};

export interface Revision {
  /** 지금 파티에서 빼거나 바꿀 포켓몬 (speciesId) */
  remove: string[];
  /** 새로 넣을 포켓몬 */
  add: string[];
  /** 파티에 있으면 좋겠는 타입 */
  types: TypeName[];
  /** 반감 이하로 받아 줄 포켓몬이 필요한 타입 */
  resist: TypeName[];
  /** 효과가 굉장한 공격이 필요한 타입 */
  cover: TypeName[];
  /** 그대로 둘 포켓몬 (요청만 적었을 때 바꾸지 않음) */
  keep: string[];
  /** 메가진화 후보를 원함 */
  wantMega?: boolean;
  tags: WantTag[];
  /** 메가 후보 최대 수 */
  maxMega?: number;
  styles: Style[];
  targets: string[];
  understood: string[];
}

const REMOVE_WORDS = ['빼', '바꿔', '바꾸', '교체', '말고', '대신', '제외', '싫', '없애', '내리'];
const KEEP_WORDS = ['유지', '고정', '남겨', '그대로', '빼지', '바꾸지'];
const ADD_WORDS = ['넣', '추가', '쓰고', '써줘', '써 줘', '포함', '데려'];

/** 추천받은 파티(members)를 고치는 요청글 해석 */
export function parseRevision(text: string, members: TeamMember[]): Revision {
  const r: Revision = { remove: [], add: [], types: [], resist: [], cover: [], keep: [], tags: [], styles: [], targets: [], understood: [] };
  const t = text.trim().replace(/\s+/g, ' ');
  if (!t) return r;
  const n = normalize(t);
  const u = r.understood;
  const inTeam = new Map<string, string>(); // baseSpecies -> speciesId
  for (const m of members) { const s = SPECIES[m.speciesId]; if (s) inTeam.set(s.baseSpecies, m.speciesId); }

  // 포켓몬 이름: 긴 이름부터 (메가 폼 이름 포함)
  const named = new Set<string>();
  const candidates = [...SELECTABLE_SPECIES, ...Object.values(SPECIES).filter((s) => s.mega)].sort((a, b) => b.ko.length - a.ko.length);
  let rest = n;
  for (const s of candidates) {
    const key = normalize(s.ko);
    if (key.length < 2) continue;
    const at = rest.indexOf(key);
    if (at < 0) continue;
    rest = rest.slice(0, at) + '#'.repeat(key.length) + rest.slice(at + key.length);
    const after = n.slice(at + key.length, at + key.length + 10);
    const base = s.baseSpecies;
    if (named.has(base)) continue;
    named.add(base);
    const current = inTeam.get(base);
    if (current && KEEP_WORDS.some((w) => after.includes(normalize(w)))) { r.keep.push(current); u.push(`${s.ko} 유지`); continue; }
    if (current && REMOVE_WORDS.some((w) => after.includes(normalize(w)))) { r.remove.push(current); u.push(`${s.ko} 빼기`); continue; }
    if (!current && ADD_WORDS.some((w) => after.includes(normalize(w)))) {
      const id = s.mega ? (SPECIES[toID(base)]?.id ?? s.id) : s.id;
      r.add.push(id);
      u.push(`${s.ko} 넣기`);
    }
  }

  // 타입: "물 타입 추가" / "땅 약점" "땅 받아"
  // "강철·페어리 타입 약점 찌르기"처럼 여러 타입을 이어 쓴 경우도 처리
  const LIST = '(?:\\s*[·,/와과및]\\s*[가-힣]{1,4})*';
  for (const [type, ko] of Object.entries(TYPE_KO) as [TypeName, string][]) {
    const head = `(?:^|[^가-힣])${ko}${LIST}\\s*(?:타입\\s*)?`;
    if (new RegExp(`${head}(?:에게\\s*|상대로\\s*)?(?:약점\\s*(?:을\\s*)?찌르|잘\\s*들어가|때릴|뚫)`).test(t)) {
      r.cover.push(type); u.push(`${ko} 타입 약점 찌르기`);
    } else if (new RegExp(`${head}(?:기술\\s*)?(?:공격\\s*)?(?:약점|받|견제|막)`).test(t)) {
      r.resist.push(type); u.push(`${ko} 공격을 받아 줄 포켓몬`);
    } else if (new RegExp(`(?:^|[^가-힣])${ko}\\s*(?:타입|포켓몬)`).test(t)) {
      r.types.push(type); u.push(`${ko} 타입 포켓몬`);
    }
  }

  // 역할
  for (const [tag, words] of Object.entries(TAG_WORDS) as [WantTag, string[]][]) {
    if (has(t, words)) { r.tags.push(tag); u.push(WANT_TAG_KO[tag]); }
  }

  // 메가 수
  if (has(t, ['메가 없이', '메가없이', '노메가', '메가 빼', '메가진화 없이', '메가는 빼', '메가 안 ', '메가는 없이'])) { r.maxMega = 0; u.push('메가진화 없이'); }
  else if (/메가(?:진화)?\s*(?:는|은|를|도|가)?\s*(하나|한\s*마리|1\s*마리|1개|1)/.test(t)) { r.maxMega = 1; u.push('메가 후보 1마리'); }
  else if (/메가(?:진화)?\s*(?:는|은|를|도|가)?\s*(둘|두\s*마리|2\s*마리|2)/.test(t)) { r.maxMega = 2; u.push('메가 후보 2마리'); }
  if (r.maxMega !== 0 && /메가(?:진화)?\s*(?:포켓몬)?\s*(?:을|를|도)?\s*(?:하나\s*)?(?:넣|추가|있었|필요)/.test(t)) { r.wantMega = true; u.push('메가진화 후보 추가'); }

  // 파티 스타일·대응 상대 (기존 해석 재사용)
  for (const [style, words] of Object.entries(STYLE_WORDS) as [Style, string[]][]) {
    if (has(t, words)) { r.styles.push(style); u.push(STYLE_KO[style]); }
  }
  const targets = findTargets(t, '');
  r.targets = targets.ids.filter((id) => !r.add.includes(id) && !r.remove.includes(id) && !r.keep.includes(id));
  const tNames = r.targets.map((id) => SPECIES[id]?.ko);
  if (tNames.length) u.push(`특히 대응할 상대: ${tNames.join(', ')}`);
  return r;
}
