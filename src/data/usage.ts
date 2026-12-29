// 싱글배틀 사용률 순위 (시즌 9 · 레귤레이션 M-D).
// 앱 안의 "사용률 편집"에서 바꾼 목록이 있으면 그것이 우선합니다.
export interface UsageSnapshot {
  label: string;
  snapshot: string;
  sources: { name: string; url: string; note: string }[];
  /** 순위 순서의 포켓몬 id */
  ranking: string[];
}

export const USAGE_MD: UsageSnapshot = {
  label: '시즌 9 · M-D 싱글 사용률',
  snapshot: '2026-12-29',
  sources: [
    { name: 'Champions Battle Data', url: 'https://championsbattledata.com/rankings/most-used-singles/', note: '1~30위 (12/29 14:15 UTC 집계)' },
    { name: 'Yodams', url: 'https://pokemon.yodams.com/en/stats/single', note: '교차 확인 (12/29 03:00 집계)' },
  ],
  ranking: [
    'primarina', 'garchomp', 'golisopod', 'salamence', 'heatran',
    'archaludon', 'meowscarada', 'dragonite', 'hippowdon', 'latios',
    'lucario', 'mimikyu', 'corviknight', 'rillaboom', 'basculegion',
    'charizard', 'gengar', 'metagross', 'latias', 'gyarados',
    'gholdengo', 'gliscor', 'regieleki', 'greninjabond', 'cinderace',
    'baxcalibur', 'dondozo', 'aegislash', 'rotomwash', 'rotomheat',
  ],
};
