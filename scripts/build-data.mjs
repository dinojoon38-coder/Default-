// 앱에서 쓰는 데이터(JSON)를 생성하는 스크립트.
//
// 사용법:
//   node scripts/build-data.mjs <pokemon-showdown 폴더> <PokeAPI csv 폴더>
//
// - pokemon-showdown: https://github.com/smogon/pokemon-showdown (master)
// - PokeAPI csv:      https://github.com/PokeAPI/pokeapi/tree/master/data/v2/csv
//     pokemon_species, pokemon_species_names, moves, move_names, items, item_names,
//     abilities, ability_names, natures, nature_names, pokemon_forms, pokemon_form_names
//
// Showdown 소스(.ts)는 실행하지 않고 TypeScript 구문 트리에서 값만 읽습니다.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'ts5';

const [, , SD, CSV] = process.argv;
if (!SD || !CSV) {
  console.error('usage: node scripts/build-data.mjs <pokemon-showdown dir> <pokeapi csv dir>');
  process.exit(1);
}
const OUT = path.resolve('src/data/generated');
fs.mkdirSync(OUT, { recursive: true });

const toID = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

// ---------- TypeScript 객체 리터럴 읽기 ----------

function literal(node) {
  if (!node) return undefined;
  switch (node.kind) {
    case ts.SyntaxKind.StringLiteral:
    case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
      return node.text;
    case ts.SyntaxKind.NumericLiteral:
      return Number(node.text);
    case ts.SyntaxKind.TrueKeyword:
      return true;
    case ts.SyntaxKind.FalseKeyword:
      return false;
    case ts.SyntaxKind.NullKeyword:
      return null;
    case ts.SyntaxKind.PrefixUnaryExpression:
      if (node.operator === ts.SyntaxKind.MinusToken) return -literal(node.operand);
      return undefined;
    case ts.SyntaxKind.ArrayLiteralExpression:
      return node.elements.map(literal);
    case ts.SyntaxKind.ObjectLiteralExpression: {
      const obj = {};
      for (const p of node.properties) {
        if (p.kind !== ts.SyntaxKind.PropertyAssignment) continue;
        const key = p.name.text ?? p.name.getText();
        const v = literal(p.initializer);
        if (v !== undefined) obj[key] = v;
      }
      return obj;
    }
    case ts.SyntaxKind.AsExpression:
    case ts.SyntaxKind.SatisfiesExpression:
    case ts.SyntaxKind.ParenthesizedExpression:
      return literal(node.expression);
    default:
      return undefined; // 함수 등은 무시
  }
}

function readTable(file) {
  const full = path.join(SD, file);
  if (!fs.existsSync(full)) return {};
  const src = ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true);
  let table;
  src.forEachChild((n) => {
    if (table || !ts.isVariableStatement(n)) return;
    for (const d of n.declarationList.declarations) {
      if (d.initializer && ts.isObjectLiteralExpression(d.initializer)) table = literal(d.initializer);
    }
  });
  return table ?? {};
}

function merge(base, mod) {
  const out = { ...base };
  for (const [id, v] of Object.entries(mod)) out[id] = { ...(v.inherit ? base[id] : {}), ...v };
  return out;
}

// ---------- PokeAPI csv ----------

function csv(name) {
  const text = fs.readFileSync(path.join(CSV, `${name}.csv`), 'utf8').replace(/\r/g, '');
  const [head, ...rows] = text.split('\n').filter(Boolean);
  const cols = head.split(',');
  return rows.map((line) => {
    const cells = [];
    let cur = '';
    let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return Object.fromEntries(cols.map((c, i) => [c, cells[i]]));
  });
}

const KO = '3';
function koMap(table, nameTable, idCol) {
  const ident = new Map(csv(table).map((r) => [r.id, r.identifier]));
  const out = {};
  for (const r of csv(nameTable)) {
    if (r.local_language_id !== KO) continue;
    const identifier = ident.get(r[idCol]);
    if (identifier && r.name) out[toID(identifier)] = r.name;
  }
  return out;
}

const koSpecies = koMap('pokemon_species', 'pokemon_species_names', 'pokemon_species_id');
const koMoves = koMap('moves', 'move_names', 'move_id');
const koItems = koMap('items', 'item_names', 'item_id');
const koAbilities = koMap('abilities', 'ability_names', 'ability_id');
const koNatures = koMap('natures', 'nature_names', 'nature_id');

const koForms = {};
{
  const ident = new Map(csv('pokemon_forms').map((r) => [r.id, r.identifier]));
  for (const r of csv('pokemon_form_names')) {
    if (r.local_language_id !== KO) continue;
    const id = toID(ident.get(r.pokemon_form_id));
    if (id) koForms[id] = { form: r.form_name, full: r.pokemon_name };
  }
}

const isMegaForme = (forme) => !!forme && forme.split('-').includes('Mega');

