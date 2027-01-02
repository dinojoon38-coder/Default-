import { useEffect, useRef, useState } from 'react';
import { membersFromPhoto, photoPrompt } from '../lib/photoimport';
import { newParty, partyMembers, type SavedParty, type Slots } from '../lib/parties';
import type { PartyProps } from './PartyShelf';

// 페이지가 Claude에게 묻는 기능 (Claude 앱 안에서 열었을 때만 있음)
interface SampleFn {
  json: (input: string, opts?: { images?: Blob[]; signal?: AbortSignal; modelTier?: string; cache?: boolean }) => Promise<unknown>;
  limits: () => Promise<{ images?: { maxCount: number; maxInputBytes: number; mediaTypes: string[] } }>;
}
declare global {
  interface Window { claude?: { use: (name: string) => Promise<unknown> } }
}

type Avail = 'checking' | 'yes' | 'no';
interface Shot { file: File; url: string }

const ERROR_TEXT: Record<string, string> = {
  not_granted: 'Claude 사용을 허용하지 않아서 사진을 읽을 수 없어요.',
  rate_limited: '지금은 요청이 많아요. 잠시 후 다시 눌러 주세요.',
  image_rejected: '이 사진은 읽을 수 없어요. JPG·PNG 캡처로 다시 올려 주세요.',
  invalid_json: '사진을 읽었지만 결과를 정리하지 못했어요. 다시 눌러 주세요.',
  refused: '이 사진은 읽지 않았어요. 파티 화면 캡처인지 확인해 주세요.',
  session_expired: '다시 로그인한 뒤 시도해 주세요.',
  empty_completion: '사진에서 아무것도 읽지 못했어요. 더 선명한 캡처로 해 주세요.',
};

const today = () => { const d = new Date(); return `${d.getMonth() + 1}/${d.getDate()}`; };

