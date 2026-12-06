import { ABILITIES, MOVES, NATURES, SPECIES, STAT_IDS, STAT_KO, TYPE_KO, itemLabel } from '../lib/dex';
import { battleForm, calcStats, type TeamMember } from '../lib/team';
import { ROLE_KO } from '../lib/sets';
import { TypeBadge } from './Panels';

export function SetCard({ member, role, children, head, className }: { member: TeamMember; role?: string; children?: React.ReactNode; head?: React.ReactNode; className?: string }) {
  const base = SPECIES[member.speciesId];
  const form = battleForm(member) ?? base;
  if (!base || !form) return null;
  const stats = calcStats(form, member);
  const nature = NATURES[member.natureId];
  const sp = STAT_IDS.filter((s) => member.sp[s] > 0).map((s) => `${STAT_KO[s]} ${member.sp[s]}`).join(' · ');
  return (
    <div className={`card ${className ?? ''}`}>
      <div className="card-head">
        <strong>{form.ko}</strong>
        {form !== base && <span className="mega">MEGA</span>}
        {role && <span className="role-chip">{ROLE_KO[role] ?? role}</span>}
        {head}
      </div>
      <div className="types">{form.types.map((t) => <TypeBadge key={t} type={t} />)}</div>
      <dl className="set">
        <dt>도구</dt><dd>{itemLabel(member.itemId)}</dd>
        <dt>특성</dt><dd>{form !== base ? `${ABILITIES[form.abilities[0]?.toLowerCase().replace(/[^a-z0-9]/g, '')]?.ko ?? form.abilities[0]} (메가 후)` : (member.abilityId ? ABILITIES[member.abilityId]?.ko : '-')}</dd>
        <dt>성격</dt><dd>{nature?.ko ?? '-'}</dd>
        <dt>SP</dt><dd>{sp || '-'}</dd>
      </dl>
      <ul className="move-list">
        {member.moveIds.map((id) => {
          const m = MOVES[id];
          return m ? <li key={id}><span className={`dot type-${m.type.toLowerCase()}`} title={TYPE_KO[m.type]} />{m.ko}</li> : null;
        })}
      </ul>
      <div className="stats">
        {STAT_IDS.map((s) => <span key={s}>{STAT_KO[s]} {stats[s]}</span>)}
      </div>
      {children}
    </div>
  );
}
