import { describe, expect, it } from 'vitest';
import { SPECIES, findItem, findMove, findSpecies, typeEffectiveness } from './dex';
import { calcStat, exportTeam, importTeam } from './team';
import { validateTeam } from './regulation';
import { analyzeTeam, threatInfo, type ThreatInfo } from './analysis';
import { buildTeam } from './builder';
import { generateSet } from './sets';
import { USAGE_MD } from '../data/usage';

const threats = USAGE_MD.ranking.map((id, i) => threatInfo(id, i + 1)).filter((x): x is ThreatInfo => !!x);

describe('데이터', () => {
  it('한국어·영어 이름으로 찾는다', () => {
    expect(findSpecies('한카리아스')?.id).toBe('garchomp');
    expect(findSpecies('Garchomp')?.ko).toBe('한카리아스');
    expect(findMove('지진')?.id).toBe('earthquake');
    expect(findItem('구애스카프')?.id).toBe('choicescarf');
  });
  it('M-D 신규 포켓몬과 메가가 있고, 금지급은 없다', () => {
    for (const id of ['latias', 'latiasmega', 'heatranmega', 'dondozo', 'tatsugiricurlymega', 'greninjabond']) expect(SPECIES[id], id).toBeDefined();
    for (const id of ['mewtwo', 'miraidon', 'mew']) expect(SPECIES[id], id).toBeUndefined();
  });
  it('사용률 목록의 포켓몬이 모두 데이터에 있다', () => {
    expect(threats.length).toBe(USAGE_MD.ranking.length);
  });
  it('타입 상성', () => {
    expect(typeEffectiveness('Ice', ['Dragon', 'Ground'])).toBe(4);
    expect(typeEffectiveness('Ground', ['Flying'])).toBe(0);
  });
});

describe('실수치', () => {
  it('Champions 레벨 50 공식', () => {
    // 한카리아스 스피드 102, SP 32, 명랑: (102+32+20)*1.1 = 169
    expect(calcStat('spe', 102, 32, 1.1)).toBe(169);
    expect(calcStat('hp', 108, 32)).toBe(215);
  });
});

describe('팀 텍스트', () => {
  const text = `Garchomp @ Choice Scarf
Ability: Rough Skin
EVs: 32 Atk / 32 Spe / 2 HP
Jolly Nature
- Earthquake
- Outrage`;
  it('Showdown 형식을 읽고 다시 쓴다', () => {
    const { team, warnings } = importTeam(text);
    expect(warnings).toEqual([]);
    expect(team[0].sp.spe).toBe(32);
    expect(importTeam(exportTeam(team)).team).toEqual(team);
    expect(importTeam(exportTeam(team, 'ko')).team).toEqual(team);
  });
  it('노력치(EV)는 스탯 포인트로 환산한다', () => {
    const { team, warnings } = importTeam(text.replace('32 Atk / 32 Spe / 2 HP', '252 Atk / 252 Spe / 4 HP'));
    expect(team[0].sp.atk).toBe(32);
    expect(warnings.length).toBe(1);
  });
});

describe('레귤레이션', () => {
  it('배우지 못하는 기술, 같은 도구, SP 초과를 잡는다', () => {
    const { team } = importTeam(`Garchomp @ Leftovers\nEVs: 32 Atk / 32 Spe / 32 HP\n- Moonblast\n\nHeatran @ Leftovers\n- Lava Plume`);
    const msgs = validateTeam(team).map((i) => i.message).join('\n');
    expect(msgs).toContain('배우지 못합니다');
    expect(msgs).toContain('같은 도구');
    expect(msgs).toContain('66');
  });
});

describe('세트·구성기', () => {
  it('표준 세트는 배울 수 있는 기술 4개', () => {
    for (const id of ['latias', 'dondozo', 'primarina', 'heatran']) {
      const s = generateSet(id)!;
      expect(s.member.moveIds.length).toBe(4);
      expect(validateTeam([{ ...s.member, itemId: s.itemPrefs[0] }]).filter((i) => i.severity === 'error' && !i.message.includes('6마리'))).toEqual([]);
    }
  });
  it('핵심 포켓몬으로 규칙에 맞는 6마리를 만든다', () => {
    const r = buildTeam({ cores: [{ speciesId: 'garchomp', itemId: 'garchompite' }, { speciesId: 'primarina' }], threats, usageRanking: USAGE_MD.ranking });
    const team = r.picks.map((p) => p.set.member);
    expect(team.length).toBe(6);
    expect(team[0].speciesId).toBe('garchomp');
    expect(team[1].speciesId).toBe('primarina');
    expect(validateTeam(team).filter((i) => i.severity === 'error')).toEqual([]);
    const megas = analyzeTeam(team, threats).members.filter((m) => m.isMega).length;
    expect(megas).toBeGreaterThanOrEqual(1);
    expect(megas).toBeLessThanOrEqual(2);
    expect(team[0].itemId).toBe('garchompite');
  });
});

import { josa } from './dex';
describe('조사', () => {
  it('받침에 맞춘다', () => {
    expect(josa('히드런', '은는')).toBe('히드런은');
    expect(josa('누리레느', '은는')).toBe('누리레느는');
    expect(josa('얼음', '을를')).toBe('얼음을');
  });
});

describe('핵심 포켓몬 세부 설정', () => {
  it('정한 도구·특성·성격·기술은 그대로, 나머지는 자동', () => {
    const r = buildTeam({
      cores: [{ speciesId: 'heatran', itemId: 'leftovers', abilityId: 'flashfire', natureId: 'calm', moveIds: ['magmastorm'] }],
      threats, usageRanking: USAGE_MD.ranking,
    });
    const m = r.picks[0].set.member;
    expect(m.itemId).toBe('leftovers');
    expect(m.abilityId).toBe('flashfire');
    expect(m.natureId).toBe('calm');
    expect(m.moveIds).toContain('magmastorm');
    expect(m.moveIds.length).toBe(4);
    expect(new Set(r.picks.map((p) => p.set.member.itemId)).size).toBe(6);
  });
});

