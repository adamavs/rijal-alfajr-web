import * as XLSX from 'xlsx';
import {
  Ambassador,
  AttendanceRecord,
  AttendanceStatus,
  RecordedStatusValue,
  Student,
} from '../types';
import { addDays, pad2, parseDateKey, toDateKey } from './dates';
import { AppDataState } from './storage';

export type ExcelBranchKey = 'under18' | 'over18' | 'general';

export type ExcelDayPattern =
  | 'day_number'
  | 'weekday'
  | 'explicit_date'
  | 'numeric_seq'
  | 'none';

export type RawCellKind =
  | 'present'
  | 'absent'
  | 'excused_code'
  | 'text_note'
  | 'empty';

export interface ExcelDayColumnMeta {
  dayNumber: number; // 1-based sequential index
  label: string;
  explicitDateKey?: string; // "YYYY-MM-DD" when header has full date or Excel Date
  partialMonthDay?: { month: number; day: number }; // when header is DD/MM without year
}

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

export interface ParsedExcelAmbassadorRow {
  name: string;
  normalizedName: string;
  extraNotes: string[];
  sheetName: string;
  count: number;
}

export interface ParsedExcelWorkbook {
  fileName: string;
  sheetNamesUsed: string[];
  hasCompetitionBranches: boolean;
  isNamesOnly: boolean;
  hasExplicitDates: boolean;
  detectedDayPattern: ExcelDayPattern;
  dayColumns: ExcelDayColumnMeta[];
  rows: ParsedExcelStudentRow[];
  detectedLastDay: number;
  maxDayColumn: number;
  mergedCellsExpanded: number;
  ambassadorSheetName: string | null;
  ambassadorRows: ParsedExcelAmbassadorRow[];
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

export interface PreparedExcelAmbassador {
  name: string;
  normalizedName: string;
  note: string;
  count: number;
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
  isNamesOnly: boolean;
  hasExplicitDates: boolean;
  dayNumberToDateKey: Map<number, string>;
  ambassadors: PreparedExcelAmbassador[];
  ambassadorCount: number;
  ambassadorTotalInvitees: number;
}

export interface MergedImportResult {
  nextState: AppDataState;
  affectedStudents: Student[];
  affectedDateKeys: string[];
  addedStudentsCount: number;
  updatedStudentsCount: number;
  importedRecordsCount: number;
  affectedAmbassadors: Ambassador[];
  addedAmbassadorsCount: number;
  updatedAmbassadorsCount: number;
}

// ============================================================================
// Text & Number Normalization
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

/**
 * Normalizes Arabic/English text:
 * - Converts Arabic/Persian digits to ASCII 0-9
 * - Unifies أ/إ/آ/ٱ -> ا, ة -> ه, ى -> ي
 * - Strips Arabic diacritics (tashkeel), tatweel, and extra spaces
 */
export function normalizeText(raw: string): string {
  return normalizeDigits(cleanDisplayName(raw))
    .replace(/[\u0640\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeArabicKey(raw: string): string {
  return normalizeText(raw);
}

function normalizeHeaderText(raw: string): string {
  return normalizeText(raw).replace(/[:：\-_/\\|()]+/g, ' ').replace(/\s+/g, ' ').trim();
}

interface GridCell {
  text: string;
  dateKey: string | null;
}

function excelDateToDateKey(dt: Date): string | null {
  if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return null;
  // Guard against Excel's ~23:59:59 floating-point rounding artifact
  const adjusted =
    dt.getHours() === 23 && dt.getMinutes() >= 55
      ? new Date(dt.getTime() + 10 * 60 * 1000)
      : dt;
  const year = adjusted.getFullYear();
  if (year < 2000 || year > 2100) return null;
  return `${year}-${pad2(adjusted.getMonth() + 1)}-${pad2(adjusted.getDate())}`;
}

function extractGridCell(cell: XLSX.CellObject | undefined): GridCell {
  if (!cell || cell.v === undefined || cell.v === null) {
    return { text: '', dateKey: null };
  }

  if (cell.v instanceof Date) {
    const dk = excelDateToDateKey(cell.v);
    const label =
      typeof cell.w === 'string' && cell.w.trim() !== ''
        ? cleanDisplayName(cell.w)
        : dk ?? '';
    return { text: label, dateKey: dk };
  }

  if (typeof cell.w === 'string' && cell.w.trim() !== '') {
    return { text: cleanDisplayName(cell.w), dateKey: null };
  }
  return { text: cleanDisplayName(String(cell.v)), dateKey: null };
}

// ============================================================================
// Sheet, Branch, Age, Name & Multi-Format Day Column Detection
// ============================================================================

function isIgnoredSheetName(sheetName: string): boolean {
  const norm = normalizeText(sheetName);
  return norm.includes('الهيكل العام');
}

function isAmbassadorSheetName(sheetName: string): boolean {
  const norm = normalizeText(sheetName);
  return norm.includes('سفير الفجر') || norm.includes('سفراء الفجر');
}

function detectCompetitionBranchFromSheetName(
  sheetName: string
): { branchKey: ExcelBranchKey; branchLabel: string } | null {
  const compact = normalizeText(sheetName).replace(/\s+/g, '');
  if (compact.includes('تحت18') || compact.includes('اقلمن18')) {
    return { branchKey: 'under18', branchLabel: 'تحت 18' };
  }
  if (compact.includes('فوق18') || compact.includes('اكبرمن18')) {
    return { branchKey: 'over18', branchLabel: 'فوق 18' };
  }
  return null;
}

function parseValidAge(raw: string): number | null {
  const norm = normalizeText(raw);
  if (!norm) return null;
  // Accept pure integer (e.g. "15") or integer with age unit (e.g. "15 سنه" / "15 عام")
  // Strictly ignore non-numeric typos such as "ح" or "غ"
  const match = norm.match(/^(\d{1,2})(?:\s*(?:سنه|سنوات|عام|اعوام))?$/);
  if (!match) return null;
  const age = Number.parseInt(match[1], 10);
  if (!Number.isFinite(age) || age < 3 || age > 99) return null;
  return age;
}

function isNameHeader(rawCell: string): number {
  const norm = normalizeHeaderText(rawCell);
  if (!norm) return 0;

  // Exclude unrelated name columns
  if (
    norm.includes('مسجد') ||
    norm.includes('مشرف') ||
    norm.includes('حلقه') ||
    norm.includes('الحي')
  ) {
    return 0;
  }

  const exactHigh = new Set([
    'الاسم',
    'الاسم الكامل',
    'اسم الطالب',
    'الاسم الثلاثي',
    'الاسم الرباعي',
    'اسم المتسابق',
    'الاسم اليوم',
    'الاسم يوم',
    'الطالب',
    'المتسابق',
    'الاسماء',
  ]);
  if (exactHigh.has(norm)) return 3;

  if (
    norm.includes('الاسم الكامل') ||
    norm.includes('اسم الطالب') ||
    norm.includes('اسم المتسابق') ||
    norm.startsWith('الاسم')
  ) {
    return 2;
  }

  const keywords = ['الاسم', 'اسم', 'الطالب', 'المتسابق', 'الاسماء'];
  if (keywords.some((kw) => norm === kw || norm.includes(kw))) {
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
    normHeader.includes('التواصل') ||
    normHeader.includes('رقم الاتصال')
  );
}

function isAgeHeader(normHeader: string): boolean {
  return (
    normHeader === 'العمر' ||
    normHeader === 'عمر' ||
    normHeader === 'السن' ||
    normHeader.includes('العمر') ||
    normHeader.includes('السن')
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
  if (
    normHeader.includes('الحي') ||
    normHeader === 'حي' ||
    normHeader.includes('السكن') ||
    normHeader.includes('الحاره') ||
    normHeader.includes('المنطقه')
  ) {
    return 'الحي';
  }
  if (normHeader.includes('الحلقه') || normHeader.includes('ملاحظ') || normHeader.includes('الفئه')) {
    return '';
  }
  return null;
}

function isNonDayMetaHeader(rawCell: string): boolean {
  const norm = normalizeHeaderText(rawCell);
  if (!norm) return false;
  if (isNameHeader(rawCell) > 0) return true;
  if (isPhoneHeader(norm) || isAgeHeader(norm)) return true;
  const metaKeywords = [
    'مجموع',
    'اجمالي',
    'نسب',
    'حضور',
    'غياب',
    'ترتيب',
    'نقاط',
    'ملاحظ',
    'السلسله',
    'التسلسل',
    'الرقم',
    'الحلقه',
    'الحي',
    'السكن',
  ];
  return metaKeywords.some((kw) => norm.includes(kw));
}

// Pattern 1: "يوم + رقم" (e.g. يوم1, يوم 2, اليوم ١)
function extractDayNumberHeader(rawText: string): number | null {
  const norm = normalizeText(rawText);
  if (!norm) return null;
  const match = norm.match(/^(?:ال)?يوم\s*[-_/:#]?\s*(\d{1,2})(?:\b|\s|\(|$)/);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  if (!Number.isFinite(num) || num < 1 || num > 62) return null;
  return num;
}

// Pattern 2: Arabic weekday names (احد، اثنين/اثني، ثلاثاء/ثلاث، اربعاء/اربع، خميس، جمعه، سبت)
const WEEKDAY_STEMS = [
  'احد',
  'اثنين',
  'اثني',
  'ثلاثاء',
  'ثلاث',
  'اربعاء',
  'اربع',
  'خميس',
  'جمعه',
  'سبت',
] as const;

function isWeekdayHeader(rawText: string): boolean {
  if (!rawText || isNonDayMetaHeader(rawText)) return false;
  const norm = normalizeText(rawText);
  if (!norm) return false;
  const compact = norm.replace(/\s+/g, '');
  return WEEKDAY_STEMS.some((stem) => compact.includes(stem));
}

// Pattern 3: Real dates (Excel Date object, YYYY-MM-DD, DD/MM/YYYY, DD/MM)
function extractDateHeader(
  cell: GridCell
): { explicitDateKey?: string; partialMonthDay?: { month: number; day: number }; label: string } | null {
  if (cell.dateKey) {
    const [, m, d] = cell.dateKey.split('-');
    return {
      explicitDateKey: cell.dateKey,
      label: cell.text || `${d}/${m}`,
    };
  }

  const norm = normalizeText(cell.text);
  if (!norm) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = norm.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const y = Number.parseInt(isoMatch[1], 10);
    const m = Number.parseInt(isoMatch[2], 10);
    const d = Number.parseInt(isoMatch[3], 10);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const dk = `${y}-${pad2(m)}-${pad2(d)}`;
      if (parseDateKey(dk)) {
        return { explicitDateKey: dk, label: `${pad2(d)}/${pad2(m)}` };
      }
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (also supports 2-digit year like DD/MM/26)
  const dmyMatch = norm.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmyMatch) {
    let d = Number.parseInt(dmyMatch[1], 10);
    let m = Number.parseInt(dmyMatch[2], 10);
    let y = Number.parseInt(dmyMatch[3], 10);
    if (y < 100) y += 2000;
    // If month > 12 and day <= 12 (US MM/DD/YYYY), swap gracefully
    if (m > 12 && d <= 12) {
      const tmp = d;
      d = m;
      m = tmp;
    }
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const dk = `${y}-${pad2(m)}-${pad2(d)}`;
      if (parseDateKey(dk)) {
        return { explicitDateKey: dk, label: `${pad2(d)}/${pad2(m)}` };
      }
    }
  }

  // DD/MM or DD-MM (without year)
  const dmMatch = norm.match(/^(\d{1,2})[-/](\d{1,2})$/);
  if (dmMatch) {
    let d = Number.parseInt(dmMatch[1], 10);
    let m = Number.parseInt(dmMatch[2], 10);
    if (m > 12 && d <= 12) {
      const tmp = d;
      d = m;
      m = tmp;
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return {
        partialMonthDay: { month: m, day: d },
        label: `${pad2(d)}/${pad2(m)}`,
      };
    }
  }

  return null;
}

// Pattern 4: Pure integer 1..31 (excluding serial columns before nameCol when nameCol is known)
function extractPureDayInteger(rawText: string): number | null {
  const norm = normalizeText(rawText);
  if (!/^\d{1,2}$/.test(norm)) return null;
  const n = Number.parseInt(norm, 10);
  if (!Number.isFinite(n) || n < 1 || n > 31) return null;
  return n;
}

/**
 * Extracts sequential day-number columns (e.g. 1..20, 1..31, or month rollover 29, 30, 1, 2)
 * while rejecting data rows full of repeated '1's or isolated serial numbers.
 */
function extractSequentialNumericDayCols(
  row: GridCell[],
  startCol: number
): DiscoveredDayCol[] {
  const candidates: Array<{ col: number; val: number }> = [];
  for (let c = Math.max(0, startCol); c < row.length; c++) {
    const n = extractPureDayInteger(row[c].text);
    if (n !== null) {
      candidates.push({ col: c, val: n });
    }
  }
  if (candidates.length < 2) return [];

  // Split into contiguous/near-contiguous sequential runs (handles a stray serial "1" before a blank name column)
  const runs: Array<Array<{ col: number; val: number }>> = [];
  let currentRun: Array<{ col: number; val: number }> = [candidates[0]];

  for (let i = 1; i < candidates.length; i++) {
    const prev = currentRun[currentRun.length - 1];
    const curr = candidates[i];
    const isStepForward =
      curr.val === prev.val + 1 ||
      (prev.val >= 28 && prev.val <= 31 && curr.val === 1) ||
      (curr.val > prev.val && curr.val <= prev.val + 3 && curr.col - prev.col <= 2);

    if (isStepForward) {
      currentRun.push(curr);
    } else {
      runs.push(currentRun);
      currentRun = [curr];
    }
  }
  runs.push(currentRun);

  let bestRun: Array<{ col: number; val: number }> = [];
  for (const run of runs) {
    if (run.length > bestRun.length) {
      bestRun = run;
    }
  }

  if (bestRun.length < 2) return [];
  const distinctValues = new Set(bestRun.map((item) => item.val));
  if (distinctValues.size < 2) return [];

  return bestRun.map((item, idx) => ({
    col: item.col,
    dayNumber: idx + 1,
    label: `يوم ${item.val}`,
  }));
}

interface DiscoveredDayCol extends ExcelDayColumnMeta {
  col: number;
}

function extractDayColumnsFromRow(
  row: GridCell[],
  nameCol: number
): { cols: DiscoveredDayCol[]; pattern: ExcelDayPattern } {
  // 1) Try "يوم + رقم"
  const dayNumCols: DiscoveredDayCol[] = [];
  const seenDayNums = new Set<number>();
  for (let c = 0; c < row.length; c++) {
    if (c === nameCol) continue;
    const dn = extractDayNumberHeader(row[c].text);
    if (dn !== null && !seenDayNums.has(dn)) {
      seenDayNums.add(dn);
      dayNumCols.push({
        col: c,
        dayNumber: dn,
        label: row[c].text || `يوم ${dn}`,
      });
    }
  }
  if (dayNumCols.length > 0) {
    dayNumCols.sort((a, b) => a.dayNumber - b.dayNumber);
    return { cols: dayNumCols, pattern: 'day_number' };
  }

  // 2) Try Real Dates (Excel Date or DD/MM / DD/MM/YYYY / YYYY-MM-DD)
  const dateCols: DiscoveredDayCol[] = [];
  for (let c = 0; c < row.length; c++) {
    if (c === nameCol) continue;
    const parsedDate = extractDateHeader(row[c]);
    if (parsedDate) {
      dateCols.push({
        col: c,
        dayNumber: dateCols.length + 1,
        label: parsedDate.label,
        explicitDateKey: parsedDate.explicitDateKey,
        partialMonthDay: parsedDate.partialMonthDay,
      });
    }
  }
  if (dateCols.length > 0) {
    return { cols: dateCols, pattern: 'explicit_date' };
  }

  // 3) Try Arabic Weekday Names (ordered sequentially from start column)
  const weekdayCols: DiscoveredDayCol[] = [];
  for (let c = 0; c < row.length; c++) {
    if (c === nameCol) continue;
    if (isWeekdayHeader(row[c].text)) {
      weekdayCols.push({
        col: c,
        dayNumber: weekdayCols.length + 1,
        label: row[c].text,
      });
    }
  }
  if (weekdayCols.length > 0) {
    return { cols: weekdayCols, pattern: 'weekday' };
  }

  // 4) Try Sequential Numbers (1..31) appearing AFTER nameCol (or anywhere when nameCol === -1)
  const numericCols = extractSequentialNumericDayCols(row, nameCol >= 0 ? nameCol + 1 : 0);
  if (numericCols.length >= 2) {
    return { cols: numericCols, pattern: 'numeric_seq' };
  }

  return { cols: [], pattern: 'none' };
}

function isSummaryOrInvalidStudentName(rawName: string): boolean {
  const cleaned = cleanDisplayName(rawName);
  if (!cleaned) return true;
  const norm = normalizeText(cleaned);
  if (!norm) return true;

  // Must contain at least one Arabic or Latin letter
  if (!/[a-z\u0621-\u064a]/i.test(norm)) return true;

  const exactSkips = new Set([
    'الاسم',
    'الاسم الكامل',
    'اسم الطالب',
    'اسم المتسابق',
    'الاسم الثلاثي',
    'الاسم الرباعي',
    'الطالب',
    'المتسابق',
    'الاسماء',
    'م',
    'ت',
    'ح',
    'خ',
    'غ',
    'ع',
    'حضور',
    'حاضر',
    'موجود',
    'نعم',
    'غياب',
    'غائب',
    'غايب',
    'متغيب',
    'لا',
    'بعذر',
    'عذر',
    'معذور',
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
    'نسبه الحضور',
    'المتوسط',
  ];
  return containsSkips.some((kw) => norm.includes(kw));
}

// ============================================================================
// Cell Value Classification (with repeated ح / غ and full Arabic wording)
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
  'حضور',
  'حضر',
  'موجود',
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
  'غايب',
  'غياب',
  'غاب',
  'متغيب',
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
  'مستاذن',
  'e',
  'excused',
]);

function classifyCellValue(rawText: string): RawCellKind {
  const cleaned = cleanDisplayName(rawText);
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === '–' || cleaned === '.') {
    return 'empty';
  }

  const norm = normalizeText(cleaned);
  if (!norm) return 'empty';
  const compact = norm.replace(/\s+/g, '');

  // Present: ح, حح (or any repetition of ح), خ, ✓, ✔, 1, حاضر, حضور, موجود, نعم
  if (
    PRESENT_TOKENS.has(compact) ||
    PRESENT_TOKENS.has(norm) ||
    PRESENT_TOKENS.has(cleaned) ||
    /^ح+$/.test(compact)
  ) {
    return 'present';
  }

  // Absent: غ, غغ (or any repetition of غ), ✗, ✘, ×, 0, غائب, غياب, متغيب, لا
  if (
    ABSENT_TOKENS.has(compact) ||
    ABSENT_TOKENS.has(norm) ||
    ABSENT_TOKENS.has(cleaned) ||
    /^غ+$/.test(compact)
  ) {
    return 'absent';
  }

  // Excused codes: ع, م, عذر, بعذر, معذور
  if (
    EXCUSED_CODE_TOKENS.has(compact) ||
    EXCUSED_CODE_TOKENS.has(norm) ||
    EXCUSED_CODE_TOKENS.has(cleaned)
  ) {
    return 'excused_code';
  }

  // Any descriptive note / merged excuse phrase (e.g. "لم يدري بأمر الحملة", "مريض", "مسافر")
  return 'text_note';
}

/**
 * Checks whether a cell value looks like a genuine student name when inferring
 * the Name column automatically (for sheets missing a Name column header).
 */
function isValidInferredStudentName(rawText: string): boolean {
  const cleaned = cleanDisplayName(rawText);
  if (cleaned.length < 2) return false;

  const norm = normalizeText(cleaned);
  if (norm.length < 2) return false;

  // Reject pure numbers (including formatted integers/decimals/phone numbers)
  if (/^[\d\s+.,/-]+$/.test(norm)) return false;

  // Must contain Arabic or Latin letters
  if (!/[a-z\u0621-\u064a]/i.test(norm)) return false;

  // Reject summary rows, header keywords, and single-letter markers
  if (isSummaryOrInvalidStudentName(cleaned)) return false;

  // Reject any attendance/absence/excused symbol or keyword
  const kind = classifyCellValue(cleaned);
  if (kind === 'present' || kind === 'absent' || kind === 'excused_code' || kind === 'empty') {
    return false;
  }

  // Reject pure date headers or standalone weekday labels
  if (extractDateHeader({ text: cleaned, dateKey: null }) !== null) return false;
  if (norm.split(' ').length === 1 && isWeekdayHeader(cleaned)) return false;

  return true;
}

// ============================================================================
// Worksheet Extraction with !merges Unmerging
// ============================================================================

interface SheetHeaderInfo {
  headerRowIndex: number;
  nameCol: number;
  phoneCol: number | null;
  ageCol: number | null;
  extraCols: Array<{ col: number; prefix: string }>;
  dayCols: DiscoveredDayCol[];
  dayPattern: ExcelDayPattern;
}

function buildWorksheetGrid(sheet: XLSX.WorkSheet): {
  grid: GridCell[][];
  merges: XLSX.Range[];
} {
  const ref = sheet['!ref'];
  const merges: XLSX.Range[] = Array.isArray(sheet['!merges']) ? sheet['!merges'] : [];

  if (!ref) {
    return { grid: [], merges };
  }

  const range = XLSX.utils.decode_range(ref);
  let maxRow = range.e.r;
  let maxCol = range.e.c;

  for (const m of merges) {
    if (m.e.r > maxRow) maxRow = m.e.r;
    if (m.e.c > maxCol) maxCol = m.e.c;
  }

  const grid: GridCell[][] = Array.from({ length: maxRow + 1 }, () =>
    Array.from({ length: maxCol + 1 }, () => ({ text: '', dateKey: null }))
  );

  for (let r = range.s.r; r <= maxRow; r++) {
    for (let c = range.s.c; c <= maxCol; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr] as XLSX.CellObject | undefined;
      if (cell) {
        grid[r][c] = extractGridCell(cell);
      }
    }
  }

  return { grid, merges };
}

function extractMetaColumns(
  metaRow: GridCell[],
  upperRow: GridCell[] | null,
  nameCol: number,
  dayColIndexSet: Set<number>
): {
  phoneCol: number | null;
  ageCol: number | null;
  extraCols: Array<{ col: number; prefix: string }>;
} {
  let phoneCol: number | null = null;
  let ageCol: number | null = null;
  const extraCols: Array<{ col: number; prefix: string }> = [];
  const colCount = Math.max(metaRow.length, upperRow?.length ?? 0);

  for (let c = 0; c < colCount; c++) {
    if (c === nameCol || dayColIndexSet.has(c)) continue;
    const cellText = metaRow[c]?.text || upperRow?.[c]?.text || '';
    const norm = normalizeHeaderText(cellText);
    if (!norm) continue;

    if (phoneCol === null && isPhoneHeader(norm)) {
      phoneCol = c;
      continue;
    }
    if (ageCol === null && isAgeHeader(norm)) {
      ageCol = c;
      continue;
    }

    const extraPrefix = isExtraInfoHeader(norm);
    if (extraPrefix !== null) {
      extraCols.push({ col: c, prefix: extraPrefix });
    }
  }

  return { phoneCol, ageCol, extraCols };
}

/**
 * Infers the student Name column when the header cell for Name is missing/blank.
 * Scans up to 30 data rows below headerRowIndex across all non-day columns
 * (preferring columns before the first day column, especially Col 0 / Col 1, on ties).
 */
function inferNameColumnFromData(
  grid: GridCell[][],
  headerRowIndex: number,
  dayCols: DiscoveredDayCol[]
): { nameCol: number; validCount: number } | null {
  const dayColSet = new Set<number>(dayCols.map((d) => d.col));
  const firstDayCol = dayCols.reduce((min, d) => Math.min(min, d.col), Number.MAX_SAFE_INTEGER);
  const dataStart = headerRowIndex + 1;
  const dataEnd = Math.min(grid.length, dataStart + 30);
  if (dataStart >= dataEnd) return null;

  let maxCols = grid[headerRowIndex]?.length ?? 0;
  for (let r = dataStart; r < dataEnd; r++) {
    if (grid[r] && grid[r].length > maxCols) {
      maxCols = grid[r].length;
    }
  }

  let bestCol = -1;
  let bestCount = 0;

  for (let c = 0; c < maxCols; c++) {
    if (dayColSet.has(c)) continue;

    // Skip columns explicitly labeled as phone/age/totals/notes if another column has names
    const headerLabel = normalizeHeaderText(grid[headerRowIndex]?.[c]?.text ?? '');
    if (headerLabel && (isPhoneHeader(headerLabel) || isAgeHeader(headerLabel))) continue;

    let validCount = 0;
    for (let r = dataStart; r < dataEnd; r++) {
      const text = grid[r]?.[c]?.text ?? '';
      if (isValidInferredStudentName(text)) {
        validCount++;
      }
    }

    if (validCount < 2) continue;

    const isBetter =
      validCount > bestCount ||
      (validCount === bestCount &&
        bestCol !== -1 &&
        c < firstDayCol &&
        bestCol >= firstDayCol);

    if (bestCol === -1 || isBetter) {
      bestCol = c;
      bestCount = validCount;
    }
  }

  if (bestCol === -1) return null;
  return { nameCol: bestCol, validCount: bestCount };
}

function detectHeaderInfo(grid: GridCell[][], merges: XLSX.Range[]): SheetHeaderInfo | null {
  const scanLimit = Math.min(grid.length, 15);

  // Propagate vertical merges within the first 15 rows so multi-row headers match cleanly
  const headerGrid: GridCell[][] = grid
    .slice(0, scanLimit)
    .map((row) => row.map((c) => ({ ...c })));

  for (const m of merges) {
    if (m.s.r < scanLimit && m.s.c === m.e.c && m.e.r > m.s.r) {
      const src = grid[m.s.r]?.[m.s.c];
      if (!src || (!src.text && !src.dateKey)) continue;
      const endR = Math.min(m.e.r, scanLimit - 1);
      for (let r = m.s.r; r <= endR; r++) {
        if (!headerGrid[r][m.s.c].text && !headerGrid[r][m.s.c].dateKey) {
          headerGrid[r][m.s.c] = { ...src };
        }
      }
    }
  }

  // Pass 1: Standard detection with explicit Name column header
  let bestExplicit: (SheetHeaderInfo & { score: number }) | null = null;

  for (let r = 0; r < scanLimit; r++) {
    const row = headerGrid[r];
    if (!row) continue;

    let nameCol = -1;
    let bestNameScore = 0;

    for (let c = 0; c < row.length; c++) {
      const nameScore = isNameHeader(row[c].text);
      if (nameScore > bestNameScore) {
        bestNameScore = nameScore;
        nameCol = c;
      }
    }

    if (nameCol === -1) continue;

    // Inspect row r and row r+1 for day columns (handles merged 2-row headers cleanly)
    const sameRowDays = extractDayColumnsFromRow(row, nameCol);
    const nextRow = r + 1 < scanLimit ? headerGrid[r + 1] : null;
    const nextRowDays = nextRow
      ? extractDayColumnsFromRow(nextRow, nameCol)
      : { cols: [], pattern: 'none' as ExcelDayPattern };

    let chosenDays = sameRowDays;
    let effectiveHeaderRow = r;

    if (nextRow && nextRowDays.cols.length > 0) {
      // Check if row r+1 is a sub-header (its name cell is empty, same as row r from vertical merge, or a header keyword)
      const nextNameCell = nextRow[nameCol]?.text ?? '';
      const nextRowIsSubHeader =
        !nextNameCell ||
        normalizeText(nextNameCell) === normalizeText(row[nameCol].text) ||
        isNameHeader(nextNameCell) > 0;

      if (nextRowIsSubHeader) {
        if (sameRowDays.cols.length === 0) {
          chosenDays = nextRowDays;
          effectiveHeaderRow = r + 1;
        } else if (
          nextRowDays.pattern === 'explicit_date' &&
          sameRowDays.pattern !== 'explicit_date'
        ) {
          // Prefer explicit dates from sub-header row (e.g. Row 1: الأحد/الإثنين, Row 2: 29/11, 30/11)
          chosenDays = nextRowDays;
          effectiveHeaderRow = r + 1;
        } else {
          // Keep row r's day columns (e.g. يوم 1, يوم 2) but skip sub-header row r+1
          effectiveHeaderRow = r + 1;
        }
      }
    }

    // Score: rows with day columns strongly beat names-only rows; still allow names-only!
    const score = chosenDays.cols.length * 10 + bestNameScore;

    if (!bestExplicit || score > bestExplicit.score) {
      const dayColIndexSet = new Set<number>(chosenDays.cols.map((d) => d.col));
      const metaRow = headerGrid[effectiveHeaderRow];
      const upperRow = effectiveHeaderRow !== r ? headerGrid[r] : null;
      const { phoneCol, ageCol, extraCols } = extractMetaColumns(
        metaRow,
        upperRow,
        nameCol,
        dayColIndexSet
      );

      bestExplicit = {
        headerRowIndex: effectiveHeaderRow,
        nameCol,
        phoneCol,
        ageCol,
        extraCols,
        dayCols: chosenDays.cols,
        dayPattern: chosenDays.pattern,
        score,
      };
    }
  }

  // If explicit Name header found with day columns, return immediately
  if (bestExplicit && bestExplicit.dayCols.length > 0) {
    const { score: _ignored, ...headerInfo } = bestExplicit;
    return headerInfo;
  }

  // Pass 2 (Fallback): Headerless Name column — look for any row in first 15 rows
  // containing >= 2 day columns, then infer the Name column from the 30 rows below it.
  let bestInferred: (SheetHeaderInfo & { score: number }) | null = null;

  for (let r = 0; r < scanLimit; r++) {
    const row = headerGrid[r];
    if (!row) continue;

    const discovered = extractDayColumnsFromRow(row, -1);
    if (discovered.cols.length < 2) continue;

    const inferredName = inferNameColumnFromData(grid, r, discovered.cols);
    if (!inferredName) continue;

    // Re-extract / filter day columns now that nameCol is known so any serial column
    // before nameCol is excluded from numeric day columns, keeping all days after nameCol.
    let finalDays = discovered;
    if (discovered.pattern === 'numeric_seq') {
      const postNameNumeric = extractSequentialNumericDayCols(row, inferredName.nameCol + 1);
      if (postNameNumeric.length < 2) continue;
      finalDays = { cols: postNameNumeric, pattern: 'numeric_seq' };
    } else {
      const filteredCols = discovered.cols
        .filter((d) => d.col !== inferredName.nameCol)
        .map((d, idx) =>
          discovered.pattern === 'day_number' ? d : { ...d, dayNumber: idx + 1 }
        );
      if (filteredCols.length < 2) continue;
      finalDays = { cols: filteredCols, pattern: discovered.pattern };
    }

    const patternBonus =
      finalDays.pattern === 'explicit_date'
        ? 4
        : finalDays.pattern === 'day_number'
        ? 3
        : finalDays.pattern === 'weekday'
        ? 2
        : 1;
    const score = finalDays.cols.length * 10 + inferredName.validCount + patternBonus;

    if (!bestInferred || score > bestInferred.score) {
      const dayColIndexSet = new Set<number>(finalDays.cols.map((d) => d.col));
      const { phoneCol, ageCol, extraCols } = extractMetaColumns(
        headerGrid[r],
        r > 0 ? headerGrid[r - 1] : null,
        inferredName.nameCol,
        dayColIndexSet
      );

      bestInferred = {
        headerRowIndex: r,
        nameCol: inferredName.nameCol,
        phoneCol,
        ageCol,
        extraCols,
        dayCols: finalDays.cols,
        dayPattern: finalDays.pattern,
        score,
      };
    }
  }

  if (bestInferred) {
    const { score: _ignored, ...headerInfo } = bestInferred;
    return headerInfo;
  }

  // Fallback to explicit names-only sheet if found in Pass 1
  if (bestExplicit) {
    const { score: _ignored, ...headerInfo } = bestExplicit;
    return headerInfo;
  }

  return null;
}

function getFirstNonEmptyRowPreview(grid: GridCell[][]): string {
  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const vals = grid[r]
      .map((c) => c.text)
      .filter((t) => t.trim() !== '')
      .slice(0, 6);
    if (vals.length > 0) {
      return vals.join(' | ');
    }
  }
  return 'ورقة فارغة';
}

function parseSingleWorksheet(
  sheet: XLSX.WorkSheet,
  sheetName: string,
  sheetBranch: { branchKey: ExcelBranchKey; branchLabel: string } | null
): {
  rows: ParsedExcelStudentRow[];
  dayColumns: ExcelDayColumnMeta[];
  dayPattern: ExcelDayPattern;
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
    const topLeft = grid[m.s.r]?.[m.s.c];
    if (!topLeft || !topLeft.text) continue;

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
        if (!grid[r][c].text) {
          grid[r][c] = { ...topLeft };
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

    const rawName = row[header.nameCol]?.text ?? '';
    if (isSummaryOrInvalidStudentName(rawName)) continue;

    const name = cleanDisplayName(rawName);
    const normalizedName = normalizeText(name);

    const rawPhone =
      header.phoneCol !== null ? cleanDisplayName(row[header.phoneCol]?.text ?? '') : '';
    const phone = normalizeDigits(rawPhone);

    // Smart branch detection:
    // 1. Sheet name ("تحت 18" / "فوق 18")
    // 2. Otherwise Age column (> 18 => "فوق 18", <= 18 => "تحت 18"), ignoring non-numeric typos
    let rowBranchKey: ExcelBranchKey = sheetBranch?.branchKey ?? 'general';
    let rowBranchLabel = sheetBranch?.branchLabel ?? '';

    const extraNotes: string[] = [];

    if (header.ageCol !== null) {
      const rawAge = row[header.ageCol]?.text ?? '';
      const numericAge = parseValidAge(rawAge);
      if (numericAge !== null) {
        if (rowBranchKey === 'general') {
          if (numericAge > 18) {
            rowBranchKey = 'over18';
            rowBranchLabel = 'فوق 18';
          } else {
            rowBranchKey = 'under18';
            rowBranchLabel = 'تحت 18';
          }
        } else {
          extraNotes.push(`العمر: ${numericAge}`);
        }
      }
      // Non-numeric typos in Age column (like "ح") are intentionally ignored
    }

    for (const extra of header.extraCols) {
      const val = cleanDisplayName(row[extra.col]?.text ?? '');
      if (!val || val === '-' || val === '—') continue;
      extraNotes.push(extra.prefix ? `${extra.prefix}: ${val}` : val);
    }

    const days = new Map<number, ParsedDayCell>();
    for (const { col, dayNumber } of header.dayCols) {
      const rawText = cleanDisplayName(row[col]?.text ?? '');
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
      branchKey: rowBranchKey,
      branchLabel: rowBranchLabel,
      sheetName,
      days,
    });
  }

