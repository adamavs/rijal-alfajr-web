import * as XLSX from 'xlsx';
import {
  AttendanceRecord,
  AttendanceStatus,
  RecordedStatusValue,
  Student,
} from '../types';
import { addDays, parseDateKey, toDateKey } from './dates';
import { AppDataState } from './storage';

export type ExcelBranchKey = 'under18' | 'over18' | 'general';

export type RawCellKind =
  | 'present'
  | 'absent'
  | 'excused_code'
  | 'text_note'
  | 'empty';

export interface ParsedDayCell {
  dayNumber: number;
  kind: RawCellKind;
  rawText: string;
}

export interface ParsedExcelStudentRow {
  name: string;
  normalizedName: string;
  phone: string;
  extraNotes: string[];
  branchKey: ExcelBranchKey;
  branchLabel: string; // 'تحت 18' | 'فوق 18' | ''
  sheetName: string;
  days: Map<number, ParsedDayCell>;
}

export interface ParsedExcelWorkbook {
  fileName: string;
  sheetNamesUsed: string[];
  hasCompetitionBranches: boolean;
  rows: ParsedExcelStudentRow[];
  detectedLastDay: number;
  maxDayColumn: number;
  mergedCellsExpanded: number;
}

export interface ExcelImportOptions {
  startDateKey: string; // default '2026-11-29'
  lastRecordedDay: number;
  treatEmptyAsAbsent: boolean;
  treatNotesAsExcused: boolean;
  mergeDuplicates: boolean;
  saveMode: 'merge' | 'replace';
}

export interface PreparedExcelStudent {
  name: string;
  normalizedName: string;
  phone: string;
  note: string;
  branchKey: ExcelBranchKey;
  branchLabel: string;
  dayStatuses: Map<number, RecordedStatusValue>;
}

export interface ExcelPreviewSummary {
  students: PreparedExcelStudent[];
  totalStudents: number;
  under18Count: number;
  over18Count: number;
  generalCount: number;
  duplicatesMerged: number;
  presentCount: number;
  absentCount: number;
  excusedCount: number;
  totalRecords: number;
  startDateKey: string;
  endDateKey: string;
  daysCount: number;
}

export interface MergedImportResult {
  nextState: AppDataState;
  affectedStudents: Student[];
  affectedDateKeys: string[];
  addedStudentsCount: number;
  updatedStudentsCount: number;
  importedRecordsCount: number;
}

// ============================================================================
// Normalization Helpers
// ============================================================================

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch);
}

