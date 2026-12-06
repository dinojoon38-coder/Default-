// 싱글 배틀 데이터(성격·SP 배분·도구·특성·기술 사용률)를 받아 앱에 넣을 요약본을 만듭니다.
// 출처: Pokémon Champions Battle Data (https://championsbattledata.com/) — 표시할 때 출처를 밝혀야 합니다.
//
//   node scripts/fetch-battle-data.mjs [캐시 폴더]
//
// 캐시 폴더에 <showdownId>.csv가 있으면 다시 받지 않습니다. 요청은 하나씩, 간격을 두고 보냅니다.
import fs from 'node:fs';
import path from 'node:path';

const SITE = 'https://championsbattledata.com';
const cacheDir = process.argv[2] ?? path.join(process.cwd(), '.battle-data-cache');
const outFile = path.join(process.cwd(), 'src/data/generated/battle-singles.json');
fs.mkdirSync(cacheDir, { recursive: true });

const TOP = { stat_alignment: 6, stat_points: 6, held_item: 6, ability: 3, move: 10 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toID = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

async function get(url) {
  for (let i = 0; i < 3; i++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'champions-party-builder (personal project)' } });
    if (res.ok) return res;
    if (res.status === 404) return undefined;
    await sleep(1000 * (i + 1));
  }
  return undefined;
}

function parseCsv(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const cols = head.split(',');
  return lines.map((line) => {
    // 이름에 쉼표가 없는 형식 (따옴표 처리만 간단히)
    const cells = line.match(/("[^"]*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, ''));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? '']));
  });
}

const index = await (await get(`${SITE}/api`)).json();
const out = { source: 'Pokémon Champions Battle Data', url: SITE, generatedAt: index.generatedAt, season: index.battleDataFolders?.[0], pokemon: {} };

for (const p of index.pokemon) {
  const entry = p.battleDataCsvs.find((c) => c.format === 'Singles' && !c.daily);
  if (!entry) continue;
  const cache = path.join(cacheDir, `${p.showdownId}.csv`);
  let text;
  if (fs.existsSync(cache) && fs.statSync(cache).size > 0) text = fs.readFileSync(cache, 'utf8');
  else {
    const res = await get(`${SITE}/${entry.path.split('/').map(encodeURIComponent).join('/')}`);
    if (!res) continue;
    text = await res.text();
    fs.writeFileSync(cache, text);
    await sleep(250);
  }
  const rows = parseCsv(text);
  if (!rows.length) continue;
  const pct = (r) => Number(String(r.percentage).replace('%', '')) || 0;
  const by = (cat) => rows.filter((r) => r.category === cat).sort((a, b) => Number(a.rank) - Number(b.rank)).slice(0, TOP[cat]);
  out.pokemon[p.showdownId] = {
    natures: by('stat_alignment').map((r) => [toID(r.name), pct(r)]),
    spreads: by('stat_points').map((r) => [
      Number(r.hp_points) || 0, Number(r.attack_points) || 0, Number(r.defense_points) || 0,
      Number(r.sp_atk_points) || 0, Number(r.sp_def_points) || 0, Number(r.speed_points) || 0, pct(r),
    ]),
    items: by('held_item').map((r) => [toID(r.name), pct(r)]),
    abilities: by('ability').map((r) => [toID(r.name), pct(r)]),
    moves: by('move').map((r) => [toID(r.name), pct(r)]),
  };
}

fs.writeFileSync(outFile, JSON.stringify(out));
console.log(`${Object.keys(out.pokemon).length}마리 → ${outFile}`);
