import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Club, 
  Player, 
  FinancialRecord, 
  MatchRecord, 
  StadiumTier, 
  NetAllocation, 
  StaffMember, 
  CalendarEvent,
  CricketRecord
} from '../types/database';
import { 
  Download, 
  Upload, 
  FileText, 
  CheckCircle2, 
  Table, 
  Sparkles, 
  RefreshCw, 
  Copy, 
  FolderOpen, 
  DollarSign, 
  Building, 
  Users, 
  Trophy,
  Calendar,
  Clock,
  History,
  Trash2,
  AlertTriangle,
  Play,
  ExternalLink,
  FileCode,
  FolderUp,
  Layers,
  CheckCircle,
  AlertCircle,
  Zap,
  Clipboard
} from 'lucide-react';
import { 
  syncToGoogleSheets, 
  saveSquadToGoogleSheets, 
  saveMatchesToGoogleSheets, 
  resetGoogleSheetsDatabase,
  GOOGLE_SHEET_URL,
  APPS_SCRIPT_EDITOR_URL,
  getAppsScriptUrl,
  setAppsScriptUrl,
  pingGoogleSheets,
  fetchAllFromGoogleSheets,
  isGoogleSheetsConfigured
} from '../lib/googleSheetsService';
import { 
  parseBattrickScorecard, 
  parseBattrickPavilion,
  recalculateStatsFromMatches,
  parseBattrickFixtures,
  EMPTY_STATS
} from '../lib/matchStatsEngine';
import {
  parseBattrickPlayerDetails,
  parseBattrickDiary,
  parseBattrickCalendar,
  parseBattrickNets,
  parseBattrickFinances,
  parseBattrickClubInfo
} from '../lib/domainParsers';

export interface ImportHistoryEntry {
  id: string;
  timestamp: string;
  type: 'scorecard' | 'squad' | 'playerdetails' | 'finances' | 'ground' | 'nets' | 'fixtures' | 'diary' | 'calendar' | 'general';
  title: string;
  originalDate?: string;
  matchId?: string;
  details: string;
  badgeText: string;
  statsCalculated?: string;
  status: 'success' | 'info';
}

interface ImportViewProps {
  club: Club;
  squad: Player[];
  matches?: MatchRecord[];
  records?: CricketRecord[];
  finances?: FinancialRecord[];
  stadiumTiers?: StadiumTier[];
  nets?: NetAllocation[];
  staff?: StaffMember[];
  calendar?: CalendarEvent[];
  onResetAllData?: () => void;
  onImportSquad: (newSquad: Player[]) => void;
  onImportClub: (newClub: Club) => void;
  onImportFinances?: (newFinances: FinancialRecord[]) => void;
  onImportMatches?: (newMatches: MatchRecord[]) => void;
  onImportRecords?: (newRecords: CricketRecord[]) => void;
  onImportStadium?: (newTiers: StadiumTier[]) => void;
  onImportNets?: (newNets: NetAllocation[]) => void;
  onImportCalendar?: (newEvents: CalendarEvent[]) => void;
  onImportStaff?: (newStaff: StaffMember[]) => void;
}

/**
 * Reusable helper to extract squad players from HTML or plain text.
 * Strictly captures player IDs from href="playerdetails.asp?playerID=XXXX"
 * Supports multiple HTML layouts (divs, table rows, links) and plain text with strict deduplication.
 */