export function cleanDisplayName(raw: string): string {
  return raw
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArabicKey(raw: string): string {
  return normalizeDigits(cleanDisplayName(raw))
    .replace(/[\u0640\u064B-\u065F\u0670]/g, '') // remove tatweel & tashkeel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

function normalizeHeaderText(raw: string): string {
  return normalizeArabicKey(raw).replace(/[:：\-_]/g, ' ').replace(/\s+/g, ' ').trim();
}

function getCellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (typeof cell.w === 'string' && cell.w.trim() !== '') {
    return cleanDisplayName(cell.w);
  }
  return cleanDisplayName(String(cell.v));
}

// ============================================================================
// Sheet & Header Detection
// ============================================================================

function isIgnoredSheetName(sheetName: string): boolean {
  const norm = normalizeArabicKey(sheetName);
  return norm.includes('الهيكل العام') || norm.includes('سفير الفجر');
}

function detectCompetitionBranch(
  sheetName: string
): { branchKey: ExcelBranchKey; branchLabel: string } | null {
  const norm = normalizeArabicKey(sheetName).replace(/\s+/g, '');
  if (norm.includes('تحت18') || norm.includes('اقل من 18'.replace(/\s+/g, ''))) {
    return { branchKey: 'under18', branchLabel: 'تحت 18' };
  }
  if (norm.includes('فوق18') || norm.includes('اكبر من 18'.replace(/\s+/g, ''))) {
    return { branchKey: 'over18', branchLabel: 'فوق 18' };
  }
  return null;
}

function extractDayNumber(headerCell: string): number | null {
  const norm = normalizeArabicKey(headerCell);
  if (!norm) return null;
  // Matches: يوم1, يوم 1, اليوم 1, يوم-1, يوم 12 (السبت), etc.
  const match = norm.match(/^(?:ال)?يوم\s*[-_/:#]?\s*(\d{1,2})(?:\b|\s|\(|$)/);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  if (!Number.isFinite(num) || num < 1 || num > 62) return null;
  return num;
}

function isNameHeader(normHeader: string): number {
  if (!normHeader) return 0;
  if (
    normHeader === 'الاسم' ||
    normHeader === 'الاسم الكامل' ||
    normHeader === 'اسم الطالب' ||
    normHeader === 'الاسم الثلاثي' ||
    normHeader === 'الاسم الرباعي'
  ) {
    return 3;
  }
  if (normHeader.includes('الاسم الكامل') || normHeader.includes('اسم الطالب')) {
    return 2;
  }
  if (
    normHeader.includes('الاسم') &&
    !normHeader.includes('المسجد') &&
    !normHeader.includes('المشرف')
  ) {
    return 1;
  }
  return 0;
}

function isPhoneHeader(normHeader: string): boolean {
  return (
    normHeader.includes('جوال') ||
    normHeader.includes('هاتف') ||
    normHeader.includes('تلفون') ||
    normHeader.includes('تليفون') ||
    normHeader.includes('موبايل') ||
    normHeader.includes('واتس') ||
    normHeader.includes('التواصل')
  );
}

function isExtraInfoHeader(normHeader: string): string | null {
  if (!normHeader) return null;
  if (
    normHeader.includes('مجموع') ||
    normHeader.includes('اجمالي') ||
    normHeader.includes('نسب') ||
    normHeader.includes('حضور') ||
    normHeader.includes('غياب') ||
    normHeader.includes('ترتيب') ||
    normHeader.includes('نقاط')
  ) {
    return null;
  }
  if (normHeader.includes('العمر') || normHeader === 'عمر' || normHeader.includes('السن')) {
    return 'العمر';
  }
  if (
    normHeader.includes('الحي') ||
    normHeader === 'حي' ||
    normHeader.includes('السكن') ||
    normHeader.includes('الحارة') ||
    normHeader.includes('المنطقة')
  ) {
    return 'الحي';
  }
  if (normHeader.includes('الحلقة') || normHeader.includes('ملاحظ')) {
    return '';
  }
  return null;
}

function isSummaryOrInvalidStudentName(rawName: string): boolean {
  const cleaned = cleanDisplayName(rawName);
  if (!cleaned) return true;
  const norm = normalizeArabicKey(cleaned);
  if (!norm) return true;

  // Pure numbers or punctuation (no letters)
  if (!/[a-z\u0621-\u064a]/i.test(norm)) return true;

  const exactSkips = new Set([
    'الاسم',
    'الاسم الكامل',
    'اسم الطالب',
    'الاسم الثلاثي',
    'الاسم الرباعي',
    'م',
    'ت',
    'التسلسل',
    'العدد',
    'المجموع',
    'الاجمالي',
    'اجمالي',
  ]);
  if (exactSkips.has(norm)) return true;

  const containsSkips = [
    'اجمالي',
    'المجموع',
    'مجموع الحضور',
    'مجموع الغياب',
    'عدد الحضور',
    'عدد الغياب',
    'نسبة الحضور',
    'المتوسط',
  ];
  return containsSkips.some((kw) => norm.includes(kw));
}

// ============================================================================
// Cell Value Classification
// ============================================================================

const PRESENT_TOKENS = new Set([
  'ح',
  'خ',
  '✓',
  '✔',
  '☑',
  '✅',
  '1',
  'حاضر',
  'حضر',
  'p',
  'present',
  'yes',
  'نعم',
]);

const ABSENT_TOKENS = new Set([
  'غ',
  '✗',
  '✘',
  '×',
  '✕',
  '✖',
  '❌',
  'x',
  '0',
  'غائب',
  'غاب',
  'a',
  'absent',
  'no',
  'لا',
]);

const EXCUSED_CODE_TOKENS = new Set([
  'ع',
  'م',
  'عذر',
  'بعذر',
  'معذور',
  'مستأذن',
  'مستاذن',
  'e',
  'excused',
]);

function classifyCellValue(rawText: string): RawCellKind {
  const cleaned = cleanDisplayName(rawText);
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === '–' || cleaned === '.') {
    return 'empty';
  }

  const norm = normalizeArabicKey(cleaned);
  if (!norm) return 'empty';

  if (PRESENT_TOKENS.has(norm) || PRESENT_TOKENS.has(cleaned)) {
    return 'present';
  }
  if (ABSENT_TOKENS.has(norm) || ABSENT_TOKENS.has(cleaned)) {
    return 'absent';
  }
  if (EXCUSED_CODE_TOKENS.has(norm) || EXCUSED_CODE_TOKENS.has(cleaned)) {
    return 'excused_code';
  }

  // Any descriptive note / merged excuse phrase (e.g. "لم يدري بأمر الحملة", "مريض", "مسافر")
  return 'text_note';
}

// ============================================================================
// Worksheet Extraction with !merges Unmerging
// ============================================================================

interface SheetHeaderInfo {
  headerRowIndex: number;
  nameCol: number;
  phoneCol: number | null;
  extraCols: Array<{ col: number; prefix: string }>;
  dayCols: Array<{ col: number; dayNumber: number }>;
}

function buildWorksheetGrid(sheet: XLSX.WorkSheet): {
  grid: string[][];
  merges: XLSX.Range[];
  maxRow: number;
  maxCol: number;
} {
  const ref = sheet['!ref'];
  const merges: XLSX.Range[] = Array.isArray(sheet['!merges']) ? sheet['!merges'] : [];

  if (!ref) {
    return { grid: [], merges, maxRow: -1, maxCol: -1 };
  }

  const range = XLSX.utils.decode_range(ref);
  let maxRow = range.e.r;
  let maxCol = range.e.c;

  for (const m of merges) {
    if (m.e.r > maxRow) maxRow = m.e.r;
    if (m.e.c > maxCol) maxCol = m.e.c;
  }

  const grid: string[][] = Array.from({ length: maxRow + 1 }, () =>
    Array.from({ length: maxCol + 1 }, () => '')
  );

  for (let r = range.s.r; r <= maxRow; r++) {
    for (let c = range.s.c; c <= maxCol; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr] as XLSX.CellObject | undefined;
      if (cell) {
        grid[r][c] = getCellText(cell);
      }
    }
  }

  return { grid, merges, maxRow, maxCol };
}

function detectHeaderInfo(grid: string[][], merges: XLSX.Range[]): SheetHeaderInfo | null {
  const scanLimit = Math.min(grid.length, 30);

  // Temporarily propagate vertical merges within header scan rows so multi-row headers match cleanly
  const headerGrid = grid.slice(0, scanLimit).map((row) => [...row]);
  for (const m of merges) {
    if (m.s.r < scanLimit && m.s.c === m.e.c && m.e.r > m.s.r) {
      const val = grid[m.s.r]?.[m.s.c] ?? '';
      if (!val) continue;
      const endR = Math.min(m.e.r, scanLimit - 1);
      for (let r = m.s.r; r <= endR; r++) {
        if (!headerGrid[r][m.s.c]) headerGrid[r][m.s.c] = val;
      }
    }
  }

  let best: (SheetHeaderInfo & { score: number }) | null = null;

  for (let r = 0; r < scanLimit; r++) {
    const row = headerGrid[r];
    if (!row) continue;

    let nameCol = -1;
    let bestNameScore = 0;
    const dayColsMap = new Map<number, number>(); // dayNumber -> col

    for (let c = 0; c < row.length; c++) {
      const norm = normalizeHeaderText(row[c]);
      if (!norm) continue;

      const nameScore = isNameHeader(norm);
      if (nameScore > bestNameScore) {
        bestNameScore = nameScore;
        nameCol = c;
      }

      const dayNum = extractDayNumber(row[c]);
      if (dayNum !== null && !dayColsMap.has(dayNum)) {
        dayColsMap.set(dayNum, c);
      }
    }

    // Handle 2-row headers where Name is on row r and Day columns are on row r+1
    let effectiveHeaderRow = r;
    if (nameCol !== -1 && dayColsMap.size === 0 && r + 1 < scanLimit) {
      const nextRow = headerGrid[r + 1];
      if (nextRow) {
        for (let c = 0; c < nextRow.length; c++) {
          const dayNum = extractDayNumber(nextRow[c]);
          if (dayNum !== null && !dayColsMap.has(dayNum)) {
            dayColsMap.set(dayNum, c);
          }
        }
        if (dayColsMap.size > 0) {
          effectiveHeaderRow = r + 1;
        }
      }
    }

    if (nameCol === -1 || dayColsMap.size === 0) continue;

    const score = dayColsMap.size * 10 + bestNameScore;
    if (!best || score > best.score) {
      // Find optional phone and extra info columns on row r (and effectiveHeaderRow)
      let phoneCol: number | null = null;
      const extraCols: Array<{ col: number; prefix: string }> = [];
      const dayColIndexSet = new Set<number>(dayColsMap.values());

      const metaRow = headerGrid[effectiveHeaderRow];
      const upperRow = effectiveHeaderRow !== r ? headerGrid[r] : null;
      const colCount = Math.max(metaRow.length, upperRow?.length ?? 0);

      for (let c = 0; c < colCount; c++) {
        if (c === nameCol || dayColIndexSet.has(c)) continue;
        const cellText = metaRow[c] || upperRow?.[c] || '';
        const norm = normalizeHeaderText(cellText);
        if (!norm) continue;

        if (phoneCol === null && isPhoneHeader(norm)) {
          phoneCol = c;
          continue;
        }

        const extraPrefix = isExtraInfoHeader(norm);
        if (extraPrefix !== null) {
          extraCols.push({ col: c, prefix: extraPrefix });
        }
      }

      const dayCols = Array.from(dayColsMap.entries())
        .map(([dayNumber, col]) => ({ col, dayNumber }))
        .sort((a, b) => a.dayNumber - b.dayNumber);

      best = {
        headerRowIndex: effectiveHeaderRow,
        nameCol,
        phoneCol,
        extraCols,
        dayCols,
        score,
      };
    }
  }

  if (!best) return null;
  const { score: _ignored, ...headerInfo } = best;
  return headerInfo;
}

function parseSingleWorksheet(
  sheet: XLSX.WorkSheet,
  sheetName: string,
  branchKey: ExcelBranchKey,
  branchLabel: string
): {
  rows: ParsedExcelStudentRow[];
  detectedLastDay: number;
  maxDayColumn: number;
  mergedCellsExpanded: number;
} | null {
  const { grid, merges } = buildWorksheetGrid(sheet);
  if (grid.length === 0) return null;

  const header = detectHeaderInfo(grid, merges);
  if (!header) return null;

  const dayColIndexSet = new Set(header.dayCols.map((d) => d.col));

  // Unmerge all merged ranges overlapping day columns (below the header row)
  // copying the top-left value to every covered row/day-cell BEFORE reading student rows.
  let mergedCellsExpanded = 0;
  for (const m of merges) {
    if (m.e.r <= header.headerRowIndex) continue;
    const topLeftVal = grid[m.s.r]?.[m.s.c] ?? '';
    if (!topLeftVal) continue;

    // Check if this merge covers any day column
    let touchesDayCol = false;
    for (let c = m.s.c; c <= m.e.c; c++) {
      if (dayColIndexSet.has(c)) {
        touchesDayCol = true;
        break;
      }
    }
    if (!touchesDayCol) continue;

    const startR = Math.max(m.s.r, header.headerRowIndex + 1);
    for (let r = startR; r <= m.e.r; r++) {
      if (!grid[r]) continue;
      for (let c = m.s.c; c <= m.e.c; c++) {
        if (!dayColIndexSet.has(c)) continue;
        if (r === m.s.r && c === m.s.c) continue;
        if (!grid[r][c]) {
          grid[r][c] = topLeftVal;
          mergedCellsExpanded++;
        }
      }
    }
  }

  const rows: ParsedExcelStudentRow[] = [];
  let detectedLastDay = 0;
  const maxDayColumn =
    header.dayCols.length > 0 ? header.dayCols[header.dayCols.length - 1].dayNumber : 0;

  for (let r = header.headerRowIndex + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;

    const rawName = row[header.nameCol] ?? '';
    if (isSummaryOrInvalidStudentName(rawName)) continue;

    const name = cleanDisplayName(rawName);
    const normalizedName = normalizeArabicKey(name);

    const rawPhone = header.phoneCol !== null ? cleanDisplayName(row[header.phoneCol] ?? '') : '';
    const phone = normalizeDigits(rawPhone);

    const extraNotes: string[] = [];
    for (const extra of header.extraCols) {
      const val = cleanDisplayName(row[extra.col] ?? '');
      if (!val || val === '-' || val === '—') continue;
      extraNotes.push(extra.prefix ? `${extra.prefix}: ${val}` : val);
    }

    const days = new Map<number, ParsedDayCell>();
    for (const { col, dayNumber } of header.dayCols) {
      const rawText = cleanDisplayName(row[col] ?? '');
      const kind = classifyCellValue(rawText);
      days.set(dayNumber, { dayNumber, kind, rawText });

      if (kind !== 'empty' && dayNumber > detectedLastDay) {
        detectedLastDay = dayNumber;
      }
    }

    rows.push({
      name,
      normalizedName,
      phone,
      extraNotes,
      branchKey,
      branchLabel,
      sheetName,
      days,
    });
  }

  return {
    rows,
    detectedLastDay,
    maxDayColumn,
    mergedCellsExpanded,
  };
}

// ============================================================================
// Public Entry Point: Parse Excel Workbook File
// ============================================================================

export async function parseExcelWorkbook(file: File): Promise<ParsedExcelWorkbook> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('ملف الإكسل لا يحتوي على أي أوراق عمل.');
  }

  // Filter out ignored competition helper sheets
  const candidateSheets = workbook.SheetNames.filter((name) => !isIgnoredSheetName(name));

  // Check for competition template branches ("تحت 18" / "فوق 18")
  const branchSheets: Array<{
    sheetName: string;
    branchKey: ExcelBranchKey;
    branchLabel: string;
  }> = [];

  for (const name of candidateSheets) {
    const detected = detectCompetitionBranch(name);
    if (detected) {
      branchSheets.push({ sheetName: name, ...detected });
    }
  }

  const hasCompetitionBranches = branchSheets.length > 0;
  const sheetsToRead = hasCompetitionBranches
    ? branchSheets
    : candidateSheets.map((sheetName) => ({
        sheetName,
        branchKey: 'general' as ExcelBranchKey,
        branchLabel: '',
      }));

  const allRows: ParsedExcelStudentRow[] = [];
  const sheetNamesUsed: string[] = [];
  let detectedLastDay = 0;
  let maxDayColumn = 0;
  let mergedCellsExpanded = 0;

  for (const item of sheetsToRead) {
    const sheet = workbook.Sheets[item.sheetName];
    if (!sheet) continue;

    const result = parseSingleWorksheet(
      sheet,
      item.sheetName,
      item.branchKey,
      item.branchLabel
    );
    if (!result || result.rows.length === 0) continue;

    sheetNamesUsed.push(item.sheetName);
    allRows.push(...result.rows);
    if (result.detectedLastDay > detectedLastDay) detectedLastDay = result.detectedLastDay;
    if (result.maxDayColumn > maxDayColumn) maxDayColumn = result.maxDayColumn;
    mergedCellsExpanded += result.mergedCellsExpanded;
  }

  if (allRows.length === 0) {
    throw new Error(
      'لم يُعثر على جدول طلاب صالح يحتوي على عمود «الاسم» وأعمدة الأيام (يوم 1، يوم 2...) داخل الملف.'
    );
  }

  const safeMaxDay = Math.max(1, maxDayColumn);
  const safeDetectedLast =
    detectedLastDay > 0 ? Math.min(detectedLastDay, safeMaxDay) : safeMaxDay;

  return {
    fileName: file.name,
    sheetNamesUsed,
    hasCompetitionBranches,
    rows: allRows,
    detectedLastDay: safeDetectedLast,
    maxDayColumn: safeMaxDay,
    mergedCellsExpanded,
  };
}

