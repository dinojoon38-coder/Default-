import { useState } from 'react';
import { ABILITIES, MOVES, SPECIES, TYPE_KO } from '../lib/dex';
import { PINCH_ABILITIES, STATUS_ABILITIES, defaultCondition } from '../lib/samples';
import { STATUS_KO, type CombatState, type Status } from '../lib/damage';
import type { ThreatInfo } from '../lib/analysis';
import { BULK_DIVISOR, bestHit, bulk, calcDamage, combatant, faceOff, firepower, movePower, TERRAIN_SETTERS, WEATHER_SETTERS, type Field } from '../lib/damage';
import { fmt, pctRange, rollsTitle } from '../lib/format';
import type { TeamMember } from '../lib/team';

interface Props {
  member: TeamMember;
  threats: ThreatInfo[];
  /** 비교할 상위권 수 */
  count?: number;
  open?: boolean;
}


/** 접어 두는 내구·결정력 상세 */
export function MemberDetail({ member, threats, count = 3, open }: Props) {
  const raw = combatant(member);
  const ability = raw?.abilityId ?? '';
  const [cond, setCond] = useState<CombatState>(() => defaultCondition(member, ability));
  const me = combatant(member, cond);
  if (!raw || !me) return null;
  const set = (p: Partial<CombatState>) => setCond({ ...cond, ...p });
  const sa = STATUS_ABILITIES[ability];
  const hasFacade = member.moveIds.includes('facade');
  const statusRelevant = !!sa || hasFacade || member.itemId === 'toxicorb' || member.itemId === 'flameorb';
  const abilityKo = ABILITIES[ability]?.ko ?? ability;
  const base = SPECIES[member.speciesId];
  const foes = threats
    .filter((t) => t.member && SPECIES[t.id]?.baseSpecies !== base?.baseSpecies)
    .slice(0, count)
    .map((t) => ({ t, c: combatant(t.member!, defaultCondition(t.member!, combatant(t.member!)?.abilityId)) }))
    .filter((x): x is { t: ThreatInfo; c: NonNullable<ReturnType<typeof combatant>> } => !!x.c);
  const b = bulk(me);
  // 날씨·필드를 부르는 특성이면 결정력에도 반영
  const ownField: Field = { weather: WEATHER_SETTERS[me.abilityId ?? ''], terrain: TERRAIN_SETTERS[me.abilityId ?? ''] };
  const attacks = member.moveIds.map((id) => MOVES[id]).filter((m) => m && m.category !== 'Status');

  return (
    <details className="detail" open={open}>
      <summary>내구·결정력 보기</summary>

      <div className="cond">
        <span className="muted small">계산 조건</span>
        {ability && (
          <label className="check">
            <input type="checkbox" checked={!cond.abilityOff} onChange={(e) => set({ abilityOff: !e.target.checked })} /> 특성 {abilityKo} 적용
          </label>
        )}
        {statusRelevant && (
          <label>상태 이상
            <select value={cond.status ?? ''} onChange={(e) => set({ status: e.target.value as Status })}>
              {(['', 'tox', 'psn', 'brn', 'par'] as Status[]).map((x) => <option key={x} value={x}>{STATUS_KO[x]}</option>)}
            </select>
          </label>
        )}
        {ability === 'flashfire' && !cond.abilityOff && (
          <label className="check"><input type="checkbox" checked={!!cond.flashFire} onChange={(e) => set({ flashFire: e.target.checked })} /> 타오르는불꽃 발동</label>
        )}
        {PINCH_ABILITIES.has(ability) && !cond.abilityOff && (
          <label className="check"><input type="checkbox" checked={(cond.hpPct ?? 100) <= 33} onChange={(e) => set({ hpPct: e.target.checked ? 33 : 100 })} /> HP 1/3 이하 ({abilityKo} 발동)</label>
        )}
        {sa && !cond.abilityOff && <p className="muted small">{abilityKo}: {sa.text}{cond.status ? ` · 지금 ${STATUS_KO[cond.status]} 상태로 계산` : ' · 지금은 상태 이상 없이 계산'}</p>}
      </div>

      <h4>내구력</h4>
      <div className="bulk">
        <div><span className="muted">물리 내구력</span><strong>{fmt(b.physicalIndex)}</strong><span className="muted small">HP {me.stats.hp} × 방어 {b.def} ÷ {BULK_DIVISOR}</span></div>
        <div><span className="muted">특수 내구력</span><strong>{fmt(b.specialIndex)}</strong><span className="muted small">HP {me.stats.hp} × 특방 {b.spd} ÷ {BULK_DIVISOR}</span></div>
      </div>
      {foes.length > 0 && (
        <div className="scroll"><table className="grid mini">
          <thead><tr><th>상대의 가장 아픈 공격</th><th className="num">받는 피해</th><th>판정</th></tr></thead>
          <tbody>
            {foes.map(({ t, c }) => {
              const fo = faceOff(me, c);
              const hit = bestHit(fo.b, t.member!.moveIds, fo.a, fo.field);
              return (
                <tr key={t.id}>
                  <td>{t.rank}위 {t.species.ko}<br /><span className="muted small">{hit ? hit.move.ko : '-'}</span>{fo.notes.map((n) => <span key={n} className="muted small"><br />{n}</span>)}</td>
                  <td className="num" title={hit ? rollsTitle(hit) : undefined}>{hit ? pctRange(hit) : '-'}</td>
                  <td>{hit?.ko ?? '-'}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}

      <h4>기술별 결정력</h4>
      {attacks.length === 0 && <p className="muted small">공격 기술이 없습니다.</p>}
      {attacks.length > 0 && (
        <div className="scroll">
          <table className="grid mini">
            <thead>
              <tr>
                <th>기술</th>
                <th className="num">위력</th>
                <th className="num">결정력</th>
                {foes.map(({ t }) => <th key={t.id} className="num">vs {t.species.ko}</th>)}
              </tr>
            </thead>
            <tbody>
              {attacks.map((m) => (
                <tr key={m.id}>
                  <td>{m.ko}<br /><span className="muted small">{TYPE_KO[m.type]}·{m.category === 'Physical' ? '물리' : '특수'}</span></td>
                  <td className="num">{movePower(m, me) || '-'}{m.id === 'facade' && me.status && me.status !== 'slp' ? '×2' : ''}</td>
                  <td className="num">{firepower(me, m, ownField) ? fmt(firepower(me, m, ownField)) : '-'}</td>
                  {foes.map(({ t, c }) => {
                    const fo = faceOff(me, c);
                    const d = calcDamage(fo.a, m, fo.b, fo.field);
                    return (
                      <td key={t.id} className={`num ${d && d.koN === 1 ? 'ko' : ''}`} title={d ? rollsTitle(d) : undefined}>
                        {d ? (d.max === 0 ? '무효' : <>{pctRange(d)}<br /><span className="muted small">{d.ko}</span></>) : '-'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">
        결정력 = 공격(특공) 실수치 × 위력 × 자속 × 특성·도구 보정, 내구력 = HP × 방어(특방) ÷ {BULK_DIVISOR}. 결정력이 내구력과 같으면 대략 50% 확률로 1타입니다.
        피해량은 게임과 같은 방식(4096 단위 보정, 단계별 오사오입, 16단계 난수)으로 계산했고, 상대는 사용률 상위권의 예상 세트입니다.
        날씨·랭크·급소 같은 조건은 「데미지 계산」 탭에서 넣을 수 있습니다.
      </p>
    </details>
  );
}
