# 챔피언스 파티 빌더 (레귤레이션 M-D 싱글)

포켓몬 챔피언스 **레귤레이션 M-D 싱글배틀**(6마리 등록, 3마리 선출)용 파티 도구입니다. 화면은 모두 한국어입니다.

## 기능

| 탭 | 하는 일 |
|---|---|
| 파티 자동 구성 | 쓰고 싶은 포켓몬 1~2마리와 (선택) 쓰고 싶은 이유·도구·특성·성격·기술을 넣으면 서로 다른 파티 3개를 만듭니다. 자리마다 고른 이유, 다른 후보, 접어 두는 내구·결정력 상세를 보여 줍니다. |
| 분석·피드백 | 6마리 편집기, 레귤레이션 검사, 피드백, 방어 상성, 공격 범위, 포켓몬별 내구·결정력(접기), 스피드, 사용률 상위권 매치업 |
| 환경 분석 | 시즌 9 싱글 사용률 순위, 상위권의 예상 세트, 자주 보이는 공격 타입, 내 파티와의 유불리, 불리한 상대의 대응 후보, 타입 상성표 |

### 쓰고 싶은 이유 해석 (`src/lib/intent.ts`)
키워드로 역할(에이스·막이 파괴·기점·막이·스카프), 파티 종류(비·쾌청·모래·설경·트릭룸·대면·사이클·굳히기), 잡고 싶은 상대("누리레느 잡으려고"), 기술·도구·특성 이름, 메가 여부를 읽습니다. "사이클보다", "메가 말고" 같은 부정 표현은 거릅니다. 이해한 내용은 입력칸 아래에 바로 보여 줍니다.

### 내구·결정력 (`src/lib/damage.ts`)
- 결정력 = 공격(특공) 실수치 × 위력 × 자속 × 도구·특성 보정
- 물리/특수 내구 = HP × 방어/특방 (돌격조끼 반영)
- 사용률 상위 3마리의 예상 세트와 주고받는 피해 %, 확정·난수 몇 타 (레벨 50 데미지 공식)

### 자동 구성 방식
후보마다 표준 세트를 만든 뒤 다음 점수가 가장 높은 조합을 빔 서치로 찾습니다.
- 약점이 겹치지 않고, 약점마다 받아줄 포켓몬이 있는지 (환경에서 많이 쓰는 공격 타입에 가중치)
- 18타입 모두에게 등배 이상으로 공격할 수 있는지
- 사용률 상위권 각각에 대해 받아주기 · 약점 찌르기 · 먼저 약점 찌르기가 가능한지 (순위가 높을수록 가중치)
- 스텔스록, 교체 기술, 회복, 선공기·스카프, 물리/특수 균형 같은 역할 분담
- 사용률과 Showdown 티어
- 메가 후보는 최대 2마리(2마리를 선호), 같은 포켓몬·같은 도구 금지
- 파티 B·C는 앞선 파티에 나온 포켓몬을 감점해 다른 조합을 찾음

## 데이터

| 데이터 | 출처 |
|---|---|
| 참가 가능 포켓몬, 기술 습득, 도구, 기술 수치, 추천 기술 후보 | Pokémon Showdown `[Gen 9 Champions] BSS Reg M-D` (`data/mods/champions`, 2026-12-03 소스) |
| 한국어 이름 | PokeAPI CSV |
| 사용률 순위 | Yodams(1~15위, 18위), Champions Battle Data(16~17위), 2026-12-04 |

사용률은 앱의 **환경 분석 → 순위 편집**에서 바꿀 수 있고 브라우저에 저장됩니다.

Champions 스탯 규칙: 스탯 포인트(SP)는 능력치당 32, 합계 66. 레벨 50 실수치는 HP = 종족값+SP+75, 그 외 = (종족값+SP+20)×성격.

### 데이터 다시 만들기
```bash
git clone --depth 1 https://github.com/smogon/pokemon-showdown /tmp/ps
# PokeAPI csv (pokemon_species, pokemon_species_names, moves, move_names, items, item_names,
#   abilities, ability_names, natures, nature_names, pokemon_forms, pokemon_form_names)를 한 폴더에 받기
node scripts/build-data.mjs /tmp/ps /tmp/pokeapi-csv
```
Showdown 소스는 실행하지 않고 TypeScript 구문 트리에서 값만 읽습니다.

## 실행
```bash
npm install
npm run dev      # 개발 서버
npm test         # 테스트
npm run build    # 배포용 빌드
```

## 구조
```
scripts/build-data.mjs      데이터 생성
src/data/generated/         생성된 JSON
src/data/usage.ts           사용률 순위
src/lib/dex.ts              데이터 접근, 한/영 이름 검색, 타입 상성, 조사
src/lib/team.ts             팀 모델, 실수치, 팀 텍스트 가져오기/내보내기
src/lib/regulation.ts       M-D 규칙 검사
src/lib/sets.ts             표준 세트 자동 생성
src/lib/analysis.ts         분석·매치업·피드백
src/lib/builder.ts          자동 구성
src/components/             화면
```