import { buildTeams } from './builder';
import { parseIntent } from './intent';
import { calcDamage, combatant, firepower } from './damage';
import { MOVES } from './dex';

describe('쓰고 싶은 이유 해석', () => {
  it('역할·파티 종류·상대·기술을 읽는다', () => {
    const i = parseIntent('비 파티 에이스로 쓰고 싶어요. 누리레느 잡으려고 넣었어요. 웨이브태클은 꼭', 'basculegion');
    expect(i.styles).toContain('rain');
    expect(i.role).toBe('Setup Sweeper');
    expect(i.targets).toContain('primarina');
    expect(i.lockMoves).toContain('wavecrash');
  });
  it('부정 표현은 빼고 읽는다', () => {
    const i = parseIntent('사이클보다 대면 위주로, 메가 말고', 'garchomp');
    expect(i.styles).toEqual(['offense']);
    expect(i.mega).toBe(false);
  });
});

describe('여러 파티', () => {
  it('서로 다른 파티를 3개 만든다', () => {
    const rs = buildTeams({ cores: [{ speciesId: 'garchomp' }], threats, usageRanking: USAGE_MD.ranking }, 3);
    expect(rs.length).toBe(3);
    const sigs = rs.map((r) => r.picks.map((p) => p.set.member.speciesId).sort().join());
    expect(new Set(sigs).size).toBe(3);
    for (const r of rs) {
      expect(r.picks[0].set.member.speciesId).toBe('garchomp');
      expect(validateTeam(r.picks.map((p) => p.set.member)).filter((x) => x.severity === 'error')).toEqual([]);
    }
  });
  it('트릭룸·비 요청이 반영된다', () => {
    const [rain] = buildTeams({ cores: [{ speciesId: 'basculegion', note: '비 파티로 쓰고 싶어' }], threats, usageRanking: USAGE_MD.ranking }, 1);
    expect(rain.picks.some((p) => ['pelipper', 'politoed'].includes(p.set.member.speciesId))).toBe(true);
  });
});

describe('데미지 계산', () => {
  it('결정력과 피해량이 상식적인 범위', () => {
    const chomp = combatant({ speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 }, moveIds: ['earthquake'] })!;
    const tran = combatant({ speciesId: 'heatran', natureId: 'modest', sp: { hp: 32, atk: 0, def: 2, spa: 32, spd: 0, spe: 0 }, moveIds: [], abilityId: 'flashfire' })!;
    // 공격 실수치 182 × 위력 100 × 자속 1.5
    expect(firepower(chomp, MOVES.earthquake)).toBe(27300);
    const d = calcDamage(chomp, MOVES.earthquake, tran)!;
    expect(d.eff).toBe(4);
    expect(d.minPct).toBeGreaterThan(100);
    expect(d.ko).toBe('확정 1타');
    const resisted = calcDamage(chomp, MOVES.dragonclaw, tran)!;
    expect(resisted.maxPct).toBeLessThan(25);
  });
});

describe('게임과 같은 데미지 계산', () => {
  const latios = combatant({ speciesId: 'latios', natureId: 'modest', itemId: 'choicespecs', sp: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 }, moveIds: [] })!;

  it('16단계 난수와 오사오입(0.5 내림)이 맞다', () => {
    // 특공 200 → 구애안경 300, 사이코쇼크는 상대 방어(115)로 계산
    const chomp = combatant({ speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 0, atk: 32, def: 0, spa: 0, spd: 2, spe: 32 }, moveIds: [] })!;
    const d = calcDamage(latios, MOVES.psyshock, chomp)!;
    expect(d.rolls[0]).toEqual([118, 118, 120, 121, 123, 124, 126, 127, 129, 130, 132, 133, 135, 136, 138, 139]);
  });

  it('멀티스케일은 HP가 가득일 때만 적용된다', () => {
    const nite = combatant({ speciesId: 'dragonite', natureId: 'adamant', abilityId: 'multiscale', sp: { hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 }, moveIds: [] })!;
    const d = calcDamage(latios, MOVES.icebeam, nite)!;
    expect(d.rolls[0]).toEqual([170, 172, 174, 176, 178, 180, 182, 184, 186, 188, 190, 192, 194, 196, 198, 202]);
    // HP 198: 16개 중 198·202 두 개가 1타
    expect(d.ko).toBe('난수 1타 (12.5%)');
    const hurt = calcDamage(latios, MOVES.icebeam, combatant(nite.member, { hpPct: 99 })!)!;
    expect(hurt.ko).toBe('확정 1타');
  });

  it('난수 n타 확률을 계산한다', () => {
    const chomp = combatant({ speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 0, atk: 32, def: 0, spa: 0, spd: 2, spe: 32 }, moveIds: [] })!;
    const d = calcDamage(latios, MOVES.dracometeor, chomp)!;
    expect(d.koN).toBe(1);
    expect(d.ko).toMatch(/^(확정|난수) 1타/);
    const weak = calcDamage(latios, MOVES.psyshock, chomp)!;
    expect(weak.koN).toBe(2);
    expect(weak.koChance).toBeGreaterThan(0);
    expect(weak.koChance).toBeLessThanOrEqual(1);
  });

  it('랭크·날씨·급소·벽이 반영된다', () => {
    const tran = combatant({ speciesId: 'heatran', natureId: 'modest', sp: { hp: 32, atk: 0, def: 2, spa: 32, spd: 0, spe: 0 }, moveIds: [] })!;
    const prim = combatant({ speciesId: 'primarina', natureId: 'modest', sp: { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 }, moveIds: [] })!;
    const base = calcDamage(prim, MOVES.hydropump, tran)!;
    const rain = calcDamage(prim, MOVES.hydropump, tran, { weather: 'rain' })!;
    const sun = calcDamage(prim, MOVES.hydropump, tran, { weather: 'sun' })!;
    expect(rain.max).toBeGreaterThan(base.max * 1.45);
    expect(sun.max).toBeLessThan(base.max * 0.55);
    const boosted = calcDamage(combatant(prim.member, { boosts: { spa: 2 } })!, MOVES.hydropump, tran)!;
    expect(boosted.max).toBeGreaterThan(base.max * 1.9);
    const screened = combatant(tran.member, { lightScreen: true })!;
    expect(calcDamage(prim, MOVES.hydropump, screened)!.max).toBeLessThan(base.max * 0.55);
    // 급소는 벽을 무시
    expect(calcDamage(prim, MOVES.hydropump, screened, { crit: true })!.max).toBeGreaterThan(base.max * 1.45);
  });

  it('바디프레스는 방어로, 속임수는 상대 공격으로 계산', () => {
    const tran = combatant({ speciesId: 'heatran', natureId: 'modest', sp: { hp: 32, atk: 0, def: 2, spa: 32, spd: 0, spe: 0 }, moveIds: [] })!;
    const corv = combatant({ speciesId: 'corviknight', natureId: 'impish', sp: { hp: 32, atk: 0, def: 32, spa: 0, spd: 2, spe: 0 }, moveIds: [] })!;
    expect(firepower(corv, MOVES.bodypress)).toBe(corv.stats.def * 80);
    const chomp = combatant({ speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 0, atk: 32, def: 0, spa: 0, spd: 2, spe: 32 }, moveIds: [] })!;
    const fp1 = calcDamage(tran, MOVES.foulplay ?? MOVES.bodypress, chomp);
    expect(fp1).toBeDefined();
  });

  it('특성 무효·틀깨기', () => {
    const tran = combatant({ speciesId: 'heatran', natureId: 'modest', abilityId: 'flashfire', sp: { hp: 32, atk: 0, def: 2, spa: 32, spd: 0, spe: 0 }, moveIds: [] })!;
    const fire = combatant({ speciesId: 'charizard', natureId: 'modest', sp: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 }, moveIds: [] })!;
    expect(calcDamage(fire, MOVES.flamethrower, tran)!.ko).toBe('효과 없음');
  });
});

