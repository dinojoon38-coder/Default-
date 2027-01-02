// 파티 캡처 사진 → 파티. 사진 읽기는 Claude(sample)가 하고, 여기서는 읽은 결과를 앱 데이터로 바꿉니다.
import {
  ITEMS, NATURES, SPECIES, STAT_IDS, STAT_KO, findAbility, findItem, findMove, findNature, findSpecies, megaStonesFor, megaFormFor, toID,
  type Nature, type Species, type StatID, type StatsTable,
} from './dex';
import { SP_PER_STAT, SP_TOTAL, calcStat, newMember, type TeamMember } from './team';

type StatMap = Partial<Record<StatID, number>>;

/** Claude가 돌려주는 한 마리 */
export interface PhotoMon {
  species?: string;
  /** 사진에 적힌 그대로 (한국어 등) — 못 찾았을 때 안내용 */
  raw?: string;
  item?: string;
  ability?: string;
  nature?: string;
  /** 성격으로 오른 / 내린 능력치 (사진에 색·화살표로만 보일 때) */
  plus?: string;
  minus?: string;
  /** 스탯 포인트 (0~32) */
  sp?: StatMap;
  /** 레벨 50 실수치 */
  stats?: StatMap;
  moves?: string[];
}

export interface PhotoResult {
  name?: string;
  pokemon?: PhotoMon[];
  notes?: string;
}

const STAT_KEYS: Record<string, StatID> = {
  hp: 'hp', h: 'hp', atk: 'atk', attack: 'atk', a: 'atk', def: 'def', defense: 'def', b: 'def',
  spa: 'spa', spatk: 'spa', specialattack: 'spa', c: 'spa', spd: 'spd', spdef: 'spd', specialdefense: 'spd', d: 'spd',
  spe: 'spe', speed: 'spe', s: 'spe',
  '체력': 'hp', '공격': 'atk', '방어': 'def', '특공': 'spa', '특수공격': 'spa', '특방': 'spd', '특수방어': 'spd', '스피드': 'spe',
};
export const statKey = (k: string): StatID | undefined => STAT_KEYS[k.toLowerCase().replace(/[\s._-]/g, '')];

function cleanStats(x: unknown): StatMap {
  const out: StatMap = {};
  if (!x || typeof x !== 'object') return out;
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    const s = statKey(k);
    const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d]/g, ''));
    if (s && Number.isFinite(n) && String(v).trim() !== '') out[s] = Math.round(n);
  }
  return out;
}

const mult = (n: Nature | undefined, s: StatID) => (n?.plus === s ? 1.1 : n?.minus === s ? 0.9 : 1);

/** 실수치에 맞는 가장 작은 SP (없으면 undefined) */
function spFor(form: Species, s: StatID, value: number, n: Nature | undefined): number | undefined {
  for (let sp = 0; sp <= SP_PER_STAT; sp++) if (calcStat(s, form.baseStats[s], sp, mult(n, s)) === value) return sp;
  return undefined;
}

/** 실수치로 SP를 역산. 성격을 모르면 실수치가 맞아떨어지는 성격을 찾음 */
export function spFromStats(form: Species, stats: StatMap, nature?: Nature): { sp: StatsTable; nature?: Nature; exact: boolean } | undefined {
  const given = STAT_IDS.filter((s) => stats[s] !== undefined);
  if (!given.length) return undefined;
  const tryNature = (n: Nature | undefined) => {
    const sp = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } as StatsTable;
    for (const s of given) {
      const v = spFor(form, s, stats[s]!, n);
      if (v === undefined) return undefined;
      sp[s] = v;
    }
    const total = STAT_IDS.reduce((a, s) => a + sp[s], 0);
    return total <= SP_TOTAL ? { sp, total } : undefined;
  };
  if (nature) {
    const r = tryNature(nature);
    if (r) return { sp: r.sp, nature, exact: true };
  }
  // 맞는 성격 중 SP 합계가 가장 큰(=다 쓴) 것 → 보정 없는 성격은 뒤로
  const options = Object.values(NATURES)
    .map((n) => ({ n, r: tryNature(n) }))
    .filter((x): x is { n: Nature; r: { sp: StatsTable; total: number } } => !!x.r)
    .sort((a, b) => b.r.total - a.r.total || Number(!!b.n.plus) - Number(!!a.n.plus));
  if (options.length) return { sp: options[0].r.sp, nature: nature ?? options[0].n, exact: !nature || options[0].n.id === nature.id };
  // 딱 맞는 게 없으면 가장 가까운 값
  const sp = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } as StatsTable;
  for (const s of given) {
    let best = 0;
    let gap = Infinity;
    for (let v = 0; v <= SP_PER_STAT; v++) {
      const d = Math.abs(calcStat(s, form.baseStats[s], v, mult(nature, s)) - stats[s]!);
      if (d < gap) { gap = d; best = v; }
    }
    sp[s] = best;
  }
  return { sp, nature, exact: false };
}