// ============================================================================
// Live Preview Computation & Status Priority Merging
// ============================================================================

function statusPriority(status: RecordedStatusValue | undefined): number {
  if (status === AttendanceStatus.PRESENT) return 3;
  if (status === AttendanceStatus.EXCUSED) return 2;
  if (status === AttendanceStatus.ABSENT) return 1;
  return 0;
}

function resolveDayStatus(
  cell: ParsedDayCell | undefined,
  options: Pick<ExcelImportOptions, 'treatEmptyAsAbsent' | 'treatNotesAsExcused'>
): RecordedStatusValue | null {
  const kind: RawCellKind = cell?.kind ?? 'empty';
  if (kind === 'present') return AttendanceStatus.PRESENT;
  if (kind === 'absent') return AttendanceStatus.ABSENT;
  if (kind === 'excused_code') return AttendanceStatus.EXCUSED;
  if (kind === 'text_note') {
    return options.treatNotesAsExcused ? AttendanceStatus.EXCUSED : null;
  }
  // empty
  return options.treatEmptyAsAbsent ? AttendanceStatus.ABSENT : null;
}

function buildStudentNote(branchLabel: string, extraNotes: string[]): string {
  const uniqueParts: string[] = [];
  if (branchLabel) uniqueParts.push(branchLabel);
  for (const part of extraNotes) {
    const trimmed = part.trim();
    if (trimmed && !uniqueParts.includes(trimmed)) {
      uniqueParts.push(trimmed);
    }
  }
  return uniqueParts.join(' - ');
}