  const dayColumns: ExcelDayColumnMeta[] = header.dayCols.map(
    ({ dayNumber, label, explicitDateKey, partialMonthDay }) => ({
      dayNumber,
      label,
      explicitDateKey,
      partialMonthDay,
    })
  );

  return {
    rows,
    dayColumns,
    dayPattern: header.dayPattern,
    detectedLastDay,
    maxDayColumn,
    mergedCellsExpanded,
  };
}

function parsePositiveInviteeCount(rawText: string): number {
  const norm = normalizeText(rawText);
  if (!norm) return 0;
  // Accept pure integer like "3" or "15" or "3 مدعوين" / "5 نقاط"
  const match = norm.match(
    /^(\d{1,5})(?:\s*(?:مصل|مصلي|مصليا|مدعو|مدعوين|مدعوون|صديق|اصدقاء|شخص|اشخاص|نفر|نقطه|نقاط))?$/
  );
  if (!match) return 0;
  const val = Number.parseInt(match[1], 10);
  if (!Number.isFinite(val) || val <= 0 || val > 99999) return 0;
  return val;
}

function isAmbassadorTotalCountHeader(rawHeader: string): boolean {
  const norm = normalizeHeaderText(rawHeader);
  if (!norm) return false;
  if (norm.includes('تسلسل') || norm === 'م' || norm === 'ت' || norm === 'الرقم') return false;
  if (isPhoneHeader(norm) || isAgeHeader(norm)) return false;
  const keywords = [
    'نقاط',
    'النقاط',
    'مدعو',
    'المدعوين',
    'المدعوون',
    'مجموع',
    'المجموع',
    'اجمالي',
    'الاجمالي',
    'العدد',
    'عدد',
    'الاصدقاء',
    'المصلين',
    'الاشخاص',
    'الرصيد',
    'points',
    'total',
    'count',
  ];
  return keywords.some((kw) => norm === kw || norm.includes(kw));
}