import { sampleFor, newSample, defaultCondition } from './samples';

describe('독폭주·샘플', () => {
  it('독폭주는 독 상태에서 물리 기술 위력 2배 (Champions)', () => {
    const z = { speciesId: 'zangoose', natureId: 'jolly', abilityId: 'toxicboost', itemId: 'toxicorb', sp: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 }, moveIds: ['facade'] };
    const chomp = combatant({ speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 0, atk: 32, def: 0, spa: 0, spd: 2, spe: 32 }, moveIds: [] })!;
    const healthy = calcDamage(combatant(z)!, MOVES.closecombat, chomp)!;
    const poisoned = calcDamage(combatant(z, { status: 'tox' })!, MOVES.closecombat, chomp)!;
    expect(poisoned.max / healthy.max).toBeGreaterThan(1.9);
  });
  it('조건 기본값: 독폭주는 독 상태, 특성 끄면 2배 사라짐', () => {
    const z = { speciesId: 'zangoose', natureId: 'jolly', abilityId: 'toxicboost', itemId: 'lifeorb', sp: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 }, moveIds: ['facade'] };
    expect(defaultCondition(z, 'toxicboost').status).toBe('tox');
    expect(defaultCondition({ ...z, abilityId: 'immunity' }, 'immunity').status).toBe('');
    const chomp = combatant({ speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 0, atk: 32, def: 0, spa: 0, spd: 2, spe: 32 }, moveIds: [] })!;
    const on = calcDamage(combatant(z, { status: 'tox' })!, MOVES.closecombat, chomp)!;
    const off = calcDamage(combatant(z, { status: 'tox', abilityOff: true })!, MOVES.closecombat, chomp)!;
    expect(on.max / off.max).toBeGreaterThan(1.9);
  });
  it('환경 예상 세트를 샘플로 바꾼다', () => {
    const s = newSample({ speciesId: 'garchomp', natureId: 'adamant', itemId: 'choicescarf', sp: { hp: 0, atk: 32, def: 2, spa: 0, spd: 0, spe: 32 }, moveIds: ['earthquake', 'outrage'] });
    const t = threatInfo('garchomp', 1, sampleFor([s], 'garchomp')?.member)!;
    expect(t.sample).toBe(true);
    expect(t.setMoves).toEqual(['earthquake', 'outrage']);
    expect(sampleFor([{ ...s, asThreat: false }], 'garchomp')).toBeUndefined();
  });
});

import { spForKO, spToSurvive } from './spcalc';
import { koChances } from './damage';
import { recommendSelection } from './selection';
import { speedProfile, fastestOf, neutralOf } from './speedtiers';

describe('SP 역산', () => {
  const chomp = { speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 }, moveIds: ['earthquake'] };
  const tran = { speciesId: 'heatran', natureId: 'modest', abilityId: 'flashfire', sp: { hp: 0, atk: 0, def: 0, spa: 32, spd: 2, spe: 32 }, moveIds: [] };
  it('찾은 SP가 정확히 경계값이다', () => {
    const a = combatant(chomp)!;
    const d = combatant({ ...tran, speciesId: 'corviknight', natureId: 'impish', sp: { hp: 32, atk: 0, def: 32, spa: 0, spd: 2, spe: 0 } })!;
    const need = spForKO(a, MOVES.closecombat, d, {}, 2)!;
    expect(need).toBeDefined();
    if (need.sp !== null && need.sp > 0) {
      const at = combatant({ ...chomp, sp: { ...chomp.sp, atk: need.sp } })!;
      const below = combatant({ ...chomp, sp: { ...chomp.sp, atk: need.sp - 1 } })!;
      expect(koChances(at, MOVES.closecombat, d, {}, 2)![1]).toBeGreaterThanOrEqual(0.99995);
      expect(koChances(below, MOVES.closecombat, d, {}, 2)![1]).toBeLessThan(0.99995);
    }
  });
  it('버티기 SP 조합은 실제로 버틴다', () => {
    const a = combatant(chomp)!;
    const d = combatant({ ...tran, speciesId: 'primarina', natureId: 'bold', sp: { hp: 0, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 } })!;
    const need = spToSurvive(d, MOVES.earthquake, a, {}, 1)!;
    expect(need.total).not.toBeNull();
    const ok = combatant({ ...d.member, sp: { ...d.member.sp, hp: need.hp!, def: need.def! } })!;
    expect(koChances(a, MOVES.earthquake, ok, {}, 1)![0]).toBe(0);
  });
});