function natureOf(m: PhotoMon): Nature | undefined {
  if (m.nature) {
    const n = findNature(m.nature.replace(/\s*(nature|성격)$/i, '').trim());
    if (n) return n;
  }
  const plus = m.plus ? statKey(m.plus) : undefined;
  const minus = m.minus ? statKey(m.minus) : undefined;
  if (plus && minus) return Object.values(NATURES).find((n) => n.plus === plus && n.minus === minus);
  return undefined;
}

/**
 * 같은 포켓몬의 다른 폼 고르기 (사진에는 「야도킹」처럼 폼 이름이 안 나오는 경우가 많음):
 * 실수치가 딱 맞는 폼 > 특성이 맞는 폼 > 읽은 그대로
 */
function pickForm(sp: Species, raw: PhotoMon): Species {
  if (sp.mega) return sp;
  const forms = Object.values(SPECIES).filter((s) => !s.mega && s.baseSpecies === sp.baseSpecies);
  if (forms.length < 2) return sp;
  const stats = cleanStats(raw.stats);
  const nat = natureOf(raw);
  const ab = raw.ability ? findAbility(String(raw.ability)) : undefined;
  const hasAbility = (f: Species) => !!ab && f.abilities.some((a) => toID(a) === ab.id);
  const score = (f: Species) => {
    let v = f.id === sp.id ? 1 : 0;
    if (hasAbility(f)) v += f.abilities.length === 1 ? 4 : 2; // 「유대변화」처럼 그 특성 전용 폼이면 더 높게
    if (Object.keys(stats).length && spFromStats(f, stats, nat)?.exact) v += 4;
    return v;
  };
  return forms.reduce((best, f) => (score(f) > score(best) ? f : best), sp);
}

/** 읽은 결과 → 파티 */
export function membersFromPhoto(data: PhotoResult | PhotoMon[] | unknown): { team: TeamMember[]; warnings: string[]; name?: string } {
  const root = (Array.isArray(data) ? { pokemon: data } : (data ?? {})) as PhotoResult;
  const list = Array.isArray(root.pokemon) ? root.pokemon.slice(0, 6) : [];
  const warnings: string[] = [];
  const team: TeamMember[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const label = String(raw.raw || raw.species || '?');
    let sp = raw.species ? findSpecies(String(raw.species)) : undefined;
    if (!sp && raw.raw) sp = findSpecies(String(raw.raw));
    if (!sp) { warnings.push(`알아보지 못했거나 M-D에서 쓸 수 없는 포켓몬: "${label}"`); continue; }
    if (team.some((t) => SPECIES[t.speciesId]?.baseSpecies === sp!.baseSpecies)) { warnings.push(`${sp.ko}: 같은 포켓몬이 두 번 읽혀서 하나만 넣었어요.`); continue; }
    sp = pickForm(sp, raw);
    const megaForm = sp.mega ? sp : undefined;
    const base = sp.mega ? findSpecies(sp.baseSpecies) ?? sp : sp;
    const m = newMember(base.id);
    const ko = base.ko;

    if (raw.item) {
      const it = findItem(String(raw.item));
      if (it) m.itemId = it.id;
      else warnings.push(`${ko}: 도구 "${raw.item}"을(를) 찾지 못했어요.`);
    }
    if (megaForm && !megaFormFor(base, m.itemId)) {
      const stone = megaStonesFor(base).find((st) => megaFormFor(base, st.id)?.id === megaForm.id);
      if (stone) m.itemId = stone.id;
    }
    if (raw.ability) {
      const ab = findAbility(String(raw.ability));
      if (ab) m.abilityId = ab.id;
      else warnings.push(`${ko}: 특성 "${raw.ability}"을(를) 찾지 못해 기본 특성으로 넣었어요.`);
    }
    const nat = natureOf(raw);
    if (nat) m.natureId = nat.id;

    const moves = Array.isArray(raw.moves) ? raw.moves : [];
    for (const mv of moves.slice(0, 4)) {
      const f = findMove(String(mv));
      if (f && !m.moveIds.includes(f.id)) m.moveIds.push(f.id);
      else if (!f) warnings.push(`${ko}: 기술 "${mv}"을(를) 찾지 못했어요.`);
    }

    const spIn = cleanStats(raw.sp);
    const statsIn = cleanStats(raw.stats);
    if (Object.keys(spIn).length) {
      for (const s of STAT_IDS) m.sp[s] = Math.max(0, Math.min(SP_PER_STAT, spIn[s] ?? 0));
      const total = STAT_IDS.reduce((a, s) => a + m.sp[s], 0);
      if (total > SP_TOTAL) warnings.push(`${ko}: 읽은 SP 합계가 ${total}로 ${SP_TOTAL}을 넘어요. 확인해 주세요.`);
    } else if (Object.keys(statsIn).length) {
      // 사진에는 메가진화 전 능력치가 나오는 게 보통 → 기본 폼 먼저, 안 맞으면 메가 폼
      const forms = [base, megaFormFor(base, m.itemId)].filter((x): x is Species => !!x);
      let r = spFromStats(forms[0], statsIn, nat);
      if (!r?.exact && forms[1]) {
        const r2 = spFromStats(forms[1], statsIn, nat);
        if (r2?.exact) r = r2;
      }
      if (r) {
        m.sp = r.sp;
        if (r.nature && !nat) { m.natureId = r.nature.id; warnings.push(`${ko}: 성격이 안 보여서 능력치로 ${r.nature.ko}(으)로 추정했어요.`); }
        if (!r.exact) warnings.push(`${ko}: 능력치가 딱 맞는 SP 배분이 없어 가장 가까운 값으로 넣었어요. 확인해 주세요.`);
      }
    } else {
      warnings.push(`${ko}: SP나 능력치가 안 보여서 SP는 비워 뒀어요.`);
    }
    if (!nat && !Object.keys(statsIn).length) warnings.push(`${ko}: 성격이 안 보여서 기본값(${NATURES[m.natureId]?.ko ?? m.natureId})으로 넣었어요.`);
    if (m.moveIds.length < 4) warnings.push(`${ko}: 기술을 ${m.moveIds.length}개만 읽었어요.`);
    team.push(m);
  }
  const items = team.map((t) => t.itemId).filter(Boolean);
  const dup = items.filter((x, i) => items.indexOf(x) !== i);
  for (const d of new Set(dup)) warnings.push(`같은 도구(${ITEMS[d]?.ko ?? d})가 여러 마리에 있어요. 레귤레이션에서는 1개만 지닐 수 있어요.`);
  const name = typeof root.name === 'string' && root.name.trim() ? root.name.trim().slice(0, 40) : undefined;
  return { team, warnings, name };
}

