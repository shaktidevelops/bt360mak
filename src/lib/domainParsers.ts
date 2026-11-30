import {
  Player,
  PlayerStats,
  CalendarEvent,
  TrainingLog,
  NetAllocation,
  FinancialRecord
} from '../types/database';
import { EMPTY_STATS } from './matchStatsEngine';

const SKILL_LEVELS = [
  'worthless', 'abysmal', 'woeful', 'feeble', 'mediocre', 'competent',
  'respectable', 'proficient', 'strong', 'superb', 'quality', 'remarkable',
  'wonderful', 'exceptional', 'sensational', 'exquisite', 'masterful',
  'miraculous', 'phenomenal', 'elite'
];

function extractSkillWord(text: string, label: string): string | undefined {
  const rx = new RegExp(`(?:${label})[:\\s]*(?:<[^>]+>\\s*)*(${SKILL_LEVELS.join('|')})`, 'i');
  const m = text.match(rx);
  return m?.[1] ? m[1].toLowerCase() : undefined;
}

const BOWL_TYPE_MAP: Record<string, string> = {
  RF: 'Right-arm Fast',
  RFM: 'Right-arm Fast Medium',
  RM: 'Right-arm Medium',
  RFS: 'Right-arm Finger Spin',
  RWS: 'Right-arm Wrist Spin',
  LF: 'Left-arm Fast',
  LFM: 'Left-arm Fast Medium',
  LM: 'Left-arm Medium',
  LFS: 'Left-arm Finger Spin',
  LWS: 'Left-arm Wrist Spin'
};

/**
 * Parses a Battrick Player Details page (playerdetails.asp) — HTML or copied plain text.
 * Extracts core attributes, all 11 skills, and active-tab career statistics.
 */