const FORME_KO = {
  Bond: '유대변화', F: '암컷', Curly: '젖힌 모습', Droopy: '늘어진 모습', Stretchy: '뻗은 모습',
  Four: '네 식구', Antique: '진품', Blue: '블루 페더', Yellow: '옐로 페더', White: '화이트 페더',
  Alola: '알로라', Galar: '가라르', Hisui: '히스이', Paldea: '팔데아',
  'Paldea-Combat': '팔데아 컴뱃종', 'Paldea-Blaze': '팔데아 블레이즈종', 'Paldea-Aqua': '팔데아 워터종',
};

function speciesKo(sp) {
  const id = toID(sp.name);
  const base = koSpecies[toID(sp.baseSpecies ?? sp.name)] ?? sp.baseSpecies ?? sp.name;
  if (!sp.forme) return koSpecies[id] ?? sp.name;
  const f = koForms[id];
  if (f?.full) return f.full;
  if (f?.form && f.form.startsWith('메가')) return f.form;
  if (isMegaForme(sp.forme)) {
    const rest = sp.forme.split('-').filter((x) => x !== 'Mega');
    const suffix = rest.map((x) => FORME_KO[x] ?? x).join(' ');
    return `메가${base}${suffix ? ` ${suffix}` : ''}`;
  }
  if (f?.form && f.form.includes(base)) return f.form;
  if (FORME_KO[sp.forme]) return `${base} (${FORME_KO[sp.forme]})`;
  if (f?.form) return `${base} (${f.form})`;
  return `${base} (${sp.forme})`;
}

// ---------- Showdown 데이터 ----------

const pokedex = readTable('data/pokedex.ts');
const formatsData = merge(readTable('data/formats-data.ts'), readTable('data/mods/champions/formats-data.ts'));
const learnsets = readTable('data/mods/champions/learnsets.ts');
const moves = merge(readTable('data/moves.ts'), readTable('data/mods/champions/moves.ts'));
const items = merge(readTable('data/items.ts'), readTable('data/mods/champions/items.ts'));
const abilities = merge(readTable('data/abilities.ts'), readTable('data/mods/champions/abilities.ts'));
const natures = readTable('data/natures.ts');
const typechart = readTable('data/typechart.ts');
const randomSets = JSON.parse(fs.readFileSync(path.join(SD, 'data/random-battles/champions/sets.json'), 'utf8'));

// BSS Reg M-D = Flat Rules: -Mythical, -Restricted Legendary
const BANNED_TAGS = ['Mythical', 'Restricted Legendary'];

function isLegal(id) {
  const sp = pokedex[id];
  const fd = formatsData[id] ?? {};
  if (!sp) return false;
  if (fd.isNonstandard || fd.tier === 'Illegal') return false;
  if (sp.isNonstandard && fd.isNonstandard !== null) return false;
  if ((sp.tags ?? []).some((t) => BANNED_TAGS.includes(t))) return false;
  if (sp.battleOnly && !isMegaForme(sp.forme)) return false;
  if (sp.forme === 'Gmax' || sp.forme?.endsWith('-Gmax')) return false;
  return true;
}

const legalItemIds = new Set(
  Object.entries(items).filter(([, it]) => !it.isNonstandard && it.name).map(([id]) => id),
);

function learnsetFor(id) {
  const seen = new Set();
  const out = new Set();
  let cur = id;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const ls = learnsets[cur]?.learnset;
    if (ls) for (const m of Object.keys(ls)) out.add(m);
    const sp = pokedex[cur];
    if (!sp) break;
    // 폼 -> 기본 폼, 진화형 -> 진화 전 (진화 전 기술도 배울 수 있음)
    if (!learnsets[cur]?.learnset || sp.battleOnly || sp.changesFrom) {
      cur = toID(sp.changesFrom ?? sp.battleOnly ?? sp.baseSpecies ?? '');
    } else {
      cur = toID(sp.prevo ?? '');
    }
  }
  return [...out].sort();
}

const speciesOut = {};
const learnsetOut = {};
const usedMoves = new Set();
const usedAbilities = new Set();

for (const [id, sp] of Object.entries(pokedex)) {
  if (!isLegal(id) || !sp.baseStats) continue;
  const fd = formatsData[id] ?? {};
  const abil = Object.values(sp.abilities ?? {});
  abil.forEach((a) => usedAbilities.add(toID(a)));
  const isMega = isMegaForme(sp.forme);
  if (isMega && !legalItemIds.has(toID(sp.requiredItem))) continue;
  speciesOut[id] = {
    name: sp.name,
    ko: speciesKo(sp),
    num: sp.num,
    types: sp.types,
    baseStats: sp.baseStats,
    abilities: abil,
    baseSpecies: sp.baseSpecies ?? sp.name,
    ...(sp.forme ? { forme: sp.forme } : {}),
    ...(isMega ? { mega: true, requiredItem: sp.requiredItem } : {}),
    ...(sp.otherFormes ? { otherFormes: sp.otherFormes.map(toID) } : {}),
    tier: fd.tier ?? '',
    weightkg: sp.weightkg,
  };
  if (!isMega) {
    const ls = learnsetFor(id);
    if (ls.length) {
      learnsetOut[id] = ls;
      ls.forEach((m) => usedMoves.add(m));
    }
  }
}
// 기술 데이터가 없는 외형 폼 제거, 메가 폼만 남고 기본 폼이 빠진 경우 제거
for (const [id, s] of Object.entries(speciesOut)) {
  if (!s.mega && !learnsetOut[id]) delete speciesOut[id];
}
for (const [id, s] of Object.entries(speciesOut)) {
  if (s.mega && !speciesOut[toID(s.baseSpecies)]) delete speciesOut[id];
  if (s.otherFormes) s.otherFormes = s.otherFormes.filter((f) => speciesOut[f]);
}