export function buildExcelPreview(
  parsed: ParsedExcelWorkbook,
  options: ExcelImportOptions
): ExcelPreviewSummary {
  const clampedLastDay = Math.max(
    1,
    Math.min(Math.trunc(options.lastRecordedDay || 1), parsed.maxDayColumn)
  );

  const startDate = parseDateKey(options.startDateKey) ?? new Date(2026, 10, 29);
  const startDateKey = toDateKey(startDate);
  const endDateKey = toDateKey(addDays(startDate, clampedLastDay - 1));

  const students: PreparedExcelStudent[] = [];
  const branchNameIndex = new Map<string, number>(); // `${branchKey}|${normalizedName}` -> idx in students
  let duplicatesMerged = 0;

  for (const row of parsed.rows) {
    const dayStatuses = new Map<number, RecordedStatusValue>();
    for (let dayNum = 1; dayNum <= clampedLastDay; dayNum++) {
      const resolved = resolveDayStatus(row.days.get(dayNum), options);
      if (resolved !== null) {
        dayStatuses.set(dayNum, resolved);
      }
    }

    const dedupeKey = `${row.branchKey}|${row.normalizedName}`;
    const existingIdx = options.mergeDuplicates ? branchNameIndex.get(dedupeKey) : undefined;

    if (existingIdx !== undefined) {
      duplicatesMerged++;
      const target = students[existingIdx];

      // Merge phone if missing
      if (!target.phone && row.phone) {
        target.phone = row.phone;
      }

      // Merge any extra notes not already included
      if (row.extraNotes.length > 0) {
        const existingParts = target.note ? target.note.split(' - ') : [];
        for (const extra of row.extraNotes) {
          if (extra && !existingParts.includes(extra)) {
            existingParts.push(extra);
          }
        }
        target.note = existingParts.join(' - ');
      }

      // Merge day statuses with priority: Present (1) > Excused (3) > Absent (2)
      for (let dayNum = 1; dayNum <= clampedLastDay; dayNum++) {
        const incoming = dayStatuses.get(dayNum);
        if (incoming === undefined) continue;
        const current = target.dayStatuses.get(dayNum);
        if (statusPriority(incoming) > statusPriority(current)) {
          target.dayStatuses.set(dayNum, incoming);
        }
      }
    } else {
      const prepared: PreparedExcelStudent = {
        name: row.name,
        normalizedName: row.normalizedName,
        phone: row.phone,
        note: buildStudentNote(row.branchLabel, row.extraNotes),
        branchKey: row.branchKey,
        branchLabel: row.branchLabel,
        dayStatuses,
      };
      const newIdx = students.length;
      students.push(prepared);
      if (options.mergeDuplicates) {
        branchNameIndex.set(dedupeKey, newIdx);
      }
    }
  }

  let under18Count = 0;
  let over18Count = 0;
  let generalCount = 0;
  let presentCount = 0;
  let absentCount = 0;
  let excusedCount = 0;

  for (const s of students) {
    if (s.branchKey === 'under18') under18Count++;
    else if (s.branchKey === 'over18') over18Count++;
    else generalCount++;

    for (const st of s.dayStatuses.values()) {
      if (st === AttendanceStatus.PRESENT) presentCount++;
      else if (st === AttendanceStatus.ABSENT) absentCount++;
      else if (st === AttendanceStatus.EXCUSED) excusedCount++;
    }
  }

  return {
    students,
    totalStudents: students.length,
    under18Count,
    over18Count,
    generalCount,
    duplicatesMerged,
    presentCount,
    absentCount,
    excusedCount,
    totalRecords: presentCount + absentCount + excusedCount,
    startDateKey,
    endDateKey,
    daysCount: clampedLastDay,
  };
}

