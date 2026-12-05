import { describe, expect, it } from 'vitest';
import { exportTeam, parseTeam } from './parser';
import { analyzeTeam, calcStat, defensiveMultiplier, resolveMember, threatMatchup } from './analysis';
import { REGULATION_MD, validateTeam } from './regulation';
import { SAMPLE_TEAM } from '../data/sampleTeam';

describe('parser', () => {
  it('Showdown 형식을 읽는다', () => {
    const [m] = parseTeam(`Chompy (Garchomp) (F) @ Choice Scarf
Ability: Rough Skin
EVs: 252 Atk / 4 SpD / 252 Spe
Jolly Nature
- Earthquake
- Outrage`);
    expect(m.species).toBe('Garchomp');
    expect(m.nickname).toBe('Chompy');
    expect(m.gender).toBe('F');
    expect(m.item).toBe('Choice Scarf');
    expect(m.evs.atk).toBe(252);
    expect(m.evs.spe).toBe(252);
    expect(m.nature).toBe('Jolly');
    expect(m.moves).toEqual(['Earthquake', 'Outrage']);
  });

  it('내보낸 뒤 다시 읽으면 같다', () => {
    const team = parseTeam(SAMPLE_TEAM);
    expect(parseTeam(exportTeam(team))).toEqual(team);
  });
});

describe('analysis', () => {
  it('레벨 50 실수치 계산 (최속 가브리아스 = 169)', () => {
    expect(calcStat('spe', 102, 31, 252, 50, 1.1)).toBe(169);
  });

  it('메가스톤을 지니면 메가 폼으로 분석한다', () => {
    const [m] = parseTeam('Garchomp @ Garchompite\n- Earthquake');
    expect(resolveMember(m)?.form.name).toBe('Garchomp-Mega');
  });

  it('부유 특성은 땅 무효', () => {
    const [m] = parseTeam('Rotom-Wash @ Leftovers\nAbility: Levitate\n- Hydro Pump');
    expect(defensiveMultiplier(resolveMember(m)!, 'Ground')).toBe(0);
    expect(defensiveMultiplier(resolveMember(m)!, 'Grass')).toBe(2);
  });

  it('약점이 겹치면 심각 피드백', () => {
    const team = parseTeam(['Garchomp', 'Dragonite', 'Salamence'].map((s) => `${s}\n- Dragon Claw`).join('\n\n'));
    const { feedback } = analyzeTeam(team);
    expect(feedback.some((f) => f.level === 'critical' && f.message.includes('얼음'))).toBe(true);
  });

  it('위협 매치업', () => {
    const team = analyzeTeam(parseTeam(SAMPLE_TEAM)).members;
    const t = threatMatchup(team, 'Latias-Mega');
    expect(t?.checks.length).toBeGreaterThan(0);
  });
});

describe('regulation', () => {
  it('예시 팀은 규칙 위반이 없다', () => {
    const errors = validateTeam(parseTeam(SAMPLE_TEAM), REGULATION_MD).filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('같은 포켓몬·같은 도구·메가 2마리를 잡아낸다', () => {
    const team = parseTeam(`Garchomp @ Garchompite\n- Earthquake\n\nGarchomp @ Leftovers\n- Earthquake\n\nLatias @ Leftovers\n- Psychic\n\nLatios @ Latiosite\n- Psychic`);
    const msgs = validateTeam(team, REGULATION_MD).map((i) => i.message).join('\n');
    expect(msgs).toContain('같은 포켓몬');
    expect(msgs).toContain('같은 도구');
    expect(msgs).toContain('메가진화는 1번');
  });
});
