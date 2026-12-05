import { useMemo, useState } from 'react';
import {
  ABILITIES, ITEMS, MOVES, NATURES, SPECIES, STAT_IDS, STAT_KO, TYPE_KO, findAbility, learnset, megaFormFor, toID,
} from '../lib/dex';
import { SP_PER_STAT, SP_TOTAL, calcStats, newMember, type TeamMember } from '../lib/team';
import { SpeciesPicker } from './SpeciesPicker';
import { TypeBadge } from './Panels';

const ITEM_OPTIONS = Object.values(ITEMS).sort((a, b) => {
  if (!!a.megaStone !== !!b.megaStone) return a.megaStone ? 1 : -1;
  return a.ko.localeCompare(b.ko, 'ko');
});

const NATURE_OPTIONS = Object.values(NATURES).map((n) => ({
  id: n.id,
  label: n.plus ? `${n.ko} (${STAT_KO[n.plus]}↑ ${STAT_KO[n.minus!]}↓)` : `${n.ko} (변화 없음)`,
}));

interface Props {
  index: number;
  member?: TeamMember;
  onChange: (m: TeamMember | undefined) => void;
  /** 있으면 「샘플로 저장」 버튼 표시 */
  onSaveSample?: (m: TeamMember) => void;
}

export function MemberEditor({ index, member, onChange, onSaveSample }: Props) {
  const [saved, setSaved] = useState(false);
  const species = member ? SPECIES[member.speciesId] : undefined;
  const speciesId = member?.speciesId;
  const moveOptions = useMemo(
    () => (speciesId ? learnset(speciesId).map((id) => MOVES[id]).filter(Boolean).sort((a, b) => a.ko.localeCompare(b.ko, 'ko')) : []),
    [speciesId],
  );

  if (!member || !species) {
    return (
      <div className="editor empty">
        <div className="slot">{index + 1}</div>
        <SpeciesPicker onChange={(id) => id && onChange(newMember(id))} placeholder="포켓몬 추가" />
      </div>
    );
  }

  const set = (patch: Partial<TeamMember>) => onChange({ ...member, ...patch });
  const form = megaFormFor(species, member.itemId) ?? species;
  const stats = calcStats(form, member);
  const spTotal = STAT_IDS.reduce((a, s) => a + member.sp[s], 0);
  const abilityIds = species.abilities.map((a) => findAbility(a)?.id ?? toID(a));

  return (
    <div className="editor">
      <div className="editor-head">
        <div className="slot">{index + 1}</div>
        <SpeciesPicker
          value={member.speciesId}
          onChange={(id) => onChange(id ? newMember(id) : undefined)}
        />
      </div>
      {form !== species && (
        <div className="mega-line">
          <span className="mega">MEGA</span> {form.ko} <span className="types">{form.types.map((t) => <TypeBadge key={t} type={t} />)}</span>
        </div>
      )}

      <div className="fields">
        <label>도구
          <select value={member.itemId ?? ''} onChange={(e) => set({ itemId: e.target.value || undefined })}>
            <option value="">없음</option>
            {ITEM_OPTIONS.map((it) => <option key={it.id} value={it.id}>{it.ko}{it.megaStone ? ' (메가스톤)' : ''}</option>)}
          </select>
        </label>
        <label>특성
          <select value={member.abilityId ?? ''} onChange={(e) => set({ abilityId: e.target.value || undefined })}>
            {abilityIds.map((id) => <option key={id} value={id}>{ABILITIES[id]?.ko ?? id}</option>)}
          </select>
        </label>
        <label className="wide">성격
          <select value={member.natureId} onChange={(e) => set({ natureId: e.target.value })}>
            {NATURE_OPTIONS.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
        </label>
      </div>

      <div className="sp-grid">
        {STAT_IDS.map((s) => (
          <label key={s} className="sp">
            <span>{STAT_KO[s]}</span>
            <input
              type="number" min={0} max={SP_PER_STAT} inputMode="numeric"
              value={member.sp[s]}
              onChange={(e) => {
                const v = Math.max(0, Math.min(SP_PER_STAT, Number(e.target.value) || 0));
                set({ sp: { ...member.sp, [s]: v } });
              }}
            />
            <span className="stat">{stats[s]}</span>
          </label>
        ))}
        <div className={`sp-total ${spTotal > SP_TOTAL ? 'warn' : ''}`}>SP {spTotal}/{SP_TOTAL}</div>
      </div>

      <div className="moves">
        {[0, 1, 2, 3].map((i) => (
          <select
            key={i}
            value={member.moveIds[i] ?? ''}
            onChange={(e) => {
              const moves = [...member.moveIds];
              if (e.target.value) moves[i] = e.target.value; else moves.splice(i, 1);
              set({ moveIds: moves.filter(Boolean) });
            }}
          >
            <option value="">기술 {i + 1}</option>
            {moveOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.ko} · {TYPE_KO[m.type]} {m.category === 'Status' ? '변화' : `${m.category === 'Physical' ? '물리' : '특수'} ${m.basePower || '-'}`}
              </option>
            ))}
          </select>
        ))}
      </div>
      {onSaveSample && (
        <div className="editor-foot">
          <button
            className="chip save"
            onClick={() => { onSaveSample(member); setSaved(true); setTimeout(() => setSaved(false), 1500); }}
          >
            {saved ? '저장됨 ✓' : '샘플로 저장'}
          </button>
        </div>
      )}
    </div>
  );
}
