// 팀 데이터 모델, 실수치 계산, Showdown 텍스트 가져오기/내보내기.
import {
  ABILITIES, ITEMS, MOVES, NATURES, SPECIES, STAT_IDS, findAbility, findItem, findMove, findNature,
  findSpecies, megaFormFor, type Species, type StatID, type StatsTable,
} from './dex';

export const SP_PER_STAT = 32;
export const SP_TOTAL = 66;

export interface TeamMember {
  speciesId: string;
  itemId?: string;
  abilityId?: string;
  natureId: string;
  /** 스탯 포인트 (능력치당 0~32, 합계 66) */
  sp: StatsTable;
  moveIds: string[];
}

export function emptySp(): StatsTable {
  return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
}

export function newMember(speciesId: string): TeamMember {
  const s = SPECIES[speciesId];
  return {
    speciesId,
    abilityId: s ? findAbility(s.abilities[0])?.id : undefined,
    natureId: 'hardy',
    sp: emptySp(),
    moveIds: [],
  };
}

/** 메가스톤을 지녔으면 메가 폼, 아니면 원래 폼 */
export function battleForm(m: TeamMember): Species | undefined {
  const s = SPECIES[m.speciesId];
  if (!s) return undefined;
  return megaFormFor(s, m.itemId) ?? s;
}

/** Champions 레벨 50 실수치: HP = 종족값+SP+75, 그 외 = (종족값+SP+20)×성격 */
export function calcStat(stat: StatID, base: number, sp: number, natureMult = 1): number {
  if (stat === 'hp') return base + sp + 75;
  const raw = base + sp + 20;
  return Math.floor((raw * Math.round(natureMult * 100)) / 100);
}

export function calcStats(form: Species, m: TeamMember): StatsTable {
  const n = NATURES[m.natureId];
  const out = {} as StatsTable;
  for (const s of STAT_IDS) {
    const mult = n?.plus === s ? 1.1 : n?.minus === s ? 0.9 : 1;
    out[s] = calcStat(s, form.baseStats[s], m.sp[s], mult);
  }
  return out;
}

/** 상대 최속 스피드 (SP 32, 스피드 상승 성격) */
export function maxSpeed(form: Species): number {
  return calcStat('spe', form.baseStats.spe, SP_PER_STAT, 1.1);
}

// ---------- Showdown 텍스트 ----------

export interface ImportResult {
  team: TeamMember[];
  warnings: string[];
}

const STAT_ALIASES: Record<string, StatID> = {
  hp: 'hp', atk: 'atk', def: 'def', spa: 'spa', spd: 'spd', spe: 'spe',
  satk: 'spa', sdef: 'spd', spatk: 'spa', spdef: 'spd',
  '공격': 'atk', '방어': 'def', '특공': 'spa', '특방': 'spd', '스피드': 'spe', 'h': 'hp',
};
const STAT_LABEL: Record<StatID, string> = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };

function parseStats(text: string): Partial<StatsTable> {
  const out: Partial<StatsTable> = {};
  for (const part of text.split('/')) {
    const m = part.trim().match(/^(\d+)\s*(.+)$/);
    if (!m) continue;
    const key = STAT_ALIASES[m[2].trim().toLowerCase().replace(/\s+/g, '')];
    if (key) out[key] = Number(m[1]);
  }
  return out;
}

function parseHeader(line: string) {
  let rest = line;
  let item: string | undefined;
  const at = rest.lastIndexOf('@');
  if (at >= 0) {
    item = rest.slice(at + 1).trim();
    rest = rest.slice(0, at);
  }
  rest = rest.trim().replace(/\s*\((M|F)\)$/, '');
  const nick = rest.match(/^(.*)\s+\(([^()]+)\)$/);
  // 「개굴닌자 (유대변화)」처럼 괄호가 폼 이름이면 통째로, 「별명 (포켓몬)」이면 괄호 안
  if (nick && findSpecies(rest.trim()) && !findSpecies(nick[2].trim())) return { species: rest.trim(), item };
  return { species: (nick ? nick[2] : rest).trim(), item };
}