/** 파티 캡처 → 스펙 자동 입력 → 저장 */
export function PhotoImport({ team, setTeam, parties, onPartiesChange, activePartyId, onActiveParty, collapsed }: PartyProps & { team: Slots; setTeam: (t: Slots) => void; collapsed?: boolean }) {
  const [avail, setAvail] = useState<Avail>('checking');
  const [maxCount, setMaxCount] = useState(5);
  const [accept, setAccept] = useState('image/png,image/jpeg,image/webp');
  const sampleRef = useRef<SampleFn | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ party: SavedParty; warnings: string[]; notes?: string; prev: { team: Slots; active?: string } } | undefined>();
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    const c = window.claude;
    if (!c?.use) { Promise.resolve().then(() => alive && setAvail('no')); return () => { alive = false; }; }
    c.use('sample').then(async (s) => {
      if (!alive) return;
      const fn = s as SampleFn | null;
      const lim = fn ? await fn.limits().catch(() => null) : null;
      if (!alive) return;
      if (!fn || !lim?.images) { setAvail('no'); return; }
      sampleRef.current = fn;
      setMaxCount(lim.images.maxCount);
      setAccept(lim.images.mediaTypes.join(','));
      setAvail('yes');
    }).catch(() => alive && setAvail('no'));
    return () => { alive = false; };
  }, []);

  const urls = useRef<Set<string>>(new Set());
  useEffect(() => { const u = urls.current; return () => u.forEach((x) => URL.revokeObjectURL(x)); }, []);
  const drop = (list: Shot[]) => list.forEach((s) => { URL.revokeObjectURL(s.url); urls.current.delete(s.url); });

  const addFiles = (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    const room = Math.max(0, maxCount - shots.length);
    const added = imgs.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) }));
    added.forEach((s) => urls.current.add(s.url));
    setError(imgs.length > room ? `사진은 한 번에 ${maxCount}장까지 올릴 수 있어요.` : '');
    setShots([...shots, ...added]);
  };
  const removeShot = (i: number) => { drop([shots[i]]); setShots(shots.filter((_, k) => k !== i)); };

  const run = async () => {
    const sample = sampleRef.current;
    if (!sample || !shots.length) return;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setBusy(true); setError(''); setDone(undefined);
    try {
      const data = await sample.json(photoPrompt(shots.length), { images: shots.map((s) => s.file), signal: c.signal });
      const { team: read, warnings, name } = membersFromPhoto(data);
      if (!read.length) { setError('사진에서 포켓몬을 찾지 못했어요. 파티 화면이 잘 보이게 캡처해 주세요.' + (warnings.length ? ` (${warnings.join(' / ')})` : '')); return; }
      const slots: Slots = [...read, ...Array(6).fill(undefined)].slice(0, 6);
      const party = newParty(slots, name ?? `사진 파티 ${today()}`);
      const prev = { team, active: activePartyId };
      onPartiesChange([party, ...parties]);
      setTeam(slots);
      onActiveParty(party.id);
      const notes = data && typeof data === 'object' && 'notes' in data && typeof (data as { notes: unknown }).notes === 'string' ? (data as { notes: string }).notes : undefined;
      setDone({ party, warnings, notes, prev });
      drop(shots);
      setShots([]);
    } catch (e) {
      const code = (e as { code?: string })?.code ?? '';
      if (code === 'cancelled') return;
      if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'images_unavailable'].includes(code)) setAvail('no');
      setError(ERROR_TEXT[code] ?? '사진을 읽다가 문제가 생겼어요. 다시 눌러 주세요.');
    } finally {
      if (ctl.current === c) { ctl.current = null; setBusy(false); }
    }
  };

  const undo = () => {
    if (!done) return;
    onPartiesChange(parties.filter((p) => p.id !== done.party.id));
    setTeam(done.prev.team);
    onActiveParty(done.prev.active);
    setDone(undefined);
  };

  return (
    <details className="photo-import samples" open={avail === 'yes' && !collapsed}>
      <summary>사진으로 파티 넣기</summary>
      {avail === 'checking' && <p className="muted small">확인하는 중…</p>}
      {avail === 'no' && (
        <p className="muted small">
          사진 읽기는 Claude 앱(claude.ai) 안에서 이 페이지를 열고 Claude 사용을 허용했을 때만 쓸 수 있어요.
          대신 아래 「팀 텍스트 붙여넣기」로 넣을 수 있어요.
        </p>
      )}
      {avail === 'yes' && (
        <div
          className="photo-drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); addFiles(Array.from(e.dataTransfer.files)); }}
          onPaste={(e) => addFiles(Array.from(e.clipboardData.files))}
          tabIndex={0}
        >
          <p className="muted small">
            게임의 파티 화면 캡처를 올리면 Claude가 포켓몬·도구·특성·성격·SP(또는 능력치)·기술을 읽어 파티로 만들고 「저장한 파티」에 바로 저장해요.
            한 파티가 여러 장이면 같이 올려 주세요 (최대 {maxCount}장). 붙여넣기(Ctrl+V)·끌어다 놓기도 돼요.
            능력치만 보이면 SP는 능력치로 거꾸로 계산해요. 읽을 때 Claude 사용량이 조금 쓰여요.
          </p>
          <div className="photo-row">
            <label className="button-like">
              사진 고르기
              <input type="file" accept={accept} multiple hidden onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
            </label>
            <button className="primary" disabled={!shots.length || busy} onClick={run}>{busy ? '읽는 중… (30초~1분)' : '사진 읽고 파티로 저장'}</button>
            {busy && <button onClick={() => ctl.current?.abort()}>멈추기</button>}
          </div>
          {shots.length > 0 && (
            <div className="photo-thumbs">
              {shots.map((s, i) => (
                <figure key={s.url}>
                  <img src={s.url} alt={`캡처 ${i + 1}`} />
                  <button className="chip" aria-label="빼기" onClick={() => removeShot(i)} disabled={busy}>×</button>
                </figure>
              ))}
            </div>
          )}
        </div>
      )}
      {error && <p className="warn small">{error}</p>}
      {done && (
        <div className="photo-done">
          <p className="ok small party-msg">
            「{done.party.name}」({partyMembers(done.party).join(' · ')})로 저장하고 편집 칸에 넣었어요. 「선출 추천」 탭에서 바로 불러올 수 있어요.
            <button className="chip" onClick={undo}>되돌리기</button>
          </p>
          {(done.warnings.length > 0 || done.notes) && (
            <ul className="notes">
              {done.warnings.map((w) => <li key={w} className="note note-warning">{w}</li>)}
              {done.notes && <li className="note note-info">Claude 메모: {done.notes}</li>}
            </ul>
          )}
          <p className="muted small">사진 읽기는 틀릴 수 있어요. 아래 편집 칸에서 한 번 확인하고, 고쳤다면 「저장한 파티」에서 덮어쓰기 해 주세요.</p>
        </div>
      )}
    </details>
  );
}