export function parseBattrickPlayerDetails(
  input: string,
  clubId: string,
  existingSquad: Player[] = []
): Partial<Player> | null {
  // Isolate #playerdetails + #playerextra if full HTML, stripping navbar/rightmenu
  const bodySection = input.match(/<div\s+id=["']playerdetails["'][\s\S]*?(?=<div\s+id=["']rightmenu["']|<\/body>|$)/i)?.[0] || input;
  const clean = bodySection
    .replace(/<\/td>\s*<td[^>]*>/gi, ' ')
    .replace(/<\/tr>|<\/div>|<\/p>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#163;|&pound;/g, '£')
    .replace(/[ \t]+/g, ' ');

  const h2M = bodySection.match(/<h2[^>]*>([^<(]+?)\s*\((\d{4,8})\)\s*<\/h2>/i);
  const idMatch = h2M?.[2] ? [h2M[2], h2M[2]] : (bodySection.match(/playerID=(\d+)/i) || clean.match(/\bID[:\s#]*(\d{5,8})\b/i) || clean.match(/\((\d{5,8})\)/));
  const pId = idMatch ? idMatch[1] : undefined;

  let name = h2M ? h2M[1].trim() : '';
  if (!name) {
    const titleM = bodySection.match(/<h[12][^>]*>([^<]+)<\/h[12]>/i) || bodySection.match(/playerdetails\.asp\?playerID=\d+[^>]*>([^<]+)<\/a>/i);
    if (titleM && !/battrick|player details/i.test(titleM[1])) {
      name = titleM[1].replace(/\(\d+\)/, '').trim();
    }
  }
  if (!name) {
    const lineM = clean.match(/^([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+){1,3})\s*(?:-|–|\(|Age|\d+\s*yo)/m);
    if (lineM) name = lineM[1].trim();
  }

  const existing = existingSquad.find(p => (pId && p.id === pId) || (name && p.name.toLowerCase() === name.toLowerCase()));
  const finalId = pId || existing?.id;
  const finalName = name || existing?.name;

  if (!finalId && !finalName) return null;

  const ageM = clean.match(/Age:\s*(\d{2})/i) || clean.match(/(\d{2})\s*(?:yo|years?\s*old)/i);
  const wageM = bodySection.match(/class=["']player_wage["'][^>]*>([0-9,]+)/i) || clean.match(/Wages?:\s*£?\s*([0-9,]+)/i);
  const btiM = clean.match(/(?:Battrick\s*Rating|BTI|BTR):\s*([0-9,]+)/i);

  const spanBatHand = bodySection.match(/class=["']player_bathand["'][^>]*>(LH|RH)/i);
  const spanBowlHand = bodySection.match(/class=["']player_bowlhand["'][^>]*>(L|R)/i);
  const spanBowlType = bodySection.match(/class=["']player_bowltype["'][^>]*>([A-Za-z]+)/i);
  const batHandM = clean.match(/(Right|Left)[-\s]*hand(?:ed)?\s*batsman/i) || clean.match(/\b(RHB|LHB)\b/i);
  const bowlTypeM = clean.match(/((?:Right|Left)[-\s]*arm\s*(?:Fast|Fast Medium|Medium|Finger Spin|Wrist Spin|Slow)(?:\s*(?:Off|Leg)\s*Spin)?)/i);

  let bowlingType = existing?.bowling_type || 'Right-arm Medium';
  if (spanBowlHand && spanBowlType) {
    const code = `${spanBowlHand[1].toUpperCase()}${spanBowlType[1].replace(/bowler/i, '').trim().toUpperCase()}`;
    bowlingType = BOWL_TYPE_MAP[code] || bowlingType;
  } else if (bowlTypeM) {
    bowlingType = bowlTypeM[1].trim();
  }

  const batting = extractSkillWord(bodySection, 'Batting') || existing?.batting || 'mediocre';
  const bowling = extractSkillWord(bodySection, 'Bowling') || existing?.bowling || 'mediocre';
  const keeping = extractSkillWord(bodySection, 'Wicket\\s*Keeping|Keeping') || existing?.keeping || 'worthless';
  const fielding = extractSkillWord(bodySection, 'Fielding') || existing?.fielding || 'mediocre';
  const concentration = extractSkillWord(bodySection, 'Concentration') || existing?.concentration || 'mediocre';
  const consistency = extractSkillWord(bodySection, 'Consistency') || existing?.consistency || 'mediocre';
  const stamina = extractSkillWord(bodySection, 'Stamina') || existing?.stamina || 'competent';

  const batFormM = bodySection.match(/class=["']player_batform["'][^>]*>(?:<[^>]+>)*([a-zA-Z]+)/i);
  const fitnessM = bodySection.match(/class=["']player_fitness["'][^>]*>(?:<[^>]+>)*([a-zA-Z]+)/i);
  const leadM = bodySection.match(/class=["']player_leadership["'][^>]*>(?:<[^>]+>)*([a-zA-Z]+)/i);
  const expM = bodySection.match(/class=["']player_experience["'][^>]*>[\s\S]*?>([a-zA-Z]+)<\/a>/i);

  const form = batFormM?.[1]?.toLowerCase() || extractSkillWord(bodySection, 'Form') || existing?.form || 'proficient';
  const fatigue = fitnessM?.[1]?.toLowerCase() || clean.match(/Fatigue[:\s]*([a-zA-Z]+)/i)?.[1]?.toLowerCase() || existing?.fatigue || 'sublime';
  const leadership = leadM?.[1]?.toLowerCase() || extractSkillWord(bodySection, 'Leadership') || existing?.leadership || 'worthless';
  const experience = expM?.[1]?.toLowerCase() || extractSkillWord(bodySection, 'Experience') || existing?.experience || 'worthless';

  const age = ageM ? parseInt(ageM[1]) : (existing?.age ?? 20);
  const wage = wageM ? parseInt(wageM[1].replace(/,/g, '')) : (existing?.wage ?? 500);
  const bti = btiM ? parseInt(btiM[1].replace(/,/g, '')) : (existing?.bti ?? 5000);

  // Detect selected tab in #playerextra (<li id="tab1" class="selected">...OD</a>)
  const selectedTabM = bodySection.match(/<li[^>]*class=["'][^"']*selected[^"']*["'][^>]*>[\s\S]*?>([A-Za-z0-9]+)<\/a>/i);
  const activeTabCode = selectedTabM?.[1]?.toUpperCase() || '';

  let statsFC = existing?.statsFC ? { ...existing.statsFC } : { ...EMPTY_STATS };
  let statsOD = existing?.statsOD ? { ...existing.statsOD } : { ...EMPTY_STATS };
  let statsT20 = existing?.statsT20 ? { ...existing.statsT20 } : { ...EMPTY_STATS };
  let statsFriendly = existing?.statsFriendly ? { ...existing.statsFriendly } : { ...EMPTY_STATS };

  // Parse Career row from Batting & Bowling tables in #statsfr
  const statsBox = bodySection.match(/<div\s+id=["']statsfr["'][\s\S]*/i)?.[0] || '';
  if (statsBox && activeTabCode) {
    const tables = statsBox.match(/<table[\s\S]*?<\/table>/gi) || [];
    const batTable = tables[0] || '';
    const bowlTable = tables[1] || '';

    const batCareerRow = batTable.match(/<tr[^>]*>[\s\S]*?<th[^>]*>\s*Career\s*<\/th>([\s\S]*?)<\/tr>/i)?.[1];
    const bowlCareerRow = bowlTable.match(/<tr[^>]*>[\s\S]*?<th[^>]*>\s*Career\s*<\/th>([\s\S]*?)<\/tr>/i)?.[1];

    const parsedStats: PlayerStats = { ...EMPTY_STATS };
    if (batCareerRow) {
      const cells = Array.from(batCareerRow.matchAll(/<td[^>]*>([\s\S]*?)(?=<td|<\/tr|$)/gi)).map(m => m[1].replace(/<[^>]+>/g, '').trim());
      if (cells.length >= 11) {
        parsedStats.matches = parseInt(cells[0]) || 0;
        parsedStats.innings = parseInt(cells[1]) || 0;
        parsedStats.runs = parseInt(cells[2]) || 0;
        parsedStats.notOuts = parseInt(cells[3]) || 0;
        parsedStats.average = parseFloat(cells[4]) || 0;
        parsedStats.strikeRate = parseFloat(cells[5]) || 0;
        parsedStats.highestScore = cells[6] || '-';
        parsedStats.catches = parseInt(cells[7]) || 0;
        parsedStats.stumpings = parseInt(cells[8]) || 0;
        parsedStats.fifties = parseInt(cells[9]) || 0;
        parsedStats.centuries = parseInt(cells[10]) || 0;
      }
    }
    if (bowlCareerRow) {
      const cells = Array.from(bowlCareerRow.matchAll(/<td[^>]*>([\s\S]*?)(?=<td|<\/tr|$)/gi)).map(m => m[1].replace(/<[^>]+>/g, '').trim());
      if (cells.length >= 9) {
        parsedStats.oversBowled = parseFloat(cells[0]) || 0;
        parsedStats.runsConceded = parseInt(cells[2]) || 0;
        parsedStats.wickets = parseInt(cells[3]) || 0;
        parsedStats.bowlingAverage = parseFloat(cells[4]) || 0;
        parsedStats.bowlingStrikeRate = parseFloat(cells[5]) || 0;
        parsedStats.economy = parseFloat(cells[6]) || 0;
        parsedStats.bestBowling = cells[7] || '-';
        parsedStats.fiveWickets = parseInt(cells[8]) || 0;
      }
    }

    if (activeTabCode === 'OD') statsOD = parsedStats;
    else if (activeTabCode === 'BT20' || activeTabCode === 'T20') statsT20 = parsedStats;
    else if (activeTabCode === 'FC') statsFC = parsedStats;
    else if (activeTabCode === 'F') statsFriendly = parsedStats;
  }

  return {
    ...(existing || {}),
    id: finalId || `P-${Date.now().toString().slice(-6)}`,
    club_id: clubId,
    name: finalName || `Player ${finalId}`,
    age,
    wage,
    bti,
    batting_hand: spanBatHand ? (spanBatHand[1].toUpperCase() === 'LH' ? 'Left hand batsman' : 'Right hand batsman') : (batHandM ? (batHandM[1].toUpperCase().startsWith('L') ? 'Left hand batsman' : 'Right hand batsman') : (existing?.batting_hand || 'Right hand batsman')),
    bowling_type: bowlingType,
    batting,
    bowling,
    keeping,
    fielding,
    concentration,
    consistency,
    stamina,
    form,
    fatigue,
    leadership,
    experience,
    subskill: existing?.subskill ?? 0,
    active_net: existing?.active_net ?? 'Unassigned',
    market_value: existing?.market_value ?? Math.round(bti * 18),
    tactical_role: existing?.tactical_role ?? 'Squad Member',
    is_wonderkid: age <= 19,
    uniqueRecords: existing?.uniqueRecords ?? [],
    statsFC,
    statsOD,
    statsT20,
    statsFriendly
  };
}

/**
 * Parses Battrick Club Diary (diary.asp) into CalendarEvents and TrainingLogs.
 */
export function parseBattrickDiary(
  input: string,
  clubId: string
): { events: CalendarEvent[]; trainingLogs: TrainingLog[] } {
  // Isolate <div id="page"> content if full HTML, removing filter <select> dropdown
  const pageOnly = input.match(/<div\s+id=["']page["'][\s\S]*/i)?.[0] || input;
  const noSelect = pageOnly.replace(/<select[\s\S]*?<\/select>/gi, '');

  const cleanText = noSelect
    .replace(/<\/td>\s*<td[^>]*>/gi, ' ')
    .replace(/<\/tr>|<\/div>|<\/li>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#163;|&pound;/g, '£');

  const lines = cleanText.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length > 8);
  const events: CalendarEvent[] = [];
  const trainingLogs: TrainingLog[] = [];

  const dateLineRx = /^(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})(?:\s+\d{2}:\d{2})?[:\s-]*(.+)$/;

  lines.forEach((line, idx) => {
    const m = line.match(dateLineRx);
    if (!m && !/(popped|training|match|won|lost|drawn|sponsor|youth|transfer|promoted|signed|stadium|upgraded|hired|fired|bought|awarded)/i.test(line)) return;

    const dateStr = m ? m[1] : new Date().toISOString().split('T')[0];
    const body = m ? m[2].trim() : line;

    // Skip navigation/header noise
    if (/^(home|office|squad|fixtures|finances|ground|nets|diary|calendar|logout|battrick|currently showing|prabhas patan)/i.test(body)) return;

    const lower = body.toLowerCase();

    // Detect training pop
    const popMatch = body.match(/([A-Z][a-zA-Z\s'-]+?)\s+(?:has\s+)?popped\s+(?:in\s+)?([a-zA-Z\s]+?)\s+(?:from\s+([a-zA-Z]+)\s+)?to\s+([a-zA-Z]+)/i);
    if (popMatch) {
      trainingLogs.push({
        id: `diary-pop-${Date.now()}-${idx}`,
        club_id: clubId,
        player_id: '',
        player_name: popMatch[1].trim(),
        log_date: dateStr,
        skill_trained: popMatch[2].trim(),
        previous_level: popMatch[3] ? popMatch[3].toLowerCase() : 'previous',
        new_level: popMatch[4].toLowerCase(),
        subskill: 0,
        weeks_taken: 1,
        coach_quality: 'Club Coach',
        pop_confirmed: true
      });
    }

    let type: CalendarEvent['type'] = 'SPONSOR_PAYMENT';
    let importance: CalendarEvent['importance'] = 'NORMAL';

    if (lower.includes('first class') || lower.includes('fc ')) {
      type = 'MATCH_FC';
      importance = 'HIGH';
    } else if (lower.includes('one day') || lower.includes('od ') || lower.includes('cup match')) {
      type = 'MATCH_OD';
      importance = 'HIGH';
    } else if (lower.includes('bt20') || lower.includes('t20')) {
      type = 'MATCH_T20';
      importance = 'HIGH';
    } else if (lower.includes('popped') || lower.includes('training')) {
      type = 'TRAINING_POP';
      importance = 'CRITICAL';
    } else if (lower.includes('youth') || lower.includes('academy') || lower.includes('pull')) {
      type = 'YOUTH_DRAFT';
      importance = 'HIGH';
    } else if (lower.includes('finance') || lower.includes('gate') || lower.includes('wage') || lower.includes('awarded') || lower.includes('bought') || lower.includes('expansion') || lower.includes('£')) {
      type = 'FINANCE_UPDATE';
    }

    events.push({
      id: `diary-${idx}-${dateStr.replace(/[^a-zA-Z0-9]/g, '')}`,
      date: dateStr,
      dayOfWeek: 'Diary',
      time: 'Diary Log',
      type,
      title: body.length > 68 ? body.slice(0, 65) + '...' : body,
      details: body,
      importance
    });
  });

  return { events, trainingLogs };
}

/**
 * Parses Battrick Calendar (calendar.asp) into structured CalendarEvents.
 * Supports the official 4-column table (Week | Day | Date | Info) and plain text schedules.
 */
export function parseBattrickCalendar(input: string): CalendarEvent[] {
  const events: CalendarEvent[] = [];

  // 1. Official Battrick Calendar HTML table (<table class="list"><tbody><tr>...)
  const tbodyM = input.match(/<table[^>]*class=["'][^"']*list[^"']*["'][^>]*>[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i);
  if (tbodyM) {
    const rows = Array.from(tbodyM[1].matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/gi));
    rows.forEach((rowMatch, idx) => {
      const trAttrs = rowMatch[1] || '';
      const trBody = rowMatch[2] || '';
      if (trBody.includes('<hr')) return;

      const cells = Array.from(trBody.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map(c =>
        c[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
      );
      if (cells.length < 4) return;

      const [weekNum, dayName, dateStr, info] = cells;
      if (!dateStr || !info) return;

      const isToday = /class=["'][^"']*today/i.test(trAttrs);
      const lower = info.toLowerCase();

      let type: CalendarEvent['type'] = 'SPONSOR_PAYMENT';
      let importance: CalendarEvent['importance'] = isToday ? 'CRITICAL' : 'NORMAL';

      if (lower.includes('fc matches') || lower.includes('first class')) {
        type = 'MATCH_FC';
        if (!isToday) importance = 'HIGH';
      } else if (lower.includes('od league') || lower.includes('cup round') || lower.includes('cup draw') || lower.includes('odi') || lower.includes('world cup')) {
        type = 'MATCH_OD';
        if (!isToday) importance = 'HIGH';
      } else if (lower.includes('bt20') || lower.includes('t20')) {
        type = 'MATCH_T20';
        if (!isToday) importance = 'HIGH';
      } else if (lower.includes('training updates') || lower.includes('birthdays')) {
        type = 'TRAINING_POP';
        importance = 'CRITICAL';
      } else if (lower.includes('youth pulls')) {
        type = 'YOUTH_DRAFT';
        if (!isToday) importance = 'HIGH';
      } else if (lower.includes('financial') || lower.includes('prize money')) {
        type = 'FINANCE_UPDATE';
      }

      events.push({
        id: `cal-w${weekNum}-${dateStr.replace(/[^a-zA-Z0-9]/g, '')}-${idx}`,
        date: dateStr,
        dayOfWeek: `Week ${weekNum} • ${dayName}`,
        time: isToday ? 'TODAY' : '05:00',
        type,
        title: info.length > 75 ? info.slice(0, 72) + '...' : info,
        details: info,
        importance
      });
    });

    if (events.length > 0) return events;
  }

  // 2. Fallback plain-text schedule parser
  const cleanText = input
    .replace(/<\/td>\s*<td[^>]*>/gi, ' ')
    .replace(/<\/tr>|<\/div>|<\/li>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ');

  const lines = cleanText.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length > 6);

  lines.forEach((line, idx) => {
    const dateM = line.match(/(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9}(?:\s+\d{4})?)/);
    const timeM = line.match(/(\d{2}:\d{2})/);
    const dayM = line.match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/i);

    if (!dateM && !dayM) return;
    if (/^(home|office|squad|calendar|diary|battrick)/i.test(line)) return;

    const lower = line.toLowerCase();
    let type: CalendarEvent['type'] = 'MATCH_OD';
    let importance: CalendarEvent['importance'] = 'NORMAL';

    if (lower.includes('first class') || lower.includes('fc')) {
      type = 'MATCH_FC';
      importance = 'HIGH';
    } else if (lower.includes('bt20') || lower.includes('t20')) {
      type = 'MATCH_T20';
      importance = 'HIGH';
    } else if (lower.includes('training') || lower.includes('pop')) {
      type = 'TRAINING_POP';
      importance = 'CRITICAL';
    } else if (lower.includes('finance') || lower.includes('economy') || lower.includes('wage')) {
      type = 'FINANCE_UPDATE';
    } else if (lower.includes('youth')) {
      type = 'YOUTH_DRAFT';
      importance = 'HIGH';
    } else if (!lower.includes('vs') && !lower.includes(' v ') && !lower.includes('friendly') && !lower.includes('cup') && !lower.includes('one day')) {
      return;
    }

    events.push({
      id: `cal-${idx}-${(dateM?.[1] || dayM?.[1] || idx).toString().replace(/[^a-zA-Z0-9]/g, '')}`,
      date: dateM ? dateM[1] : (dayM ? dayM[1] : 'Upcoming'),
      dayOfWeek: dayM ? dayM[1] : 'Scheduled',
      time: timeM ? timeM[1] : '05:00',
      type,
      title: line.length > 65 ? line.slice(0, 62) + '...' : line,
      details: line,
      importance
    });
  });

  return events;
}

/**
 * Parses Battrick Nets / Training page (nets.asp) into NetAllocations.
 * Supports real Battrick HTML (`<form name="netsesh">` with `Session N` rows and `<select name="netsN">`)
 * as well as plain-text `Net #N` / `Session N` formats.
 */
export function parseBattrickNets(
  input: string,
  clubId: string,
  existingSquad: Player[] = []
): NetAllocation[] {
  const nets: NetAllocation[] = [];

  // 1. Real Battrick nets.asp HTML parser:
  // <tr><th>Session 1</th><td>Fielding</td><td><select name="nets1">...<option value="6114362" selected="selected">Nilay Mullaji</option>...</select></td></tr>
  const sessionRowRx = /<tr[^>]*>\s*<th[^>]*>\s*(?:Session|Net)\s*#?\s*(\d{1,2})\s*<\/th>\s*<td[^>]*>\s*([^<]+?)\s*<\/td>\s*<td[^>]*>[\s\S]*?<select[^>]*name=["']?nets\d+["']?[^>]*>([\s\S]*?)<\/select>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = sessionRowRx.exec(input)) !== null) {
    const netNum = parseInt(rowMatch[1], 10);
    if (netNum < 1 || netNum > 10 || nets.some(n => n.net_number === netNum)) continue;

    const rawType = rowMatch[2].replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
    const trainingType = rawType || 'General Training';
    const selectHtml = rowMatch[3];

    // Match selected <option> inside <select>
    const selectedOptRx = /<option\b([^>]*\bselected(?:\s*=\s*["']?selected["']?)?[^>]*)>([\s\S]*?)<\/option>/i;
    const selM = selectHtml.match(selectedOptRx);

    let playerId: string | null = null;
    let playerName = 'Unassigned';
    let notes = `Session ${netNum}: ${trainingType}`;

    if (selM) {
      const attrs = selM[1];
      const optLabel = selM[2].replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
      const valM = attrs.match(/\bvalue\s*=\s*["']?(-?\d+)["']?/i);
      const val = valM ? valM[1] : '';

      if (val === '-1' || /squad\s*training/i.test(optLabel)) {
        playerId = null;
        playerName = 'Squad training';
        notes = `Session ${netNum}: Squad training (${trainingType})`;
      } else if (val === '0' || !optLabel) {
        playerId = null;
        playerName = 'Unassigned';
        notes = `Session ${netNum}: Unassigned (${trainingType})`;
      } else {
        const matched = existingSquad.find(p => p.id === val || p.name.toLowerCase() === optLabel.toLowerCase());
        playerId = matched?.id || val || null;
        playerName = matched?.name || optLabel;
        notes = `Session ${netNum}: ${playerName} (${trainingType})`;
      }
    }

    nets.push({
      club_id: clubId,
      net_number: netNum,
      training_type: trainingType,
      player_id: playerId,
      player_name: playerName,
      coach_multiplier: 1.0,
      pops_estimated_weeks: null,
      notes
    });
  }

  if (nets.length > 0) {
    return nets.sort((a, b) => a.net_number - b.net_number);
  }

  // 2. Fallback plain-text parser ("Net 1: Player Name - Batting" or "Session 1 Fielding Nilay Mullaji")
  const cleanText = input
    .replace(/<div\s+id=["']menubarwrapper["'][\s\S]*?(?=<div\s+id=["']page["']|$)/i, '')
    .replace(/<div\s+id=["']rightmenu["'][\s\S]*?(?=<div\s+id=["']footer["']|<\/body>|$)/i, '')
    .replace(/<\/tr>|<\/div>|<\/li>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ');

  const lines = cleanText.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const netLineRx = /(?:Net|Session)\s*#?(\d{1,2})\s*[:\-|]?\s*(.+)/i;

  lines.forEach(line => {
    const m = line.match(netLineRx);
    if (!m) return;
    const netNum = parseInt(m[1], 10);
    if (netNum < 1 || netNum > 10) return;

    const rest = m[2].trim();
    const isUnassigned = /unassigned|none|empty/i.test(rest);
    const isSquadTraining = /squad\s*training/i.test(rest);

    const skillM = rest.match(/(Batting|Bowling|Wicket\s*Keeping|Keeping|Fielding|Stamina|Fitness|Concentration|Consistency)/i);
    const trainingType = skillM ? skillM[1] : 'General Training';

    let matchedPlayer: Player | undefined;
    if (!isUnassigned && !isSquadTraining) {
      matchedPlayer = existingSquad.find(p =>
        rest.toLowerCase().includes(p.name.toLowerCase()) ||
        (p.id && rest.includes(p.id))
      );
    }

    const playerNameGuess = matchedPlayer?.name || (isSquadTraining ? 'Squad training' : isUnassigned ? 'Unassigned' : rest.split(/[-|(:]/)[0].trim() || 'Assigned Player');

    if (!nets.some(n => n.net_number === netNum)) {
      nets.push({
        club_id: clubId,
        net_number: netNum,
        training_type: trainingType,
        player_id: matchedPlayer?.id || null,
        player_name: playerNameGuess,
        coach_multiplier: 1.0,
        pops_estimated_weeks: null,
        notes: rest
      });
    }
  });

  // Also detect player-centric net rows if no "Net X" prefix was found
  if (nets.length === 0) {
    let idx = 1;
    for (const p of existingSquad) {
      const pRx = new RegExp(`${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]{0,80}(Batting|Bowling|Keeping|Fielding|Stamina|Fitness)`, 'i');
      const m = cleanText.match(pRx);
      if (m && idx <= 10) {
        nets.push({
          club_id: clubId,
          net_number: idx++,
          training_type: m[1],
          player_id: p.id,
          player_name: p.name,
          coach_multiplier: 1.0,
          pops_estimated_weeks: null,
          notes: `${p.name} assigned to ${m[1]} net`
        });
      }
    }
  }

  // Ensure at least standard 5 slots if page was detected as nets.asp with unassigned status
  if (nets.length === 0) {
    for (let i = 1; i <= 5; i++) {
      nets.push({
        club_id: clubId,
        net_number: i,
        training_type: ['Batting', 'Bowling', 'Fielding', 'Wicket Keeping', 'Stamina'][i - 1],
        player_id: null,
        player_name: 'Unassigned',
        coach_multiplier: 1.0,
        pops_estimated_weeks: null,
        notes: 'Net unassigned'
      });
    }
  }

  return nets.sort((a, b) => a.net_number - b.net_number);
}

/**
 * Parses Battrick Finances page (finances.asp) without hardcoded dummy data.
 */
export function parseBattrickFinances(input: string, clubId: string): { finances: FinancialRecord[]; bankBalance?: number } {
  const clean = input.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#163;|&pound;/g, '£').replace(/\s+/g, ' ');

  const parseNum = (rx: RegExp): number => {
    const m = clean.match(rx);
    return m ? parseInt(m[1].replace(/,/g, ''), 10) || 0 : 0;
  };

  const bankBalance = parseNum(/(?:Current\s*Balance|Closing\s*Balance|Cash\s*Balance)[:\s]*£?\s*(-?[0-9,]+)/i);
  const gateReceipts = parseNum(/Gate\s*Receipts[:\s]*£?\s*([0-9,]+)/i);
  const sponsors = parseNum(/Sponsors(?:hip)?[:\s]*£?\s*([0-9,]+)/i);
  const merchandise = parseNum(/Merchandise[:\s]*£?\s*([0-9,]+)/i);
  const prizeMoney = parseNum(/Prize\s*Money[:\s]*£?\s*([0-9,]+)/i);
  const playerWages = parseNum(/Player\s*(?:Salaries|Wages)[:\s]*-?£?\s*([0-9,]+)/i);
  const staffWages = parseNum(/(?:Backroom\s*)?Staff\s*(?:Salaries|Wages)[:\s]*-?£?\s*([0-9,]+)/i);
  const stadiumUpkeep = parseNum(/(?:Ground\s*Maintenance|Stadium\s*Upkeep)[:\s]*-?£?\s*([0-9,]+)/i);
  const youthAcademy = parseNum(/(?:Youth\s*Academy|ITS)[:\s]*-?£?\s*([0-9,]+)/i);

  const paymentsIn = parseNum(/Payments\s*In[:\s]*£?\s*([0-9,]+)/i);
  const paymentsOut = parseNum(/Payments\s*Out[:\s]*£?\s*([0-9,]+)/i);

  const totalInflow = (gateReceipts + sponsors + merchandise + prizeMoney) || paymentsIn;
  const totalOutflow = (playerWages + staffWages + stadiumUpkeep + youthAcademy) || paymentsOut;
  const netPnl = totalInflow - totalOutflow;

  const record: FinancialRecord = {
    id: `fin-${Date.now()}`,
    club_id: clubId,
    week_number: 1,
    record_date: new Date().toISOString().split('T')[0],
    gate_receipts: gateReceipts,
    sponsors,
    merchandise,
    prize_money: prizeMoney,
    total_inflow: totalInflow,
    player_wages: playerWages,
    staff_wages: staffWages,
    stadium_upkeep: stadiumUpkeep,
    youth_academy: youthAcademy,
    total_outflow: totalOutflow,
    net_weekly_pnl: netPnl,
    cumulative_bank_balance: bankBalance,
    category: 'Imported Battrick Financial Statement'
  };

  return {
    finances: [record],
    bankBalance: bankBalance || undefined
  };
}
