import { useState } from 'react';
import { SPECIES, searchSpecies } from '../lib/dex';
import { TypeBadge } from './Panels';

interface Props {
  value?: string;
  placeholder?: string;
  onChange: (speciesId: string | undefined) => void;
}

/** 한글·영문 이름으로 포켓몬 검색 */
export function SpeciesPicker({ value, placeholder = '포켓몬 이름 (예: 한카리아스)', onChange }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const selected = value ? SPECIES[value] : undefined;
  const results = searchSpecies(query, 10);

  if (selected && !open) {
    return (
      <div className="picker picked">
        <button type="button" className="picked-btn" onClick={() => { setOpen(true); setQuery(''); }}>
          <strong>{selected.ko}</strong>
          <span className="types">{selected.types.map((t) => <TypeBadge key={t} type={t} />)}</span>
        </button>
        <button type="button" className="ghost" aria-label="지우기" onClick={() => onChange(undefined)}>✕</button>
      </div>
    );
  }

  return (
    <div className="picker">
      <input
        type="search"
        value={query}
        autoFocus={open}
        placeholder={placeholder}
        onChange={(e) => setQuery(e.target.value)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[0]) { onChange(results[0].id); setQuery(''); setOpen(false); }
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {query && (
        <ul className="suggest">
          {results.length === 0 && <li className="muted">M-D에서 쓸 수 있는 포켓몬 중에 없습니다.</li>}
          {results.map((s) => (
            <li key={s.id}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(s.id); setQuery(''); setOpen(false); }}>
                <span>{s.ko}</span>
                <span className="muted small">{s.name}</span>
                <span className="types">{s.types.map((t) => <TypeBadge key={t} type={t} />)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