const statList = STAT_IDS.map((s) => `${s}(${STAT_KO[s]})`).join(', ');

/** Claude에게 보낼 지시문 */
export function photoPrompt(count: number): string {
  return [
    `These ${count > 1 ? `${count} images are screenshots` : 'image is a screenshot'} of ONE team in the game Pokémon Champions (level 50 singles; Korean, Japanese or English UI).`,
    'A team may be spread over several screenshots (summary screen plus per-Pokémon detail screens): merge them, one entry per Pokémon, at most 6, in team order.',
    'For each Pokémon read what is visible and give standard ENGLISH names as Pokémon Showdown writes them (e.g. "Garchomp", "Choice Scarf", "Rough Skin", "Earthquake"). If it is clearly Mega-evolved, use the Mega name (e.g. "Garchomp-Mega").',
    'Also copy the on-screen species name exactly into "raw". The screen often shows only the base name for regional or special forms: decide the form from the type icons next to the name and the ability (e.g. 야도킹 with Poison and Psychic icons is "Slowking-Galar"; 개굴닌자 with 유대변화 is "Greninja-Bond").',
    'In the status view each stat row shows the actual stat value and then the SP (the number after the bar). A red up-arrow next to a stat name marks the stat the nature raises, a blue down-arrow the one it lowers: give them as "plus" and "minus" when the nature name is not written.',
    `Stats: Champions uses Stat Points (SP, 0-32 per stat, at most 66 total). Put SP numbers in "sp" and actual stat values in "stats" (give both when both are visible). Stat keys: ${statList}.`,
    'Nature: give its English name if shown. If only shown by colored stat names or arrows, give "plus" and "minus" with the stat keys instead.',
    'Leave out any field you cannot read. Do not guess moves, items or numbers that are not visible.',
    'Reply with only JSON of this shape:',
    '{"name": "short team name if one is shown, else omit", "pokemon": [{"species": "Garchomp", "raw": "한카리아스", "item": "Choice Scarf", "ability": "Rough Skin", "nature": "Jolly", "sp": {"hp": 2, "atk": 32, "spe": 32}, "moves": ["Earthquake", "Outrage", "Stone Edge", "Fire Fang"]}], "notes": "anything unclear, in Korean"}',
  ].join('\n');
}
