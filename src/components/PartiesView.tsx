import { useState } from 'react';
import { ABILITIES, ITEMS, MOVES, NATURES, SPECIES } from '../lib/dex';
import { battleForm, exportTeam, type TeamMember } from '../lib/team';
import { validateTeam } from '../lib/regulation';
import { spShort } from '../lib/battledata';
import { copyParty, matchingParty, newParty, partySlots, type SavedParty, type Slots } from '../lib/parties';
import { PhotoImport } from './PhotoImport';
import { TypeBadge } from './Panels';
import type { PartyProps } from './PartyShelf';
import { recordStats, type BattleRecord } from '../lib/battlelog';

interface Props extends PartyProps {
  team: Slots;
  setTeam: (t: Slots) => void;
  /** 불러온 뒤 갈 탭 */
  onGo: (tab: 'analyze' | 'select') => void;
  records: BattleRecord[];
}

const dateText = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function MemberRow({ m }: { m: TeamMember }) {
  const base = SPECIES[m.speciesId];
  const form = battleForm(m) ?? base;
  if (!form) return null;
  return (
    <li className="pm">
      <div className="pm-head">
        <strong>{form.ko}</strong>
        {form !== base && <span className="mega">MEGA</span>}
        <span className="types">{form.types.map((t) => <TypeBadge key={t} type={t} />)}</span>
      </div>
      <div className="pm-meta small">
        <span>{m.itemId ? ITEMS[m.itemId]?.ko ?? m.itemId : '도구 없음'}</span>
        <span>{ABILITIES[m.abilityId]?.ko ?? '-'}</span>
        <span>{NATURES[m.natureId]?.ko ?? '-'}</span>
        <span className="muted">{spShort(m.sp) || 'SP 없음'}</span>
      </div>
      <div className="pm-moves small muted">{m.moveIds.map((id) => MOVES[id]?.ko ?? id).join(' · ') || '기술 없음'}</div>
    </li>
  );
}

