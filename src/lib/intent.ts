// 핵심 포켓몬을 "왜 쓰고 싶은지" 적은 글을 구성 조건으로 바꿉니다.
// 키워드 기반이며, 이해한 내용을 목록으로 돌려줘 화면에 보여 줍니다.
import {
  ABILITIES, ITEMS, MOVES, SELECTABLE_SPECIES, SPECIES, findAbility, learnset, megaFormFor, normalize, toID,
} from './dex';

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