// ============================================================================
// Build Final AppDataState (Merge or Replace) Ready for Local & Firestore Save
// ============================================================================

export function buildFinalImportState(
  existingState: AppDataState,
  preview: ExcelPreviewSummary,
  saveMode: 'merge' | 'replace'
): MergedImportResult {
  const now = Date.now();
  const startDate = parseDateKey(preview.startDateKey) ?? new Date(2026, 10, 29);

  // Precompute dateKeys for 1..daysCount
  const dayToDateKey = new Map<number, string>();
  for (let d = 1; d <= preview.daysCount; d++) {
    dayToDateKey.set(d, toDateKey(addDays(startDate, d - 1)));
  }

  if (saveMode === 'replace') {
    const newStudents: Student[] = [];
    const newAttendance: AttendanceRecord[] = [];
    const affectedDates = new Set<string>();

    preview.students.forEach((item, idx) => {
      const id = idx + 1;
      newStudents.push({
        id,
        name: item.name,
        phone: item.phone,
        note: item.note,
        createdAt: now + idx,
      });

      for (const [dayNum, status] of item.dayStatuses.entries()) {
        const dateKey = dayToDateKey.get(dayNum);
        if (!dateKey) continue;
        affectedDates.add(dateKey);
        newAttendance.push({
          studentId: id,
          dateKey,
          status,
        });
      }
    });

    return {
      nextState: {
        students: newStudents,
        attendance: newAttendance,
      },
      affectedStudents: newStudents,
      affectedDateKeys: Array.from(affectedDates),
      addedStudentsCount: newStudents.length,
      updatedStudentsCount: 0,
      importedRecordsCount: newAttendance.length,
    };
  }

  // MERGE MODE: keep all existing students & unaffected attendance records
  const mergedStudents: Student[] = existingState.students.map((s) => ({ ...s }));
  let nextId = mergedStudents.reduce((max, s) => (s.id > max ? s.id : max), 0) + 1;

  // Build lookup of existing students by normalized name (and optional branch)
  const existingByBranchAndName = new Map<string, number>();
  const existingByName = new Map<string, number>();

  mergedStudents.forEach((s, idx) => {
    const normName = normalizeArabicKey(s.name);
    const normNote = normalizeArabicKey(s.note);
    if (!existingByName.has(normName)) {
      existingByName.set(normName, idx);
    }
    if (normNote.includes('تحت 18') || normNote.includes('تحت18')) {
      existingByBranchAndName.set(`under18|${normName}`, idx);
    } else if (normNote.includes('فوق 18') || normNote.includes('فوق18')) {
      existingByBranchAndName.set(`over18|${normName}`, idx);
    }
  });

  // Start attendance map from all existing records
  const attendanceMap = new Map<string, AttendanceRecord>();
  for (const rec of existingState.attendance) {
    attendanceMap.set(`${rec.studentId}|${rec.dateKey}`, rec);
  }

  const affectedStudentsMap = new Map<number, Student>();
  const affectedDates = new Set<string>();
  let addedStudentsCount = 0;
  let updatedStudentsCount = 0;
  let importedRecordsCount = 0;

  for (const item of preview.students) {
    let matchedIdx: number | undefined;
    if (item.branchKey !== 'general') {
      matchedIdx = existingByBranchAndName.get(`${item.branchKey}|${item.normalizedName}`);
    }
    if (matchedIdx === undefined) {
      const candidateIdx = existingByName.get(item.normalizedName);
      if (candidateIdx !== undefined) {
        const candidateNote = normalizeArabicKey(mergedStudents[candidateIdx].note);
        const candidateIsUnder =
          candidateNote.includes('تحت 18') || candidateNote.includes('تحت18');
        const candidateIsOver =
          candidateNote.includes('فوق 18') || candidateNote.includes('فوق18');
        const conflictsBranch =
          (item.branchKey === 'under18' && candidateIsOver) ||
          (item.branchKey === 'over18' && candidateIsUnder);
        if (!conflictsBranch) {
          matchedIdx = candidateIdx;
        }
      }
    }

    let resolvedId: number;

    if (matchedIdx !== undefined) {
      const existing = mergedStudents[matchedIdx];
      resolvedId = existing.id;
      let changed = false;

      if (!existing.phone && item.phone) {
        existing.phone = item.phone;
        changed = true;
      }
      if (!existing.note && item.note) {
        existing.note = item.note;
        changed = true;
      } else if (
        item.branchLabel &&
        !normalizeArabicKey(existing.note).includes(normalizeArabicKey(item.branchLabel))
      ) {
        existing.note = existing.note ? `${item.branchLabel} - ${existing.note}` : item.branchLabel;
        changed = true;
      }

      if (changed) {
        affectedStudentsMap.set(existing.id, existing);
      }
      updatedStudentsCount++;
    } else {
      resolvedId = nextId++;
      const created: Student = {
        id: resolvedId,
        name: item.name,
        phone: item.phone,
        note: item.note,
        createdAt: now + addedStudentsCount,
      };
      const newIdx = mergedStudents.length;
      mergedStudents.push(created);
      affectedStudentsMap.set(created.id, created);
      if (!existingByName.has(item.normalizedName)) {
        existingByName.set(item.normalizedName, newIdx);
      }
      if (item.branchKey !== 'general') {
        existingByBranchAndName.set(`${item.branchKey}|${item.normalizedName}`, newIdx);
      }
      addedStudentsCount++;
    }

    // Apply imported day attendance records (updating/adding imported dates only)
    for (const [dayNum, status] of item.dayStatuses.entries()) {
      const dateKey = dayToDateKey.get(dayNum);
      if (!dateKey) continue;
      affectedDates.add(dateKey);
      attendanceMap.set(`${resolvedId}|${dateKey}`, {
        studentId: resolvedId,
        dateKey,
        status,
      });
      importedRecordsCount++;
    }
  }

  return {
    nextState: {
      students: mergedStudents,
      attendance: Array.from(attendanceMap.values()),
    },
    affectedStudents: Array.from(affectedStudentsMap.values()),
    affectedDateKeys: Array.from(affectedDates),
    addedStudentsCount,
    updatedStudentsCount,
    importedRecordsCount,
  };
}