/** 저장한 파티 목록 탭 */
export function PartiesView({ parties, onPartiesChange, activePartyId, onActiveParty, team, setTeam, onGo, records }: Props) {
  const [msg, setMsg] = useState<{ text: string; undo?: () => void } | undefined>();
  const [confirmDel, setConfirmDel] = useState<string | undefined>();
  const [copied, setCopied] = useState<string | undefined>();
  const same = matchingParty(parties, team);
  const hasMembers = team.some((m) => !!m);
  const partyProps = { parties, onPartiesChange, activePartyId, onActiveParty };

  const use = (p: SavedParty, tab?: 'analyze' | 'select') => {
    const prev = { team, active: activePartyId };
    setTeam(partySlots(p));
    onActiveParty(p.id);
    setMsg({ text: `「${p.name}」을(를) 지금 파티로 불러왔어요.`, undo: () => { setTeam(prev.team); onActiveParty(prev.active); setMsg(undefined); } });
    if (tab) onGo(tab);
  };
  const saveCurrent = () => {
    const p = newParty(team);
    onPartiesChange([p, ...parties]);
    onActiveParty(p.id);
    setMsg({ text: `지금 파티를 「${p.name}」(으)로 저장했어요.` });
  };
  const rename = (p: SavedParty, name: string) => onPartiesChange(parties.map((x) => (x.id === p.id ? { ...x, name } : x)));
  const duplicate = (p: SavedParty) => {
    const c = copyParty(p);
    const i = parties.findIndex((x) => x.id === p.id);
    onPartiesChange([...parties.slice(0, i + 1), c, ...parties.slice(i + 1)]);
    setMsg({ text: `「${c.name}」을(를) 만들었어요.` });
  };
  const remove = (p: SavedParty) => {
    const before = parties;
    onPartiesChange(parties.filter((x) => x.id !== p.id));
    if (p.id === activePartyId) onActiveParty(undefined);
    setConfirmDel(undefined);
    setMsg({ text: `「${p.name}」을(를) 지웠어요.`, undo: () => { onPartiesChange(before); setMsg(undefined); } });
  };
  const move = (p: SavedParty, d: -1 | 1) => {
    const i = parties.findIndex((x) => x.id === p.id);
    const j = i + d;
    if (j < 0 || j >= parties.length) return;
    const next = [...parties];
    [next[i], next[j]] = [next[j], next[i]];
    onPartiesChange(next);
  };
  const copyText = async (p: SavedParty) => {
    const members = p.members.filter((m): m is TeamMember => !!m);
    try { await navigator.clipboard.writeText(exportTeam(members, 'ko')); setCopied(p.id); } catch { setCopied(undefined); }
  };

  return (
    <div className="view">
      <section>
        <div className="row-between">
          <h2>내 파티 <span className="muted small">{parties.length}개</span></h2>
          <div className="buttons">
            <button onClick={saveCurrent} disabled={!hasMembers || !!same}>{same ? `지금 파티 = 「${same.name}」` : '지금 파티 저장'}</button>
          </div>
        </div>
        <p className="muted small">
          저장한 파티는 이 기기 브라우저에 남아요. 「선출 추천에서 쓰기」를 누르면 그 파티로 바로 선출 추천을 볼 수 있어요.
        </p>
        {msg && (
          <p className="ok small party-msg">
            {msg.text}
            {msg.undo && <button className="chip" onClick={msg.undo}>되돌리기</button>}
          </p>
        )}
        <PhotoImport {...partyProps} team={team} setTeam={setTeam} collapsed={parties.length > 0} />
      </section>

      {parties.length === 0 && (
        <section>
          <p className="muted">아직 저장한 파티가 없어요. 위에서 캡처 사진을 올리거나, 「분석·피드백」 탭에서 파티를 만든 뒤 「지금 파티 저장」을 눌러 주세요.</p>
        </section>
      )}

      <div className="party-cards">
        {parties.map((p, k) => {
          const members = p.members.filter((m): m is TeamMember => !!m && !!SPECIES[m.speciesId]);
          const errors = validateTeam(members).filter((x) => x.severity === 'error');
          const megas = members.filter((m) => { const b = SPECIES[m.speciesId]; return b && battleForm(m) !== b; }).length;
          const isCurrent = same?.id === p.id;
          return (
            <section key={p.id} className={`party-card ${isCurrent ? 'current' : ''}`}>
              <div className="party-card-head">
                <input aria-label="파티 이름" value={p.name} onChange={(e) => rename(p, e.target.value)} />
                {isCurrent && <span className="badge new">지금 파티</span>}
                <span className="muted small">{members.length}마리 · 메가 {megas} · {dateText(p.savedAt)}</span>
                {(() => { const s = recordStats(records.filter((r) => r.partyId === p.id)); return s.total ? <span className="badge">{s.total}판 {s.wins}승 {s.losses}패</span> : null; })()}
              </div>
              {errors.length > 0 && <p className="warn small">{errors.map((e) => e.message).join(' / ')}</p>}
              <ul className="pm-list">{members.map((m, i) => <MemberRow key={i} m={m} />)}</ul>
              <div className="buttons party-actions">
                <button className="primary" onClick={() => use(p, 'select')} disabled={members.length < 3}>선출 추천에서 쓰기</button>
                <button onClick={() => use(p, 'analyze')}>분석·편집</button>
                <button onClick={() => copyText(p)}>{copied === p.id ? '복사했어요' : '텍스트 복사'}</button>
                <button onClick={() => duplicate(p)}>복제</button>
                <button onClick={() => move(p, -1)} disabled={k === 0} aria-label="위로">▲</button>
                <button onClick={() => move(p, 1)} disabled={k === parties.length - 1} aria-label="아래로">▼</button>
                {confirmDel === p.id
                  ? <><button className="danger" onClick={() => remove(p)}>정말 삭제</button><button onClick={() => setConfirmDel(undefined)}>취소</button></>
                  : <button onClick={() => setConfirmDel(p.id)}>삭제</button>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