function parseAmbassadorWorksheet(
  sheet: XLSX.WorkSheet,
  sheetName: string
): ParsedExcelAmbassadorRow[] | null {
  const { grid, merges } = buildWorksheetGrid(sheet);
  if (grid.length === 0) return null;

  const header = detectHeaderInfo(grid, merges);
  let headerRowIndex = header?.headerRowIndex ?? -1;
  let nameCol = header?.nameCol ?? -1;
  const extraCols = header?.extraCols ?? [];
  const dayCols = header?.dayCols ?? [];
  const dayColSet = new Set<number>(dayCols.map((d) => d.col));

  // Fallback for simple headerless 2-column ambassador sheets (e.g. Name | Count)
  if (nameCol === -1) {
    const inferred = inferNameColumnFromData(grid, -1, []);
    if (!inferred) return null;
    nameCol = inferred.nameCol;
    headerRowIndex = -1;
  }

  // Find explicit total/points column(s) in header row (or row right above it)
  let explicitTotalCol: number | null = null;
  if (headerRowIndex >= 0) {
    const row = grid[headerRowIndex] ?? [];
    const prevRow = headerRowIndex > 0 ? grid[headerRowIndex - 1] : null;
    const colCount = Math.max(row.length, prevRow?.length ?? 0);
    for (let c = 0; c < colCount; c++) {
      if (c === nameCol || dayColSet.has(c)) continue;
      const cellText = row[c]?.text || prevRow?.[c]?.text || '';
      if (isAmbassadorTotalCountHeader(cellText)) {
        explicitTotalCol = c;
        break;
      }
    }
  }

  // If neither day columns nor an explicit total column exist, infer numeric columns after nameCol
  const fallbackNumericCols: number[] = [];
  if (dayCols.length === 0 && explicitTotalCol === null) {
    const dataStart = headerRowIndex + 1;
    const dataEnd = Math.min(grid.length, dataStart + 30);
    let maxCols = 0;
    for (let r = dataStart; r < dataEnd; r++) {
      if (grid[r] && grid[r].length > maxCols) maxCols = grid[r].length;
    }
    const skipColSet = new Set<number>([
      nameCol,
      ...(header?.phoneCol !== null && header?.phoneCol !== undefined ? [header.phoneCol] : []),
      ...(header?.ageCol !== null && header?.ageCol !== undefined ? [header.ageCol] : []),
      ...extraCols.map((e) => e.col),
    ]);

    for (let c = nameCol + 1; c < maxCols; c++) {
      if (skipColSet.has(c)) continue;
      let numericHits = 0;
      for (let r = dataStart; r < dataEnd; r++) {
        if (parsePositiveInviteeCount(grid[r]?.[c]?.text ?? '') > 0) {
          numericHits++;
        }
      }
      if (numericHits > 0) {
        fallbackNumericCols.push(c);
      }
    }
  }

  const rows: ParsedExcelAmbassadorRow[] = [];

  for (let r = headerRowIndex + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;

    const rawName = row[nameCol]?.text ?? '';
    if (isSummaryOrInvalidStudentName(rawName)) continue;

    const name = cleanDisplayName(rawName);
    const normalizedName = normalizeText(name);
    const extraNotes: string[] = [];

    for (const extra of extraCols) {
      const val = cleanDisplayName(row[extra.col]?.text ?? '');
      if (!val || val === '-' || val === '—') continue;
      extraNotes.push(extra.prefix ? `${extra.prefix}: ${val}` : val);
    }

    let totalCount = 0;

    if (dayCols.length > 0) {
      let daySum = 0;
      for (const { col } of dayCols) {
        daySum += parsePositiveInviteeCount(row[col]?.text ?? '');
      }
      if (daySum > 0) {
        totalCount = daySum;
      } else if (explicitTotalCol !== null) {
        totalCount = parsePositiveInviteeCount(row[explicitTotalCol]?.text ?? '');
      }
    } else if (explicitTotalCol !== null) {
      totalCount = parsePositiveInviteeCount(row[explicitTotalCol]?.text ?? '');
    } else if (fallbackNumericCols.length > 0) {
      for (const col of fallbackNumericCols) {
        totalCount += parsePositiveInviteeCount(row[col]?.text ?? '');
      }
    }

    rows.push({
      name,
      normalizedName,
      extraNotes,
      sheetName,
      count: totalCount,
    });
  }

  return rows.length > 0 ? rows : null;
}

