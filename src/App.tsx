import { useEffect, useMemo, useState } from 'react';
import { threatInfo, type ThreatInfo } from './lib/analysis';
import { REGULATION } from './lib/regulation';
import { SPECIES } from './lib/dex';
import type { TeamMember } from './lib/team';
import { USAGE_MD } from './data/usage';
import { BuilderView } from './components/BuilderView';
import { AnalysisView } from './components/AnalysisView';
import { MetaView } from './components/MetaView';
import { CalcView } from './components/CalcView';

type Tab = 'build' | 'analyze' | 'calc' | 'meta';
const TABS: { id: Tab; label: string }[] = [
  { id: 'build', label: '파티 자동 구성' },
  { id: 'analyze', label: '분석·피드백' },
  { id: 'calc', label: '데미지 계산' },
  { id: 'meta', label: '환경 분석' },
];

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* 저장소를 못 쓰는 환경 */ }
}

function tabFromHash(): Tab {
  const h = location.hash.slice(1);
  return TABS.some((t) => t.id === h) ? (h as Tab) : 'build';
}

export default function App() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [team, setTeamState] = useState<(TeamMember | undefined)[]>(() => {
    const t = load<(TeamMember | null)[]>('md-team', []);
    const valid = t.map((m) => (m && SPECIES[m.speciesId] ? m : undefined));
    return [...valid, ...Array(6).fill(undefined)].slice(0, 6);
  });
  const [customRanking, setCustomRanking] = useState<string[] | null>(() => load<string[] | null>('md-usage', null));

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (t: Tab) => {
    setTab(t);
    try { history.replaceState(null, '', `#${t}`); } catch { /* 무시 */ }
    window.scrollTo({ top: 0 });
  };

  const setTeam = (t: (TeamMember | undefined)[]) => {
    setTeamState(t);
    save('md-team', t.map((m) => m ?? null));
  };

  const ranking = useMemo(() => (customRanking ?? USAGE_MD.ranking).filter((id) => SPECIES[id]), [customRanking]);
  const threats = useMemo(
    () => ranking.map((id, i) => threatInfo(id, i + 1)).filter((x): x is ThreatInfo => !!x),
    [ranking],
  );
  const members = team.filter((m): m is TeamMember => !!m);

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <h1>챔피언스 파티 빌더</h1>
          <p>{REGULATION.name} · {REGULATION.format} · {REGULATION.period}</p>
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => go(t.id)}>
              {t.label}{t.id === 'analyze' && members.length > 0 && <span className="count">{members.length}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main>
        {tab === 'build' && (
          <BuilderView
            threats={threats}
            usageRanking={ranking}
            onUseTeam={(t) => { setTeam([...t, ...Array(6).fill(undefined)].slice(0, 6)); go('analyze'); }}
          />
        )}
        {tab === 'analyze' && <AnalysisView team={team} setTeam={setTeam} threats={threats} />}
        {tab === 'calc' && <CalcView team={members} threats={threats} />}
        {tab === 'meta' && (
          <MetaView
            threats={threats}
            usage={USAGE_MD}
            custom={!!customRanking}
            onSaveRanking={(ids) => { setCustomRanking(ids); save('md-usage', ids); }}
            team={members}
          />
        )}
      </main>

      <footer>
        <details>
          <summary>레귤레이션 M-D 규칙과 데이터 출처</summary>
          <ul>{REGULATION.rules.map((r) => <li key={r}>{r}</li>)}</ul>
          <p className="muted small">
            규칙·참가 가능 포켓몬·기술·도구: {REGULATION.source}. 한국어 이름: PokeAPI.
            사용률: {USAGE_MD.sources.map((s) => s.name).join(', ')} ({USAGE_MD.snapshot}).
          </p>
        </details>
      </footer>
    </div>
  );
}
