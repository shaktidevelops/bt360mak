import React, { useState, useMemo } from 'react';
import { CalendarEvent } from '../types/database';
import { CalendarDays, BookOpen, Zap, CircleDollarSign, Trophy, Search, Sparkles } from 'lucide-react';

interface CalendarViewProps {
  events: CalendarEvent[];
}

export const CalendarView: React.FC<CalendarViewProps> = ({ events }) => {
  const [activeSubTab, setActiveSubTab] = useState<'calendar' | 'diary'>('calendar');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [selectedWeek, setSelectedWeek] = useState<string>('ALL');
  const [diarySearch, setDiarySearch] = useState<string>('');

  const diaryEvents = useMemo(
    () => events.filter(e => e.dayOfWeek === 'Diary' || e.id.startsWith('diary-')),
    [events]
  );

  const calendarEvents = useMemo(
    () => events.filter(e => e.dayOfWeek !== 'Diary' && !e.id.startsWith('diary-')),
    [events]
  );

  const availableWeeks = useMemo(() => {
    const weeks = new Set<string>();
    calendarEvents.forEach(e => {
      const m = e.dayOfWeek?.match(/Week\s+(\d+)/i);
      if (m) weeks.add(m[1]);
    });
    return Array.from(weeks).sort((a, b) => Number(a) - Number(b));
  }, [calendarEvents]);

  const filteredCalendar = useMemo(() => {
    return calendarEvents.filter(e => {
      if (selectedWeek !== 'ALL') {
        const m = e.dayOfWeek?.match(/Week\s+(\d+)/i);
        if (!m || m[1] !== selectedWeek) return false;
      }
      if (filterType === 'MATCHES') return e.type.startsWith('MATCH');
      if (filterType === 'TRAINING') return e.type === 'TRAINING_POP' || e.type === 'YOUTH_DRAFT';
      if (filterType === 'FINANCE') return e.type === 'FINANCE_UPDATE' || e.type === 'SPONSOR_PAYMENT';
      return true;
    });
  }, [calendarEvents, selectedWeek, filterType]);

  const filteredDiary = useMemo(() => {
    if (!diarySearch.trim()) return diaryEvents;
    const q = diarySearch.toLowerCase();
    return diaryEvents.filter(e => e.details.toLowerCase().includes(q) || e.date.toLowerCase().includes(q));
  }, [diaryEvents, diarySearch]);

  return (
    <div className="space-y-6">
      {/* Header & Top-Level Switcher: Season Calendar vs Team Diary */}
      <div className="sovereign-card p-6 rounded-2xl border-emerald-500/40 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-emerald-700">
            <CalendarDays className="w-4 h-4 text-emerald-600" />
            <span>Clubhouse Schedule &amp; Activity Hub</span>
          </div>
          <h2 className="text-2xl font-black text-slate-900 mt-1">
            {activeSubTab === 'calendar' ? 'Battrick 16-Week Season Calendar' : 'Club Team Diary Log'}
          </h2>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
            {activeSubTab === 'calendar'
              ? 'Official 16-week Battrick season schedule: FC/OD/BT20 rounds, Cup days, Training Updates, Youth Pulls, and Financial Updates.'
              : 'Chronological log of all imported Team Diary events: match gate receipts, transfers, staff changes, academy pulls, and membership growth.'}
          </p>
        </div>

        <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-xl border border-slate-200 self-start lg:self-auto shrink-0">
          <button
            onClick={() => setActiveSubTab('calendar')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'calendar'
                ? 'bg-emerald-600 text-white shadow-md'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarDays className="w-4 h-4 shrink-0" />
            <span>Season Calendar</span>
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${activeSubTab === 'calendar' ? 'bg-emerald-800 text-emerald-100' : 'bg-white text-slate-600'}`}>
              {calendarEvents.length}
            </span>
          </button>

          <button
            onClick={() => setActiveSubTab('diary')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'diary'
                ? 'bg-emerald-600 text-white shadow-md'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>Team Diary</span>
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${activeSubTab === 'diary' ? 'bg-emerald-800 text-emerald-100' : 'bg-white text-slate-600'}`}>
              {diaryEvents.length}
            </span>
          </button>
        </div>
      </div>

      {/* TAB 1: SEASON CALENDAR */}
      {activeSubTab === 'calendar' && (
        <div className="space-y-4">
          {/* Calendar Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-white rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {['ALL', 'MATCHES', 'TRAINING', 'FINANCE'].map((f) => (
                <button
                  key={f}
                  onClick={() => setFilterType(f)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    filterType === f
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {availableWeeks.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-slate-500">Week:</span>
                <select
                  value={selectedWeek}
                  onChange={(e) => setSelectedWeek(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 font-bold text-slate-800 text-xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="ALL">All 16 Weeks</option>
                  {availableWeeks.map(w => (
                    <option key={w} value={w}>Week {w}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {filteredCalendar.length === 0 ? (
            <div className="sovereign-card p-10 rounded-2xl border-slate-200 text-center space-y-2">
              <CalendarDays className="w-8 h-8 text-emerald-600 mx-auto opacity-70" />
              <h3 className="text-sm font-black text-slate-900">No Season Calendar Imported Yet</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Go to <strong>Import Battrick</strong> and paste your <code>calendar.asp</code> HTML to populate the full 16-week Battrick season schedule here.
              </p>
            </div>
          ) : (
            <div className="sovereign-card rounded-2xl border-slate-200 overflow-hidden shadow-md">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-emerald-900 text-white font-black uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-4">Week &amp; Day</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Scheduled Battrick Events</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {filteredCalendar.map((ev) => {
                      const isToday = ev.time === 'TODAY';
                      const isMatch = ev.type.startsWith('MATCH');
                      const isTraining = ev.type === 'TRAINING_POP' || ev.type === 'YOUTH_DRAFT';
                      return (
                        <tr
                          key={ev.id}
                          className={
                            isToday
                              ? 'bg-amber-50/90 font-semibold'
                              : 'hover:bg-emerald-50/40 transition-colors'
                          }
                        >
                          <td className="py-3 px-4 whitespace-nowrap font-bold text-slate-800">
                            <span>{ev.dayOfWeek}</span>
                            {isToday && (
                              <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[9px] font-black uppercase">
                                TODAY
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-mono font-bold text-emerald-700">
                            {ev.date}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black border ${
                              isMatch
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : isTraining
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-teal-50 text-teal-800 border-teal-200'
                            }`}>
                              {isMatch ? <Trophy className="w-3 h-3" /> : isTraining ? <Zap className="w-3 h-3" /> : <CircleDollarSign className="w-3 h-3" />}
                              <span>{ev.type.replace('_', ' ')}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-700 leading-relaxed">
                            {ev.details}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: TEAM DIARY */}
      {activeSubTab === 'diary' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-white rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <Sparkles className="w-4 h-4 text-emerald-600" />
              <span>{filteredDiary.length} Club Diary Entries</span>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={diarySearch}
                onChange={(e) => setDiarySearch(e.target.value)}
                placeholder="Search diary (e.g. gate, cup, hired, bought)..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {filteredDiary.length === 0 ? (
            <div className="sovereign-card p-10 rounded-2xl border-slate-200 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-emerald-600 mx-auto opacity-70" />
              <h3 className="text-sm font-black text-slate-900">No Team Diary Entries Imported Yet</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Go to <strong>Import Battrick</strong> and paste your <code>diary.asp</code> HTML to view your club activity log here.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredDiary.map((ev) => {
                const isMatch = ev.type.startsWith('MATCH');
                const isTraining = ev.type === 'TRAINING_POP' || ev.type === 'YOUTH_DRAFT';
                return (
                  <div
                    key={ev.id}
                    className="sovereign-card p-4 rounded-xl border-slate-200 hover:border-emerald-400 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-xl shrink-0 ${
                        isMatch
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          : isTraining
                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                          : 'bg-teal-100 text-teal-800 border border-teal-200'
                      }`}>
                        {isMatch ? <Trophy className="w-4 h-4" /> : isTraining ? <Zap className="w-4 h-4" /> : <CircleDollarSign className="w-4 h-4" />}
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-900 leading-relaxed">{ev.details}</p>
                        <span className="text-[10px] font-mono text-slate-500">{ev.type.replace('_', ' ')}</span>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono text-[11px] font-black shrink-0 self-start sm:self-auto">
                      {ev.date}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
