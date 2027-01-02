import { useEffect, useMemo, useState } from 'react';
import { threatInfo, type ThreatInfo } from './lib/analysis';
import { REGULATION } from './lib/regulation';
import { SPECIES } from './lib/dex';
import type { TeamMember } from './lib/team';
import { USAGE_MD } from './data/usage';
import { load, save } from './lib/storage';
import { newSample, sampleFor, type Sample } from './lib/samples';
import { BuilderView } from './components/BuilderView';
import { AnalysisView } from './components/AnalysisView';
import { MetaView } from './components/MetaView';
import { CalcView } from './components/CalcView';
import { SelectionView } from './components/SelectionView';
import { QuickSearch } from './components/QuickSearch';
import { BATTLE_SOURCE } from './lib/battledata';
import { loadParties, withSeeds, type SavedParty } from './lib/parties';
import { SEED_PARTIES } from './data/seedParties';
import { PartiesView } from './components/PartiesView';
import { loadRecords, type BattleRecord } from './lib/battlelog';
import type { PartyProps } from './components/PartyShelf';

type Tab = 'build' | 'analyze' | 'parties' | 'select' | 'search' | 'calc' | 'meta';
const TABS: { id: Tab; label: string; short?: string }[] = [
  { id: 'build', label: '파티 자동 구성', short: '자동 구성' },
  { id: 'analyze', label: '분석·피드백' },
  { id: 'parties', label: '내 파티' },
  { id: 'select', label: '선출 추천' },
  { id: 'search', label: '빠른 검색' },
  { id: 'calc', label: '데미지 계산' },
  { id: 'meta', label: '환경 분석' },
];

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
  const [samples, setSamplesState] = useState<Sample[]>(() => load<Sample[]>('md-samples', []).filter((x) => SPECIES[x.member?.speciesId]));
  const setSamples = (next: Sample[]) => { setSamplesState(next); save('md-samples', next); };
  const sampleActions = {
    samples,
    onSave: (m: TeamMember) => setSamples([newSample(m), ...samples]),
    onChange: (next: Sample[]) => setSamples(next),
  };
  const [parties, setPartiesState] = useState<SavedParty[]>(() => {
    const saved = loadParties(load<unknown>('md-parties', []));
    const seeded = load<string[]>('md-seeded', []);
    const r = withSeeds(saved, SEED_PARTIES, Array.isArray(seeded) ? seeded : []);
    if (r.parties !== saved) { save('md-parties', r.parties); save('md-seeded', r.seeded); }
    return r.parties;
  });
  const [activePartyId, setActivePartyId] = useState<string | undefined>(() => load<string | null>('md-party-active', null) ?? undefined);
  const partyProps: PartyProps = {
    parties,
    onPartiesChange: (next) => { setPartiesState(next); save('md-parties', next); },
    activePartyId,
    onActiveParty: (id) => { setActivePartyId(id); save('md-party-active', id ?? null); },
  };
  const [records, setRecordsState] = useState<BattleRecord[]>(() => loadRecords(load<unknown>('md-battles', [])));
  const onRecordsChange = (next: BattleRecord[]) => { setRecordsState(next); save('md-battles', next); };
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
    () => ranking.map((id, i) => threatInfo(id, i + 1, sampleFor(samples, id)?.member)).filter((x): x is ThreatInfo => !!x),
    [ranking, samples],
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
              <span className={t.short ? 'tab-long' : undefined}>{t.label}</span>{t.short && <span className="tab-short">{t.short}</span>}{t.id === 'analyze' && members.length > 0 && <span className="count">{members.length}</span>}
              {t.id === 'parties' && parties.length > 0 && <span className="count">{parties.length}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main>
        {tab === 'build' && (
          <BuilderView
            threats={threats}
            usageRanking={ranking}
            samples={samples}
            onUseTeam={(t) => { setTeam([...t, ...Array(6).fill(undefined)].slice(0, 6)); go('analyze'); }}
          />
        )}
        {tab === 'analyze' && <AnalysisView team={team} setTeam={setTeam} threats={threats} usageRanking={ranking} {...sampleActions} {...partyProps} />}
        {tab === 'parties' && <PartiesView {...partyProps} team={team} setTeam={setTeam} onGo={go} records={records} />}
        {tab === 'search' && <QuickSearch team={members} threats={threats} />}
        {tab === 'select' && <SelectionView team={members} slots={team} setTeam={setTeam} threats={threats} samples={samples} {...partyProps} onEditTeam={() => go('analyze')} records={records} onRecordsChange={onRecordsChange} />}
        {tab === 'calc' && <CalcView team={members} threats={threats} {...sampleActions} />}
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
            {' '}성격·SP 배분·도구·특성·기술 사용률: Battle data provided by <a href={BATTLE_SOURCE.url} target="_blank" rel="noreferrer">{BATTLE_SOURCE.name}</a> ({BATTLE_SOURCE.date}).
          </p>
        </details>
      </footer>
    </div>
  );
}
