import React, { useState, useEffect } from 'react';

class TabErrorBoundary extends React.Component<
  { tabKey: string; onResetTab: () => void; children: React.ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { tabKey: string; onResetTab: () => void; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected rendering error' };
  }

  componentDidUpdate(prevProps: { tabKey: string }) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="sovereign-card p-8 rounded-2xl border border-rose-200 bg-rose-50/70 text-center space-y-3">
          <h3 className="text-base font-black text-rose-800">Something went wrong in this view</h3>
          <p className="text-xs text-rose-700 font-mono">{this.state.errorMessage}</p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              Retry View
            </button>
            <button
              onClick={this.props.onResetTab}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
            >
              Go to Overview
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { Sidebar, TabType } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { SquadView } from './components/SquadView';
import { PlayerProfileView } from './components/PlayerProfileView';
import { TacticsView } from './components/TacticsView';
import { TrainingView } from './components/TrainingView';
import { YouthView } from './components/YouthView';
import { FinancesView } from './components/FinancesView';
import { StadiumView } from './components/StadiumView';
import { MatchesView } from './components/MatchesView';
import { CalendarView } from './components/CalendarView';
import { StaffView } from './components/StaffView';
import { RecordsView } from './components/RecordsView';
import { SettingsView } from './components/SettingsView';
import { ImportView } from './components/ImportView';
import { 
  fallbackClub, 
  fallbackSquad, 
  fallbackTrainingLogs, 
  fallbackNets, 
  fallbackMatches, 
  fallbackRecords
} from './lib/mockData';
import { recalculateStatsFromMatches } from './lib/matchStatsEngine';
import { resetGoogleSheetsDatabase } from './lib/googleSheetsService';
import { 
  Club, 
  Player, 
  TrainingLog, 
  NetAllocation, 
  MatchRecord, 
  StadiumTier, 
  FinancialRecord,
  StaffMember,
  CalendarEvent,
  CricketRecord 
} from './types/database';

export function App() {
  const [currentTab, setCurrentTab] = useState<TabType>('overview');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | undefined>(undefined);

  const [club, setClub] = useState<Club>(() => {
    try {
      const saved = localStorage.getItem('bt360_club');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.fan_mood) parsed.fan_mood = String(parsed.fan_mood).replace(/[^\x20-\x7E]/g, '').trim();
        if (parsed.sponsor_confidence) parsed.sponsor_confidence = String(parsed.sponsor_confidence).replace(/[^\x20-\x7E]/g, '').trim();
        if (parsed.morale) parsed.morale = String(parsed.morale).replace(/[^\x20-\x7E]/g, '').trim();
        return parsed;
      }
      return fallbackClub;
    } catch {
      return fallbackClub;
    }
  });

  const [squad, setSquad] = useState<Player[]>(() => {
    try {
      const saved = localStorage.getItem('bt360_squad');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Strip any accidental match-title entries (e.g. "Team A v Team B") from squad
          const valid = parsed.filter((p: Player) => p.name && !/\s+v(?:s)?\s+/i.test(p.name));
          if (valid.length !== parsed.length) {
            localStorage.setItem('bt360_squad', JSON.stringify(valid));
          }
          return valid;
        }
        return parsed;
      }
      return fallbackSquad;
    } catch {
      return fallbackSquad;
    }
  });

  const [trainingLogs, setTrainingLogs] = useState<TrainingLog[]>(fallbackTrainingLogs);

  const [nets, setNets] = useState<NetAllocation[]>(() => {
    try {
      const saved = localStorage.getItem('bt360_nets');
      return saved ? JSON.parse(saved) : fallbackNets;
    } catch {
      return fallbackNets;
    }
  });

  const [matches, setMatches] = useState<MatchRecord[]>(() => {
    try {
      const saved = localStorage.getItem('bt360_matches');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Auto-purge any corrupted/phantom matches
          const valid = parsed.filter((m: MatchRecord) => 
            m.opponent_club !== 'Opposition XI' && 
            m.opponent_club !== 'Opposition' &&
            m.id !== 'M-724157' && 
            m.id !== 'M-689498' &&
            m.id !== '724157' && 
            m.id !== '689498'
          );
          localStorage.setItem('bt360_matches', JSON.stringify(valid));
          return valid;
        }
      }
      return fallbackMatches;
    } catch {
      return fallbackMatches;
    }
  });

  const [stadiumTiers, setStadiumTiers] = useState<StadiumTier[]>(() => {
    try {
      const saved = localStorage.getItem('bt360_stadiumTiers');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [finances, setFinances] = useState<FinancialRecord[]>(() => {
    try {
      const saved = localStorage.getItem('bt360_finances');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [staff, setStaff] = useState<StaffMember[]>(() => {
    try {
      const saved = localStorage.getItem('bt360_staff');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [calendar, setCalendar] = useState<CalendarEvent[]>(() => {
    try {
      const saved = localStorage.getItem('bt360_calendar');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [records, setRecords] = useState<CricketRecord[]>(() => {
    try {
      const saved = localStorage.getItem('bt360_records');
      return saved ? JSON.parse(saved) : fallbackRecords;
    } catch {
      return fallbackRecords;
    }
  });

  // LocalStorage synchronizers
  useEffect(() => {
    document.title = club.name && club.name !== 'Awaiting Club Import'
      ? `BT360MAK - ${club.name}`
      : 'BT360MAK - Battrick Sovereign Intelligence Suite';
  }, [club.name]);

  useEffect(() => {
    try {
      localStorage.setItem('bt360_squad', JSON.stringify(squad));
    } catch (e) {
      console.warn('LocalStorage squad write error', e);
    }
  }, [squad]);

  useEffect(() => {
    try {
      localStorage.setItem('bt360_matches', JSON.stringify(matches));
    } catch (e) {
      console.warn('LocalStorage matches write error', e);
    }
  }, [matches]);

  useEffect(() => {
    try {
      localStorage.setItem('bt360_records', JSON.stringify(records));
    } catch (e) {
      console.warn('LocalStorage records write error', e);
    }
  }, [records]);

  // 1-Click Browser Bookmarklet & Cross-Window Ingest Listener
  useEffect(() => {
    if (window.opener) {
      try {
        window.opener.postMessage('BT360_READY', '*');
      } catch (e) {
        console.warn('Opener postMessage notice:', e);
      }
    }

    const handleIncomingMessage = (event: MessageEvent) => {
      if (event.data && (event.data.type === 'BT360_ONE_CLICK_IMPORT' || event.data.type === 'BT360_IMPORT_HTML') && event.data.html) {
        setCurrentTab('import');
        window.dispatchEvent(new CustomEvent('bt360:bookmarklet-import', { detail: event.data }));
      }
    };

    window.addEventListener('message', handleIncomingMessage);
    return () => window.removeEventListener('message', handleIncomingMessage);
  }, []);

  const handleFactoryReset = async () => {
    try {
      localStorage.setItem('bt360_matches', '[]');
      localStorage.setItem('bt360_records', '[]');
      localStorage.setItem('bt360_finances', '[]');
      localStorage.setItem('bt360_squad', '[]');
      localStorage.setItem('bt360_recent_imports', '[]');
      localStorage.setItem('bt360_stadiumTiers', '[]');
      localStorage.setItem('bt360_staff', '[]');
      localStorage.setItem('bt360_calendar', '[]');
      localStorage.setItem('bt360_club', JSON.stringify(fallbackClub));
      localStorage.removeItem('bt360_nets');

      setClub(fallbackClub);
      setMatches([]);
      setRecords([]);
      setFinances([]);
      setSquad([]);
      setTrainingLogs([]);
      setStadiumTiers([]);
      setStaff([]);
      setCalendar([]);
      setNets([]);

      resetGoogleSheetsDatabase().catch(sErr => console.warn('Google Sheets reset notice:', sErr));
    } catch (err) {
      console.warn('Reset error:', err);
    }
  };

  return (
    <div className="min-h-screen flex flex-col cricket-stadium-canvas text-slate-900">
      {/* Immersive Cricket Sport Header */}
      <Header club={club} onOpenImport={() => setCurrentTab('import')} />

      {/* Main Workspace: Navigation Sidebar + Console Stage */}
      <div className="flex flex-1 min-h-[calc(100vh-58px)]">
        <Sidebar 
          currentTab={currentTab} 
          onSelectTab={setCurrentTab}
          squadCount={squad.length}
          popsCount={trainingLogs.length}
          club={club}
        />

        <main className="flex-1 p-5 lg:p-7 w-full min-w-0 max-w-[1600px] mx-auto overflow-y-auto">
          <TabErrorBoundary tabKey={currentTab} onResetTab={() => setCurrentTab('overview')}>
          {currentTab === 'overview' && (
            <DashboardView 
              club={club} 
              squad={squad} 
              onNavigate={(tab) => setCurrentTab(tab)} 
              onSelectPlayer={(pid) => setSelectedPlayerId(pid)}
            />
          )}

          {currentTab === 'squad' && (
            <SquadView 
              squad={squad} 
              onViewDossier={(pid) => {
                setSelectedPlayerId(pid);
                setCurrentTab('player-dossier');
              }}
              onNavigateToImport={() => setCurrentTab('import')}
            />
          )}

          {currentTab === 'player-dossier' && (
            <PlayerProfileView 
              squad={squad} 
              selectedPlayerId={selectedPlayerId} 
              matches={matches}
              club={club}
            />
          )}

          {currentTab === 'best-xi' && (
            <TacticsView squad={squad} mode="best-xi" initialTab="lineup" club={club} />
          )}

          {currentTab === 'tactics' && (
            <TacticsView squad={squad} mode="tactics" initialTab="pitch" club={club} />
          )}

          {currentTab === 'training' && (
            <TrainingView 
              logs={trainingLogs} 
              nets={nets} 
              squad={squad} 
            />
          )}

          {currentTab === 'youth' && (
            <YouthView 
              squad={squad} 
              club={club}
              onPromotePlayer={(newPlayer) => {
                setSquad(prev => [newPlayer, ...prev]);
                setSelectedPlayerId(newPlayer.id);
              }}
            />
          )}

          {currentTab === 'finances' && (
            <FinancesView finances={finances} club={club} />
          )}

          {currentTab === 'stadium' && (
            <StadiumView tiers={stadiumTiers} club={club} />
          )}

          {currentTab === 'fixtures' && (
            <MatchesView 
              matches={matches} 
              club={club}
              onNavigateToImport={() => setCurrentTab('import')}
              onDeleteMatch={(matchId) => {
                setMatches(prev => {
                  const remaining = prev.filter(m => m.id !== matchId);
                  localStorage.setItem('bt360_matches', JSON.stringify(remaining));
                  const { updatedSquad, updatedRecords } = recalculateStatsFromMatches(remaining, squad);
                  setSquad(updatedSquad);
                  setRecords(updatedRecords);
                  localStorage.setItem('bt360_squad', JSON.stringify(updatedSquad));
                  localStorage.setItem('bt360_records', JSON.stringify(updatedRecords));
                  return remaining;
                });
              }}
              onClearMatches={() => {
                setMatches([]);
                localStorage.setItem('bt360_matches', '[]');
                const { updatedSquad, updatedRecords } = recalculateStatsFromMatches([], squad);
                setSquad(updatedSquad);
                setRecords(updatedRecords);
                localStorage.setItem('bt360_squad', JSON.stringify(updatedSquad));
                localStorage.setItem('bt360_records', JSON.stringify(updatedRecords));
              }}
            />
          )}

          {currentTab === 'calendar' && (
            <CalendarView events={calendar} />
          )}

          {currentTab === 'staff' && (
            <StaffView staff={staff} />
          )}

          {currentTab === 'records' && (
            <RecordsView 
              records={records} 
              club={club}
              onNavigateToImport={() => setCurrentTab('import')}
            />
          )}

          {currentTab === 'database' && (
            <SettingsView 
              club={club}
              squad={squad}
              matches={matches}
              records={records}
              finances={finances}
              stadiumTiers={stadiumTiers}
              nets={nets}
              staff={staff}
              calendar={calendar}
              onResetAllData={handleFactoryReset} 
            />
          )}

          {currentTab === 'import' && (
            <ImportView 
              club={club} 
              squad={squad} 
              matches={matches}
              records={records}
              finances={finances}
              stadiumTiers={stadiumTiers}
              nets={nets}
              staff={staff}
              calendar={calendar}
              onResetAllData={handleFactoryReset}
              onImportSquad={(newSquad) => {
                setSquad(newSquad);
              }}
              onImportClub={(newClub) => {
                setClub(newClub);
              }}
              onImportFinances={(newFinances) => {
                setFinances(newFinances);
              }}
              onImportMatches={(newMatches) => {
                setMatches(newMatches);
              }}
              onImportRecords={(newRecords) => {
                setRecords(newRecords);
              }}
              onImportStadium={(newTiers) => {
                setStadiumTiers(newTiers);
              }}
              onImportNets={(newNets) => {
                setNets(newNets);
              }}
              onImportCalendar={(newEvents) => {
                setCalendar(newEvents);
              }}
              onImportStaff={(newStaff) => {
                setStaff(newStaff);
              }}
            />
          )}
          </TabErrorBoundary>
        </main>
      </div>

      {/* Sovereign Intelligence Suite Footer */}
      <Footer club={club} />
    </div>
  );
}

export default App;