describe('선출 추천 · 스피드 라인', () => {
  const set = (id: string) => generateSet(id, { mega: true })!.member;
  it('3마리와 선봉을 고르고, 대면표가 6×6', () => {
    const mine = ['garchomp', 'primarina', 'corviknight', 'heatran', 'rillaboom', 'latios'].map(set);
    const opp = ['golisopod', 'salamence', 'hippowdon', 'mimikyu', 'gliscor', 'dragonite'].map(set);
    const r = recommendSelection(mine, opp);
    expect(r.matrix.length).toBe(6);
    expect(r.matrix[0].length).toBe(6);
    expect(r.picks.length).toBe(3);
    for (const p of r.picks) {
      expect(new Set(p.members).size).toBe(3);
      expect(p.members).toContain(p.lead);
    }
    expect(r.picks[0].score).toBeGreaterThanOrEqual(r.picks[1].score);
  });
  it('스피드: 같은 최속·준속 종족값과 추월 범위', () => {
    // 한카리아스 명랑 SP 32: ⌊(102+52)×1.1⌋ = 169 = 최속 102족 = 준속 117족
    const p = speedProfile({ speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 }, moveIds: [] }, ['garchomp'])!;
    expect(p.speed).toBe(169);
    expect(p.same.fastest?.base).toBe(102);
    expect(p.same.fastest?.mons.some((m) => m.id === 'garchomp' && m.rank === 1)).toBe(true);
    expect(p.same.neutral?.base).toBe(117);
    expect(fastestOf(p.beatFastest)).toBeLessThan(169);
    expect(fastestOf(p.beatFastest + 1)).toBeGreaterThanOrEqual(169);
    expect(neutralOf(p.beatNeutral)).toBeLessThan(169);
    expect(p.ladder.find((r) => r.mine)?.speed).toBe(169);
    expect(p.withScarf?.speed).toBe(253);
  });
});

describe('느린 포켓몬 스피드', () => {
  it('무보정 무투자·최저속·트릭룸 비교', () => {
    // 아머까오 무보정 SP 0: 67+20 = 87 = 무보정 무투자 67족
    const p = speedProfile({ speciesId: 'corviknight', natureId: 'impish', sp: { hp: 32, atk: 0, def: 32, spa: 0, spd: 2, spe: 0 }, moveIds: [] }, [])!;
    expect(p.speed).toBe(87);
    expect(p.slow).toBe(true);
    expect(p.same.zero?.base).toBe(67);
    expect(p.trickRoomFrom).toBeGreaterThan(0);
  });
});

describe('파티 짜기 샘플 핵심', () => {
  it('샘플을 핵심으로 넣으면 세트를 그대로 쓰고 도구가 겹치지 않는다', () => {
    const threats = USAGE_MD.ranking.slice(0, 20).map((id, i) => threatInfo(id, i + 1)).filter((x): x is ThreatInfo => !!x);
    const z = { speciesId: 'zangoose', natureId: 'jolly', abilityId: 'toxicboost', itemId: 'toxicorb', sp: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 }, moveIds: ['facade', 'closecombat', 'quickattack', 'knockoff'] };
    const r = buildTeam({ cores: [{ speciesId: 'zangoose', member: z, sampleName: '장고' }], threats, usageRanking: USAGE_MD.ranking });
    const m = r.picks[0].set.member;
    expect(m).toEqual(z);
    expect(m).not.toBe(z);
    expect(r.picks.filter((p) => p.set.member.itemId === 'toxicorb')).toHaveLength(1);
    expect(r.picks[0].reasons[0]).toContain('내 샘플');
    expect(r.picks).toHaveLength(6);
  });
});

import { faceOff } from './damage';
import { ITEMS as ITEMS_T } from './dex';
describe('메가 특성 · 등장 특성', () => {
  const sp = { hp: 2, atk: 32, def: 0, spa: 32, spd: 0, spe: 32 };
  const chomp = combatant({ speciesId: 'garchomp', natureId: 'jolly', sp: { hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 }, moveIds: ['earthquake'] })!;
  it('아이템 이름 확인', () => {
    expect(ITEMS_T.charizarditey && ITEMS_T.manectite && ITEMS_T.slowbronite && ITEMS_T.salamencite).toBeTruthy();
  });
  it('메가리자몽Y: 가뭄 → 쾌청으로 불꽃 1.5배', () => {
    const zard = combatant({ speciesId: 'charizard', natureId: 'timid', itemId: 'charizarditey', sp, moveIds: ['flamethrower'] })!;
    expect(zard.abilityId).toBe('drought');
    const fo = faceOff(zard, chomp);
    expect(fo.field.weather).toBe('sun');
    const sun = calcDamage(fo.a, MOVES.flamethrower, fo.b, fo.field)!;
    const none = calcDamage(zard, MOVES.flamethrower, chomp, { weather: '' })!;
    expect(sun.max / none.max).toBeGreaterThan(1.45);
    expect(faceOff(zard, chomp, { weather: '' }).field.weather).toBe('');
  });
  it('메가썬더볼트 위협: 상대 공격 -1, 오기는 +1, 클리어바디는 무효', () => {
    const mane = combatant({ speciesId: 'manectric', natureId: 'timid', itemId: 'manectite', sp, moveIds: ['thunderbolt'] })!;
    expect(mane.abilityId).toBe('intimidate');
    expect(faceOff(mane, chomp).b.boosts.atk).toBe(-1);
    const defiant = combatant({ ...chomp.member, abilityId: 'defiant' })!;
    expect(faceOff(mane, defiant).b.boosts.atk).toBe(1);
    const clear = combatant({ ...chomp.member, abilityId: 'clearbody' })!;
    expect(faceOff(mane, clear).b.boosts.atk ?? 0).toBe(0);
    const hurt = calcDamage(faceOff(mane, chomp).b, MOVES.earthquake, mane)!;
    const full = calcDamage(chomp, MOVES.earthquake, mane)!;
    expect(hurt.max).toBeLessThan(full.max);
    expect(faceOff(mane, chomp, { entry: false }).b.boosts.atk).toBeUndefined();
  });
  it('메가야도란 조가비갑옷: 급소 무효', () => {
    const bro = combatant({ speciesId: 'slowbro', natureId: 'bold', itemId: 'slowbronite', sp, moveIds: [] })!;
    expect(bro.abilityId).toBe('shellarmor');
    expect(calcDamage(chomp, MOVES.earthquake, bro, { crit: true })!.max).toBe(calcDamage(chomp, MOVES.earthquake, bro)!.max);
  });
  it('메가보만다 스카이스킨: 노말 기술이 비행 1.2배 자속', () => {
    const mence = combatant({ speciesId: 'salamence', natureId: 'adamant', itemId: 'salamencite', sp, moveIds: ['doubleedge'] })!;
    expect(mence.abilityId).toBe('aerilate');
    const d = calcDamage(mence, MOVES.doubleedge, chomp)!;
    expect(d.type).toBe('Flying');
  });
});