export function importTeam(text: string): ImportResult {
  const warnings: string[] = [];
  const blocks = text
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length > 0);

  const team: TeamMember[] = [];
  for (const lines of blocks) {
    const head = parseHeader(lines[0]);
    let species = findSpecies(head.species);
    if (species?.mega) species = findSpecies(species.baseSpecies);
    if (!species) {
      warnings.push(`알 수 없는 포켓몬이거나 M-D에서 쓸 수 없는 포켓몬: "${head.species}"`);
      continue;
    }
    const m = newMember(species.id);
    if (head.item) {
      const item = findItem(head.item);
      if (item) m.itemId = item.id;
      else warnings.push(`${species.ko}: 알 수 없거나 Champions에 없는 도구 "${head.item}"`);
    }
    let rawSp: Partial<StatsTable> = {};
    for (const line of lines.slice(1)) {
      const [key, ...restParts] = line.split(':');
      const value = restParts.join(':').trim();
      const k = key.trim().toLowerCase();
      if (line.startsWith('-') || line.startsWith('~')) {
        const name = line.slice(1).trim().replace(/\s*\[.*\]$/, '');
        const mv = findMove(name);
        if (mv) m.moveIds.push(mv.id);
        else warnings.push(`${species.ko}: 알 수 없거나 Champions에 없는 기술 "${name}"`);
      } else if (k === 'ability' || k === '특성') {
        const ab = findAbility(value);
        if (ab) m.abilityId = ab.id;
        else warnings.push(`${species.ko}: 알 수 없는 특성 "${value}"`);
      } else if (k === 'evs' || k === 'sp' || k === '스탯포인트' || k === '노력치') {
        rawSp = { ...rawSp, ...parseStats(value) };
      } else if (/nature$/i.test(line) || /성격$/.test(line)) {
        const nat = findNature(line.replace(/\s*(nature|성격)$/i, '').trim());
        if (nat) m.natureId = nat.id;
      }
    }
    const values = Object.values(rawSp);
    const total = values.reduce((a, b) => a + (b ?? 0), 0);
    const looksLikeEvs = values.some((v) => (v ?? 0) > SP_PER_STAT) || total > SP_TOTAL;
    for (const s of STAT_IDS) {
      const v = rawSp[s] ?? 0;
      m.sp[s] = looksLikeEvs ? Math.min(SP_PER_STAT, Math.round(v / 8)) : v;
    }
    if (looksLikeEvs) warnings.push(`${species.ko}: 노력치(EV) 값으로 보여 스탯 포인트로 환산했습니다 (8 EV ≈ 1 SP).`);
    team.push(m);
  }
  return { team, warnings };
}

export function exportTeam(team: TeamMember[], lang: 'en' | 'ko' = 'en'): string {
  const L = <T extends { name: string; ko: string }>(x: T | undefined, fallback = '') =>
    x ? (lang === 'ko' ? x.ko : x.name) : fallback;
  return team
    .map((m) => {
      const s = SPECIES[m.speciesId];
      const lines: string[] = [];
      let head = L(s, m.speciesId);
      if (m.itemId) head += ` @ ${L(ITEMS[m.itemId], m.itemId)}`;
      lines.push(head);
      if (m.abilityId) lines.push(`${lang === 'ko' ? '특성' : 'Ability'}: ${L(ABILITIES[m.abilityId], m.abilityId)}`);
      lines.push(lang === 'ko' ? '레벨: 50' : 'Level: 50');
      const sp = STAT_IDS.filter((x) => m.sp[x] > 0).map((x) => `${m.sp[x]} ${STAT_LABEL[x]}`);
      if (sp.length) lines.push(`${lang === 'ko' ? 'SP' : 'EVs'}: ${sp.join(' / ')}`);
      const n = NATURES[m.natureId];
      if (n) lines.push(lang === 'ko' ? `${n.ko} 성격` : `${n.name} Nature`);
      for (const id of m.moveIds) lines.push(`- ${L(MOVES[id], id)}`);
      return lines.join('\n');
    })
    .join('\n\n');
}