export const extractPlayersFromHtml = (input: string, clubId: string): Partial<Player>[] => {
  const extractedPlayers: Partial<Player>[] = [];
  const seenIds = new Set<string>();

  const addPlayer = (p: Partial<Player>) => {
    if (p.id && !seenIds.has(p.id) && p.name) {
      seenIds.add(p.id);
      extractedPlayers.push(p);
    }
  };

  // Method 1: HTML format (<div class="player" id="player_XXXX">)
  if (input.includes('class="player"') || input.includes('class="player_')) {
    const playerRegex = /<div class="player" id="player_(\d+)">([\s\S]*?)(?=<div class="player" id="player_|$)/g;
    let match;
    while ((match = playerRegex.exec(input)) !== null) {
      const pId = match[1];
      const block = match[2];

      const nameMatch = block.match(/playerdetails\.asp\?playerID=\d+["'][^>]*>([^<]+)<\/a>/i);
      const name = nameMatch ? nameMatch[1].trim() : `Player ${pId}`;

      const ageMatch = block.match(/class="player_age">(\d+)</i) || block.match(/Age[:\s]*(\d+)/i);
      const age = ageMatch ? parseInt(ageMatch[1]) : 20;

      const wageMatch = block.match(/class="player_wage">(?:&#163;|£)?([0-9,]+)</i) || block.match(/Wage[:\s]*[£$]?([0-9,]+)/i);
      const wage = wageMatch ? parseInt(wageMatch[1].replace(/,/g, '')) : 500;

      const btrMatch = block.match(/class="player_btr">([0-9,]+)</i) || block.match(/(?:BTI|BTR)[:\s]*([0-9,]+)/i);
      const bti = btrMatch ? parseInt(btrMatch[1].replace(/,/g, '')) : 5000;

      const extractSkill = (className: string, skillName: string) => {
        const rx = new RegExp(`class="${className}">\\s*<a[^>]*>([^<]+)<\\/a>`, 'i');
        const m = block.match(rx);
        if (m) return m[1].trim().toLowerCase();
        const rxText = new RegExp(`${skillName}[:\\s]+([A-Za-z]+)`, 'i');
        const mText = block.match(rxText);
        return mText ? mText[1].trim().toLowerCase() : 'competent';
      };

      const bathandM = block.match(/class="player_bathand">\s*([LR])<\/span>/i) || block.match(/(Left|Right)[-\s]hand\s+bat/i);
      const battingHand = bathandM 
        ? ((bathandM[1].toUpperCase() === 'L' || bathandM[1].toLowerCase() === 'left') ? 'LHB' : 'RHB') 
        : 'RHB';

      const bowlhandM = block.match(/class="player_bowlhand">\s*([LR])<\/span>/i);
      const bowltypeM = block.match(/class="player_bowltype">\s*([^<]+)<\/span>/i) || block.match(/(?:Right|Left)-arm\s+(?:Fast-Medium|Fast|Medium|Finger Spin|Wrist Spin)/i);
      let bowlingType = 'None';
      if (bowlhandM && bowltypeM) {
        const arm = bowlhandM[1].trim().toUpperCase() === 'L' ? 'Left-arm' : 'Right-arm';
        const rawType = (typeof bowltypeM[1] === 'string' ? bowltypeM[1] : bowltypeM[0]).replace(/^[Hh]\s*/, '').trim();
        bowlingType = `${arm} ${rawType}`;
      } else if (bowltypeM) {
        bowlingType = typeof bowltypeM[1] === 'string' ? bowltypeM[1].trim() : bowltypeM[0].trim();
      }

      addPlayer({
        id: pId,
        club_id: clubId,
        name,
        age,
        wage,
        bti,
        batting_hand: battingHand,
        bowling_type: bowlingType,
        batting: extractSkill('player_batting', 'Batting'),
        bowling: extractSkill('player_bowling', 'Bowling'),
        keeping: extractSkill('player_keeping', 'Keeping'),
        fielding: extractSkill('player_fielding', 'Fielding'),
        concentration: extractSkill('player_concentration', 'Concentration'),
        consistency: extractSkill('player_consistency', 'Consistency'),
        stamina: extractSkill('player_stamina', 'Stamina'),
        form: extractSkill('player_batform', 'Form'),
        fatigue: extractSkill('player_fitness', 'Fitness'),
        leadership: extractSkill('player_leadership', 'Leadership'),
        experience: extractSkill('player_experience', 'Experience'),
        subskill: 6.20,
        active_net: 'Unassigned',
        market_value: bti * 85,
        tactical_role: age <= 18 ? 'Wonderkid Trainee' : 'First XI Player',
        is_wonderkid: age <= 18
      });
    }
  }

  // Method 2: Link-based player chunking across all playerdetails.asp links
  if (extractedPlayers.length === 0 && (input.includes('playerdetails.asp') || input.includes('playerID='))) {
    const linkRegex = /<a[^>]*href=["'][^"']*playerdetails\.asp\?playerID=(\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const playerPositions: { id: string; name: string; index: number }[] = [];
    let lMatch;
    while ((lMatch = linkRegex.exec(input)) !== null) {
      const pId = lMatch[1];
      const pName = lMatch[2].replace(/<[^>]+>/g, '').trim();
      if (pName && !seenIds.has(pId)) {
        playerPositions.push({ id: pId, name: pName, index: lMatch.index });
      }
    }

    for (let i = 0; i < playerPositions.length; i++) {
      const curr = playerPositions[i];
      const nextIndex = i + 1 < playerPositions.length ? playerPositions[i + 1].index : input.length;
      const block = input.slice(curr.index, Math.min(curr.index + 3500, nextIndex));

      const ageMatch = block.match(/class="player_age">(\d+)</i) || block.match(/Age[:\s]*(\d+)/i) || block.match(/(\d{1,2})\s*(?:yo|years old)/i);
      const age = ageMatch ? parseInt(ageMatch[1]) : 20;

      const wageMatch = block.match(/class="player_wage">(?:&#163;|£)?([0-9,]+)</i) || block.match(/Wage[:\s]*[£$]?([0-9,]+)/i);
      const wage = wageMatch ? parseInt(wageMatch[1].replace(/,/g, '')) : 500;

      const btrMatch = block.match(/class="player_btr">([0-9,]+)</i) || block.match(/(?:BTI|BTR)[:\s]*([0-9,]+)/i);
      const bti = btrMatch ? parseInt(btrMatch[1].replace(/,/g, '')) : 5000;

      const extractSkill = (className: string, skillName: string) => {
        const rx = new RegExp(`class="${className}">\\s*<a[^>]*>([^<]+)<\\/a>`, 'i');
        const m = block.match(rx);
        if (m) return m[1].trim().toLowerCase();
        const rxText = new RegExp(`${skillName}[:\\s]+([A-Za-z]+)`, 'i');
        const mText = block.match(rxText);
        return mText ? mText[1].trim().toLowerCase() : 'competent';
      };

      const bathandM = block.match(/class="player_bathand">\s*([LR])<\/span>/i) || block.match(/(Left|Right)[-\s]hand\s+bat/i);
      const battingHand = bathandM 
        ? ((bathandM[1].toUpperCase() === 'L' || bathandM[1].toLowerCase() === 'left') ? 'LHB' : 'RHB') 
        : 'RHB';

      const bowlhandM = block.match(/class="player_bowlhand">\s*([LR])<\/span>/i);
      const bowltypeM = block.match(/class="player_bowltype">\s*([^<]+)<\/span>/i) || block.match(/(?:Right|Left)-arm\s+(?:Fast-Medium|Fast|Medium|Finger Spin|Wrist Spin)/i);
      let bowlingType = 'None';
      if (bowlhandM && bowltypeM) {
        const arm = bowlhandM[1].trim().toUpperCase() === 'L' ? 'Left-arm' : 'Right-arm';
        const rawType = (typeof bowltypeM[1] === 'string' ? bowltypeM[1] : bowltypeM[0]).replace(/^[Hh]\s*/, '').trim();
        bowlingType = `${arm} ${rawType}`;
      } else if (bowltypeM) {
        bowlingType = typeof bowltypeM[1] === 'string' ? bowltypeM[1].trim() : bowltypeM[0].trim();
      }

      addPlayer({
        id: curr.id,
        club_id: clubId,
        name: curr.name,
        age,
        wage,
        bti,
        batting_hand: battingHand,
        bowling_type: bowlingType,
        batting: extractSkill('player_batting', 'Batting'),
        bowling: extractSkill('player_bowling', 'Bowling'),
        keeping: extractSkill('player_keeping', 'Keeping'),
        fielding: extractSkill('player_fielding', 'Fielding'),
        concentration: extractSkill('player_concentration', 'Concentration'),
        consistency: extractSkill('player_consistency', 'Consistency'),
        stamina: extractSkill('player_stamina', 'Stamina'),
        form: extractSkill('player_batform', 'Form'),
        fatigue: extractSkill('player_fitness', 'Fitness'),
        leadership: extractSkill('player_leadership', 'Leadership'),
        experience: extractSkill('player_experience', 'Experience'),
        subskill: 6.20,
        active_net: 'Unassigned',
        market_value: bti * 85,
        tactical_role: age <= 18 ? 'Wonderkid Trainee' : 'First XI Player',
        is_wonderkid: age <= 18
      });
    }
  }

  // Method 3: Fallback plain text line parser
  if (extractedPlayers.length === 0) {
    const lines = input.split('\n');
    let currentPlayer: Partial<Player> | null = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const nameIdMatch = line.match(/^([A-Za-z\s]+)(?:[-–—\s]+(\d{1,2})\s*yo)?.*?(?:ID[:\s]*|#)?(\d{6,8})/i);
      if (nameIdMatch) {
        if (currentPlayer && currentPlayer.name) {
          addPlayer(currentPlayer);
        }
        const wageInLine = line.match(/Wage[:\s]*[£$]?([0-9,]+)/i);
        const btiInLine = line.match(/(?:BTI|BTR)[:\s]*([0-9,]+)/i);
        const initialWage = wageInLine ? parseInt(wageInLine[1].replace(/,/g, '')) : 540;
        const initialBti = btiInLine ? parseInt(btiInLine[1].replace(/,/g, '')) : 6500;
        const styleM = line.match(/(?:Right-arm|Left-arm)\s+(?:Fast-Medium|Fast|Medium|Finger Spin|Wrist Spin)/i);

        currentPlayer = {
          id: nameIdMatch[3].trim(),
          club_id: clubId,
          name: nameIdMatch[1].trim(),
          age: nameIdMatch[2] ? parseInt(nameIdMatch[2]) : 22,
          wage: initialWage,
          bti: initialBti,
          batting_hand: line.includes('LHB') ? 'LHB' : 'RHB',
          bowling_type: styleM ? styleM[0] : (line.includes('Spin') ? 'Right-arm Finger Spin' : line.includes('Fast') ? 'Right-arm Fast' : 'Right-arm Medium'),
          batting: 'competent',
          bowling: 'feeble',
          keeping: 'abysmal',
          fielding: 'competent',
          consistency: 'competent',
          concentration: 'competent',
          stamina: 'competent',
          form: 'superb',
          fatigue: 'sublime',
          leadership: 'competent',
          experience: 'feeble',
          subskill: 6.50,
          active_net: 'Unassigned',
          market_value: initialBti * 80,
          tactical_role: 'First XI Player',
          is_wonderkid: nameIdMatch[2] ? parseInt(nameIdMatch[2]) <= 18 : false
        };
        continue;
      }

      if (currentPlayer) {
        const wageM = line.match(/Wage[:\s]*[£$]?([0-9,]+)/i);
        if (wageM) currentPlayer.wage = parseInt(wageM[1].replace(/,/g, ''));

        const btiM = line.match(/(?:BTI|BTR)[:\s]*([0-9,]+)/i);
        if (btiM) {
          currentPlayer.bti = parseInt(btiM[1].replace(/,/g, ''));
          currentPlayer.market_value = currentPlayer.bti * 80;
        }

        const checkSkill = (skName: string) => {
          const rx = new RegExp(`${skName}[:\\s]+([A-Za-z]+)`, 'i');
          const m = line.match(rx);
          return m ? m[1].toLowerCase() : null;
        };

        const bat = checkSkill('Batting');
        if (bat) currentPlayer.batting = bat;
        const bowl = checkSkill('Bowling');
        if (bowl) currentPlayer.bowling = bowl;
        const keep = checkSkill('Keeping');
        if (keep) currentPlayer.keeping = keep;
        const fld = checkSkill('Fielding');
        if (fld) currentPlayer.fielding = fld;
        const conc = checkSkill('Concentration');
        if (conc) currentPlayer.concentration = conc;
        const cons = checkSkill('Consistency');
        if (cons) currentPlayer.consistency = cons;
        const stam = checkSkill('Stamina');
        if (stam) currentPlayer.stamina = stam;
      }
    }

    if (currentPlayer && currentPlayer.name) {
      addPlayer(currentPlayer);
    }
  }

  return extractedPlayers;
};

export const ImportView: React.FC<ImportViewProps> = ({
  club,
  squad,
  matches = [],
  records = [],
  finances = [],
  stadiumTiers = [],
  nets = [],
  staff = [],
  calendar = [],
  onResetAllData,
  onImportSquad,
  onImportClub,
  onImportFinances,
  onImportMatches,
  onImportRecords,
  onImportStadium,
  onImportNets,
  onImportCalendar,
  onImportStaff
}) => {
  // Tabs: Single Paste (Default), Bulk Multi-File, 1-Click Browser Button, Domain Presets, Sheet, and JSON
  const [activeImportTab, setActiveImportTab] = useState<'paste' | 'bulk' | 'bookmarklet' | 'domains' | 'sheet' | 'json'>('paste');
  const [selectedDomain, setSelectedDomain] = useState<'squad' | 'playerdetails' | 'finances' | 'ground' | 'fixtures' | 'nets' | 'office' | 'diary' | 'calendar'>('office');
  const [formatOverride, setFormatOverride] = useState<'auto' | 'First Class' | 'One Day' | 'BT20'>('auto');
  const [matchesFilter, setMatchesFilter] = useState<string>('ALL');
  const [rawText, setRawText] = useState('');
  const [isClipboardPasting, setIsClipboardPasting] = useState(false);
  const [parseResult, setParseResult] = useState<{
    type: 'squad' | 'playerdetails' | 'office' | 'finances' | 'ground' | 'fixtures' | 'nets' | 'diary' | 'calendar' | 'unknown';
    count: number;
    title: string;
    players?: Partial<Player>[];
    singlePlayer?: Partial<Player>;
    clubUpdates?: Partial<Club>;
    finances?: FinancialRecord[];
    stadiumTiers?: StadiumTier[];
    matches?: MatchRecord[];
    nets?: NetAllocation[];
    staff?: StaffMember[];
    calendarEvents?: CalendarEvent[];
    trainingLogs?: any[];
    message?: string;
  } | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [sheetSyncBanner, setSheetSyncBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [sheetUrlInput, setSheetUrlInput] = useState<string>(() => getAppsScriptUrl());
  const [sheetConnStatus, setSheetConnStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [isTestingSheet, setIsTestingSheet] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);

  // 1-Click Browser Bookmarklet & Extension State
  const [bookmarkletTarget, setBookmarkletTarget] = useState<'local' | 'cloud'>('local');
  const [copiedBookmarklet, setCopiedBookmarklet] = useState(false);
  const [copiedUserscript, setCopiedUserscript] = useState(false);

  // Bulk File Ingestion State
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ current: number; total: number; currentFileName: string }>({
    current: 0,
    total: 0,
    currentFileName: ''
  });
  const [bulkResults, setBulkResults] = useState<Array<{
    fileName: string;
    type: string;
    title: string;
    status: 'success' | 'skipped' | 'error';
    details: string;
    date?: string;
    matchId?: string;
  }>>([]);
  const [bulkSummary, setBulkSummary] = useState<{
    totalFiles: number;
    matchesAdded: number;
    squadCount: number;
    errors: number;
    formats: { fc: number; od: number; t20: number };
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  // Sorting helper for match date (DD/MM/YYYY or YYYY-MM-DD)
  const parseMatchDateSortKey = (dateStr: string): number => {
    if (!dateStr) return 0;
    if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/.test(dateStr)) {
      const parts = dateStr.split(/[\/\-]/);
      const day = parseInt(parts[0]);
      const month = parseInt(parts[1]) - 1;
      const year = parseInt(parts[2].slice(0, 4));
      return new Date(year, month, day).getTime() || 0;
    }
    return new Date(dateStr).getTime() || 0;
  };

  // Format statistics counts
  const fcCount = matches.filter(m => m.match_type === 'First Class' || m.match_type === 'FC').length;
  const odCount = matches.filter(m => m.match_type === 'One Day' || m.match_type === 'OD').length;
  const t20Count = matches.filter(m => m.match_type === 'BT20' || m.match_type === 'T20').length;

  const filteredImportedMatches = useMemo(() => {
    return [...matches]
      .filter(m => {
        if (matchesFilter === 'ALL') return true;
        if (matchesFilter === 'First Class') return m.match_type === 'First Class' || m.match_type === 'FC';
        if (matchesFilter === 'One Day') return m.match_type === 'One Day' || m.match_type === 'OD';
        if (matchesFilter === 'BT20') return m.match_type === 'BT20' || m.match_type === 'T20';
        return true;
      })
      .sort((a, b) => parseMatchDateSortKey(b.match_date) - parseMatchDateSortKey(a.match_date));
  }, [matches, matchesFilter]);

  // Listen for 1-Click Browser Bookmarklet Ingestion Events
  useEffect(() => {
    const handleBookmarkletImport = (e: any) => {
      const detail = e.detail;
      if (detail && detail.html) {
        setRawText(detail.html);
        parseBattrickData(detail.html);
        setActiveImportTab('paste');
        setStatusMessage({
          text: `1-Click Browser Import received from ${detail.url || 'Battrick'}! Review the parsed match below and click "Apply & Synchronize" to record.`,
          type: 'info'
        });
      }
    };

    window.addEventListener('bt360:bookmarklet-import', handleBookmarkletImport);
    return () => window.removeEventListener('bt360:bookmarklet-import', handleBookmarkletImport);
  }, []);

  // 1-Click Clipboard Reader
  const handlePasteFromClipboard = async () => {
    try {
      setIsClipboardPasting(true);
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setStatusMessage({
          text: 'Clipboard is empty or does not contain text. Copy from Battrick first (Ctrl+A, Ctrl+C), then click here!',
          type: 'error'
        });
        return;
      }
      setRawText(text);
      parseBattrickData(text);
      setStatusMessage({
        text: 'Clipboard content loaded and auto-parsed! Review the detected domain below and click "Apply & Synchronize".',
        type: 'success'
      });
    } catch (err: any) {
      setStatusMessage({
        text: `Clipboard read permission denied: ${err.message}. Please click inside the box and press Ctrl+V.`,
        type: 'error'
      });
    } finally {
      setIsClipboardPasting(false);
    }
  };

  // Drop Single HTML/TXT file directly onto textarea
  const handleSingleTextareaDrop = (e: React.DragEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result as string;
        if (content) {
          setRawText(content);
          parseBattrickData(content);
          setStatusMessage({
            text: `File "${file.name}" loaded and parsed successfully!`,
            type: 'success'
          });
        }
      };
      reader.readAsText(file);
    }
  };

  // Ingestion History state (persisted in localStorage, auto-purges corrupted/phantom matches)
  const [importHistory, setImportHistory] = useState<ImportHistoryEntry[]>(() => {
    try {
      const saved = localStorage.getItem('bt360_recent_imports');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const clean = parsed.filter((item: ImportHistoryEntry) => 
            !item.title?.includes('Opposition XI') && 
            !item.details?.includes('Opposition XI') &&
            item.matchId !== 'M-724157' && 
            item.matchId !== 'M-689498' &&
            item.matchId !== '724157' && 
            item.matchId !== '689498'
          );
          localStorage.setItem('bt360_recent_imports', JSON.stringify(clean));
          return clean;
        }
      }
    } catch (e) {
      console.warn('Failed to parse recent imports from localStorage', e);
    }
    const cleanMatches = matches.filter(m => 
      m.opponent_club !== 'Opposition XI' && 
      m.opponent_club !== 'Opposition' &&
      m.id !== 'M-724157' && 
      m.id !== 'M-689498' &&
      m.id !== '724157' && 
      m.id !== '689498'
    );
    if (cleanMatches.length > 0) {
      return cleanMatches.slice(-5).reverse().map(m => ({
        id: `init-${m.id}`,
        timestamp: 'Existing Match',
        type: 'scorecard',
        title: `${m.match_type} vs ${m.opponent_club}`,
        originalDate: m.match_date,
        matchId: m.id,
        details: m.result || 'Match Completed',
        badgeText: m.match_type,
        status: 'success'
      }));
    }
    return [];
  });

  // 100% FRESH START / FACTORY RESET ACTION
  const handleExecuteFactoryReset = async () => {
    setIsSyncing(true);
    try {
      if (onResetAllData) {
        onResetAllData();
      } else {
        const resetSquad: Player[] = squad.map(p => ({
          ...p,
          statsFC: { ...EMPTY_STATS },
          statsOD: { ...EMPTY_STATS },
          statsT20: { ...EMPTY_STATS },
          statsU19: { ...EMPTY_STATS },
          statsNational: { ...EMPTY_STATS },
          statsFriendly: { ...EMPTY_STATS }
        }));
        if (onImportMatches) onImportMatches([]);
        onImportSquad(resetSquad);
        if (onImportRecords) onImportRecords([]);
        if (onImportFinances) onImportFinances([]);

        localStorage.setItem('bt360_matches', '[]');
        localStorage.setItem('bt360_records', '[]');
        localStorage.setItem('bt360_finances', '[]');
        localStorage.setItem('bt360_squad', JSON.stringify(resetSquad));
        localStorage.removeItem('bt360_recent_imports');

        resetGoogleSheetsDatabase().catch(err => console.warn('Google Sheets reset notice:', err));
      }

      setImportHistory([]);
      setSelectedFiles([]);
      setBulkResults([]);
      setBulkSummary(null);
      setParseResult(null);
      setRawText('');
      setShowResetModal(false);

      setStatusMessage({
        text: '100% Fresh Start Complete! All past matches, dummy statistics, and records have been deleted. You can now import your authentic HTML files from the start.',
        type: 'success'
      });
    } catch (err: any) {
      setStatusMessage({ text: `Error during reset: ${err.message}`, type: 'error' });
    } finally {
      setIsSyncing(false);
    }
  };

  // Delete all imported matches and reset career stats to zero
  const handleDeleteAllMatchesAndStats = async () => {
    if (!window.confirm("Are you sure you want to delete ALL imported matches and reset all player career stats (First Class, One Day, BT20) and clubhouse milestones back to 0? This action cannot be undone.")) {
      return;
    }
    setIsSyncing(true);
    try {
      const resetSquad: Player[] = squad.map(p => ({
        ...p,
        statsFC: { ...EMPTY_STATS },
        statsOD: { ...EMPTY_STATS },
        statsT20: { ...EMPTY_STATS },
        statsU19: { ...EMPTY_STATS },
        statsNational: { ...EMPTY_STATS },
        statsFriendly: { ...EMPTY_STATS }
      }));

      if (onImportMatches) onImportMatches([]);
      onImportSquad(resetSquad);
      if (onImportRecords) onImportRecords([]);

      localStorage.setItem('bt360_matches', '[]');
      localStorage.setItem('bt360_records', '[]');
      localStorage.setItem('bt360_squad', JSON.stringify(resetSquad));
      localStorage.removeItem('bt360_recent_imports');
      setImportHistory([]);

      saveMatchesToGoogleSheets([]).catch(err => console.warn('Google Sheets matches reset notice:', err));
      saveSquadToGoogleSheets(resetSquad).catch(err => console.warn('Google Sheets squad reset notice:', err));

      setStatusMessage({
        text: 'All imported matches have been completely deleted! Player career stats (FC, OD, T20) and clubhouse records have been reset to zero.',
        type: 'success'
      });
    } catch (err: any) {
      setStatusMessage({ text: `Error deleting matches: ${err.message}`, type: 'error' });
    } finally {
      setIsSyncing(false);
    }
  };

  // Delete a single match and dynamically recalculate stats
  const handleDeleteSingleMatch = async (matchId: string) => {
    if (!window.confirm(`Delete match scorecard #${matchId}? Career stats and records will be recalculated automatically.`)) {
      return;
    }
    setIsSyncing(true);
    try {
      const remainingMatches = matches.filter(m => m.id !== matchId);
      const { updatedSquad, updatedRecords } = recalculateStatsFromMatches(remainingMatches, squad);

      if (onImportMatches) onImportMatches(remainingMatches);
      onImportSquad(updatedSquad);
      if (onImportRecords) onImportRecords(updatedRecords);

      localStorage.setItem('bt360_matches', JSON.stringify(remainingMatches));
      localStorage.setItem('bt360_records', JSON.stringify(updatedRecords));
      localStorage.setItem('bt360_squad', JSON.stringify(updatedSquad));

      setStatusMessage({
        text: `Match #${matchId} deleted. Player stats and records recalculated across ${remainingMatches.length} remaining matches.`,
        type: 'info'
      });
    } catch (err: any) {
      setStatusMessage({ text: `Error deleting match: ${err.message}`, type: 'error' });
    } finally {
      setIsSyncing(false);
    }
  };

  // Drag and Drop Handlers for Bulk File Ingestion
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleFileDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFiles = Array.from(e.dataTransfer.files).filter(f => 
        f.name.endsWith('.html') || f.name.endsWith('.htm') || f.name.endsWith('.txt')
      );
      if (droppedFiles.length === 0) {
        setStatusMessage({ text: 'Please drop valid .html, .htm, or .txt files from Battrick.', type: 'error' });
        return;
      }
      setSelectedFiles(prev => {
        const combined = [...prev, ...droppedFiles];
        // Deduplicate files by name + size
        const seen = new Set<string>();
        return combined.filter(f => {
          const key = `${f.name}-${f.size}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      });
    }
  };

  const handleFilesSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const newFiles = Array.from(e.target.files).filter(f => 
        f.name.endsWith('.html') || f.name.endsWith('.htm') || f.name.endsWith('.txt')
      );
      setSelectedFiles(prev => {
        const combined = [...prev, ...newFiles];
        const seen = new Set<string>();
        return combined.filter(f => {
          const key = `${f.name}-${f.size}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      });
    }
  };

  // Shared helper: strip Battrick top navbar (#menubarwrapper), right sidebar (#rightmenu), and footer (#footer)
  // so navigation links like squad.asp / office.asp / finances.asp / fixtures.asp never cause false domain detection.
  const stripBattrickChrome = (html: string): string =>
    html
      .replace(/<div\s+id=["']menubarwrapper["'][\s\S]*?(?=<div\s+id=["']page["']|$)/i, '')
      .replace(/<div\s+id=["']rightmenu["'][\s\S]*?(?=<div\s+id=["']footer["']|<\/body>|$)/i, '')
      .replace(/<div\s+id=["']footer["'][\s\S]*$/i, '');

  // BULK MULTI-FILE ASYNC INGESTION ENGINE
  const handleProcessBulkFiles = async () => {
    if (selectedFiles.length === 0) {
      setStatusMessage({ text: 'No HTML/TXT files selected to import.', type: 'error' });
      return;
    }

    setIsBulkProcessing(true);
    setBulkResults([]);
    setBulkSummary(null);

    try {
      // 1. Sort files so that squad files are parsed first to establish player IDs
      const filesWithNames = selectedFiles.map(f => ({
        file: f,
        isSquad: /squad/i.test(f.name) || /player/i.test(f.name),
        isGround: /ground/i.test(f.name),
        isFinances: /finance/i.test(f.name),
        isFixtures: /fixture/i.test(f.name)
      }));

      filesWithNames.sort((a, b) => {
        if (a.isSquad && !b.isSquad) return -1;
        if (!a.isSquad && b.isSquad) return 1;
        if (a.isGround && !b.isGround) return -1;
        if (!a.isGround && b.isGround) return 1;
        return 0;
      });

      const totalFiles = filesWithNames.length;
      const matchesMap = new Map<string, MatchRecord>();
      matches.forEach(m => matchesMap.set(m.id, m));

      let activeSquad: Player[] = [...squad];
      let updatedClubUpdates: Partial<Club> = {};
      let updatedFinances: FinancialRecord[] = [];
      let updatedStadiumTiers: StadiumTier[] = [];
      let updatedNets: NetAllocation[] = [];
      let updatedStaff: StaffMember[] = [];
      let updatedCalendarEvents: CalendarEvent[] = [];
      const resultsLog: Array<{
        fileName: string;
        type: string;
        title: string;
        status: 'success' | 'skipped' | 'error';
        details: string;
        date?: string;
        matchId?: string;
      }> = [];

      let fcCountAdded = 0;
      let odCountAdded = 0;
      let t20CountAdded = 0;
      let errorsCount = 0;

      for (let i = 0; i < totalFiles; i++) {
        const item = filesWithNames[i];
        const file = item.file;

        setBulkProgress({
          current: i + 1,
          total: totalFiles,
          currentFileName: file.name
        });

        // Small yield to allow React to render progress bar smoothly
        await new Promise(res => setTimeout(res, 20));

        try {
          const content = await file.text();
          if (!content.trim()) {
            resultsLog.push({
              fileName: file.name,
              type: 'Empty',
              title: 'Empty File',
              status: 'skipped',
              details: 'File contains 0 bytes or blank text.'
            });
            continue;
          }

          const bodyContent = stripBattrickChrome(content);

          // A1. MATCH SCORECARD DOMAIN (explicit check first so playerdetails.asp links inside scorecards never trigger Squad)
          const isScorecard =
            content.includes('<body id="matchinfo"') ||
            content.includes('<body id="matchinfofc"') ||
            bodyContent.includes('class="scorecard"') ||
            bodyContent.includes('First Innings of:') ||
            bodyContent.includes('Fall of wickets') ||
            bodyContent.includes("Reporter's Summary") ||
            bodyContent.includes('matchinfofc.asp') ||
            bodyContent.includes('matchinfo.asp') ||
            bodyContent.includes('matchcommsfc.asp');

          if (isScorecard) {
            const scorecard = parseBattrickScorecard(content, undefined, club.id);
            if (scorecard && (scorecard.battingPerformances.length > 0 || scorecard.bowlingPerformances.length > 0)) {
              const newMatch: MatchRecord = {
                id: scorecard.matchId,
                club_id: club.id,
                match_date: scorecard.matchDate,
                match_type: scorecard.format,
                opponent_club: scorecard.opponent,
                venue: scorecard.venue,
                pitch_type: scorecard.pitchType,
                result: scorecard.result,
                status: 'completed',
                scoreSummary: scorecard.somnathRuns ? `Somnath ${scorecard.somnathRuns} runs` : undefined,
                topPerformer: scorecard.battingPerformances[0]?.playerName
                  ? `${scorecard.battingPerformances[0].playerName} (${scorecard.battingPerformances[0].runs} runs)`
                  : undefined,
                scorecardData: scorecard
              };

              matchesMap.set(newMatch.id, newMatch);
              if (scorecard.format === 'First Class') fcCountAdded++;
              else if (scorecard.format === 'One Day') odCountAdded++;
              else t20CountAdded++;

              resultsLog.push({
                fileName: file.name,
                type: 'Scorecard',
                title: `${scorecard.format} vs ${scorecard.opponent}`,
                status: 'success',
                date: scorecard.rawMatchDate || scorecard.matchDate,
                matchId: scorecard.matchId,
                details: `${scorecard.result || 'Completed'} • ${scorecard.venue}`
              });
              continue;
            }
          }

          // A2. PAVILION & CLUB OFFICE DOMAIN (<body id="office">, <title>Battrick - Pavilion</title>)
          if (
            content.includes('<body id="office"') ||
            content.includes('<title>Battrick - Pavilion</title>') ||
            content.includes('id="officeInfo"') ||
            content.includes('&#187; Pavilion')
          ) {
            const pavilionData = parseBattrickPavilion(content, club.id);
            if (pavilionData && Object.keys(pavilionData.clubUpdates).length > 0) {
              updatedClubUpdates = { ...updatedClubUpdates, ...pavilionData.clubUpdates };
              if (pavilionData.stadiumTiers && pavilionData.stadiumTiers.length > 0) {
                updatedStadiumTiers = pavilionData.stadiumTiers;
              }
              resultsLog.push({
                fileName: file.name,
                type: 'Pavilion',
                title: `${pavilionData.clubUpdates.name || club.name} Intel`,
                status: 'success',
                details: `Manager: ${pavilionData.clubUpdates.manager || 'Updated'} • Stadium: ${pavilionData.clubUpdates.stadium_name || 'Updated'} (${(pavilionData.clubUpdates.stadium_capacity || 0).toLocaleString()} cap) • ITS: ${pavilionData.clubUpdates.its_points ?? 0}`
              });
              continue;
            }
          }

          // A2B. CLUB INFORMATION DOMAIN (<body id="club">, <title>Battrick - Club Information</title>, id="clubinfo")
          if (
            content.includes('<body id="club"') ||
            content.includes('<title>Battrick - Club Information</title>') ||
            content.includes('id="clubinfo"') ||
            content.includes('id="backroomstaff"')
          ) {
            const clubInfo = parseBattrickClubInfo(content, club.id);
            if (clubInfo) {
              updatedClubUpdates = { ...updatedClubUpdates, ...clubInfo.clubUpdates };
              if (clubInfo.staff.length > 0) updatedStaff = clubInfo.staff;
              resultsLog.push({
                fileName: file.name,
                type: 'Club Info',
                title: `${clubInfo.clubUpdates.name || club.name} Operations`,
                status: 'success',
                details: `Academy: ${clubInfo.clubUpdates.youth_academy_level || 'Updated'} • ITS: ${clubInfo.clubUpdates.its_points ?? 0} • ${clubInfo.staff.length} Staff Depts`
              });
              continue;
            }
          }

          // A3. NETS & TRAINING DOMAIN (<body id="nets">, <title>Battrick - Nets</title>)
          if (
            content.includes('<body id="nets"') ||
            content.includes('<title>Battrick - Nets</title>') ||
            content.includes('id="trainingsessions"') ||
            bodyContent.includes('Training Sessions')
          ) {
            const netAllocations = parseBattrickNets(bodyContent, club.id, activeSquad);
            if (netAllocations.length > 0) {
              updatedNets = netAllocations;
              resultsLog.push({
                fileName: file.name,
                type: 'Nets',
                title: `Training Matrix (${netAllocations.length} Sessions)`,
                status: 'success',
                details: netAllocations.map(n => `#${n.net_number}: ${n.player_name} (${n.training_type})`).slice(0, 3).join(' • ')
              });
              continue;
            }
          }

          // A4. TEAM DIARY DOMAIN (<body id="diary">, <title>Battrick - Team Diary</title>)
          if (
            content.includes('<body id="diary"') ||
            content.includes('<title>Battrick - Team Diary</title>') ||
            content.includes('&#187; Diary</div>')
          ) {
            const { events, trainingLogs } = parseBattrickDiary(bodyContent, club.id);
            if (events.length > 0 || trainingLogs.length > 0) {
              updatedCalendarEvents = [...updatedCalendarEvents, ...events];
              resultsLog.push({
                fileName: file.name,
                type: 'Diary',
                title: `Team Diary (${events.length} Events)`,
                status: 'success',
                details: `Extracted ${events.length} diary entries and ${trainingLogs.length} training pops.`
              });
              continue;
            }
          }

          // A5. BATTRICK CALENDAR DOMAIN (<body id="calendar">, <title>Battrick - Battrick Calendar</title>)
          if (
            content.includes('<body id="calendar"') ||
            content.includes('<title>Battrick - Battrick Calendar</title>') ||
            content.includes('id="battrickcalendar"')
          ) {
            const calEvents = parseBattrickCalendar(bodyContent);
            if (calEvents.length > 0) {
              updatedCalendarEvents = [...updatedCalendarEvents, ...calEvents];
              resultsLog.push({
                fileName: file.name,
                type: 'Calendar',
                title: `Season Calendar (${calEvents.length} Days)`,
                status: 'success',
                details: `Extracted ${calEvents.length} scheduled fixtures & Battrick events.`
              });
              continue;
            }
          }

          // A6. FINANCES DOMAIN (<body id="finances">, <title>Battrick - Finances</title>)
          if (
            content.includes('<body id="finances"') ||
            content.includes('<title>Battrick - Finances</title>') ||
            bodyContent.includes('Account Summary') ||
            bodyContent.includes('Current Balance') ||
            bodyContent.includes('Paid Out')
          ) {
            const { finances: parsedFinances, bankBalance } = parseBattrickFinances(bodyContent, club.id);
            updatedFinances = parsedFinances;
            if (bankBalance !== undefined) {
              updatedClubUpdates = { ...updatedClubUpdates, bank_balance: bankBalance };
            }
            resultsLog.push({
              fileName: file.name,
              type: 'Finances',
              title: 'Club Treasury & Ledger',
              status: 'success',
              details: bankBalance !== undefined ? `Current Balance: £${bankBalance.toLocaleString()}` : 'Parsed weekly finances.'
            });
            continue;
          }

          // A7. GROUND & STADIUM DOMAIN (<body id="ground">, <title>Battrick - Ground</title>)
          if (
            content.includes('<body id="ground"') ||
            content.includes('<title>Battrick - Ground</title>') ||
            bodyContent.includes('Standing Room') ||
            bodyContent.includes('Groundsman') ||
            bodyContent.includes('Uncovered Seats')
          ) {
            const capM = bodyContent.match(/Capacity[:\s]*([0-9,]+)/i);
            const cap = capM ? parseInt(capM[1].replace(/,/g, '')) : (club.stadium_capacity || 10000);

            const stadiumNameM = bodyContent.match(/([A-Za-z0-9\s'.-]+(?:Oval|Ground|Stadium|Arena|Park|Field|Gardens|Colosseum))/i);
            const parsedStadiumName = stadiumNameM ? stadiumNameM[1].trim() : (club.stadium_name !== 'Unassigned Ground' ? club.stadium_name : 'Club Arena');

            const standingM = bodyContent.match(/Standing Room[:\s]*([0-9,]+)/i);
            const uncoveredM = bodyContent.match(/Uncovered Seats[:\s]*([0-9,]+)/i);
            const coveredM = bodyContent.match(/Covered Seats[:\s]*([0-9,]+)/i);
            const membersM = bodyContent.match(/Members Seats[:\s]*([0-9,]+)/i);

            const sSeats = standingM ? parseInt(standingM[1].replace(/,/g, '')) : Math.round(cap * 0.5275);
            const uSeats = uncoveredM ? parseInt(uncoveredM[1].replace(/,/g, '')) : Math.round(cap * 0.3270);
            const cSeats = coveredM ? parseInt(coveredM[1].replace(/,/g, '')) : Math.round(cap * 0.1100);
            const mSeats = membersM ? parseInt(membersM[1].replace(/,/g, '')) : Math.round(cap * 0.0355);

            updatedStadiumTiers = [
              { id: 'st-1', club_id: club.id, tier_name: 'Standing Room', current_seats: sSeats, optimal_ratio: 0.5275, recommended_seats: Math.round(cap * 0.60), ticket_price: 5.00, expansion_cost_per_seat: 35.00 },
              { id: 'st-2', club_id: club.id, tier_name: 'Uncovered Seats', current_seats: uSeats, optimal_ratio: 0.3270, recommended_seats: Math.round(cap * 0.25), ticket_price: 8.00, expansion_cost_per_seat: 48.00 },
              { id: 'st-3', club_id: club.id, tier_name: 'Covered Seats', current_seats: cSeats, optimal_ratio: 0.1100, recommended_seats: Math.round(cap * 0.10), ticket_price: 14.00, expansion_cost_per_seat: 72.00 },
              { id: 'st-4', club_id: club.id, tier_name: 'Members Seats', current_seats: mSeats, optimal_ratio: 0.0355, recommended_seats: Math.round(cap * 0.05), ticket_price: 25.00, expansion_cost_per_seat: 120.00 }
            ];
            updatedClubUpdates = { ...updatedClubUpdates, stadium_capacity: cap, stadium_name: parsedStadiumName };
            resultsLog.push({
              fileName: file.name,
              type: 'Ground',
              title: `${parsedStadiumName} Seating Structure`,
              status: 'success',
              details: `Capacity: ${cap.toLocaleString()} seats across 4 tiers.`
            });
            continue;
          }

          // A8. MULTI-FIXTURES DOMAIN (<body id="fixtures">, fixtures.asp)
          if (
            content.includes('<body id="fixtures"') ||
            content.includes('<body id="fixturearchive"') ||
            bodyContent.includes('fixtures.asp') ||
            (bodyContent.includes('Previous Matches') && bodyContent.includes('matchID='))
          ) {
            const fixturesList = parseBattrickFixtures(bodyContent, club.id);
            if (fixturesList.length > 0) {
              fixturesList.forEach(m => matchesMap.set(m.id, m));
              resultsLog.push({
                fileName: file.name,
                type: 'Fixtures',
                title: `Schedule: ${fixturesList.length} Matches`,
                status: 'success',
                details: `Extracted fixtures list with authentic dates & IDs.`
              });
              continue;
            }
          }

          // A9. PLAYER DETAILS DOMAIN (<body id="playerdetails">)
          if (
            content.includes('<body id="playerdetails"') ||
            content.includes('id="playerdetails"') ||
            content.includes('&#187; Details</title>')
          ) {
            const singleP = parseBattrickPlayerDetails(bodyContent, club.id, activeSquad);
            if (singleP && singleP.name) {
              const pName = singleP.name;
              const pId = singleP.id || String(Date.now());
              const idx = activeSquad.findIndex(p => p.id === pId || p.name.toLowerCase() === pName.toLowerCase());
              if (idx >= 0) {
                activeSquad[idx] = { ...activeSquad[idx], ...singleP };
              } else {
                activeSquad.push({
                  id: pId,
                  club_id: club.id,
                  name: pName,
                  age: singleP.age || 21,
                  wage: singleP.wage || 540,
                  batting_hand: singleP.batting_hand || 'RHB',
                  bowling_type: singleP.bowling_type || 'Right-arm Medium',
                  batting: singleP.batting || 'competent',
                  bowling: singleP.bowling || 'feeble',
                  keeping: singleP.keeping || 'abysmal',
                  fielding: singleP.fielding || 'competent',
                  consistency: singleP.consistency || 'competent',
                  concentration: singleP.concentration || 'competent',
                  stamina: singleP.stamina || 'competent',
                  form: singleP.form || 'superb',
                  fatigue: singleP.fatigue || 'sublime',
                  leadership: singleP.leadership || 'competent',
                  experience: singleP.experience || 'feeble',
                  bti: singleP.bti || 6500,
                  subskill: singleP.subskill || 0,
                  active_net: 'Unassigned',
                  market_value: singleP.market_value || 450000,
                  tactical_role: singleP.tactical_role || (singleP.age && singleP.age <= 18 ? 'Wonderkid Trainee' : 'Senior Player'),
                  is_wonderkid: singleP.is_wonderkid || (singleP.age ? singleP.age <= 18 : false),
                  uniqueRecords: singleP.uniqueRecords || ['Official Registered Squad Member'],
                  statsFC: singleP.statsFC || { ...EMPTY_STATS },
                  statsOD: singleP.statsOD || { ...EMPTY_STATS },
                  statsT20: singleP.statsT20 || { ...EMPTY_STATS },
                  statsU19: singleP.statsU19 || { ...EMPTY_STATS },
                  statsNational: singleP.statsNational || { ...EMPTY_STATS },
                  statsFriendly: singleP.statsFriendly || { ...EMPTY_STATS }
                });
              }
              resultsLog.push({
                fileName: file.name,
                type: 'Player Details',
                title: `${pName} (#${pId})`,
                status: 'success',
                details: `Updated 11 skills & career statistics.`
              });
              continue;
            }
          }

          // A10. SQUAD ROSTER DOMAIN (<body id="squad">, <title>Battrick - Squad</title>, class="player")
          const isSquadFile =
            content.includes('<body id="squad"') ||
            content.includes('<title>Battrick - Squad</title>') ||
            bodyContent.includes('class="player"') ||
            bodyContent.includes('class="player_age"') ||
            bodyContent.includes('class="player_wage"') ||
            (bodyContent.includes('playerdetails.asp') && bodyContent.includes('Batting') && bodyContent.includes('Bowling'));

          if (isSquadFile) {
            const extracted = extractPlayersFromHtml(bodyContent, club.id);
            if (extracted.length > 0) {
              const formatted: Player[] = extracted.map((p, idx) => ({
                id: p.id || String(6099450 + idx),
                club_id: club.id,
                name: p.name || `Player ${idx + 1}`,
                age: p.age || 21,
                wage: p.wage || 540,
                batting_hand: p.batting_hand || 'RHB',
                bowling_type: p.bowling_type || 'Right-arm Medium',
                batting: p.batting || 'competent',
                bowling: p.bowling || 'feeble',
                keeping: p.keeping || 'abysmal',
                fielding: p.fielding || 'competent',
                consistency: p.consistency || 'competent',
                concentration: p.concentration || 'competent',
                stamina: p.stamina || 'competent',
                form: p.form || 'superb',
                fatigue: p.fatigue || 'sublime',
                leadership: p.leadership || 'competent',
                experience: p.experience || 'feeble',
                bti: p.bti || 6500,
                subskill: p.subskill || 6.20,
                active_net: 'Unassigned',
                market_value: p.market_value || 450000,
                tactical_role: p.tactical_role || (p.age && p.age <= 18 ? 'Wonderkid Trainee' : 'Senior Player'),
                is_wonderkid: p.is_wonderkid || (p.age ? p.age <= 18 : false),
                uniqueRecords: p.uniqueRecords || ['Official Registered Squad Member'],
                statsFC: { ...EMPTY_STATS },
                statsOD: { ...EMPTY_STATS },
                statsT20: { ...EMPTY_STATS },
                statsU19: { ...EMPTY_STATS },
                statsNational: { ...EMPTY_STATS },
                statsFriendly: { ...EMPTY_STATS }
              }));

              // Merge or replace squad players by ID
              const squadMap = new Map<string, Player>();
              activeSquad.forEach(p => squadMap.set(p.id, p));
              formatted.forEach(p => {
                const existing = squadMap.get(p.id);
                squadMap.set(p.id, existing ? { ...existing, ...p } : p);
              });
              activeSquad = Array.from(squadMap.values());

              resultsLog.push({
                fileName: file.name,
                type: 'Squad',
                title: `Registered ${formatted.length} Players`,
                status: 'success',
                details: `Player IDs registered: ${formatted.map(p => `#${p.id}`).slice(0, 5).join(', ')}${formatted.length > 5 ? '...' : ''}`
              });
              continue;
            }
          }

          // Skipped or unrecognized
          resultsLog.push({
            fileName: file.name,
            type: 'Unrecognized',
            title: 'Unrecognized Content',
            status: 'skipped',
            details: 'Could not detect valid scorecard, squad, nets, diary, calendar, ground, or finances patterns.'
          });

        } catch (fErr: any) {
          errorsCount++;
          resultsLog.push({
            fileName: file.name,
            type: 'Error',
            title: 'Parse Error',
            status: 'error',
            details: fErr.message || 'Unknown parsing exception'
          });
        }
      }

      // 2. Finalize batch: Recalculate player career stats & club records strictly from matches
      const allMatches = Array.from(matchesMap.values());
      const { updatedSquad, updatedRecords } = recalculateStatsFromMatches(allMatches, activeSquad);

      // 3. Persist to App State & LocalStorage
      if (onImportMatches) onImportMatches(allMatches);
      onImportSquad(updatedSquad);
      if (onImportRecords) onImportRecords(updatedRecords);

      if (updatedStadiumTiers.length > 0 && onImportStadium) {
        onImportStadium(updatedStadiumTiers);
        localStorage.setItem('bt360_stadiumTiers', JSON.stringify(updatedStadiumTiers));
      }
      if (updatedFinances.length > 0 && onImportFinances) {
        onImportFinances(updatedFinances);
        localStorage.setItem('bt360_finances', JSON.stringify(updatedFinances));
      }
      if (updatedNets.length > 0 && onImportNets) {
        onImportNets(updatedNets);
        localStorage.setItem('bt360_nets', JSON.stringify(updatedNets));
      }
      if (updatedStaff.length > 0 && onImportStaff) {
        onImportStaff(updatedStaff);
        localStorage.setItem('bt360_staff', JSON.stringify(updatedStaff));
      }
      if (updatedCalendarEvents.length > 0 && onImportCalendar) {
        onImportCalendar(updatedCalendarEvents);
      }
      if (Object.keys(updatedClubUpdates).length > 0) {
        const mergedClub = { ...club, ...updatedClubUpdates };
        onImportClub(mergedClub);
        localStorage.setItem('bt360_club', JSON.stringify(mergedClub));
      }

      localStorage.setItem('bt360_matches', JSON.stringify(allMatches));
      localStorage.setItem('bt360_squad', JSON.stringify(updatedSquad));
      localStorage.setItem('bt360_records', JSON.stringify(updatedRecords));

      // 4. Update Google Sheets if configured
      saveMatchesToGoogleSheets(allMatches).catch(err => console.warn('Google Sheets bulk matches notice:', err));
      saveSquadToGoogleSheets(updatedSquad).catch(err => console.warn('Google Sheets bulk squad notice:', err));

      // 5. Build recent import history
      const newHistoryEntries: ImportHistoryEntry[] = resultsLog
        .filter(r => r.status === 'success' && r.matchId)
        .slice(-5)
        .reverse()
        .map(r => ({
          id: `bulk-${r.matchId}-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          type: 'scorecard',
          title: r.title,
          originalDate: r.date,
          matchId: r.matchId,
          details: r.details,
          badgeText: r.type,
          status: 'success'
        }));

      if (newHistoryEntries.length > 0) {
        setImportHistory(prev => {
          const combined = [...newHistoryEntries, ...prev].slice(0, 5);
          localStorage.setItem('bt360_recent_imports', JSON.stringify(combined));
          return combined;
        });
      }

      setBulkResults(resultsLog);
      setBulkSummary({
        totalFiles,
        matchesAdded: allMatches.length,
        squadCount: updatedSquad.length,
        errors: errorsCount,
        formats: { fc: fcCountAdded, od: odCountAdded, t20: t20CountAdded }
      });

      setStatusMessage({
        text: `Bulk Ingestion Complete! Successfully processed ${totalFiles} files. ${allMatches.length} matches registered with authentic dates and IDs, and all player career stats recalculated.`,
        type: 'success'
      });

    } catch (err: any) {
      setStatusMessage({ text: `Bulk processing error: ${err.message}`, type: 'error' });
    } finally {
      setIsBulkProcessing(false);
    }
  };

  // Smart Universal Parser for single text or HTML paste
  const parseBattrickData = (input: string, overrideFormat?: 'auto' | 'First Class' | 'One Day' | 'BT20') => {
    if (!input.trim()) {
      setParseResult(null);
      return;
    }

    const currentFmt = overrideFormat !== undefined ? overrideFormat : formatOverride;
    const formatArg = currentFmt === 'auto' ? undefined : currentFmt;

    // Strip Battrick top navbar (#menubarwrapper), right sidebar (#rightmenu), and footer (#footer)
    // so navigation links (squad.asp, office.asp, finances.asp, etc.) never cause false detection!
    const bodyInput = stripBattrickChrome(input);

    // 0A. EXPLICIT MATCH SCORECARD CHECK FIRST (<body id="matchinfo">, class="scorecard", First Innings of:)
    // Must run BEFORE playerdetails/squad because scorecards contain playerdetails.asp links for every player!
    const isExplicitScorecard =
      input.includes('<body id="matchinfo"') ||
      input.includes('<body id="matchinfofc"') ||
      bodyInput.includes('class="scorecard"') ||
      bodyInput.includes('First Innings of:');

    if (isExplicitScorecard) {
      const scorecard = parseBattrickScorecard(bodyInput, formatArg, club.id);
      if (scorecard && (scorecard.battingPerformances.length > 0 || scorecard.bowlingPerformances.length > 0)) {
        const newMatch: MatchRecord = {
          id: scorecard.matchId,
          club_id: club.id,
          match_date: scorecard.matchDate,
          match_type: scorecard.format,
          opponent_club: scorecard.opponent,
          venue: scorecard.venue,
          pitch_type: scorecard.pitchType,
          result: scorecard.result,
          status: 'completed',
          scoreSummary: scorecard.somnathRuns ? `${club.name !== 'Awaiting Club Import' ? club.name : 'Club'} ${scorecard.somnathRuns} runs` : undefined,
          topPerformer: scorecard.battingPerformances[0]?.playerName 
            ? `${scorecard.battingPerformances[0].playerName} (${scorecard.battingPerformances[0].runs} runs)` 
            : undefined,
          scorecardData: scorecard
        };

        setParseResult({
          type: 'fixtures',
          count: 1,
          title: `Match Scorecard Detected: ${scorecard.format} vs ${scorecard.opponent} (Match Date: ${scorecard.rawMatchDate || scorecard.matchDate})`,
          matches: [newMatch]
        });
        return;
      }
    }

    // 0B. EXPLICIT PAVILION / CLUB OFFICE CHECK (<body id="office">, <title>Battrick - Pavilion</title>, id="officeInfo")
    if (
      input.includes('<body id="office"') ||
      input.includes('<title>Battrick - Pavilion</title>') ||
      input.includes('id="officeInfo"') ||
      input.includes('&#187; Pavilion')
    ) {
      const pavilionData = parseBattrickPavilion(input, club.id);
      if (pavilionData && Object.keys(pavilionData.clubUpdates).length > 0) {
        setParseResult({
          type: 'office',
          count: 1,
          title: `Battrick Pavilion Detected: ${pavilionData.clubUpdates.name || club.name} (${pavilionData.clubUpdates.id ? '#' + pavilionData.clubUpdates.id : 'Headquarters'})`,
          clubUpdates: pavilionData.clubUpdates,
          stadiumTiers: pavilionData.stadiumTiers
        });
        return;
      }
    }

    // 0B2. EXPLICIT CLUB INFORMATION CHECK (<body id="club">, <title>Battrick - Club Information</title>, id="clubinfo")
    if (
      input.includes('<body id="club"') ||
      input.includes('<title>Battrick - Club Information</title>') ||
      input.includes('id="clubinfo"') ||
      input.includes('id="backroomstaff"')
    ) {
      const clubInfo = parseBattrickClubInfo(input, club.id);
      if (clubInfo) {
        setParseResult({
          type: 'office',
          count: 1,
          title: `Battrick Club Information Detected: ${clubInfo.clubUpdates.name || club.name} (${clubInfo.staff.length} Staff Departments, ${clubInfo.clubUpdates.its_points ?? 0} ITS)`,
          clubUpdates: clubInfo.clubUpdates,
          staff: clubInfo.staff
        });
        return;
      }
    }

    // 0C. EXPLICIT TEAM DIARY CHECK (<body id="diary">, <title>Battrick - Team Diary</title>)
    if (input.includes('<body id="diary"') || input.includes('<title>Battrick - Team Diary</title>') || input.includes('&#187; Diary</div>')) {
      const { events, trainingLogs } = parseBattrickDiary(bodyInput, club.id);
      if (events.length > 0 || trainingLogs.length > 0) {
        setParseResult({
          type: 'diary',
          count: events.length || trainingLogs.length,
          title: `Battrick Club Diary Detected: ${events.length} Events, ${trainingLogs.length} Training Pops`,
          calendarEvents: events,
          trainingLogs
        });
        return;
      }
    }

    // 0D. EXPLICIT BATTRICK CALENDAR CHECK (<body id="calendar">, <title>Battrick - Battrick Calendar</title>)
    if (input.includes('<body id="calendar"') || input.includes('<title>Battrick - Battrick Calendar</title>') || input.includes('id="battrickcalendar"')) {
      const calEvents = parseBattrickCalendar(bodyInput);
      if (calEvents.length > 0) {
        setParseResult({
          type: 'calendar',
          count: calEvents.length,
          title: `Battrick Season Calendar Detected: ${calEvents.length} Scheduled Days`,
          calendarEvents: calEvents
        });
        return;
      }
    }

    // 0E. EXPLICIT NETS & TRAINING CHECK (<body id="nets">, <title>Battrick - Nets</title>, id="trainingsessions")
    // Must run BEFORE Player Details / Squad because #rightmenu / Last Training Session contains playerdetails.asp & squad.asp links!
    if (
      input.includes('<body id="nets"') ||
      input.includes('<title>Battrick - Nets</title>') ||
      input.includes('id="trainingsessions"') ||
      bodyInput.includes('Training Sessions') ||
      bodyInput.includes('name="netsesh"')
    ) {
      const netAllocations = parseBattrickNets(bodyInput, club.id, squad);
      setParseResult({
        type: 'nets',
        count: netAllocations.length,
        title: `Battrick Nets Matrix Detected (${netAllocations.length} Net Slots)`,
        nets: netAllocations
      });
      return;
    }

    // 0F. EXPLICIT FINANCES CHECK (<body id="finances">, <title>Battrick - Finances</title>)
    if (input.includes('<body id="finances"') || input.includes('<title>Battrick - Finances</title>')) {
      const { finances: parsedFinances, bankBalance } = parseBattrickFinances(bodyInput, club.id);
      setParseResult({
        type: 'finances',
        count: parsedFinances.length,
        title: `Battrick Finances Detected${bankBalance ? ` (Balance: £${bankBalance.toLocaleString()})` : ''}`,
        finances: parsedFinances,
        clubUpdates: bankBalance !== undefined ? { bank_balance: bankBalance } : undefined
      });
      return;
    }

    // 0G. EXPLICIT GROUND & STADIUM CHECK (<body id="ground">, <title>Battrick - Ground</title>)
    if (input.includes('<body id="ground"') || input.includes('<title>Battrick - Ground</title>')) {
      const capM = bodyInput.match(/Capacity[:\s]*([0-9,]+)/i);
      const cap = capM ? parseInt(capM[1].replace(/,/g, '')) : (club.stadium_capacity || 10000);
      const stadiumNameM = bodyInput.match(/([A-Za-z0-9\s'.-]+(?:Oval|Ground|Stadium|Arena|Park|Field|Gardens|Colosseum))/i);
      const parsedStadiumName = stadiumNameM ? stadiumNameM[1].trim() : (club.stadium_name !== 'Unassigned Ground' ? club.stadium_name : 'Club Arena');
      const standingM = bodyInput.match(/Standing Room[:\s]*([0-9,]+)/i);
      const uncoveredM = bodyInput.match(/Uncovered Seats[:\s]*([0-9,]+)/i);
      const coveredM = bodyInput.match(/Covered Seats[:\s]*([0-9,]+)/i);
      const membersM = bodyInput.match(/Members Seats[:\s]*([0-9,]+)/i);
      const sSeats = standingM ? parseInt(standingM[1].replace(/,/g, '')) : Math.round(cap * 0.5275);
      const uSeats = uncoveredM ? parseInt(uncoveredM[1].replace(/,/g, '')) : Math.round(cap * 0.3270);
      const cSeats = coveredM ? parseInt(coveredM[1].replace(/,/g, '')) : Math.round(cap * 0.1100);
      const mSeats = membersM ? parseInt(membersM[1].replace(/,/g, '')) : Math.round(cap * 0.0355);
      const tiers: StadiumTier[] = [
        { id: 'st-1', club_id: club.id, tier_name: 'Standing Room', current_seats: sSeats, optimal_ratio: 0.5275, recommended_seats: Math.round(cap * 0.60), ticket_price: 5.00, expansion_cost_per_seat: 35.00 },
        { id: 'st-2', club_id: club.id, tier_name: 'Uncovered Seats', current_seats: uSeats, optimal_ratio: 0.3270, recommended_seats: Math.round(cap * 0.25), ticket_price: 8.00, expansion_cost_per_seat: 48.00 },
        { id: 'st-3', club_id: club.id, tier_name: 'Covered Seats', current_seats: cSeats, optimal_ratio: 0.1100, recommended_seats: Math.round(cap * 0.10), ticket_price: 14.00, expansion_cost_per_seat: 72.00 },
        { id: 'st-4', club_id: club.id, tier_name: 'Members Seats', current_seats: mSeats, optimal_ratio: 0.0355, recommended_seats: Math.round(cap * 0.05), ticket_price: 25.00, expansion_cost_per_seat: 120.00 }
      ];
      setParseResult({
        type: 'ground',
        count: tiers.length,
        title: `${parsedStadiumName} Architecture Detected`,
        stadiumTiers: tiers,
        clubUpdates: { stadium_capacity: cap, stadium_name: parsedStadiumName }
      });
      return;
    }

    // 0H. EXPLICIT FIXTURES CHECK (<body id="fixtures">, <body id="fixturearchive">)
    if (input.includes('<body id="fixtures"') || input.includes('<body id="fixturearchive"')) {
      const fixturesList = parseBattrickFixtures(bodyInput, club.id);
      if (fixturesList.length > 0) {
        setParseResult({
          type: 'fixtures',
          count: fixturesList.length,
          title: `Battrick Schedule Detected: ${fixturesList.length} Authenticated Matches`,
          matches: fixturesList
        });
        return;
      }
    }

    // 1. PLAYER DETAILS DOMAIN (playerdetails.asp) OR SQUAD ROSTER (squad.asp) — using stripped bodyInput!
    const isSinglePlayerPage = input.includes('<body id="playerdetails"') ||
                               input.includes('id="playerdetails"') ||
                               input.includes('&#187; Details</title>');
    if (isSinglePlayerPage || (bodyInput.includes('Leadership:') && bodyInput.includes('Experience:') && !bodyInput.includes('squad.asp') && (bodyInput.match(/class="player"/g) || []).length <= 1)) {
      const singleP = parseBattrickPlayerDetails(bodyInput, club.id, squad);
      if (singleP && singleP.name) {
        setParseResult({
          type: 'playerdetails',
          count: 1,
          title: `Player Details Detected: ${singleP.name} (#${singleP.id})`,
          singlePlayer: singleP
        });
        return;
      }
    }

    const hasSquadMarkers = input.includes('<body id="squad"') ||
                            input.includes('<title>Battrick - Squad</title>') ||
                            bodyInput.includes('class="player_age"') ||
                            bodyInput.includes('class="player_wage"') ||
                            bodyInput.includes('class="player"') ||
                            (bodyInput.includes('Batting') && bodyInput.includes('Bowling') && (bodyInput.includes('BTI') || bodyInput.includes('BTR') || bodyInput.includes('Wage')));

    if (hasSquadMarkers) {
      const extractedPlayers = extractPlayersFromHtml(bodyInput, club.id);
      if (extractedPlayers.length > 0) {
        setParseResult({
          type: 'squad',
          count: extractedPlayers.length,
          title: `Battrick Squad Detected: ${extractedPlayers.length} Authenticated Players`,
          players: extractedPlayers
        });
        return;
      }
    }

    // 2. PAVILION & CLUB OFFICE DOMAIN (default.asp / office.asp / club.asp) - PRIORITY #2
    const pavilionData = parseBattrickPavilion(input, club.id);
    if (pavilionData && Object.keys(pavilionData.clubUpdates).length > 0) {
      setParseResult({
        type: 'office',
        count: 1,
        title: `Battrick Pavilion Detected: ${pavilionData.clubUpdates.name || club.name} (${pavilionData.clubUpdates.id ? '#' + pavilionData.clubUpdates.id : 'Headquarters'})`,
        clubUpdates: pavilionData.clubUpdates,
        stadiumTiers: pavilionData.stadiumTiers
      });
      return;
    }

    // 3. GROUND & STADIUM DOMAIN (ground.asp)
    if (input.includes('Standing Room') || input.includes('Groundsman') || input.includes('Uncovered Seats') || input.includes('ground.asp')) {
      const capM = input.match(/Capacity[:\s]*([0-9,]+)/i);
      const cap = capM ? parseInt(capM[1].replace(/,/g, '')) : (club.stadium_capacity || 10000);

      const stadiumNameM = input.match(/([A-Za-z0-9\s'.-]+(?:Oval|Ground|Stadium|Arena|Park|Field|Gardens|Colosseum))/i);
      const parsedStadiumName = stadiumNameM ? stadiumNameM[1].trim() : (club.stadium_name !== 'Unassigned Ground' ? club.stadium_name : 'Club Arena');

      const standingM = input.match(/Standing Room[:\s]*([0-9,]+)/i);
      const uncoveredM = input.match(/Uncovered Seats[:\s]*([0-9,]+)/i);
      const coveredM = input.match(/Covered Seats[:\s]*([0-9,]+)/i);
      const membersM = input.match(/Members Seats[:\s]*([0-9,]+)/i);

      const sSeats = standingM ? parseInt(standingM[1].replace(/,/g, '')) : Math.round(cap * 0.5275);
      const uSeats = uncoveredM ? parseInt(uncoveredM[1].replace(/,/g, '')) : Math.round(cap * 0.3270);
      const cSeats = coveredM ? parseInt(coveredM[1].replace(/,/g, '')) : Math.round(cap * 0.1100);
      const mSeats = membersM ? parseInt(membersM[1].replace(/,/g, '')) : Math.round(cap * 0.0355);

      const tiers: StadiumTier[] = [
        { id: 'st-1', club_id: club.id, tier_name: 'Standing Room', current_seats: sSeats, optimal_ratio: 0.5275, recommended_seats: Math.round(cap * 0.60), ticket_price: 5.00, expansion_cost_per_seat: 35.00 },
        { id: 'st-2', club_id: club.id, tier_name: 'Uncovered Seats', current_seats: uSeats, optimal_ratio: 0.3270, recommended_seats: Math.round(cap * 0.25), ticket_price: 8.00, expansion_cost_per_seat: 48.00 },
        { id: 'st-3', club_id: club.id, tier_name: 'Covered Seats', current_seats: cSeats, optimal_ratio: 0.1100, recommended_seats: Math.round(cap * 0.10), ticket_price: 14.00, expansion_cost_per_seat: 72.00 },
        { id: 'st-4', club_id: club.id, tier_name: 'Members Seats', current_seats: mSeats, optimal_ratio: 0.0355, recommended_seats: Math.round(cap * 0.05), ticket_price: 25.00, expansion_cost_per_seat: 120.00 }
      ];

      setParseResult({
        type: 'ground',
        count: tiers.length,
        title: `${parsedStadiumName} Architecture Detected`,
        stadiumTiers: tiers,
        clubUpdates: { stadium_capacity: cap, stadium_name: parsedStadiumName }
      });
      return;
    }

    // 4. FINANCES DOMAIN (finances.asp)
    if (input.includes('<title>Battrick - Finances</title>') || bodyInput.includes('Account Summary') || bodyInput.includes('Current Balance') || bodyInput.includes('Paid Out') || bodyInput.includes('finances.asp') || bodyInput.includes('Gate Receipts')) {
      const { finances: parsedFinances, bankBalance } = parseBattrickFinances(bodyInput, club.id);
      setParseResult({
        type: 'finances',
        count: parsedFinances.length,
        title: `Battrick Finances Detected${bankBalance ? ` (Balance: £${bankBalance.toLocaleString()})` : ''}`,
        finances: parsedFinances,
        clubUpdates: bankBalance !== undefined ? { bank_balance: bankBalance } : undefined
      });
      return;
    }

    // 5. NETS & TRAINING DOMAIN (nets.asp)
    if (input.includes('<title>Battrick - Nets</title>') || bodyInput.includes('Training Sessions') || bodyInput.includes('Squad training') || bodyInput.includes('None of your players were trained last week') || bodyInput.includes('nets.asp') || /Net\s*#?\d+/i.test(bodyInput)) {
      const netAllocations = parseBattrickNets(bodyInput, club.id, squad);
      setParseResult({
        type: 'nets',
        count: netAllocations.length,
        title: `Battrick Nets Matrix Detected (${netAllocations.length} Net Slots)`,
        nets: netAllocations
      });
      return;
    }

    // 6. CLUB DIARY DOMAIN (diary.asp)
    if (input.includes('<body id="diary"') || input.includes('Team Diary') || input.includes('<title>Battrick - Diary</title>') || bodyInput.includes('diary.asp') || bodyInput.includes('Club Diary') || (bodyInput.includes('popped') && !bodyInput.includes('First Innings'))) {
      const { events, trainingLogs } = parseBattrickDiary(bodyInput, club.id);
      if (events.length > 0 || trainingLogs.length > 0) {
        setParseResult({
          type: 'diary',
          count: events.length || trainingLogs.length,
          title: `Battrick Club Diary Detected: ${events.length} Events, ${trainingLogs.length} Training Pops`,
          calendarEvents: events,
          trainingLogs
        });
        return;
      }
    }

    // 7. CALENDAR & UPCOMING SCHEDULE DOMAIN (calendar.asp)
    if (input.includes('<title>Battrick - Calendar</title>') || bodyInput.includes('calendar.asp') || bodyInput.includes('Club Calendar') || (bodyInput.includes('Upcoming') && (bodyInput.includes('First Class') || bodyInput.includes('One Day') || bodyInput.includes('BT20')))) {
      const calEvents = parseBattrickCalendar(bodyInput);
      if (calEvents.length > 0) {
        setParseResult({
          type: 'calendar',
          count: calEvents.length,
          title: `Battrick Calendar Detected: ${calEvents.length} Scheduled Events`,
          calendarEvents: calEvents
        });
        return;
      }
    }

    // 8. MULTI-FIXTURES DOMAIN (fixtures.asp)
    if (bodyInput.includes('fixtures.asp') || (bodyInput.includes('Previous Matches') && bodyInput.includes('matchID='))) {
      const fixturesList = parseBattrickFixtures(bodyInput, club.id);
      if (fixturesList.length > 0) {
        setParseResult({
          type: 'fixtures',
          count: fixturesList.length,
          title: `Battrick Schedule Detected: ${fixturesList.length} Authenticated Matches`,
          matches: fixturesList
        });
        return;
      }
    }

    // 7. MATCH SCORECARD DOMAIN (matchinfofc.asp / matchinfo.asp / scorecards) - STRICT RECOGNITION ONLY
    const hasAuthenticScorecardMarkers = 
      input.includes('matchinfofc.asp') || 
      input.includes('matchinfo.asp') || 
      input.includes('matchcommsfc.asp') ||
      input.includes('Fall of wickets') || 
      input.includes("Reporter's Summary") ||
      (input.includes('First Innings of:') && input.includes('Second Innings of:'));

    if (hasAuthenticScorecardMarkers) {
      const scorecard = parseBattrickScorecard(input, formatArg, club.id);
      if (scorecard && (scorecard.battingPerformances.length > 0 || scorecard.bowlingPerformances.length > 0)) {
        const newMatch: MatchRecord = {
          id: scorecard.matchId,
          club_id: club.id,
          match_date: scorecard.matchDate,
          match_type: scorecard.format,
          opponent_club: scorecard.opponent,
          venue: scorecard.venue,
          pitch_type: scorecard.pitchType,
          result: scorecard.result,
          status: 'completed',
          scoreSummary: scorecard.somnathRuns ? `Somnath ${scorecard.somnathRuns} runs` : undefined,
          topPerformer: scorecard.battingPerformances[0]?.playerName 
            ? `${scorecard.battingPerformances[0].playerName} (${scorecard.battingPerformances[0].runs} runs)` 
            : undefined,
          scorecardData: scorecard
        };

        setParseResult({
          type: 'fixtures',
          count: 1,
          title: `Match Scorecard Detected: ${scorecard.format} vs ${scorecard.opponent} (Match Date: ${scorecard.rawMatchDate || scorecard.matchDate})`,
          matches: [newMatch]
        });
        return;
      }
    }

    setParseResult({
      type: 'unknown',
      count: 0,
      title: 'Unrecognized Data Format',
      message: 'Paste squad HTML/Text from battrick.org/nl/squad.asp, default.asp (Pavilion), finances.asp, ground.asp, or matchinfofc.asp scorecards.'
    });
  };

  // Apply parsed data to live state and persist to localStorage
  const handleApplyImport = async () => {
    if (!parseResult) return;
    setIsSyncing(true);

    try {
      if (parseResult.type === 'fixtures' && parseResult.matches) {
        const newMatches = [...matches];
        for (const m of parseResult.matches) {
          const idx = newMatches.findIndex(ex => ex.id === m.id);
          if (idx >= 0) {
            newMatches[idx] = m;
          } else {
            newMatches.push(m);
          }
        }

        const { updatedSquad, updatedRecords } = recalculateStatsFromMatches(newMatches, squad);

        if (onImportMatches) onImportMatches(newMatches);
        onImportSquad(updatedSquad);
        if (onImportRecords) onImportRecords(updatedRecords);

        localStorage.setItem('bt360_matches', JSON.stringify(newMatches));
        localStorage.setItem('bt360_squad', JSON.stringify(updatedSquad));
        localStorage.setItem('bt360_records', JSON.stringify(updatedRecords));

        saveMatchesToGoogleSheets(newMatches).catch(err => console.warn('Google Sheets matches sync notice:', err));
        saveSquadToGoogleSheets(updatedSquad).catch(err => console.warn('Google Sheets squad sync notice:', err));

        const newEntries: ImportHistoryEntry[] = parseResult.matches.map(m => ({
          id: `imp-${m.id}-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: 'scorecard',
          title: `${m.match_type} vs ${m.opponent_club}`,
          originalDate: m.match_date,
          matchId: m.id,
          details: `${m.result || 'Match Completed'}${m.scoreSummary ? ` • ${m.scoreSummary}` : ''}`,
          badgeText: m.match_type,
          statsCalculated: m.topPerformer || 'Player Career Stats & Club Records Recomputed',
          status: 'success'
        }));

        setImportHistory(prev => {
          const combined = [...newEntries, ...prev];
          const seen = new Set<string>();
          const deduped: ImportHistoryEntry[] = [];
          for (const item of combined) {
            const key = item.matchId || item.id;
            if (!seen.has(key)) {
              seen.add(key);
              deduped.push(item);
            }
          }
          const sliced = deduped.slice(0, 5);
          localStorage.setItem('bt360_recent_imports', JSON.stringify(sliced));
          return sliced;
        });

        const firstMatch = parseResult.matches[0];
        setStatusMessage({
          text: `Match #${firstMatch.id} (${firstMatch.match_type} vs ${firstMatch.opponent_club}) successfully ingested! Authentic Match Date: ${firstMatch.match_date} • Player stats & club records dynamically recomputed. Box cleared and ready for your next match!`,
          type: 'success'
        });

        setRawText('');
        setParseResult(null);
      } else if (parseResult.type === 'squad' && parseResult.players && parseResult.players.length > 0) {
        const existingById = new Map<string, Player>();
        squad.forEach(p => existingById.set(p.id, p));

        const formatted: Player[] = parseResult.players.map((p, idx) => {
          const pId = p.id || String(6099450 + idx);
          const prev = existingById.get(pId);
          return {
            id: pId,
            club_id: club.id,
            name: p.name || prev?.name || `Player ${idx + 1}`,
            age: p.age || prev?.age || 21,
            wage: p.wage || prev?.wage || 540,
            batting_hand: p.batting_hand || prev?.batting_hand || 'RHB',
            bowling_type: p.bowling_type || prev?.bowling_type || 'Right-arm Medium',
            batting: p.batting || prev?.batting || 'competent',
            bowling: p.bowling || prev?.bowling || 'feeble',
            keeping: p.keeping || prev?.keeping || 'abysmal',
            fielding: p.fielding || prev?.fielding || 'competent',
            consistency: p.consistency || prev?.consistency || 'competent',
            concentration: p.concentration || prev?.concentration || 'competent',
            stamina: p.stamina || prev?.stamina || 'competent',
            form: p.form || prev?.form || 'superb',
            fatigue: p.fatigue || prev?.fatigue || 'sublime',
            leadership: p.leadership || prev?.leadership || 'competent',
            experience: p.experience || prev?.experience || 'feeble',
            bti: p.bti || prev?.bti || 6500,
            subskill: p.subskill ?? prev?.subskill ?? 0,
            active_net: prev?.active_net || 'Unassigned',
            market_value: p.market_value || prev?.market_value || 450000,
            tactical_role: p.tactical_role || prev?.tactical_role || (p.age && p.age <= 18 ? 'Wonderkid Trainee' : 'Senior Player'),
            is_wonderkid: p.is_wonderkid ?? prev?.is_wonderkid ?? (p.age ? p.age <= 18 : false),
            uniqueRecords: p.uniqueRecords || prev?.uniqueRecords || ['Official Registered Squad Member'],
            statsFC: prev?.statsFC || { ...EMPTY_STATS },
            statsOD: prev?.statsOD || { ...EMPTY_STATS },
            statsT20: prev?.statsT20 || { ...EMPTY_STATS },
            statsU19: prev?.statsU19 || { ...EMPTY_STATS },
            statsNational: prev?.statsNational || { ...EMPTY_STATS },
            statsFriendly: prev?.statsFriendly || { ...EMPTY_STATS }
          };
        });

        onImportSquad(formatted);
        localStorage.setItem('bt360_squad', JSON.stringify(formatted));

        saveSquadToGoogleSheets(formatted).catch(err => console.warn('Google Sheets squad sync notice:', err));

        const newEntry: ImportHistoryEntry = {
          id: `imp-squad-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: 'squad',
          title: `Squad Roster Ingestion (${formatted.length} Players)`,
          details: `Squad roster of ${formatted.length} player${formatted.length !== 1 ? 's' : ''} registered with authentic skills & BTI`,
          badgeText: 'Squad Roster',
          statsCalculated: `All ${formatted.length} Player Dossier${formatted.length !== 1 ? 's' : ''} Synced`,
          status: 'success'
        };
        setImportHistory(prev => {
          const updated = [newEntry, ...prev].slice(0, 5);
          localStorage.setItem('bt360_recent_imports', JSON.stringify(updated));
          return updated;
        });

        setStatusMessage({
          text: `Successfully imported ${formatted.length} Battrick players into live squad & database! Box cleared and ready for next import!`,
          type: 'success'
        });
        setRawText('');
        setParseResult(null);
      } else if (parseResult.type === 'finances' && parseResult.finances) {
        if (onImportFinances) onImportFinances(parseResult.finances);
        if (parseResult.clubUpdates) {
          const mergedClub = { ...club, ...parseResult.clubUpdates };
          onImportClub(mergedClub);
          localStorage.setItem('bt360_club', JSON.stringify(mergedClub));
        }
        localStorage.setItem('bt360_finances', JSON.stringify(parseResult.finances));

        syncToGoogleSheets({ 
          finances: parseResult.finances, 
          club: parseResult.clubUpdates ? { ...club, ...parseResult.clubUpdates } : undefined 
        }).catch(err => console.warn('Google Sheets finances sync notice:', err));

        const newEntry: ImportHistoryEntry = {
          id: `imp-fin-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: 'finances',
          title: `Club Financial Ledger Updated`,
          details: `Closing Balance: £${parseResult.clubUpdates?.bank_balance?.toLocaleString()} • 4 Weeks Inflow/Outflow`,
          badgeText: 'Finances',
          status: 'success'
        };
        setImportHistory(prev => {
          const updated = [newEntry, ...prev].slice(0, 5);
          localStorage.setItem('bt360_recent_imports', JSON.stringify(updated));
          return updated;
        });

        setStatusMessage({
          text: `Successfully updated club finances & closing balance to £${parseResult.clubUpdates?.bank_balance?.toLocaleString()}!`,
          type: 'success'
        });
        setRawText('');
        setParseResult(null);
      } else if (parseResult.type === 'ground' && parseResult.stadiumTiers) {
        if (onImportStadium) onImportStadium(parseResult.stadiumTiers);
        if (parseResult.clubUpdates) {
          const mergedClub = { ...club, ...parseResult.clubUpdates };
          onImportClub(mergedClub);
          localStorage.setItem('bt360_club', JSON.stringify(mergedClub));
        }
        localStorage.setItem('bt360_stadiumTiers', JSON.stringify(parseResult.stadiumTiers));

        syncToGoogleSheets({ 
          stadium: parseResult.stadiumTiers, 
          club: parseResult.clubUpdates ? { ...club, ...parseResult.clubUpdates } : undefined 
        }).catch(err => console.warn('Google Sheets stadium sync notice:', err));

        const newEntry: ImportHistoryEntry = {
          id: `imp-ground-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: 'ground',
          title: `${parseResult.clubUpdates?.stadium_name || (club.stadium_name !== 'Unassigned Ground' ? club.stadium_name : 'Stadium')} Seating Structure`,
          details: `${(parseResult.stadiumTiers.reduce((a, b) => a + b.current_seats, 0) || 0).toLocaleString()} Capacity Seating Synchronized`,
          badgeText: 'Ground',
          status: 'success'
        };
        setImportHistory(prev => {
          const updated = [newEntry, ...prev].slice(0, 5);
          localStorage.setItem('bt360_recent_imports', JSON.stringify(updated));
          return updated;
        });

        setStatusMessage({
          text: `Stadium seating tiers & capacity synchronized!`,
          type: 'success'
        });
        setRawText('');
        setParseResult(null);
      } else if (parseResult.type === 'nets' && parseResult.nets) {
        if (onImportNets) onImportNets(parseResult.nets);
        localStorage.setItem('bt360_nets', JSON.stringify(parseResult.nets));
        syncToGoogleSheets({ nets: parseResult.nets }).then(r => setSheetSyncBanner({ ok: r.success, text: r.message }));

        const newEntry: ImportHistoryEntry = {
          id: `imp-nets-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: 'nets',
          title: `Training 10-Net Facility Matrix (${parseResult.nets.length} Slots)`,
          details: `Net slots and player training allocations updated`,
          badgeText: 'Nets',
          status: 'success'
        };
        setImportHistory(prev => {
          const updated = [newEntry, ...prev].slice(0, 5);
          localStorage.setItem('bt360_recent_imports', JSON.stringify(updated));
          return updated;
        });

        setStatusMessage({
          text: `Training nets matrix (${parseResult.nets.length} slots) successfully updated & queued for Google Sheet!`,
          type: 'success'
        });
        setRawText('');
        setParseResult(null);
      } else if (parseResult.type === 'playerdetails' && parseResult.singlePlayer) {
        const p = parseResult.singlePlayer as Player;
        const idx = squad.findIndex(ex => ex.id === p.id || ex.name.toLowerCase() === p.name.toLowerCase());
        const updatedSquad = idx >= 0
          ? squad.map((ex, i) => (i === idx ? { ...ex, ...p } : ex))
          : [...squad, p];

        onImportSquad(updatedSquad);
        localStorage.setItem('bt360_squad', JSON.stringify(updatedSquad));
        saveSquadToGoogleSheets(updatedSquad).then(r => setSheetSyncBanner({ ok: r.success, text: r.message }));

        const newEntry: ImportHistoryEntry = {
          id: `imp-pd-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: 'playerdetails',
          title: `Player Details: ${p.name} (#${p.id})`,
          details: `Age ${p.age} • BTI ${(p.bti || 0).toLocaleString()} • Bat: ${p.batting} • Bowl: ${p.bowling}`,
          badgeText: 'Player Details',
          status: 'success'
        };
        setImportHistory(prev => {
          const updated = [newEntry, ...prev].slice(0, 5);
          localStorage.setItem('bt360_recent_imports', JSON.stringify(updated));
          return updated;
        });

        setStatusMessage({
          text: `Player Details for ${p.name} (#${p.id}) merged into Squad & synced!`,
          type: 'success'
        });
        setRawText('');
        setParseResult(null);
      } else if ((parseResult.type === 'diary' || parseResult.type === 'calendar') && parseResult.calendarEvents) {
        const seenEv = new Set<string>();
        const mergedCalendar = [...parseResult.calendarEvents, ...calendar].filter(ev => {
          const key = `${ev.date}|${ev.details}`;
          if (seenEv.has(key)) return false;
          seenEv.add(key);
          return true;
        }).slice(0, 100);
        if (onImportCalendar) onImportCalendar(mergedCalendar);
        localStorage.setItem('bt360_calendar', JSON.stringify(mergedCalendar));

        syncToGoogleSheets({
          calendar: mergedCalendar,
          trainingLogs: parseResult.trainingLogs
        }).then(r => setSheetSyncBanner({ ok: r.success, text: r.message }));

        const isDiary = parseResult.type === 'diary';
        const newEntry: ImportHistoryEntry = {
          id: `imp-${parseResult.type}-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: parseResult.type,
          title: isDiary ? `Club Diary (${parseResult.calendarEvents.length} Entries)` : `Club Calendar (${parseResult.calendarEvents.length} Events)`,
          details: isDiary
            ? `${parseResult.calendarEvents.length} diary events & ${parseResult.trainingLogs?.length || 0} training pops recorded`
            : `${parseResult.calendarEvents.length} scheduled fixtures & club milestones imported`,
          badgeText: isDiary ? 'Diary' : 'Calendar',
          status: 'success'
        };
        setImportHistory(prev => {
          const updated = [newEntry, ...prev].slice(0, 5);
          localStorage.setItem('bt360_recent_imports', JSON.stringify(updated));
          return updated;
        });

        setStatusMessage({
          text: `${isDiary ? 'Club Diary' : 'Calendar'} imported (${parseResult.calendarEvents.length} events) and synced!`,
          type: 'success'
        });
        setRawText('');
        setParseResult(null);
      } else if (parseResult.type === 'office' && parseResult.clubUpdates) {
        const updatedClub: Club = { ...club, ...parseResult.clubUpdates };
        onImportClub(updatedClub);
        localStorage.setItem('bt360_club', JSON.stringify(updatedClub));

        if (parseResult.stadiumTiers && parseResult.stadiumTiers.length > 0 && onImportStadium) {
          onImportStadium(parseResult.stadiumTiers);
          localStorage.setItem('bt360_stadiumTiers', JSON.stringify(parseResult.stadiumTiers));
        }
        if (parseResult.staff && parseResult.staff.length > 0 && onImportStaff) {
          onImportStaff(parseResult.staff);
          localStorage.setItem('bt360_staff', JSON.stringify(parseResult.staff));
        }

        syncToGoogleSheets({
          club: updatedClub,
          stadium: parseResult.stadiumTiers && parseResult.stadiumTiers.length > 0 ? parseResult.stadiumTiers : undefined,
          staff: parseResult.staff && parseResult.staff.length > 0 ? parseResult.staff : undefined
        }).then(r => setSheetSyncBanner({ ok: r.success, text: r.message }));

        const newEntry: ImportHistoryEntry = {
          id: `imp-off-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: 'general',
          title: `${updatedClub.name || 'Club'} Headquarters Synced`,
          details: `Manager: ${updatedClub.manager} • Ground: ${updatedClub.stadium_name} (${(updatedClub.stadium_capacity || 0).toLocaleString()} cap) • ITS: ${updatedClub.its_points ?? 0}`,
          badgeText: 'Pavilion',
          status: 'success'
        };
        setImportHistory(prev => {
          const updated = [newEntry, ...prev].slice(0, 5);
          localStorage.setItem('bt360_recent_imports', JSON.stringify(updated));
          return updated;
        });

        setStatusMessage({
          text: `Club Pavilion & Headquarters successfully updated! Name: ${updatedClub.name}, ID: #${updatedClub.id}, Manager: ${updatedClub.manager}, Ground: ${updatedClub.stadium_name} (${(updatedClub.stadium_capacity || 0).toLocaleString()} seats), Balance: £${(updatedClub.bank_balance || 0).toLocaleString()}. Box cleared and ready!`,
          type: 'success'
        });
        setRawText('');
        setParseResult(null);
      }
    } catch (err: any) {
      setStatusMessage({
        text: `Error during import: ${err.message}`,
        type: 'error'
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // Format templates for all 9 Battrick domains (clean templates, no dummy club leakage)
  const loadDomainPreset = (domain: string) => {
    let sample = '';
    if (domain === 'office') {
      sample = `Club Name (12345)\nManager: Your Name\nRegion: Your Region\nFirst Class: IV.12 | One Day: III.5 | BT20: V.18\nGround: Home Oval (Capacity: 10,000)\nBank Balance: £500,000\nFan Club: 500 members (Happy)\nYouth Academy Condition: Proficient\nIntensive Training Sessions: 25`;
    } else if (domain === 'squad') {
      sample = `Player One - 20 yo, ID: 1000001 | Wage: £1,200 | BTI: 12,500 | RHB, Right-arm Fast\nBatting: strong | Bowling: worthless | Keeping: worthless | Fielding: competent\nConcentration: respectable | Consistency: competent | Stamina: proficient | Form: superb`;
    } else if (domain === 'playerdetails') {
      sample = `Player Details (playerdetails.asp?playerID=1000001)\nPlayer One - 20 yo | Wage: £1,200 | BTI: 12,500 | Right hand batsman, Right-arm Fast\nStamina: proficient | Wicket Keeping: worthless | Batting: strong | Concentration: respectable\nBowling: worthless | Consistency: competent | Fielding: competent\nForm: superb | Fatigue: energised | Leadership: mediocre | Experience: feeble`;
    } else if (domain === 'fixtures') {
      sample = `Your Club v Opponent XI (32000001)\nDate: 28/11/2026 Ground: Home Oval\nPitch: Hard & Fast Crowd: 8,500\nYour Club won by 6 wickets.\nYour Club 285/4\nPlayer One not out 112 (108b 11x4 2x6)\nPlayer Two 10-1-42-3`;
    } else if (domain === 'diary') {
      sample = `Club Diary (diary.asp)\n28/11/2026: Player One popped in Batting from respectable to strong!\n26/11/2026: Won One Day match against Opponent XI by 6 wickets.\n24/11/2026: Weekly sponsors paid £22,500.`;
    } else if (domain === 'calendar') {
      sample = `Club Calendar (calendar.asp)\n29/11/2026 05:00 - First Class Match vs Rival CC\n01/12/2026 05:00 - One Day League Match vs City XI\n04/12/2026 05:00 - Friday Training Pops Update`;
    } else if (domain === 'nets') {
      sample = `Training Sessions (nets.asp)\nNet 1: Player One - Batting\nNet 2: Player Two - Bowling\nNet 3: Player Three - Fielding\nNet 4: Unassigned - Wicket Keeping\nNet 5: Unassigned - Stamina`;
    } else if (domain === 'finances') {
      sample = `Account Summary (finances.asp)\nCurrent Balance: 500,000\nGate Receipts: 45,000 | Sponsors: 22,500 | Prize Money: 15,000\nPlayer Salaries: -8,500 | Staff Salaries: -10,000 | Ground Maintenance: -12,000`;
    } else if (domain === 'ground') {
      sample = `Home Oval (ground.asp)\nGroundsman: Head Curator\nCapacity: 10000\nStanding Room: 6800\nUncovered Seats: 2300\nCovered Seats: 700\nMembers Seats: 200`;
    }
    if (sample) {
      setRawText(sample);
      parseBattrickData(sample);
    }
  };

  const handleTestSheetConnection = async () => {
    setIsTestingSheet(true);
    setSheetConnStatus(null);
    setAppsScriptUrl(sheetUrlInput);
    const res = await pingGoogleSheets();
    setSheetConnStatus(res);
    setIsTestingSheet(false);
  };

  const handlePushAllToSheet = async () => {
    setIsSyncing(true);
    setAppsScriptUrl(sheetUrlInput);
    const res = await syncToGoogleSheets({
      club,
      squad,
      matches,
      records,
      finances,
      stadium: stadiumTiers,
      nets,
      staff,
      calendar
    });
    setSheetSyncBanner({ ok: res.success, text: res.message });
    setSheetConnStatus({ ok: res.success, message: res.message });
    setIsSyncing(false);
  };

  const handlePullFromSheet = async () => {
    setIsTestingSheet(true);
    setAppsScriptUrl(sheetUrlInput);
    const res = await fetchAllFromGoogleSheets();
    if (res.success && res.data) {
      if (res.data.club && res.data.club.club_name) {
        onImportClub({ ...club, ...res.data.club, name: res.data.club.club_name, id: String(res.data.club.club_id || club.id) });
      }
      setSheetConnStatus({ ok: true, message: `Pulled live data from Google Sheet (${res.data.squad?.length || 0} squad rows, ${res.data.matches?.length || 0} matches).` });
    } else {
      setSheetConnStatus({ ok: false, message: res.error || 'Failed to pull from Google Sheet.' });
    }
    setIsTestingSheet(false);
  };

  const handleJsonRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (data.club) onImportClub(data.club);
      if (Array.isArray(data.squad)) onImportSquad(data.squad);
      if (Array.isArray(data.matches) && onImportMatches) onImportMatches(data.matches);
      if (Array.isArray(data.records) && onImportRecords) onImportRecords(data.records);
      setStatusMessage({ text: `Restored JSON snapshot from ${file.name}!`, type: 'success' });
      syncToGoogleSheets({
        club: data.club,
        squad: data.squad,
        matches: data.matches,
        records: data.records
      }).then(r => setSheetSyncBanner({ ok: r.success, text: r.message }));
    } catch (err: any) {
      setStatusMessage({ text: `Invalid JSON backup file: ${err.message}`, type: 'error' });
    }
  };

  const handleDownloadBackup = () => {
    const backupData = {
      exportDate: new Date().toISOString(),
      club,
      squad,
      matches,
      records,
      version: '3.0.0 Sovereign Sports'
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `BT360MAK_Club_${club.id}_Full_Backup.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Importer Hub Header */}
      <div className="sovereign-card p-6 rounded-2xl border-emerald-500/40 relative overflow-hidden shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-700 to-teal-800 flex items-center justify-center text-white shadow-md shrink-0">
              <Upload className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-emerald-700">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>Universal Multi-Domain Battrick Ingestion Hub</span>
                <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-black border ${isGoogleSheetsConfigured() ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-amber-100 text-amber-800 border-amber-300'}`}>
                  {isGoogleSheetsConfigured() ? 'Google Sheet Sync Ready' : 'Local Mode'}
                </span>
              </div>
              <h2 className="text-2xl font-black text-slate-900 mt-1">
                Import from Battrick Club {club.id && club.id !== 'Unassigned' ? `(#${club.id})` : ''}
              </h2>
              <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                Import and sync your <span className="font-bold text-emerald-800">Pavilion, Squad, Player Details, Match Scorecards, Diary, Calendar, Nets, Finances &amp; Ground</span> directly into BT360MAK and your live Google Sheet.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Quick Push All to Google Sheet */}
            <button
              onClick={handlePushAllToSheet}
              disabled={isSyncing}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs shadow-md transition-all cursor-pointer disabled:opacity-50"
              title="Push all current club, squad, match, net, and calendar data to Google Sheet"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Sync to Google Sheet</span>
            </button>
            {/* 100% Fresh Start Button */}
            <button
              onClick={() => setShowResetModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-600 hover:to-red-700 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
              title="Delete all data and make the project 100% fresh"
            >
              <Trash2 className="w-4 h-4" />
              <span>100% Fresh Start (Wipe Data)</span>
            </button>

            <button
              onClick={handleDownloadBackup}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold transition-all cursor-pointer shadow-xs"
              title="Download full JSON backup"
            >
              <Download className="w-4 h-4 text-emerald-600" />
              <span>Export Club Backup</span>
            </button>
          </div>
        </div>

        {/* Status Notification */}
        {statusMessage && (
          <div className={`mt-4 p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between shadow-xs ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : statusMessage.type === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-800'
              : 'bg-blue-50 border-blue-300 text-blue-800'
          }`}>
            <span>{statusMessage.text}</span>
            <button onClick={() => setStatusMessage(null)} className="text-slate-400 hover:text-slate-800 ml-2">&times;</button>
          </div>
        )}

        {/* Live Google Sheet Sync Status Banner */}
        {sheetSyncBanner && (
          <div className={`mt-3 p-3 rounded-xl border text-xs font-semibold flex items-center justify-between shadow-xs ${
            sheetSyncBanner.ok
              ? 'bg-emerald-50/90 border-emerald-300 text-emerald-900'
              : 'bg-amber-50/90 border-amber-300 text-amber-900'
          }`}>
            <div className="flex items-center gap-2">
              <Table className={`w-4 h-4 shrink-0 ${sheetSyncBanner.ok ? 'text-emerald-600' : 'text-amber-600'}`} />
              <span>{sheetSyncBanner.text}</span>
            </div>
            <button onClick={() => setSheetSyncBanner(null)} className="text-slate-400 hover:text-slate-800 ml-2">&times;</button>
          </div>
        )}
      </div>

      {/* CONFIRMATION MODAL: 100% FRESH START / FACTORY RESET */}
      {showResetModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-rose-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-100 flex items-center justify-center text-rose-600 shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">100% Fresh Start & Data Wipe</h3>
                <p className="text-xs text-rose-700 font-bold mt-0.5">Prepare clean slate for fresh upload</p>
              </div>
            </div>

            <div className="text-xs text-slate-600 space-y-2 bg-rose-50/60 p-4 rounded-xl border border-rose-100">
              <p className="font-bold text-slate-800">
                Are you sure you want to delete ALL data and make this project 100% fresh?
              </p>
              <ul className="list-disc list-inside space-y-1 text-slate-700">
                <li>Deletes all imported match records (<span className="font-mono">{matches.length} matches</span>)</li>
                <li>Resets all player career statistics (FC, OD, T20) back to <span className="font-mono">0</span></li>
                <li>Clears all clubhouse milestone records & ground archives</li>
                <li>Wipes recent ingestion history and local storage caches</li>
              </ul>
              <p className="text-slate-500 italic mt-2">
                After this reset, you can use the <strong>Bulk Multi-File Upload</strong> tab to import all your saved Battrick HTML files at once from the start!
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setShowResetModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleExecuteFactoryReset}
                disabled={isSyncing}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>Confirm & Wipe Everything (100% Fresh)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Method Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setActiveImportTab('paste')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeImportTab === 'paste'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Single Copy-Paste (Direct Input & Clipboard)</span>
          <span className="bg-emerald-100 text-emerald-950 text-[10px] font-black px-1.5 py-0.2 rounded-md uppercase tracking-wider">
            PRIMARY
          </span>
        </button>

        <button
          onClick={() => setActiveImportTab('bulk')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeImportTab === 'bulk'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <FolderUp className="w-4 h-4" />
          <span>Bulk Multi-File Upload (.html / .htm / .txt)</span>
        </button>

        <button
          onClick={() => setActiveImportTab('bookmarklet')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeImportTab === 'bookmarklet'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Zap className="w-4 h-4 text-amber-400" />
          <span>1-Click Browser Button</span>
        </button>

        <button
          onClick={() => setActiveImportTab('domains')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeImportTab === 'domains'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <FolderOpen className="w-4 h-4" />
          <span>Domain Quick Presets</span>
        </button>

        <button
          onClick={() => setActiveImportTab('sheet')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeImportTab === 'sheet'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Table className="w-4 h-4" />
          <span>Google Sheet Cloud Connector</span>
        </button>

        <button
          onClick={() => setActiveImportTab('json')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeImportTab === 'json'
              ? 'bg-emerald-600 text-white shadow-md'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Upload className="w-4 h-4" />
          <span>JSON Backup / Restore</span>
        </button>
      </div>

      {/* TAB 1: BULK MULTI-FILE HTML INGESTION ENGINE */}
      {activeImportTab === 'bulk' && (
        <div className="space-y-5">
          {/* Instructions and ID-Matching Guarantee Banner */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50 border border-emerald-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-xs font-black">
                  ✓
                </span>
                <h3 className="text-sm font-black text-slate-900">
                  Bulk Multi-File HTML Ingestion Engine (1 to 500+ Files)
                </h3>
              </div>
              <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
                Save hours of manual copy-pasting! Drag & drop or browse all your saved match scorecards (<code className="font-mono text-emerald-800">matchinfofc.asp</code>, <code className="font-mono text-emerald-800">matchinfo.asp</code>), squad rosters, and ground files at once.
              </p>
              <div className="flex items-center gap-2 text-[11px] font-bold text-emerald-800 pt-0.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>
                  <strong>Strict ID-First Link Matching:</strong> Players (<code className="font-mono">playerID</code>), Matches (<code className="font-mono">matchID</code>), and Clubs (<code className="font-mono">teamID</code>) match by permanent numerical ID, seamlessly handling team/ground name changes across seasons without confusion!
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".html,.htm,.txt"
                className="hidden"
                onChange={handleFilesSelect}
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                // @ts-expect-error webkitdirectory is standard in browsers
                webkitdirectory=""
                directory=""
                className="hidden"
                onChange={handleFilesSelect}
              />

              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md transition-all cursor-pointer flex items-center gap-1.5"
              >
                <FileCode className="w-4 h-4" />
                <span>Select Multiple Files</span>
              </button>

              <button
                onClick={() => folderInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-black text-xs shadow-md transition-all cursor-pointer flex items-center gap-1.5"
                title="Select an entire folder containing all your saved Battrick match HTML files"
              >
                <FolderUp className="w-4 h-4 text-amber-400" />
                <span>Select Entire Folder</span>
              </button>
            </div>
          </div>

          {/* Drag & Drop Zone */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleFileDrop}
            className={`p-8 rounded-2xl border-2 border-dashed transition-all text-center space-y-3 cursor-pointer ${
              isDragging
                ? 'border-emerald-500 bg-emerald-50 scale-[1.005]'
                : selectedFiles.length > 0
                ? 'border-emerald-300 bg-emerald-50/30'
                : 'border-slate-300 bg-slate-50 hover:bg-slate-100/70 hover:border-emerald-400'
            }`}
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-100 border border-emerald-200 flex items-center justify-center text-emerald-700 text-2xl shadow-sm">
              <FolderUp className="w-7 h-7" />
            </div>
            <div>
              <h4 className="text-base font-black text-slate-900">
                {selectedFiles.length > 0 
                  ? `${selectedFiles.length} HTML / TXT Files Selected` 
                  : 'Drag & Drop All Your Saved Battrick HTML Files Here'}
              </h4>
              <p className="text-xs text-slate-500 mt-1">
                Supports <span className="font-mono text-emerald-700 font-bold">.html</span>, <span className="font-mono text-emerald-700 font-bold">.htm</span>, and <span className="font-mono text-emerald-700 font-bold">.txt</span> scorecards & squad files.
              </p>
            </div>

            {selectedFiles.length === 0 && (
              <div className="pt-2">
                <span className="inline-block px-3 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 shadow-xs">
                  Or click anywhere to browse files
                </span>
              </div>
            )}
          </div>

          {/* Selected Files Actions & Controls */}
          {selectedFiles.length > 0 && (
            <div className="sovereign-card p-5 rounded-2xl border-emerald-400 shadow-md space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <Layers className="w-5 h-5 text-emerald-600" />
                  <div>
                    <h4 className="text-sm font-black text-slate-900">
                      File Queue: {selectedFiles.length} Files Ready for Batch Processing
                    </h4>
                    <span className="text-[11px] text-slate-500 font-bold">
                      Total Payload: {(selectedFiles.reduce((acc, f) => acc + f.size, 0) / 1024).toFixed(1)} KB
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setSelectedFiles([]);
                      setBulkResults([]);
                      setBulkSummary(null);
                    }}
                    disabled={isBulkProcessing}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-300 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                  >
                    Clear Queue
                  </button>

                  <button
                    onClick={handleProcessBulkFiles}
                    disabled={isBulkProcessing}
                    className="flex items-center gap-2 px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-black text-xs shadow-md transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Play className={`w-4 h-4 ${isBulkProcessing ? 'animate-spin' : ''}`} />
                    <span>
                      {isBulkProcessing 
                        ? `Processing (${bulkProgress.current} / ${bulkProgress.total})...` 
                        : `Start Ingestion (${selectedFiles.length} Files) &rarr;`}
                    </span>
                  </button>
                </div>
              </div>

              {/* Live Batch Progress Bar */}
              {isBulkProcessing && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-900">
                    <span className="flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
                      <span>Ingesting file {bulkProgress.current} of {bulkProgress.total}...</span>
                    </span>
                    <span className="font-mono">
                      {Math.round((bulkProgress.current / bulkProgress.total) * 100)}%
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-emerald-200 overflow-hidden">
                    <div 
                      className="h-full bg-gradient-to-r from-emerald-600 to-teal-600 transition-all duration-150 rounded-full"
                      style={{ width: `${(bulkProgress.current / bulkProgress.total) * 100}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-emerald-800 font-mono truncate">
                    Current: <strong>{bulkProgress.currentFileName}</strong>
                  </div>
                </div>
              )}

              {/* Batch Processing Summary Card */}
              {bulkSummary && (
                <div className="p-4 rounded-xl bg-white border border-emerald-300 shadow-xs space-y-3">
                  <div className="flex items-center gap-2 text-emerald-800">
                    <CheckCircle className="w-5 h-5 text-emerald-600" />
                    <h5 className="text-sm font-black text-slate-900">
                      Batch Processing Report & Verification
                    </h5>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 bg-emerald-50/80 rounded-xl border border-emerald-200">
                      <div className="text-[10px] uppercase font-bold text-emerald-700">Matches Ingested</div>
                      <div className="text-lg font-black text-slate-900 mt-0.5">{bulkSummary.matchesAdded}</div>
                      <div className="text-[10px] text-emerald-800 mt-0.5">
                        FC: {bulkSummary.formats.fc} | OD: {bulkSummary.formats.od} | T20: {bulkSummary.formats.t20}
                      </div>
                    </div>

                    <div className="p-3 bg-blue-50/80 rounded-xl border border-blue-200">
                      <div className="text-[10px] uppercase font-bold text-blue-700">Squad Active Players</div>
                      <div className="text-lg font-black text-slate-900 mt-0.5">{bulkSummary.squadCount}</div>
                      <div className="text-[10px] text-blue-800 mt-0.5">IDs Linked & Synced</div>
                    </div>

                    <div className="p-3 bg-amber-50/80 rounded-xl border border-amber-200">
                      <div className="text-[10px] uppercase font-bold text-amber-700">Files Processed</div>
                      <div className="text-lg font-black text-slate-900 mt-0.5">{bulkSummary.totalFiles}</div>
                      <div className="text-[10px] text-amber-800 mt-0.5">Zero Duplication</div>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <div className="text-[10px] uppercase font-bold text-slate-600">Career Statistics</div>
                      <div className="text-sm font-black text-emerald-700 mt-1">✓ Recalculated</div>
                      <div className="text-[10px] text-slate-600 mt-0.5">Live from Scorecards</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Scrollable File Results Breakdown */}
              {bulkResults.length > 0 && (
                <div className="space-y-2">
                  <h5 className="text-xs font-black uppercase tracking-wider text-slate-700">
                    File-by-File Ingestion Audit Log ({bulkResults.length})
                  </h5>
                  <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
                    {bulkResults.map((res, idx) => (
                      <div key={idx} className="p-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {res.status === 'success' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : res.status === 'skipped' ? (
                            <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 truncate">{res.fileName}</span>
                              <span className={`px-1.5 py-0.2 rounded text-[10px] font-black uppercase ${
                                res.type === 'Scorecard' ? 'bg-amber-100 text-amber-900' :
                                res.type === 'Squad' ? 'bg-blue-100 text-blue-900' :
                                'bg-slate-100 text-slate-700'
                              }`}>
                                {res.type}
                              </span>
                              {res.matchId && (
                                <span className="font-mono text-[10px] text-slate-500">#{res.matchId}</span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">{res.details}</p>
                          </div>
                        </div>

                        {res.date && (
                          <div className="shrink-0 text-right">
                            <span className="inline-flex items-center gap-1 bg-amber-50 border border-amber-200 text-amber-900 px-2 py-0.5 rounded text-[10px] font-bold">
                              <Calendar className="w-3 h-3 text-amber-600" />
                              <span>{res.date}</span>
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* LATEST IMPORTED MATCHES & MATCHDAY ARCHIVE */}
          <div className="sovereign-card p-6 rounded-2xl border-emerald-500/30 shadow-md space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-700">
                  <Trophy className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Latest Imported Matches & Matchday Archive ({matches.length})
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    First Class: <span className="font-bold text-amber-800">{fcCount}</span> | One Day: <span className="font-bold text-blue-800">{odCount}</span> | BT20: <span className="font-bold text-emerald-800">{t20Count}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Format Filter */}
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
                  {['ALL', 'First Class', 'One Day', 'BT20'].map((fmt) => (
                    <button
                      key={fmt}
                      onClick={() => setMatchesFilter(fmt)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        matchesFilter === fmt
                          ? 'bg-emerald-600 text-white shadow-xs font-black'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {fmt === 'ALL' ? 'All Formats' : fmt}
                    </button>
                  ))}
                </div>

                {/* Delete All Matches Button */}
                {matches.length > 0 && (
                  <button
                    onClick={handleDeleteAllMatchesAndStats}
                    disabled={isSyncing}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 text-xs font-bold transition-all shadow-xs cursor-pointer"
                    title="Delete all imported matches and reset career statistics back to zero"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete All Matches & Reset Stats</span>
                  </button>
                )}
              </div>
            </div>

            {filteredImportedMatches.length === 0 ? (
              <div className="py-8 text-center text-slate-500 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="text-sm font-bold text-slate-700">No matches currently imported in this view</div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Drag and drop or select your saved Battrick match HTML files above to instantly register matches and compute player career stats!
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredImportedMatches.map((m) => {
                  const badgeColor = 
                    (m.match_type === 'First Class' || m.match_type === 'FC')
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : (m.match_type === 'One Day' || m.match_type === 'OD')
                      ? 'bg-blue-100 text-blue-900 border-blue-300'
                      : 'bg-emerald-100 text-emerald-900 border-emerald-300';

                  return (
                    <div 
                      key={m.id}
                      className="p-4 bg-white hover:bg-slate-50/80 rounded-xl border border-slate-200 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2.5 py-0.5 rounded-lg text-xs font-black border uppercase tracking-wider ${badgeColor}`}>
                            {m.match_type}
                          </span>
                          <span className="font-bold text-slate-900 text-sm">
                            vs {m.opponent_club}
                          </span>
                          <span className="bg-amber-50 border border-amber-200 text-amber-900 px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-amber-700" />
                            <span>{m.match_date}</span>
                          </span>
                          <span className="text-slate-500 text-xs font-mono">
                            #{m.id}
                          </span>
                          <span className="text-xs text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            {m.venue}
                          </span>
                        </div>

                        <div className="text-xs text-slate-700 font-medium">
                          {m.result || 'Match Completed'}
                          {m.scoreSummary && <span className="text-slate-500 ml-2">({m.scoreSummary})</span>}
                        </div>

                        {m.topPerformer && (
                          <div className="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-amber-500" />
                            <span>Top Performer: {m.topPerformer}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <button
                          onClick={() => handleDeleteSingleMatch(m.id)}
                          className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-all cursor-pointer"
                          title="Delete this match scorecard"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: 1-Click Browser Bookmarklet & Extension */}
      {activeImportTab === 'bookmarklet' && (
        <div className="space-y-6">
          <div className="sovereign-card p-6 rounded-2xl border-emerald-500/40 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-700 to-teal-800 flex items-center justify-center text-white text-xl shadow-md shrink-0">
                  <Zap className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    1-Click Browser Button for Battrick
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    No manual copying or file downloading! Click one button in your browser on any Battrick page to capture data instantly.
                  </p>
                </div>
              </div>

              {/* Target Selector (Localhost vs Cloud) */}
              <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200 text-xs">
                <span className="text-[10px] font-bold text-slate-500 uppercase px-1">Target:</span>
                <button
                  onClick={() => setBookmarkletTarget('local')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    bookmarkletTarget === 'local' 
                      ? 'bg-emerald-600 text-white shadow-xs font-black' 
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Local App (localhost:5173)
                </button>
                <button
                  onClick={() => setBookmarkletTarget('cloud')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    bookmarkletTarget === 'cloud' 
                      ? 'bg-emerald-600 text-white shadow-xs font-black' 
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cloud (GitHub Pages)
                </button>
              </div>
            </div>

            {/* Draggable Bookmarklet Zone */}
            <div className="p-8 rounded-2xl bg-gradient-to-r from-emerald-50/80 via-teal-50/80 to-blue-50/80 border-2 border-dashed border-emerald-300 text-center space-y-4">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                DRAG THIS BUTTON TO YOUR BROWSER BOOKMARKS BAR
              </p>

              <div>
                <a
                  href={`javascript:(function(){try{var h=document.documentElement.outerHTML;var u=window.location.href;var t='${bookmarkletTarget === 'local' ? (typeof window !== 'undefined' ? window.location.origin + '/' : 'http://localhost:5173/') : 'https://shaktidevelops.github.io/bt360mak/'}';try{if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(h).catch(function(){});}}catch(e){}try{var ta=document.createElement('textarea');ta.value=h;ta.style.position='fixed';ta.style.left='-9999px';document.body.appendChild(ta);ta.select();document.execCommand('copy');document.body.removeChild(ta);}catch(e){}var b=document.getElementById('bt360-toast');if(b)b.remove();b=document.createElement('div');b.id='bt360-toast';b.style.cssText='position:fixed;top:16px;right:16px;z-index:99999999;background:#064e3b;color:#ecfdf5;padding:16px 20px;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,0.45);border:2px solid #34d399;font-family:sans-serif;font-size:13px;max-width:360px;line-height:1.4;';b.innerHTML='<div style=\"display:flex;align-items:center;gap:8px;font-weight:900;font-size:14px;color:#a7f3d0;margin-bottom:4px;\"><span style=\"background:#10b981;color:#fff;border-radius:50%;width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;\">✓</span>BT360: Captured!</div><div>Page copied to clipboard. Opening BT360...<br/><span style=\"font-size:11px;color:#93c5fd;\">(If popup was blocked, switch to BT360 tab and click <b>Paste from Clipboard</b>)</span></div>';document.body.appendChild(b);setTimeout(function(){if(b&&b.parentNode)b.parentNode.removeChild(b);},6000);var w=window.open(t+'?source=bookmarklet','bt360_importer');if(w){window.addEventListener('message',function hdl(e){if(e.data==='BT360_READY'){w.postMessage({type:'BT360_ONE_CLICK_IMPORT',html:h,url:u},'*');window.removeEventListener('message',hdl);}});[300,800,1600,2500].forEach(function(d){setTimeout(function(){try{w.postMessage({type:'BT360_ONE_CLICK_IMPORT',html:h,url:u},'*');}catch(e){}},d);});}}catch(err){alert('BT360: '+err.message);}})();`}
                  onClick={(e) => {
                    e.preventDefault();
                    alert("Note: Drag this button up into your browser's Bookmarks Bar (press Ctrl+Shift+B if bookmarks bar is hidden). Then click it when viewing any Battrick page!");
                  }}
                  className="inline-flex items-center gap-2.5 px-8 py-4 rounded-2xl bg-gradient-to-r from-emerald-700 via-teal-700 to-emerald-800 hover:from-emerald-800 hover:to-teal-900 text-white font-black text-base shadow-lg cursor-grab transition-all hover:scale-105 select-none border border-emerald-500"
                  title="Drag this button to your Bookmarks Toolbar"
                >
                  <Zap className="w-5 h-5 text-amber-300" />
                  <span>Send to BT360</span>
                </a>
              </div>

              <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed">
                Press <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[10px] font-mono font-bold shadow-2xs">Ctrl + Shift + B</kbd> (or <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[10px] font-mono font-bold shadow-2xs">Cmd + Shift + B</kbd> on Mac) to show your browser Bookmarks bar, then drag the button above into it.
              </p>

              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  onClick={() => {
                    const tUrl = bookmarkletTarget === 'local' ? (typeof window !== 'undefined' ? window.location.origin + '/' : 'http://localhost:5173/') : 'https://shaktidevelops.github.io/bt360mak/';
                    const code = `javascript:(function(){try{var h=document.documentElement.outerHTML;var u=window.location.href;var t='${tUrl}';try{if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(h).catch(function(){});}}catch(e){}try{var ta=document.createElement('textarea');ta.value=h;ta.style.position='fixed';ta.style.left='-9999px';document.body.appendChild(ta);ta.select();document.execCommand('copy');document.body.removeChild(ta);}catch(e){}var b=document.getElementById('bt360-toast');if(b)b.remove();b=document.createElement('div');b.id='bt360-toast';b.style.cssText='position:fixed;top:16px;right:16px;z-index:99999999;background:#064e3b;color:#ecfdf5;padding:16px 20px;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,0.45);border:2px solid #34d399;font-family:sans-serif;font-size:13px;max-width:360px;line-height:1.4;';b.innerHTML='<div style=\"display:flex;align-items:center;gap:8px;font-weight:900;font-size:14px;color:#a7f3d0;margin-bottom:4px;\"><span style=\"background:#10b981;color:#fff;border-radius:50%;width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;\">✓</span>BT360: Captured!</div><div>Page copied to clipboard. Opening BT360...<br/><span style=\"font-size:11px;color:#93c5fd;\">(If popup was blocked, switch to BT360 tab and click <b>Paste from Clipboard</b>)</span></div>';document.body.appendChild(b);setTimeout(function(){if(b&&b.parentNode)b.parentNode.removeChild(b);},6000);var w=window.open(t+'?source=bookmarklet','bt360_importer');if(w){window.addEventListener('message',function hdl(e){if(e.data==='BT360_READY'){w.postMessage({type:'BT360_ONE_CLICK_IMPORT',html:h,url:u},'*');window.removeEventListener('message',hdl);}});[300,800,1600,2500].forEach(function(d){setTimeout(function(){try{w.postMessage({type:'BT360_ONE_CLICK_IMPORT',html:h,url:u},'*');}catch(e){}},d);});}}catch(err){alert('BT360: '+err.message);}})();`;
                    navigator.clipboard.writeText(code);
                    setCopiedBookmarklet(true);
                    setTimeout(() => setCopiedBookmarklet(false), 2500);
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{copiedBookmarklet ? 'Copied Bookmarklet Code!' : 'Copy Bookmarklet Code'}</span>
                </button>
              </div>
            </div>

            {/* 3-Step Walkthrough */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-xs space-y-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center font-black text-sm">
                  1
                </div>
                <h4 className="text-xs font-black text-slate-900">Add to Bookmarks</h4>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Drag the <span className="font-bold text-emerald-700">"Send to BT360"</span> button up into your browser bookmarks bar once.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-xs space-y-2">
                <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-800 flex items-center justify-center font-black text-sm">
                  2
                </div>
                <h4 className="text-xs font-black text-slate-900">Open Any Battrick Page</h4>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Browse to your match scorecard (<code className="text-emerald-700">matchinfofc.asp</code>), squad (<code className="text-emerald-700">squad.asp</code>), ground, or finances.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-xs space-y-2">
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center font-black text-sm">
                  3
                </div>
                <h4 className="text-xs font-black text-slate-900">1-Click Ingestion</h4>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Click <span className="font-bold text-emerald-700">"Send to BT360"</span> in your bookmarks. The match is instantly captured, player stats compute, and records sync!
                </p>
              </div>
            </div>

            {/* Tampermonkey Userscript Option */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>Power Option: Tampermonkey / Greasemonkey Userscript</span>
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Injects a permanent floating "Send to BT360" button directly onto the Battrick website pages.
                  </p>
                </div>
                <button
                  onClick={() => {
                    const tUrl = bookmarkletTarget === 'local' ? (typeof window !== 'undefined' ? window.location.origin + '/' : 'http://localhost:5173/') : 'https://shaktidevelops.github.io/bt360mak/';
                    const script = `// ==UserScript==\n// @name         BT360MAK Battrick 1-Click Importer\n// @namespace    https://shaktidevelops.github.io/bt360mak/\n// @version      2.0\n// @description  Adds 1-click button to send match scorecards & squad data directly to BT360MAK\n// @match        *://*.battrick.org/*\n// @grant        none\n// ==/UserScript==\n(function(){\n  'use strict';\n  if (document.getElementById('bt360-send-btn')) return;\n  const btn = document.createElement('button');\n  btn.id = 'bt360-send-btn';\n  btn.innerHTML = '⚡ Send to BT360';\n  btn.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:9999999;background:linear-gradient(135deg,#059669,#047857);color:#fff;padding:12px 20px;border-radius:14px;font-weight:900;font-size:13px;border:2px solid #34d399;box-shadow:0 10px 25px rgba(0,0,0,0.35);cursor:pointer;font-family:sans-serif;letter-spacing:0.5px;';\n  btn.onclick = function() {\n    const html = document.documentElement.outerHTML;\n    const url = location.href;\n    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(html); } catch(e) {}\n    btn.innerHTML = '✓ Captured!';\n    setTimeout(() => { btn.innerHTML = '⚡ Send to BT360'; }, 3000);\n    const target = '${tUrl}';\n    const win = window.open(target + '?source=userscript', 'bt360_importer');\n    if (win) {\n      [400, 1000, 2000].forEach(delay => {\n        setTimeout(() => {\n          win.postMessage({ type: 'BT360_ONE_CLICK_IMPORT', html: html, url: url }, '*');\n        }, delay);\n      });\n    }\n  };\n  document.body.appendChild(btn);\n})();`;
                    navigator.clipboard.writeText(script);
                    setCopiedUserscript(true);
                    setTimeout(() => setCopiedUserscript(false), 2500);
                  }}
                  className="px-3 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold transition-all shadow-xs cursor-pointer shrink-0"
                >
                  {copiedUserscript ? '✓ Copied Userscript!' : 'Copy Userscript Code'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: Smart Text / HTML Paste (Single Match or Squad) - PRIMARY */}
      {activeImportTab === 'paste' && (
        <div className="space-y-4">
          {/* DOMAIN QUICK SELECTOR BAR */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-white rounded-xl border border-slate-200 text-xs shadow-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase font-bold text-slate-500 mr-1 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>All 10 Battrick Domains:</span>
              </span>
              {[
                { id: 'office', label: 'Pavilion', icon: Building },
                { id: 'squad', label: 'Squad', icon: Users },
                { id: 'playerdetails', label: 'Player Details', icon: Users },
                { id: 'fixtures', label: 'Scorecard', icon: Trophy },
                { id: 'diary', label: 'Diary', icon: History },
                { id: 'calendar', label: 'Calendar', icon: Calendar },
                { id: 'nets', label: 'Nets', icon: Play },
                { id: 'finances', label: 'Finances', icon: DollarSign },
                { id: 'ground', label: 'Ground', icon: Building }
              ].map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setSelectedDomain(item.id as any);
                      loadDomainPreset(item.id);
                    }}
                    className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5 ${
                      selectedDomain === item.id 
                        ? 'btn-cricket-emerald text-white border-emerald-600 font-black shadow-sm' 
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Paste from Clipboard Top Shortcut */}
            <button
              onClick={handlePasteFromClipboard}
              disabled={isClipboardPasting}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-black text-xs shadow-md transition-all cursor-pointer disabled:opacity-50"
              title="Read clipboard text and auto-parse in 1 click"
            >
              <Clipboard className="w-4 h-4 text-amber-300" />
              <span>{isClipboardPasting ? 'Reading...' : 'Paste from Clipboard'}</span>
            </button>
          </div>

          <div className="sovereign-card p-5 rounded-2xl border-slate-200 shadow-md space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Copy className="w-4 h-4 text-emerald-600" />
                  <span>Direct Copy-Paste & HTML Dropzone</span>
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Copy from Battrick (<kbd className="px-1 py-0.5 bg-slate-100 rounded border border-slate-300 text-[10px]">Ctrl+A</kbd>, <kbd className="px-1 py-0.5 bg-slate-100 rounded border border-slate-300 text-[10px]">Ctrl+C</kbd>) and click <strong className="text-emerald-700 font-bold">Paste from Clipboard</strong>, or drag & drop a single HTML file into the box:
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  onClick={handlePasteFromClipboard}
                  disabled={isClipboardPasting}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-bold transition-all shadow-xs cursor-pointer"
                >
                  <Clipboard className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Paste from Clipboard</span>
                </button>

                <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-xl border border-slate-300 text-xs shadow-xs">
                  <span className="text-[11px] font-bold text-slate-600">Format:</span>
                  <select
                    value={formatOverride}
                    onChange={(e) => {
                      const val = e.target.value as 'auto' | 'First Class' | 'One Day' | 'BT20';
                      setFormatOverride(val);
                      if (rawText.trim()) {
                        parseBattrickData(rawText, val);
                      }
                    }}
                    className="text-xs font-black text-slate-900 bg-transparent focus:outline-none cursor-pointer"
                  >
                    <option value="auto">Auto-Detect</option>
                    <option value="First Class">First Class (FC)</option>
                    <option value="One Day">One Day (OD)</option>
                    <option value="BT20">BT20 (T20)</option>
                  </select>
                </div>

                <button
                  onClick={() => { setRawText(''); setParseResult(null); }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-300 text-[11px] font-bold transition-all cursor-pointer"
                >
                  Clear Box
                </button>
              </div>
            </div>

            <textarea
              rows={9}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                parseBattrickData(e.target.value);
              }}
              onDrop={handleSingleTextareaDrop}
              onDragOver={(e) => e.preventDefault()}
              placeholder="Paste raw text or HTML from ANY Battrick page here (Ctrl+V) or click 'Paste from Clipboard' above...
You can also Drag & Drop any single .html or .txt file directly onto this box!
The engine automatically detects Match Scorecards (FC, OD, BT20), Squad Rosters, Finances, Ground, or Club Office data."
              className="w-full p-4 rounded-xl bg-slate-50 border border-slate-300 font-mono text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/50 leading-relaxed shadow-inner"
            />

            <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
              <span>{rawText ? `${rawText.length.toLocaleString()} characters loaded` : 'Ready for input'}</span>
              <span>Supported: <code className="text-emerald-700 font-mono">default.asp</code> (Pavilion), <code className="text-emerald-700 font-mono">squad.asp</code>, <code className="text-emerald-700 font-mono">playerdetails.asp</code>, <code className="text-emerald-700 font-mono">matchinfofc.asp</code>, <code className="text-emerald-700 font-mono">diary.asp</code>, <code className="text-emerald-700 font-mono">calendar.asp</code>, <code className="text-emerald-700 font-mono">nets.asp</code>, <code className="text-emerald-700 font-mono">finances.asp</code>, <code className="text-emerald-700 font-mono">ground.asp</code></span>
            </div>
          </div>

          {/* Real-time Parser Results Preview */}
          {parseResult && (
            <div className="sovereign-card p-5 rounded-2xl border-emerald-400 shadow-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <div>
                    <h4 className="text-base font-black text-slate-900">{parseResult.title}</h4>
                    <span className="text-xs text-emerald-700 font-mono font-bold">
                      Domain Recognized: {parseResult.type.toUpperCase()} ({parseResult.count} records)
                    </span>
                  </div>
                </div>

                <button
                  onClick={handleApplyImport}
                  disabled={isSyncing}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-black text-xs shadow-md transition-all cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>Apply & Synchronize Live Records &rarr;</span>
                </button>
              </div>

              {/* SQUAD PREVIEW */}
              {parseResult.players && parseResult.players.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
                  <table className="w-full text-left text-xs border-collapse font-mono">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 uppercase tracking-wider text-[10px] border-b border-slate-200">
                        <th className="py-2.5 px-3">Player ID</th>
                        <th className="py-2.5 px-3">Name</th>
                        <th className="py-2.5 px-3">Age</th>
                        <th className="py-2.5 px-3">Wage</th>
                        <th className="py-2.5 px-3">BTI</th>
                        <th className="py-2.5 px-3">Batting</th>
                        <th className="py-2.5 px-3">Bowling</th>
                        <th className="py-2.5 px-3">Fielding</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parseResult.players.slice(0, 10).map((p, idx) => (
                        <tr key={p.id || idx} className="hover:bg-emerald-50/50">
                          <td className="py-2 px-3 text-emerald-700 font-bold">#{p.id}</td>
                          <td className="py-2 px-3 text-slate-900 font-bold">{p.name}</td>
                          <td className="py-2 px-3 text-slate-600">{p.age}yo</td>
                          <td className="py-2 px-3 text-slate-800">£{p.wage}</td>
                          <td className="py-2 px-3 text-emerald-700 font-bold">{p.bti?.toLocaleString()}</td>
                          <td className="py-2 px-3 capitalize text-slate-700">{p.batting}</td>
                          <td className="py-2 px-3 capitalize text-slate-700">{p.bowling}</td>
                          <td className="py-2 px-3 capitalize text-slate-700">{p.fielding}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* MATCH SCORECARD PREVIEW */}
              {parseResult.matches && parseResult.matches.length > 0 && (
                <div className="space-y-2 font-mono text-xs">
                  {parseResult.matches.map(m => (
                    <div key={m.id} className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 text-sm">{m.match_type} vs {m.opponent_club}</span>
                        <div className="flex items-center gap-2">
                          <span className="bg-amber-100 border border-amber-300 text-amber-900 px-2.5 py-1 rounded-lg text-xs font-black flex items-center gap-1.5 shadow-xs">
                            <Calendar className="w-3.5 h-3.5 text-amber-700" />
                            <span>Authentic Match Date: {m.match_date}</span>
                          </span>
                          <span className="text-slate-500 font-bold">#{m.id}</span>
                        </div>
                      </div>
                      <p className="text-emerald-800 font-bold text-xs">{m.result}</p>
                      {m.scoreSummary && <p className="text-slate-600 text-[11px]">{m.scoreSummary}</p>}
                      {m.topPerformer && <p className="text-emerald-700 text-[11px] font-bold">⭐ Top Performer: {m.topPerformer}</p>}
                    </div>
                  ))}
                </div>
              )}

              {/* FINANCES PREVIEW */}
              {parseResult.finances && (
                <div className="space-y-2 font-mono text-xs">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                    <span>Closing Bank Balance:</span>
                    <span className="text-emerald-700 font-black text-sm">£{parseResult.clubUpdates?.bank_balance?.toLocaleString()}</span>
                  </div>
                </div>
              )}

              {/* GROUND PREVIEW */}
              {parseResult.stadiumTiers && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  {parseResult.stadiumTiers.map(t => (
                    <div key={t.id} className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <div className="text-[10px] text-slate-500">{t.tier_name}</div>
                      <div className="text-slate-900 font-bold text-sm mt-0.5">{t.current_seats.toLocaleString()} seats</div>
                    </div>
                  ))}
                </div>
              )}

              {/* PAVILION / OFFICE PREVIEW */}
              {parseResult.type === 'office' && parseResult.clubUpdates && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3 font-mono text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <div>
                      <span className="text-sm font-black text-slate-900">
                        {parseResult.clubUpdates.name || club.name}
                      </span>
                      {parseResult.clubUpdates.id && (
                        <span className="text-emerald-700 font-bold ml-2">#{parseResult.clubUpdates.id}</span>
                      )}
                    </div>
                    {parseResult.clubUpdates.manager && (
                      <span className="text-slate-600 font-bold">Manager: {parseResult.clubUpdates.manager}</span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400">First Class</div>
                      <div className="font-bold text-slate-800">{parseResult.clubUpdates.division_fc || club.division_fc || '—'}</div>
                    </div>
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400">One Day</div>
                      <div className="font-bold text-slate-800">{parseResult.clubUpdates.division_od || club.division_od || '—'}</div>
                    </div>
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400">BT20</div>
                      <div className="font-bold text-slate-800">{parseResult.clubUpdates.division_t20 || club.division_t20 || '—'}</div>
                    </div>
                    <div className="p-2 bg-white rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400">ITS Banked</div>
                      <div className="font-bold text-amber-700">{parseResult.clubUpdates.its_points ?? club.its_points ?? 0} ITS</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                    {parseResult.clubUpdates.stadium_name && (
                      <div className="p-2 bg-white rounded-lg border border-slate-200">
                        <span className="text-slate-400">Ground: </span>
                        <span className="font-bold text-slate-800">{parseResult.clubUpdates.stadium_name} ({parseResult.clubUpdates.stadium_capacity?.toLocaleString() || club.stadium_capacity?.toLocaleString()} cap)</span>
                      </div>
                    )}
                    {parseResult.clubUpdates.youth_academy_level && (
                      <div className="p-2 bg-white rounded-lg border border-slate-200">
                        <span className="text-slate-400">Academy: </span>
                        <span className="font-bold text-emerald-700 capitalize">{parseResult.clubUpdates.youth_academy_level} (£{(parseResult.clubUpdates.youth_investment || 0).toLocaleString()}/wk)</span>
                      </div>
                    )}
                    {parseResult.clubUpdates.fan_club_members !== undefined && (
                      <div className="p-2 bg-white rounded-lg border border-slate-200">
                        <span className="text-slate-400">Members: </span>
                        <span className="font-bold text-slate-800">{parseResult.clubUpdates.fan_club_members.toLocaleString()} ({parseResult.clubUpdates.fan_mood || '—'})</span>
                      </div>
                    )}
                    {parseResult.clubUpdates.morale && (
                      <div className="p-2 bg-white rounded-lg border border-slate-200">
                        <span className="text-slate-400">Morale / Sponsors: </span>
                        <span className="font-bold text-slate-800 capitalize">{parseResult.clubUpdates.morale} / {parseResult.clubUpdates.sponsor_confidence || '—'}</span>
                      </div>
                    )}
                    {parseResult.clubUpdates.bank_balance !== undefined && (
                      <div className="p-2 bg-white rounded-lg border border-slate-200">
                        <span className="text-slate-400">Balance: </span>
                        <span className="font-bold text-emerald-700">£{parseResult.clubUpdates.bank_balance.toLocaleString()}</span>
                      </div>
                    )}
                  </div>

                  {parseResult.staff && parseResult.staff.length > 0 && (
                    <div className="pt-2 border-t border-slate-200">
                      <div className="text-[10px] uppercase font-bold text-slate-500 mb-1.5">Backroom Staff Detected ({parseResult.staff.length} Active Departments):</div>
                      <div className="flex flex-wrap gap-1.5">
                        {parseResult.staff.map(s => (
                          <span key={s.id} className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                            {s.name} (£{s.weeklyWage.toLocaleString()}/wk)
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Player Details Preview */}
              {parseResult.type === 'playerdetails' && parseResult.singlePlayer && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  <div className="p-2 bg-white rounded-lg border border-slate-200">
                    <div className="text-[10px] text-slate-400">Player</div>
                    <div className="font-black text-slate-900">{parseResult.singlePlayer.name} (#{parseResult.singlePlayer.id})</div>
                  </div>
                  <div className="p-2 bg-white rounded-lg border border-slate-200">
                    <div className="text-[10px] text-slate-400">Age / BTI</div>
                    <div className="font-bold text-emerald-700">{parseResult.singlePlayer.age} yo • {(parseResult.singlePlayer.bti || 0).toLocaleString()}</div>
                  </div>
                  <div className="p-2 bg-white rounded-lg border border-slate-200">
                    <div className="text-[10px] text-slate-400">Bat / Bowl</div>
                    <div className="font-bold text-slate-800 capitalize">{parseResult.singlePlayer.batting} / {parseResult.singlePlayer.bowling}</div>
                  </div>
                  <div className="p-2 bg-white rounded-lg border border-slate-200">
                    <div className="text-[10px] text-slate-400">Lead / Exp</div>
                    <div className="font-bold text-slate-800 capitalize">{parseResult.singlePlayer.leadership} / {parseResult.singlePlayer.experience}</div>
                  </div>
                </div>
              )}

              {/* Nets Preview */}
              {parseResult.type === 'nets' && parseResult.nets && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                  {parseResult.nets.map(n => (
                    <div key={n.net_number} className="p-2.5 bg-white rounded-lg border border-slate-200 flex items-center justify-between">
                      <span className="font-black text-emerald-800">Net #{n.net_number}</span>
                      <span className="font-bold text-slate-800">{n.player_name || 'Unassigned'}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px]">{n.training_type}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Diary / Calendar Preview */}
              {(parseResult.type === 'diary' || parseResult.type === 'calendar') && parseResult.calendarEvents && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2 text-xs max-h-52 overflow-y-auto">
                  {parseResult.calendarEvents.slice(0, 8).map((ev, i) => (
                    <div key={ev.id || i} className="p-2 bg-white rounded-lg border border-slate-200 flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-emerald-700 shrink-0">{ev.date}</span>
                      <span className="text-slate-800 font-semibold truncate flex-1">{ev.title}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono shrink-0">{ev.type}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: All 9 Battrick Domain Presets & Templates */}
      {activeImportTab === 'domains' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { id: 'office', title: 'Pavilion & Club Office', file: 'default.asp / office.asp', desc: 'Club name, ID, manager, divisions (FC/OD/BT20), ITS reserve, fan mood, and stadium.' },
            { id: 'squad', title: 'Squad Roster', file: 'squad.asp', desc: 'Full squad roster, numeric player IDs, 11 skills, wages, BTI, and tactical roles.' },
            { id: 'playerdetails', title: 'Player Details', file: 'playerdetails.asp', desc: 'Individual player page with Leadership, Experience, Fatigue, Subskills, and Career Stats.' },
            { id: 'fixtures', title: 'Match Scorecards', file: 'matchinfofc.asp / matchinfo.asp', desc: 'Real First Class, One Day, BT20, and Friendly scorecards to compute career stats.' },
            { id: 'diary', title: 'Club Diary', file: 'diary.asp', desc: 'Dated club diary entries, Friday training skill pops, match logs, and youth academy events.' },
            { id: 'calendar', title: 'Calendar & Fixtures', file: 'calendar.asp / fixtures.asp', desc: 'Upcoming league, cup & friendly matches, training updates, and financial dates.' },
            { id: 'nets', title: 'Training Nets Matrix', file: 'nets.asp', desc: '10-net player assignments, primary/secondary training skills, and coach multipliers.' },
            { id: 'finances', title: 'Finances & Ledger', file: 'finances.asp', desc: 'Current bank balance, gate receipts, sponsors, prize money, staff & player wages.' },
            { id: 'ground', title: 'Ground & Stadium', file: 'ground.asp', desc: 'Stadium capacity, 4 seating tiers distribution, groundsman, and pitch condition.' }
          ].map(d => (
            <div key={d.id} className="sovereign-card p-5 rounded-2xl border-slate-200 hover:border-emerald-300 transition-all space-y-3 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-black text-slate-900">{d.title}</h4>
                  <code className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-emerald-700 border border-slate-200 font-mono shrink-0">{d.file}</code>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{d.desc}</p>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => {
                    setSelectedDomain(d.id as any);
                    setActiveImportTab('paste');
                    setRawText('');
                    setParseResult(null);
                  }}
                  className="flex-1 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-bold text-xs transition-all cursor-pointer shadow-sm"
                >
                  Paste &amp; Import &rarr;
                </button>
                <button
                  onClick={() => {
                    setSelectedDomain(d.id as any);
                    setActiveImportTab('paste');
                    loadDomainPreset(d.id);
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold text-xs transition-all cursor-pointer"
                  title="Load format template"
                >
                  Template
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 5: Lively Google Sheet Cloud Connector */}
      {activeImportTab === 'sheet' && (
        <div className="sovereign-card p-6 rounded-2xl border-emerald-300 shadow-md space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-2xl bg-emerald-100 text-emerald-800 border border-emerald-300">
                <Table className="w-6 h-6 text-emerald-700" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Lively Google Sheet &amp; Apps Script Connector</h3>
                <p className="text-xs text-slate-600">
                  Master Sheet ID: <code className="text-emerald-800 font-mono font-bold">1KXQbrZ2D7aYJUAniQ5F3L8FeFfM8zmsMsIDHfl2An_E</code>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={GOOGLE_SHEET_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs shadow-sm transition-all whitespace-nowrap"
              >
                <span>Open Google Sheet</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href={APPS_SCRIPT_EDITOR_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs shadow-sm transition-all whitespace-nowrap"
              >
                <span>Open Apps Script</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-black text-slate-800 uppercase tracking-wider">
              Google Apps Script Web App Endpoint
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={sheetUrlInput}
                onChange={(e) => setSheetUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                onClick={handleTestSheetConnection}
                disabled={isTestingSheet}
                className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold transition-all cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isTestingSheet ? 'Testing...' : 'Save & Test Connection'}
              </button>
            </div>
          </div>

          {sheetConnStatus && (
            <div className={`p-3.5 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
              sheetConnStatus.ok
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}>
              {sheetConnStatus.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />}
              <span>{sheetConnStatus.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              onClick={handlePushAllToSheet}
              disabled={isSyncing}
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-black text-xs shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Push All Live State to Google Sheet ({squad.length} Players, {matches.length} Matches, {calendar.length} Events)</span>
            </button>

            <button
              onClick={handlePullFromSheet}
              disabled={isTestingSheet}
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-black text-xs shadow-xs transition-all cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-emerald-700" />
              <span>Pull Latest Data from Google Sheet</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 6: JSON Backup & Restore */}
      {activeImportTab === 'json' && (
        <div className="sovereign-card p-6 rounded-2xl border-slate-200 shadow-md space-y-4">
          <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
            <Upload className="w-5 h-5 text-emerald-600" />
            <span>Full JSON Backup &amp; Snapshot Restore</span>
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Download a complete offline snapshot of all club records, or restore from a previous JSON backup file and sync directly to Google Sheet.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              onClick={handleDownloadBackup}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download Full Backup JSON</span>
            </button>

            <label className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-bold text-xs shadow-xs transition-all cursor-pointer">
              <Upload className="w-4 h-4 text-emerald-700" />
              <span>Restore from JSON File</span>
              <input type="file" accept=".json" onChange={handleJsonRestoreFile} className="hidden" />
            </label>
          </div>
        </div>
      )}

      {/* PERSISTENT FOOTER: RECENT INGESTION ACTIVITY (LAST 5 IMPORTS) */}
      <div className="sovereign-card p-5 rounded-2xl border-emerald-500/30 shadow-md space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-600" />
            <h3 className="text-sm font-black text-slate-900">
              Recent Ingestion Activity (Last 5 Imports)
            </h3>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
              {importHistory.length} Logged
            </span>
          </div>

          {importHistory.length > 0 && (
            <button
              onClick={() => {
                setImportHistory([]);
                localStorage.removeItem('bt360_recent_imports');
              }}
              className="text-[11px] text-slate-500 hover:text-rose-600 flex items-center gap-1 font-bold transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Ingestion History</span>
            </button>
          )}
        </div>

        {importHistory.length === 0 ? (
          <div className="py-6 text-center text-slate-500 text-xs">
            <p className="font-bold text-slate-700">No imports recorded yet in this session.</p>
            <p className="text-[11px] text-slate-500 mt-1">
              Paste any Battrick match scorecard or squad HTML above, or use Bulk Upload or 1-Click Import to view your live history here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5">
            {importHistory.map((item, idx) => (
              <div 
                key={item.id || idx}
                className="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-emerald-300 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-xs"
              >
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-center shrink-0 shadow-xs">
                    {item.type === 'scorecard' ? <Trophy className="w-4 h-4" /> : item.type === 'squad' ? <Users className="w-4 h-4" /> : item.type === 'finances' ? <DollarSign className="w-4 h-4" /> : item.type === 'ground' ? <Building className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-slate-900 text-xs">{item.title}</span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black">
                        {item.badgeText}
                      </span>
                      {item.matchId && (
                        <span className="font-mono text-[10px] text-slate-500 font-bold">#{item.matchId}</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">{item.details}</p>
                    {item.statsCalculated && (
                      <p className="text-[10px] text-emerald-700 font-bold mt-0.5 flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
                        <span>{item.statsCalculated}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between shrink-0 text-right gap-1 pt-2 sm:pt-0 border-t sm:border-0 border-slate-200">
                  {item.originalDate && (
                    <div className="flex items-center gap-1 bg-amber-50 border border-amber-200 text-amber-900 px-2.5 py-0.5 rounded-lg text-[10px] font-black shadow-xs">
                      <Calendar className="w-3 h-3 text-amber-600" />
                      <span>Original Date: {item.originalDate}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-1 text-[10px] text-slate-400 font-mono">
                    <Clock className="w-3 h-3" />
                    <span>{item.timestamp}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