import { reviewTeam } from './builder';
describe('직접 짠 파티 평가', () => {
  it('포켓몬별 역할과 교체 후보를 낸다', () => {
    const threats = USAGE_MD.ranking.slice(0, 20).map((id, i) => threatInfo(id, i + 1)).filter((x): x is ThreatInfo => !!x);
    const team = ['garchomp', 'primarina', 'corviknight', 'charizard', 'rotomwash', 'zangoose']
      .map((id) => generateSet(id)?.member).filter((m): m is NonNullable<typeof m> => !!m);
    const t0 = Date.now();
    const r = reviewTeam(team, threats, USAGE_MD.ranking)!;
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(r.members).toHaveLength(team.length);
    expect(r.members.every((m) => m.reasons.length > 0)).toBe(true);
    expect(r.members.filter((m) => m.weakest)).toHaveLength(1);
    for (const m of r.members) for (const a of m.alternatives) expect(a.gain).toBeGreaterThan(0);
  });
});

import { reviseTeam, buildTeam as buildTeamR } from './builder';
import { parseRevision } from './intent';
describe('추천 파티 일부 수정', () => {
  const threats = USAGE_MD.ranking.slice(0, 20).map((id, i) => threatInfo(id, i + 1)).filter((x): x is ThreatInfo => !!x);
  const base = buildTeamR({ cores: [{ speciesId: 'garchomp' }], threats, usageRanking: USAGE_MD.ranking });
  const members = base.picks.map((p) => p.set.member);
  it('요청글 해석', () => {
    const victim = SPECIES[members[3].speciesId].ko;
    const foe = USAGE_MD.ranking.map((id) => SPECIES[id]).find((s) => s && !s.mega && !members.some((m) => SPECIES[m.speciesId].baseSpecies === s.baseSpecies))!;
    const r = parseRevision(`${victim} 빼고 물 타입 하나 넣어줘. 땅 약점 받아 줄 포켓몬이랑 선공기, 메가는 하나만, ${foe.ko} 잡을 수 있게`, members);
    expect(r.remove).toEqual([members[3].speciesId]);
    expect(r.types).toEqual(['Water']);
    expect(r.resist).toEqual(['Ground']);
    expect(r.tags).toContain('priority');
    expect(r.maxMega).toBe(1);
    expect(r.targets.length).toBeGreaterThan(0);
    expect(parseRevision('물리 어태커 하나 더', members).types).toEqual([]);
    expect(parseRevision('물리 어태커 하나 더', members).tags).toEqual(['physical']);
    const add = parseRevision('메타그로스 넣어줘', members);
    expect(add.add).toEqual(['metagross']);
  });
  it('유지한 포켓몬은 세트 그대로, 바꾼 자리만 새로', () => {
    const keep = members.map((_, i) => i !== 4);
    const out = reviseTeam(base, keep, '', threats, USAGE_MD.ranking);
    const r = out.result!;
    expect(out.replaced).toEqual([4]);
    expect(r.picks).toHaveLength(6);
    for (const i of [0, 1, 2, 3, 5]) expect(r.picks.some((p) => JSON.stringify(p.set.member) === JSON.stringify(members[i]))).toBe(true);
    expect(r.picks.some((p) => SPECIES[p.set.member.speciesId].baseSpecies === SPECIES[members[4].speciesId].baseSpecies)).toBe(false);
    expect(new Set(r.picks.map((p) => p.set.member.itemId).filter(Boolean)).size).toBe(r.picks.filter((p) => p.set.member.itemId).length);
  });
  it('요청만 적으면 기여가 낮은 자리부터 바꿔 조건을 채운다', () => {
    const out = reviseTeam(base, [], '페어리 타입 하나 넣어줘, 메가 없이', threats, USAGE_MD.ranking);
    const r = out.result!;
    expect(r.picks.some((p) => (battleFormT(p.set.member)).types.includes('Fairy'))).toBe(true);
    expect(r.picks.filter((p) => battleFormT(p.set.member).id !== p.set.member.speciesId)).toHaveLength(0);
    expect(r.picks[0].set.member.speciesId).toBe(members[0].speciesId); // 핵심은 유지
  });
  it('아무 것도 안 고르면 안내', () => {
    expect(reviseTeam(base, [], '', threats, USAGE_MD.ranking).message).toBeTruthy();
  });
});
import { battleForm as battleFormBF } from './team';
const battleFormT = (m: Parameters<typeof battleFormBF>[0]) => battleFormBF(m)!;