// ============================================================================
// Public Entry Point: Parse Excel Workbook File
// ============================================================================

export async function parseExcelWorkbook(file: File): Promise<ParsedExcelWorkbook> {
  const buffer = await file.arrayBuffer();
  // cellStyles: false avoids crashes on mobile/WPS-edited stylesheets; cellDates: true parses Date headers
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellStyles: false,
    cellDates: true,
  });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('ملف الإكسل لا يحتوي على أي أوراق عمل.');
  }

  // Ignore ONLY administrative sheet ("الهيكل العام"); parse "سفير الفجر" separately if present
  const candidateSheets = workbook.SheetNames.filter((name) => !isIgnoredSheetName(name));

  const allRows: ParsedExcelStudentRow[] = [];
  const sheetNamesUsed: string[] = [];
  const dayColumnsMap = new Map<number, ExcelDayColumnMeta>();
  let detectedDayPattern: ExcelDayPattern = 'none';
  let detectedLastDay = 0;
  let maxDayColumn = 0;
  let mergedCellsExpanded = 0;
  let firstRowDiagnostic = '';

  const ambassadorRows: ParsedExcelAmbassadorRow[] = [];
  let ambassadorSheetName: string | null = null;

  for (const sheetName of candidateSheets) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    if (!firstRowDiagnostic) {
      const { grid } = buildWorksheetGrid(sheet);
      firstRowDiagnostic = getFirstNonEmptyRowPreview(grid);
    }

    if (isAmbassadorSheetName(sheetName)) {
      const ambRows = parseAmbassadorWorksheet(sheet, sheetName);
      if (ambRows && ambRows.length > 0) {
        ambassadorSheetName = ambassadorSheetName
          ? `${ambassadorSheetName}، ${sheetName}`
          : sheetName;
        sheetNamesUsed.push(sheetName);
        ambassadorRows.push(...ambRows);
      }
      continue;
    }

    const sheetBranch = detectCompetitionBranchFromSheetName(sheetName);
    const result = parseSingleWorksheet(sheet, sheetName, sheetBranch);
    if (!result || result.rows.length === 0) continue;

    sheetNamesUsed.push(sheetName);
    allRows.push(...result.rows);

    for (const colMeta of result.dayColumns) {
      if (!dayColumnsMap.has(colMeta.dayNumber)) {
        dayColumnsMap.set(colMeta.dayNumber, colMeta);
      }
    }

    if (detectedDayPattern === 'none' && result.dayPattern !== 'none') {
      detectedDayPattern = result.dayPattern;
    }
    if (result.detectedLastDay > detectedLastDay) detectedLastDay = result.detectedLastDay;
    if (result.maxDayColumn > maxDayColumn) maxDayColumn = result.maxDayColumn;
    mergedCellsExpanded += result.mergedCellsExpanded;
  }

  if (allRows.length === 0 && ambassadorRows.length === 0) {
    const sheetsSummary = workbook.SheetNames.join('، ');
    const headerHint = firstRowDiagnostic ? ` — أول صف مقروء: [${firstRowDiagnostic}]` : '';
    throw new Error(
      `لم يُعثر على جدول طلاب صالح (عمود أسماء أو أعمدة أيام حضور). الأوراق الموجودة: (${sheetsSummary})${headerHint}`
    );
  }

  const dayColumns = Array.from(dayColumnsMap.values()).sort(
    (a, b) => a.dayNumber - b.dayNumber
  );

  const isNamesOnly = maxDayColumn === 0;
  const hasExplicitDates = dayColumns.some(
    (c) => Boolean(c.explicitDateKey || c.partialMonthDay)
  );
  const hasCompetitionBranches = allRows.some(
    (r) => r.branchKey === 'under18' || r.branchKey === 'over18'
  );

  const safeDetectedLast = isNamesOnly
    ? 0
    : detectedLastDay > 0
    ? Math.min(detectedLastDay, maxDayColumn)
    : maxDayColumn;

  return {
    fileName: file.name,
    sheetNamesUsed,
    hasCompetitionBranches,
    isNamesOnly,
    hasExplicitDates,
    detectedDayPattern,
    dayColumns,
    rows: allRows,
    detectedLastDay: safeDetectedLast,
    maxDayColumn,
    mergedCellsExpanded,
    ambassadorSheetName,
    ambassadorRows,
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

function resolveDayColumnsToDateKeyMap(
  dayColumns: ExcelDayColumnMeta[],
  startDateKeyInput: string,
  clampedLastDay: number
): Map<number, string> {
  const map = new Map<number, string>();
  if (clampedLastDay <= 0) return map;

  const startDate = parseDateKey(startDateKeyInput) ?? new Date(2026, 10, 29);
  const colMetaByDay = new Map<number, ExcelDayColumnMeta>();
  for (const c of dayColumns) {
    colMetaByDay.set(c.dayNumber, c);
  }

  let inferredYear = startDate.getFullYear();
  let prevPartialMonth: number | null = null;

  for (let d = 1; d <= clampedLastDay; d++) {
    const meta = colMetaByDay.get(d);
    if (meta?.explicitDateKey) {
      map.set(d, meta.explicitDateKey);
      const dt = parseDateKey(meta.explicitDateKey);
      if (dt) {
        inferredYear = dt.getFullYear();
        prevPartialMonth = dt.getMonth() + 1;
      }
      continue;
    }

    if (meta?.partialMonthDay) {
      const { month, day } = meta.partialMonthDay;
      if (prevPartialMonth !== null && month < prevPartialMonth && prevPartialMonth >= 10) {
        inferredYear++;
      }
      const candidate = `${inferredYear}-${pad2(month)}-${pad2(day)}`;
      if (parseDateKey(candidate)) {
        map.set(d, candidate);
        prevPartialMonth = month;
        continue;
      }
    }

    map.set(d, toDateKey(addDays(startDate, d - 1)));
  }

  return map;
}

export function buildExcelPreview(
  parsed: ParsedExcelWorkbook,
  options: ExcelImportOptions
): ExcelPreviewSummary {
  const clampedLastDay = parsed.isNamesOnly
    ? 0
    : Math.max(1, Math.min(Math.trunc(options.lastRecordedDay || 1), parsed.maxDayColumn));

  const dayNumberToDateKey = resolveDayColumnsToDateKeyMap(
    parsed.dayColumns,
    options.startDateKey,
    clampedLastDay
  );

  const resolvedDates = Array.from(dayNumberToDateKey.values()).sort((a, b) => a.localeCompare(b));
  const startDateKey = resolvedDates[0] ?? options.startDateKey;
  const endDateKey =
    resolvedDates.length > 0 ? resolvedDates[resolvedDates.length - 1] : options.startDateKey;

  const students: PreparedExcelStudent[] = [];
  const branchNameIndex = new Map<string, number>();
  let duplicatesMerged = 0;

  for (const row of parsed.rows) {
    const dayStatuses = new Map<number, RecordedStatusValue>();
    if (!parsed.isNamesOnly) {
      for (let dayNum = 1; dayNum <= clampedLastDay; dayNum++) {
        const resolved = resolveDayStatus(row.days.get(dayNum), options);
        if (resolved !== null) {
          dayStatuses.set(dayNum, resolved);
        }
      }
    }

    const dedupeKey = `${row.branchKey}|${row.normalizedName}`;
    const existingIdx = options.mergeDuplicates ? branchNameIndex.get(dedupeKey) : undefined;

    if (existingIdx !== undefined) {
      duplicatesMerged++;
      const target = students[existingIdx];

      if (!target.phone && row.phone) {
        target.phone = row.phone;
      }

      if (row.extraNotes.length > 0) {
        const existingParts = target.note ? target.note.split(' - ') : [];
        for (const extra of row.extraNotes) {
          if (extra && !existingParts.includes(extra)) {
            existingParts.push(extra);
          }
        }
        target.note = existingParts.join(' - ');
      }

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

  // Prepare Ambassadors from "سفير الفجر" sheet (if present)
  const ambassadors: PreparedExcelAmbassador[] = [];
  const ambNameIndex = new Map<string, number>();

  for (const row of parsed.ambassadorRows) {
    const existingIdx = options.mergeDuplicates ? ambNameIndex.get(row.normalizedName) : undefined;
    if (existingIdx !== undefined) {
      const target = ambassadors[existingIdx];
      if (row.extraNotes.length > 0) {
        const parts = target.note ? target.note.split(' - ') : [];
        for (const extra of row.extraNotes) {
          if (extra && !parts.includes(extra)) parts.push(extra);
        }
        target.note = parts.join(' - ');
      }
      target.count += Math.max(0, Math.trunc(row.count));
    } else {
      const preparedAmb: PreparedExcelAmbassador = {
        name: row.name,
        normalizedName: row.normalizedName,
        note: buildStudentNote('', row.extraNotes),
        count: Math.max(0, Math.trunc(row.count)),
      };
      const idx = ambassadors.length;
      ambassadors.push(preparedAmb);
      if (options.mergeDuplicates) {
        ambNameIndex.set(row.normalizedName, idx);
      }
    }
  }

  const ambassadorTotalInvitees = ambassadors.reduce((sum, amb) => sum + amb.count, 0);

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
    isNamesOnly: parsed.isNamesOnly,
    hasExplicitDates: parsed.hasExplicitDates,
    dayNumberToDateKey,
    ambassadors,
    ambassadorCount: ambassadors.length,
    ambassadorTotalInvitees,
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
  const dayToDateKey = preview.dayNumberToDateKey;

  if (saveMode === 'replace') {
    const newStudents: Student[] = [];
    const newAttendance: AttendanceRecord[] = [];
    const affectedDates = new Set<string>();
    const studentIdByNormName = new Map<string, number>();

    preview.students.forEach((item, idx) => {
      const id = idx + 1;
      newStudents.push({
        id,
        name: item.name,
        phone: item.phone,
        note: item.note,
        createdAt: now + idx,
      });
      if (!studentIdByNormName.has(item.normalizedName)) {
        studentIdByNormName.set(item.normalizedName, id);
      }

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

    // Replace ambassadors if workbook included a سفير الفجر sheet; otherwise preserve existing ones
    const hasImportedAmbassadors = preview.ambassadors.length > 0;
    const finalAmbassadors: Ambassador[] = hasImportedAmbassadors
      ? []
      : (existingState.ambassadors ?? []).map((a) => ({ ...a }));

    if (hasImportedAmbassadors) {
      preview.ambassadors.forEach((item, idx) => {
        const id = idx + 1;
        const matchedStudentId = studentIdByNormName.get(item.normalizedName);
        finalAmbassadors.push({
          id,
          name: item.name,
          ...(matchedStudentId !== undefined ? { studentId: matchedStudentId } : {}),
          count: Math.max(0, Math.trunc(item.count)),
          note: item.note,
          createdAt: now + idx,
        });
      });
    }

    return {
      nextState: {
        students: newStudents,
        attendance: newAttendance,
        ambassadors: finalAmbassadors,
      },
      affectedStudents: newStudents,
      affectedDateKeys: Array.from(affectedDates),
      addedStudentsCount: newStudents.length,
      updatedStudentsCount: 0,
      importedRecordsCount: newAttendance.length,
      affectedAmbassadors: hasImportedAmbassadors ? finalAmbassadors : [],
      addedAmbassadorsCount: hasImportedAmbassadors ? finalAmbassadors.length : 0,
      updatedAmbassadorsCount: 0,
    };
  }

  // MERGE MODE: keep all existing students, attendance, ambassadors & ambassadorLogs
  const mergedStudents: Student[] = existingState.students.map((s) => ({ ...s }));
  let nextId = mergedStudents.reduce((max, s) => (s.id > max ? s.id : max), 0) + 1;

  const existingByBranchAndName = new Map<string, number>();
  const existingByName = new Map<string, number>();

  mergedStudents.forEach((s, idx) => {
    const normName = normalizeText(s.name);
    const normNote = normalizeText(s.note);
    if (!existingByName.has(normName)) {
      existingByName.set(normName, idx);
    }
    if (normNote.includes('تحت 18') || normNote.includes('تحت18')) {
      existingByBranchAndName.set(`under18|${normName}`, idx);
    } else if (normNote.includes('فوق 18') || normNote.includes('فوق18')) {
      existingByBranchAndName.set(`over18|${normName}`, idx);
    }
  });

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
        const candidateNote = normalizeText(mergedStudents[candidateIdx].note);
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
        !normalizeText(existing.note).includes(normalizeText(item.branchLabel))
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

  // Merge Ambassadors (direct total count)
  const mergedAmbassadors: Ambassador[] = (existingState.ambassadors ?? []).map((a) => ({ ...a }));
  let nextAmbId = mergedAmbassadors.reduce((max, a) => (a.id > max ? a.id : max), 0) + 1;
  const existingAmbByName = new Map<string, number>();
  mergedAmbassadors.forEach((a, idx) => {
    const norm = normalizeText(a.name);
    if (!existingAmbByName.has(norm)) existingAmbByName.set(norm, idx);
  });

  const affectedAmbassadorsMap = new Map<number, Ambassador>();
  let addedAmbassadorsCount = 0;
  let updatedAmbassadorsCount = 0;

  for (const item of preview.ambassadors) {
    const matchedAmbIdx = existingAmbByName.get(item.normalizedName);
    const matchedStudentIdx = existingByName.get(item.normalizedName);
    const matchedStudentId =
      matchedStudentIdx !== undefined ? mergedStudents[matchedStudentIdx].id : undefined;

    if (matchedAmbIdx !== undefined) {
      const existingAmb = mergedAmbassadors[matchedAmbIdx];
      let changed = false;
      if (!existingAmb.studentId && matchedStudentId !== undefined) {
        existingAmb.studentId = matchedStudentId;
        changed = true;
      }
      if (!existingAmb.note && item.note) {
        existingAmb.note = item.note;
        changed = true;
      }
      if (item.count > 0 && existingAmb.count !== item.count) {
        existingAmb.count = Math.max(0, Math.trunc(item.count));
        changed = true;
      }
      if (changed) {
        affectedAmbassadorsMap.set(existingAmb.id, existingAmb);
        updatedAmbassadorsCount++;
      }
    } else {
      const resolvedAmbId = nextAmbId++;
      const createdAmb: Ambassador = {
        id: resolvedAmbId,
        name: item.name,
        ...(matchedStudentId !== undefined ? { studentId: matchedStudentId } : {}),
        count: Math.max(0, Math.trunc(item.count)),
        note: item.note,
        createdAt: now + addedAmbassadorsCount,
      };
      const newIdx = mergedAmbassadors.length;
      mergedAmbassadors.push(createdAmb);
      affectedAmbassadorsMap.set(createdAmb.id, createdAmb);
      existingAmbByName.set(item.normalizedName, newIdx);
      addedAmbassadorsCount++;
    }
  }

  return {
    nextState: {
      students: mergedStudents,
      attendance: Array.from(attendanceMap.values()),
      ambassadors: mergedAmbassadors,
    },
    affectedStudents: Array.from(affectedStudentsMap.values()),
    affectedDateKeys: Array.from(affectedDates),
    addedStudentsCount,
    updatedStudentsCount,
    importedRecordsCount,
    affectedAmbassadors: Array.from(affectedAmbassadorsMap.values()),
    addedAmbassadorsCount,
    updatedAmbassadorsCount,
  };
}
