import { useState } from 'react';
import { matchingParty, newParty, overwriteParty, partyMembers, partyName, partySlots, type SavedParty, type Slots } from '../lib/parties';

export interface PartyProps {
  parties: SavedParty[];
  onPartiesChange: (next: SavedParty[]) => void;
  /** 마지막으로 불러오거나 저장한 파티 */
  activePartyId?: string;
  onActiveParty: (id: string | undefined) => void;
}

interface Props extends PartyProps {
  team: Slots;
  setTeam: (t: Slots) => void;
  /** compact: 선출 추천처럼 불러오기 위주 */
  compact?: boolean;
}

const dateText = (t: number) => {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 내 파티 저장·불러오기 */
export function PartyShelf({ parties, onPartiesChange, activePartyId, onActiveParty, team, setTeam, compact }: Props) {
  const [name, setName] = useState('');
  const [prev, setPrev] = useState<{ team: Slots; active?: string; label: string } | undefined>();
  const [msg, setMsg] = useState('');
  const hasMembers = team.some((m) => !!m);
  const same = matchingParty(parties, team);
  const active = parties.find((p) => p.id === activePartyId);
  const changed = !!active && same?.id !== active.id;

  const load = (p: SavedParty) => {
    setPrev({ team, active: activePartyId, label: p.name });
    setTeam(partySlots(p));
    onActiveParty(p.id);
    setMsg(`「${p.name}」을(를) 불러왔어요.`);
  };
  const undo = () => {
    if (!prev) return;
    setTeam(prev.team);
    onActiveParty(prev.active);
    setPrev(undefined);
    setMsg('불러오기 전 파티로 되돌렸어요.');
  };
  const saveNew = () => {
    const p = newParty(team, name);
    onPartiesChange([p, ...parties]);
    onActiveParty(p.id);
    setName('');
    setMsg(`「${p.name}」(으)로 저장했어요.`);
  };
  const overwrite = (p: SavedParty) => {
    onPartiesChange(parties.map((x) => (x.id === p.id ? overwriteParty(x, team) : x)));
    onActiveParty(p.id);
    setMsg(`「${p.name}」에 지금 파티를 덮어썼어요.`);
  };
  const remove = (p: SavedParty) => {
    onPartiesChange(parties.filter((x) => x.id !== p.id));
    if (p.id === activePartyId) onActiveParty(undefined);
    setMsg(`「${p.name}」을(를) 지웠어요.`);
  };
  const rename = (p: SavedParty, n: string) => onPartiesChange(parties.map((x) => (x.id === p.id ? { ...x, name: n } : x)));

  const status = (
    <>
      {msg && (
        <p className="ok small party-msg">
          {msg}
          {prev && <button className="chip" onClick={undo}>되돌리기</button>}
        </p>
      )}
      {changed && <p className="muted small">「{active!.name}」에서 바뀐 내용이 있어요.</p>}
    </>
  );

  if (compact) {
    return (
      <div className="party-shelf compact">
        <div className="presets">
          <span className="muted small">저장한 파티</span>
          {parties.length === 0 && <span className="muted small">없음 — 「분석·피드백」 탭에서 「지금 파티 저장」을 누르면 여기서 바로 불러올 수 있어요.</span>}
          {parties.map((p) => (
            <button key={p.id} className={`chip party ${same?.id === p.id ? 'on' : ''}`} title={partyMembers(p).join(', ')} onClick={() => load(p)}>
              {p.name}
            </button>
          ))}
          {hasMembers && !same && <button className="chip" onClick={saveNew}>+ 지금 파티 저장</button>}
          {changed && <button className="chip" onClick={() => overwrite(active!)}>「{active!.name}」에 덮어쓰기</button>}
        </div>
        {status}
      </div>
    );
  }

  return (
    <details className="party-shelf samples" open>
      <summary>저장한 파티 {parties.length}개</summary>
      <div className="party-save">
        <input aria-label="파티 이름" value={name} placeholder={hasMembers ? partyName(team) : '파티 이름'} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && hasMembers) saveNew(); }} />
        <button className="primary" disabled={!hasMembers} onClick={saveNew}>지금 파티 저장</button>
        {changed && <button onClick={() => overwrite(active!)}>「{active!.name}」에 덮어쓰기</button>}
      </div>
      {same && <p className="muted small">지금 파티는 「{same.name}」(으)로 저장되어 있어요.</p>}
      {status}
      {parties.length === 0 && <p className="muted small">저장한 파티는 다음에 열어도 남아 있고, 「선출 추천」 탭에서 바로 불러올 수 있어요.</p>}
      <ul className="party-list">
        {parties.map((p) => (
          <li key={p.id} className={same?.id === p.id ? 'on' : ''}>
            <input aria-label="파티 이름" value={p.name} onChange={(e) => rename(p, e.target.value)} />
            <span className="small">{partyMembers(p).join(' · ') || '빈 파티'}</span>
            <span className="muted small">{dateText(p.savedAt)} 저장</span>
            <div className="buttons">
              <button onClick={() => load(p)} disabled={same?.id === p.id}>불러오기</button>
              <button onClick={() => overwrite(p)} disabled={!hasMembers || same?.id === p.id}>지금 파티로 덮어쓰기</button>
              <button onClick={() => remove(p)}>삭제</button>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