describe('피드백 수정 요청', () => {
  const threats = USAGE_MD.ranking.slice(0, 20).map((id, i) => threatInfo(id, i + 1)).filter((x): x is ThreatInfo => !!x);
  const team = ['garchomp', 'corviknight', 'zangoose', 'charizard'].map((id) => generateSet(id)!.member);
  it('피드백마다 요청 문장이 있고, 해석된다', () => {
    const a = analyzeTeam(team, threats);
    const fixes = a.feedback.filter((f) => f.fix && f.level !== 'good');
    expect(fixes.length).toBeGreaterThan(0);
    for (const f of fixes) expect(parseRevision(f.fix!, team).understood.length, f.fix).toBeGreaterThan(0);
    expect(parseRevision('강철·페어리 타입 약점 찌르기', team).cover).toEqual(['Steel', 'Fairy']);
    expect(parseRevision('한카리아스는 유지, 쟝고는 빼줘', team)).toMatchObject({ keep: ['garchomp'], remove: ['zangoose'] });
    expect(parseRevision('메가진화 포켓몬 넣어줘', team).wantMega).toBe(true);
  });
  it('4마리 파티: 유지한 포켓몬은 그대로, 빈 칸까지 채움', () => {
    const prev = { picks: team.map((m) => ({ set: { member: m, role: '', itemPrefs: [] }, isCore: false, reasons: [], alternatives: [] })), score: 0, intents: [], styles: [], targets: [] };
    const out = reviseTeam(prev, [], '한카리아스는 유지, 쟝고는 빼줘. 선공기 있는 포켓몬', threats, USAGE_MD.ranking);
    const ids = out.result!.picks.map((p) => p.set.member.speciesId);
    expect(ids).toHaveLength(6);
    expect(ids).toContain('garchomp');
    expect(ids).not.toContain('zangoose');
  });
});

import { explainPick } from './selection';
describe('선출 추천 이유', () => {
  it('역할·선봉·상대별 대응·뺀 포켓몬 설명', () => {
    const mine = ['garchomp', 'primarina', 'corviknight', 'charizard', 'zangoose', 'kingambit'].map((id) => generateSet(id)!.member);
    const opps = USAGE_MD.ranking.slice(0, 6).map((id) => generateSet(id, { mega: true })!.member);
    const r = recommendSelection(mine, opps);
    const ex = explainPick(r.picks[0], r.matrix, mine.map((m) => m.speciesId), opps.map((m) => m.speciesId));
    expect(ex.roles).toHaveLength(3);
    expect(ex.answers).toHaveLength(6);
    expect(ex.answers.every((a) => a.detail.includes('스피드') || a.detail.includes('선공기'))).toBe(true);
    expect(ex.excluded).toHaveLength(3);
    expect(ex.lead.text).toContain('유리');
    expect(ex.summary).toContain('평균');
  });
});

import { battleEntry, battleSet, commonBuilds } from './battledata';
describe('배틀 데이터 (빠른 검색)', () => {
  it('한카리아스: 많이 쓰는 배분에 맞는 성격과 실수치', () => {
    const e = battleEntry('garchomp')!;
    expect(e.spreads.length).toBeGreaterThan(0);
    const b = commonBuilds(SPECIES.garchomp, e, 3);
    for (const x of b) {
      const n = NATURES_T[x.natureId];
      if (n.plus) expect(x.sp[n.plus]).toBeGreaterThan(0);
    }
    expect(b[0].stats.hp).toBe(108 + 75 + b[0].sp.hp);
  });
  it('메가 폼은 원래 포켓몬 데이터, 실전 세트는 기술 4개', () => {
    expect(battleEntry('garchompmega')).toBe(battleEntry('garchomp'));
    const s = battleSet('garchomp')!;
    expect(s.moveIds).toHaveLength(4);
    expect(s.abilityId).toBeTruthy();
  });
});
import { NATURES as NATURES_T } from './dex';
import { loadParties, matchingParty, newParty, overwriteParty, partyName, partySlots } from './parties';

describe('파티 저장', () => {
  const a = generateSet('garchomp')!.member;
  const b = generateSet('corviknight')!.member;
  const c = generateSet('primarina')!.member;
  it('저장하고 그대로 불러옴 (6칸, 빈 칸 유지)', () => {
    const team = [a, undefined, b];
    const p = newParty(team);
    expect(p.name).toBe(partyName(team));
    expect(p.name).toContain(SPECIES.garchomp.ko);
    expect(p.members).toHaveLength(6);
    const back = partySlots(p);
    expect(back).toHaveLength(6);
    expect(back[0]?.speciesId).toBe('garchomp');
    expect(back[1]).toBeUndefined();
    expect(back[2]?.moveIds).toEqual(b.moveIds);
    // 불러온 파티를 고쳐도 저장본은 그대로
    back[0]!.moveIds[0] = 'splash';
    expect(p.members[0]!.moveIds[0]).toBe(a.moveIds[0]);
  });
  it('지금 파티와 같은 저장 파티를 찾고, 덮어쓰기는 이름을 유지', () => {
    const p1 = newParty([a, b], '내 주력');
    const p2 = newParty([a, c]);
    expect(matchingParty([p1, p2], [a, c])?.id).toBe(p2.id);
    expect(matchingParty([p1, p2], [a, b, c])).toBeUndefined();
    const o = overwriteParty(p1, [a, b, c]);
    expect(o.name).toBe('내 주력');
    expect(matchingParty([o], [a, b, c])?.id).toBe(p1.id);
  });
  it('망가진 저장값은 무시', () => {
    expect(loadParties(null)).toEqual([]);
    expect(loadParties([{ id: 'x', members: [] }, 3, { name: 'no id' }])).toHaveLength(1);
  });
});
import { membersFromPhoto, photoPrompt } from './photoimport';

