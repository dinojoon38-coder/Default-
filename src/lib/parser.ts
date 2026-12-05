// Pokémon Showdown 팀 텍스트(paste) 파서 / 내보내기.
import { STAT_IDS, type StatID, type StatsTable } from './data';

export interface TeamMember {
  species: string;
  nickname?: string;
  gender?: 'M' | 'F';
  item?: string;
  ability?: string;
  level: number;
  nature?: string;
  teraType?: string;
  evs: StatsTable;
  ivs: StatsTable;
  moves: string[];
}

const STAT_ALIASES: Record<string, StatID> = {
  hp: 'hp', atk: 'atk', def: 'def', spa: 'spa', spd: 'spd', spe: 'spe',
  satk: 'spa', sdef: 'spd', spatk: 'spa', spdef: 'spd', spc: 'spa', spdf: 'spd',
};

const STAT_LABEL: Record<StatID, string> = {
  hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe',
};

function emptyStats(value: number): StatsTable {
  return { hp: value, atk: value, def: value, spa: value, spd: value, spe: value };
}

function parseStatLine(text: string, base: StatsTable): StatsTable {
  const result = { ...base };
  for (const part of text.split('/')) {
    const m = part.trim().match(/^(\d+)\s+([A-Za-z ]+)$/);
    if (!m) continue;
    const stat = STAT_ALIASES[m[2].toLowerCase().replace(/\s+/g, '')];
    if (stat) result[stat] = Number(m[1]);
  }
  return result;
}

function parseHeader(line: string): Pick<TeamMember, 'species' | 'nickname' | 'gender' | 'item'> {
  let rest = line;
  let item: string | undefined;
  const at = rest.lastIndexOf(' @ ');
  if (at >= 0) {
    item = rest.slice(at + 3).trim();
    rest = rest.slice(0, at);
  }
  rest = rest.trim();

  let gender: 'M' | 'F' | undefined;
  const g = rest.match(/\s*\((M|F)\)$/);
  if (g) {
    gender = g[1] as 'M' | 'F';
    rest = rest.slice(0, g.index).trim();
  }

  let species = rest;
  let nickname: string | undefined;
  const nick = rest.match(/^(.*)\s+\(([^()]+)\)$/);
  if (nick) {
    nickname = nick[1].trim();
    species = nick[2].trim();
  }
  return { species, nickname, gender, item: item || undefined };
}

export function parseTeam(text: string): TeamMember[] {
  const blocks = text
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length > 0);

  return blocks.map((lines) => {
    const member: TeamMember = {
      ...parseHeader(lines[0]),
      level: 50,
      evs: emptyStats(0),
      ivs: emptyStats(31),
      moves: [],
    };
    for (const line of lines.slice(1)) {
      if (line.startsWith('-') || line.startsWith('~')) {
        const move = line.slice(1).trim().replace(/\s*\[.*\]$/, '');
        if (move) member.moves.push(move);
      } else if (/^ability:/i.test(line)) {
        member.ability = line.slice(line.indexOf(':') + 1).trim();
      } else if (/^level:/i.test(line)) {
        member.level = Number(line.slice(line.indexOf(':') + 1).trim()) || 50;
      } else if (/^tera type:/i.test(line)) {
        member.teraType = line.slice(line.indexOf(':') + 1).trim();
      } else if (/^evs:/i.test(line)) {
        member.evs = parseStatLine(line.slice(4), member.evs);
      } else if (/^ivs:/i.test(line)) {
        member.ivs = parseStatLine(line.slice(4), member.ivs);
      } else if (/\snature$/i.test(line)) {
        member.nature = line.replace(/\s*nature$/i, '').trim();
      }
    }
    return member;
  });
}

export function exportTeam(team: TeamMember[]): string {
  return team
    .map((m) => {
      const lines: string[] = [];
      let header = m.nickname ? `${m.nickname} (${m.species})` : m.species;
      if (m.gender) header += ` (${m.gender})`;
      if (m.item) header += ` @ ${m.item}`;
      lines.push(header);
      if (m.ability) lines.push(`Ability: ${m.ability}`);
      if (m.level !== 50) lines.push(`Level: ${m.level}`);
      if (m.teraType) lines.push(`Tera Type: ${m.teraType}`);
      const evs = STAT_IDS.filter((s) => m.evs[s] > 0).map((s) => `${m.evs[s]} ${STAT_LABEL[s]}`);
      if (evs.length) lines.push(`EVs: ${evs.join(' / ')}`);
      if (m.nature) lines.push(`${m.nature} Nature`);
      const ivs = STAT_IDS.filter((s) => m.ivs[s] !== 31).map((s) => `${m.ivs[s]} ${STAT_LABEL[s]}`);
      if (ivs.length) lines.push(`IVs: ${ivs.join(' / ')}`);
      for (const move of m.moves) lines.push(`- ${move}`);
      return lines.join('\n');
    })
    .join('\n\n');
}