// 데미지 계산에 필요한 기술 정보
const MOVE_FLAGS = ['punch', 'bite', 'slicing', 'sound', 'pulse', 'bullet'];
function damageFields(m) {
  const out = {};
  const flags = MOVE_FLAGS.filter((f) => m.flags?.[f]);
  if (flags.length) out.flags = flags;
  if (m.multihit !== undefined) out.multihit = m.multihit;
  if (m.multiaccuracy) out.multiaccuracy = true;
  if (m.willCrit) out.willCrit = true;
  if (m.critRatio && m.critRatio > 1) out.critRatio = m.critRatio;
  if (m.recoil || m.hasCrashDamage) out.recoil = true;
  if ((m.secondary && Object.keys(m.secondary).length) || m.secondaries) out.secondary = true;
  if (m.overrideOffensiveStat) out.offStat = m.overrideOffensiveStat;
  if (m.overrideOffensivePokemon) out.offPokemon = m.overrideOffensivePokemon;
  if (m.overrideDefensiveStat) out.defStat = m.overrideDefensiveStat;
  if (m.ignoreDefensive) out.ignoreDefensive = true;
  if (m.ignoreAbility) out.ignoreAbility = true;
  if (m.damage !== undefined) out.damage = m.damage;
  return out;
}

const movesOut = {};
for (const id of usedMoves) {
  const m = moves[id];
  if (!m || m.isNonstandard) continue;
  movesOut[id] = {
    name: m.name,
    ko: koMoves[id] ?? m.name,
    type: m.type,
    category: m.category,
    basePower: m.basePower ?? 0,
    accuracy: m.accuracy === true ? 0 : m.accuracy,
    priority: m.priority ?? 0,
    ...(m.flags?.contact ? { contact: true } : {}),
    ...damageFields(m),
  };
}
for (const id of Object.keys(learnsetOut)) learnsetOut[id] = learnsetOut[id].filter((m) => movesOut[m]);

const itemsOut = {};
for (const id of legalItemIds) {
  const it = items[id];
  itemsOut[id] = {
    name: it.name,
    ko: koItems[id] ?? (it.megaStone ? `${it.name}` : it.name),
    ...(it.megaStone ? { megaStone: it.megaStone } : {}),
  };
}

const abilitiesOut = {};
for (const id of usedAbilities) {
  const a = abilities[id];
  if (a) abilitiesOut[id] = { name: a.name, ko: koAbilities[id] ?? a.name };
}

const naturesOut = {};
for (const [id, n] of Object.entries(natures)) {
  naturesOut[id] = { name: n.name, ko: koNatures[id] ?? n.name, ...(n.plus ? { plus: n.plus, minus: n.minus } : {}) };
}

const TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
const CODE = { 0: 1, 1: 2, 2: 0.5, 3: 0 };
const typeChartOut = {};
for (const def of TYPES) {
  const taken = typechart[toID(def)].damageTaken;
  typeChartOut[def] = Object.fromEntries(TYPES.map((atk) => [atk, CODE[taken[atk]] ?? 1]));
}

const setsOut = {};
for (const [id, entry] of Object.entries(randomSets)) {
  if (!speciesOut[id]) continue;
  setsOut[id] = entry.sets.map((s) => ({
    role: s.role,
    movepool: s.movepool.map(toID).filter((m) => movesOut[m]),
    abilities: s.abilities,
  }));
}

const write = (name, data) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(data));
write('species.json', speciesOut);
write('learnsets.json', learnsetOut);
write('moves.json', movesOut);
write('items.json', itemsOut);
write('abilities.json', abilitiesOut);
write('natures.json', naturesOut);
write('typechart.json', typeChartOut);
write('sets.json', setsOut);

console.log({
  species: Object.keys(speciesOut).length,
  megas: Object.values(speciesOut).filter((s) => s.mega).length,
  learnsets: Object.keys(learnsetOut).length,
  moves: Object.keys(movesOut).length,
  items: Object.keys(itemsOut).length,
  abilities: Object.keys(abilitiesOut).length,
  sets: Object.keys(setsOut).length,
});