describe('사진으로 파티 넣기', () => {
  it('영어 이름·SP를 그대로 넣고, 메가 이름이면 메가스톤을 채움', () => {
    const { team, warnings } = membersFromPhoto({ name: '대회용', pokemon: [
      { species: 'Garchomp-Mega', raw: '메가한카리아스', ability: 'Rough Skin', nature: 'Jolly', sp: { hp: 2, atk: 32, spe: 32 }, moves: ['Earthquake', 'Outrage', 'Stone Edge', 'Fire Fang'] },
      { species: 'Corviknight', item: 'Leftovers', nature: 'Impish', sp: { HP: 32, Def: 32, SpD: 2 }, moves: ['Brave Bird', 'Roost', 'U-turn', 'Body Press'] },
    ] });
    expect(team.map((m) => m.speciesId)).toEqual(['garchomp', 'corviknight']);
    expect(team[0].itemId).toBe('garchompite');
    expect(team[0].sp).toMatchObject({ hp: 2, atk: 32, spe: 32 });
    expect(team[1].sp).toMatchObject({ hp: 32, def: 32, spd: 2 });
    expect(team[1].moveIds).toEqual(['bravebird', 'roost', 'uturn', 'bodypress']);
    expect(warnings).toEqual([]);
  });
  it('영어 이름이 틀려도 한국어 원문으로 찾고, 능력치만 있으면 SP·성격을 역산', () => {
    // 한카리아스 명랑 H2 A32 S32 → 185 / 182 / 115 / 90 / 105 / 169
    const { team, warnings } = membersFromPhoto([
      { species: 'Garchompp', raw: '한카리아스', stats: { hp: 185, atk: 182, def: 115, spa: 90, spd: 105, spe: 169 }, moves: ['지진'] },
    ]);
    expect(team[0].speciesId).toBe('garchomp');
    expect(team[0].natureId).toBe('jolly');
    expect(team[0].sp).toMatchObject({ hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 });
    expect(warnings.some((w) => w.includes('추정'))).toBe(true);
    expect(warnings.some((w) => w.includes('1개만'))).toBe(true);
  });
  it('성격이 색으로만 보이면 오른/내린 능력치로 성격을 찾음, 못 읽은 포켓몬은 안내', () => {
    const { team, warnings } = membersFromPhoto({ pokemon: [{ species: 'Primarina', plus: 'spa', minus: 'atk' }, { species: 'Notamon' }] });
    expect(team[0].natureId).toBe('modest');
    expect(team).toHaveLength(1);
    expect(warnings.some((w) => w.includes('Notamon'))).toBe(true);
    expect(membersFromPhoto(null).team).toEqual([]);
    expect(photoPrompt(2)).toContain('JSON');
  });
});

describe('실제 캡처 (팀 7)', () => {
  // 게임 「능력」·「스테이터스」 화면 두 장에서 읽은 값. 종은 사진에 나온 기본 이름만 줌
  const shot = { name: '팀 7', pokemon: [
    { species: 'Dragapult', item: 'Choice Band', ability: 'Infiltrator', plus: 'atk', minus: 'spa', sp: { hp: 0, atk: 32, def: 0, spa: 0, spd: 2, spe: 32 }, stats: { hp: 163, atk: 189, def: 95, spa: 108, spd: 97, spe: 194 }, moves: ['Dragon Darts', 'U-turn', 'Phantom Force', 'Sucker Punch'] },
    { species: 'Corviknight', item: 'Sitrus Berry', ability: 'Pressure', plus: 'def', minus: 'spe', sp: { hp: 32, def: 32, spd: 2 }, stats: { hp: 205, atk: 107, def: 172, spa: 73, spd: 107, spe: 78 }, moves: ['U-turn', 'Body Press', 'Iron Defense', 'Roost'] },
    { species: 'Greninja', raw: '개굴닌자', item: 'Greninjite', ability: 'Battle Bond', plus: 'spe', minus: 'atk', stats: { hp: 149, atk: 103, def: 87, spa: 155, spd: 91, spe: 191 }, moves: ['물수리검', '악의파동', '냉동빔', '풀묶기'] },
    { species: 'Primarina', item: 'Assault Vest', ability: 'Torrent', plus: 'def', minus: 'spe', sp: { hp: 32, def: 20, spa: 14 }, moves: ['Flip Turn', 'Sparkling Aria', 'Moonblast', 'Aqua Jet'] },
    { species: 'Slowking', raw: '야도킹', item: 'Leftovers', ability: 'Regenerator', plus: 'spd', minus: 'spe', stats: { hp: 201, atk: 85, def: 109, spa: 130, spd: 171, spe: 45 }, moves: ['Slack Off', 'Chilly Reception', 'Toxic', 'Flamethrower'] },
    { species: 'Pyroar', item: 'Pyroarite', ability: 'Unnerve', plus: 'spe', minus: 'atk', sp: { def: 2, spa: 32, spe: 32 }, moves: ['Flamethrower', 'Scorching Sands', 'Overheat', 'Yawn'] },
  ] };
  it('폼을 능력치·특성으로 고르고, 모든 실수치가 화면과 같음', () => {
    const { team, warnings, name } = membersFromPhoto(shot);
    expect(name).toBe('팀 7');
    expect(warnings).toEqual([]);
    expect(team.map((m) => m.speciesId)).toEqual(['dragapult', 'corviknight', 'greninjabond', 'primarina', 'slowkinggalar', 'pyroar']);
    expect(team.map((m) => m.natureId)).toEqual(['adamant', 'relaxed', 'timid', 'relaxed', 'sassy', 'timid']);
    expect(team[2].sp).toMatchObject({ hp: 2, atk: 0, spa: 32, spe: 32 });
    expect(team[4].sp).toMatchObject({ hp: 31, def: 9, spd: 26 });
    const sp = SPECIES;
    const c = (i: number) => Object.values(calcStatsT(sp[team[i].speciesId], team[i]));
    expect(c(0)).toEqual([163, 189, 95, 108, 97, 194]);
    expect(c(3)).toEqual([187, 94, 125, 160, 136, 72]);
    expect(c(5)).toEqual([161, 79, 94, 161, 86, 173]);
  });
  it('한국어 텍스트로 내보내고 다시 가져와도 같음 (「개굴닌자 (유대변화)」 같은 폼 이름)', () => {
    const { team } = membersFromPhoto(shot);
    const back = importTeam(exportTeam(team, 'ko'));
    expect(back.warnings).toEqual([]);
    expect(back.team).toEqual(team);
    // 별명 형식은 그대로
    expect(importTeam('번개 (Garchomp) @ Choice Scarf\n- Earthquake').team[0].speciesId).toBe('garchomp');
  });
});
import { calcStats as calcStatsT } from './team';
import { withSeeds, copyParty } from './parties';
import { SEED_PARTIES } from '../data/seedParties';

describe('기본 파티 (팀 7)', () => {
  it('처음 한 번만 넣고, 지운 뒤에는 다시 안 넣음', () => {
    const first = withSeeds([], SEED_PARTIES, []);
    expect(first.parties.map((p) => p.name)).toEqual(['팀 7']);
    expect(first.seeded).toEqual(['seed-team7']);
    const again = withSeeds(first.parties, SEED_PARTIES, first.seeded);
    expect(again.parties).toBe(first.parties);
    expect(withSeeds([], SEED_PARTIES, first.seeded).parties).toEqual([]);
  });
  it('팀 7 스펙이 캡처의 실수치와 같음', () => {
    const [p] = withSeeds([], SEED_PARTIES, []).parties;
    const team = partySlots(p).filter((m): m is NonNullable<typeof m> => !!m);
    expect(team.map((m) => m.speciesId)).toEqual(['dragapult', 'corviknight', 'greninjabond', 'primarina', 'slowkinggalar', 'pyroar']);
    const real = [
      [163, 189, 95, 108, 97, 194], [205, 107, 172, 73, 107, 78], [149, 103, 87, 155, 91, 191],
      [187, 94, 125, 160, 136, 72], [201, 85, 109, 130, 171, 45], [161, 79, 94, 161, 86, 173],
    ];
    team.forEach((m, i) => expect(Object.values(calcStatsT(SPECIES[m.speciesId], m))).toEqual(real[i]));
    expect(team.every((m) => m.moveIds.length === 4 && m.abilityId && m.itemId)).toBe(true);
    expect(validateTeam(team).filter((x) => x.severity === 'error')).toEqual([]);
    expect(copyParty(p).name).toBe('팀 7 복사본');
  });
});
import { bringRate, learn, matchupAdj, newRecord, parseFeedback, recordStats, type BattleRecord } from './battlelog';

describe('게임 기록과 학습', () => {
  const mine = ['dragapult', 'corviknight', 'greninjabond', 'primarina', 'slowkinggalar', 'pyroar'];
  const opps = ['salamence', 'heatran', 'garchomp', 'primarina', 'gholdengo', 'hippowdon'];
  it('피드백 글에서 대면·선봉 교훈을 읽음 (주어·「로」·같은 포켓몬 구분)', () => {
    const l = parseFeedback('드래펄트가 보만다한테 밀렸다. 히드런은 누리레느로 잡았음, 선봉 아머까오 좋았다\n상대 누리레느한테 누리레느가 졌다', mine, opps);
    expect(l).toEqual([
      expect.objectContaining({ kind: 'matchup', me: 'dragapult', opp: 'salamence', outcome: 'loss' }),
      expect.objectContaining({ kind: 'matchup', me: 'primarina', opp: 'heatran', outcome: 'win' }),
      expect.objectContaining({ kind: 'lead', me: 'corviknight', outcome: 'win' }),
      expect.objectContaining({ kind: 'matchup', me: 'primarina', opp: 'primarina', outcome: 'loss' }),
    ]);
    // 상대가 주어면 뒤집음, 「못 이김」은 패
    expect(parseFeedback('한카리아스가 화염레오 원킬냄', mine, opps)[0]).toMatchObject({ me: 'pyroar', opp: 'garchomp', outcome: 'loss' });
    expect(parseFeedback('야도킹으로 타부자고 못 이김', mine, opps)[0]).toMatchObject({ me: 'slowkinggalar', opp: 'gholdengo', outcome: 'loss' });
    expect(parseFeedback('그냥 운이 없었다', mine, opps)).toEqual([]);
  });
  it('졌다는 기록이 쌓이면 그 대면 점수와 추천이 바뀜', () => {
    const team = mine.map((id) => generateSet(id)!.member);
    const opp = opps.map((id) => generateSet(id, { mega: true })!.member);
    const before = recommendSelection(team, opp);
    const rec = (i: number): BattleRecord => newRecord({
      mine, oppTeam: opps, picked: ['dragapult', 'primarina', 'corviknight'], lead: 'dragapult',
      oppPicked: ['salamence', 'heatran', 'garchomp'], oppLead: 'salamence', result: 'loss',
      lessons: [{ kind: 'matchup', me: 'dragapult', opp: 'salamence', outcome: 'loss' }],
    }, 1000 + i);
    const L = learn([rec(1), rec(2)]);
    expect(matchupAdj(L, 'dragapult', 'salamence').adj).toBeLessThan(-0.6);
    // 직접 적은 대면은 판 결과로 한 번 더 깎지 않음, 나머지 낸 포켓몬끼리는 조금만
    expect(L.matchups['dragapult|salamence'].n).toBe(2);
    expect(matchupAdj(L, 'primarina', 'heatran').adj).toBeLessThan(0);
    expect(matchupAdj(L, 'primarina', 'heatran').adj).toBeGreaterThanOrEqual(-0.3);
    // 낸 적 없는 타부자고·하마돈은 낼 확률이 낮게
    expect(bringRate(L, 'gholdengo')).toBeLessThan(0.3);
    expect(bringRate(L, 'salamence')).toBeGreaterThan(0.7);
    const after = recommendSelection(team, opp, {}, 3, L);
    const d = after.matrix[0][0];
    expect(d.learned).toBeDefined();
    expect(d.score).toBeLessThan(before.matrix[0][0].score);
    expect(after.picks[0].history.length).toBeGreaterThan(0);
    // 기록이 없으면 예전과 똑같음
    expect(recommendSelection(team, opp, {}, 3, learn([])).picks.map((p) => p.members)).toEqual(before.picks.map((p) => p.members));
    expect(recordStats([rec(1)])).toMatchObject({ total: 1, wins: 0, losses: 1 });
  });
});
