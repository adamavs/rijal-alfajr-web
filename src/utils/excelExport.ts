import ExcelJS from 'exceljs';
import {
  Ambassador,
  AttendanceRecord,
  AttendanceStatus,
  MosqueAggregate,
  MosqueGroup,
  Student,
} from '../types';
import { computeAutoSplit, getMosqueSupervisors } from './autoSplit';
import {
  formatArabicFullDate,
  formatArabicMonthYear,
  getMonthDays,
  getTodayDate,
  toDateKey,
} from './dates';
import {
  buildAttendanceIndex,
  buildMorningAdhkarIndex,
  calculateStudentMonthStats,
  getMorningAdhkarFromIndex,
  getRankedMonthStats,
  getStatusFromIndex,
} from './stats';
import { triggerFileDownload } from './storage';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFC2D4E8' } },
  left: { style: 'thin', color: { argb: 'FFC2D4E8' } },
  bottom: { style: 'thin', color: { argb: 'FFC2D4E8' } },
  right: { style: 'thin', color: { argb: 'FFC2D4E8' } },
};

const PRINT_PAGE_SETUP: Partial<ExcelJS.PageSetup> = {
  orientation: 'landscape',
  fitToPage: true,
  fitToWidth: 1,
  fitToHeight: 0,
  paperSize: 9, // A4
  printTitlesRow: '1:3',
  margins: {
    left: 0.3,
    right: 0.3,
    top: 0.4,
    bottom: 0.4,
    header: 0.2,
    footer: 0.2,
  },
};

function getCommitmentColors(commitment: number): { fill: string; font: string } {
  if (commitment >= 80) return { fill: 'FFDCFCE7', font: 'FF15803D' };
  if (commitment >= 50) return { fill: 'FFFEF3C7', font: 'FFB45309' };
  return { fill: 'FFFEE2E2', font: 'FFDC2626' };
}

function applyBannerRows(
  sheet: ExcelJS.Worksheet,
  totalCols: number,
  titleText: string,
  metaText: string
) {
  sheet.mergeCells(1, 1, 1, totalCols);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = titleText;
  titleCell.font = { name: 'Cairo', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B182E' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 34;

  sheet.mergeCells(2, 1, 2, totalCols);
  const metaCell = sheet.getCell(2, 1);
  metaCell.value = metaText;
  metaCell.font = { name: 'Cairo', size: 11, bold: true, color: { argb: 'FF102A52' } };
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF0C7' } };
  metaCell.alignment = { horizontal: 'center', vertical: 'middle' };
  metaCell.border = THIN_BORDER;
  sheet.getRow(2).height = 26;
}

function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, ' ').replace(/\s+/g, ' ').trim() || 'مسجد';
  let candidate = cleaned.slice(0, 31);
  let counter = 2;
  while (usedNames.has(candidate)) {
    const suffix = ` (${counter})`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    counter++;
  }
  usedNames.add(candidate);
  return candidate;
}

function compareExcelStudentRows(
  a: { present: number; adhkar: number; name: string },
  b: { present: number; adhkar: number; name: string },
  useMorningAdhkarTieBreaker: boolean
): number {
  if (b.present !== a.present) return b.present - a.present;
  if (useMorningAdhkarTieBreaker && b.adhkar !== a.adhkar) return b.adhkar - a.adhkar;
  return a.name.localeCompare(b.name, 'ar');
}

function populateMonthlyMatrixSheet(
  sheet: ExcelJS.Worksheet,
  students: Student[],
  attendance: AttendanceRecord[],
  year: number,
  monthIndex: number,
  today: Date,
  titleText: string,
  exportDateLabel: string,
  enableMorningAdhkar: boolean = false,
  enableAutoSplit: boolean = false,
  supervisors: MosqueGroup[] = []
) {
  const todayKey = toDateKey(today);
  const monthNumber = monthIndex + 1;
  const days = getMonthDays(year, monthIndex, todayKey);
  const index = buildAttendanceIndex(attendance);
  const adhkarIndex = enableMorningAdhkar ? buildMorningAdhkarIndex(attendance) : null;
  const autoSplit = computeAutoSplit(students, supervisors, enableAutoSplit);
  const hasGroups = autoSplit.isActive;
  const dayStartCol = hasGroups ? 6 : 5;

  const sheetHeaders = [
    '#',
    'اسم الطالب',
    ...(hasGroups ? ['المشرف'] : []),
    'رقم الجوال',
    'ملاحظة',
    ...days.map((d) => `${d.day}/${monthNumber}\n${d.weekdayShort}`),
    'مجموع الحضور',
    'مجموع الغياب',
    'بعذر / متأخر',
    'الأيام المسجلة',
    'نسبة الالتزام (%)',
    'السلسلة الحالية',
    ...(enableMorningAdhkar ? ['أذكار الصباح'] : []),
  ];

  applyBannerRows(
    sheet,
    sheetHeaders.length,
    titleText,
    `تاريخ التصدير: ${exportDateLabel}  |  عدد الطلاب: ${students.length}`
  );

  const headerRow = sheet.getRow(3);
  headerRow.values = sheetHeaders;
  headerRow.height = 36;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A52' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  sheet.getColumn(1).width = 5;
  sheet.getColumn(2).width = 26;
  if (hasGroups) {
    sheet.getColumn(3).width = 20;
    sheet.getColumn(4).width = 14;
    sheet.getColumn(5).width = 22;
  } else {
    sheet.getColumn(3).width = 14;
    sheet.getColumn(4).width = 22;
  }
  for (let i = 0; i < days.length; i++) {
    sheet.getColumn(dayStartCol + i).width = 7.5;
  }
  const summaryStartCol = dayStartCol + days.length;
  sheet.getColumn(summaryStartCol).width = 11;
  sheet.getColumn(summaryStartCol + 1).width = 11;
  sheet.getColumn(summaryStartCol + 2).width = 11;
  sheet.getColumn(summaryStartCol + 3).width = 11;
  sheet.getColumn(summaryStartCol + 4).width = 13;
  sheet.getColumn(summaryStartCol + 5).width = 12;
  if (enableMorningAdhkar) {
    sheet.getColumn(summaryStartCol + 6).width = 13;
  }

  const dailyPresentTotals = new Array<number>(days.length).fill(0);
  let grandPresent = 0;
  let grandAbsent = 0;
  let grandExcused = 0;
  let grandRecorded = 0;
  let grandAdhkar = 0;

  const preparedRows = students.map((student) => {
    const stats = calculateStudentMonthStats(student, index, year, monthIndex, today);
    grandPresent += stats.present;
    grandAbsent += stats.absent;
    grandExcused += stats.excused;
    grandRecorded += stats.recorded;

    let studentAdhkar = 0;
    if (adhkarIndex) {
      for (const d of days) {
        if (getMorningAdhkarFromIndex(adhkarIndex, student.id, d.dateKey)) {
          studentAdhkar++;
        }
      }
      grandAdhkar += studentAdhkar;
    }

    const statusesForRow: number[] = [];
    const dayLabels: string[] = [];
    days.forEach((d, dIdx) => {
      const st = getStatusFromIndex(index, student.id, d.dateKey);
      statusesForRow.push(st);
      if (st === AttendanceStatus.PRESENT) {
        dailyPresentTotals[dIdx]++;
        dayLabels.push('حاضر');
      } else if (st === AttendanceStatus.ABSENT) {
        dayLabels.push('غائب');
      } else if (st === AttendanceStatus.EXCUSED) {
        dayLabels.push('بعذر');
      } else {
        dayLabels.push('-');
      }
    });

    return {
      student,
      stats,
      studentAdhkar,
      statusesForRow,
      dayLabels,
    };
  });

  preparedRows.sort((a, b) =>
    compareExcelStudentRows(
      { present: a.stats.present, adhkar: a.studentAdhkar, name: a.student.name },
      { present: b.stats.present, adhkar: b.studentAdhkar, name: b.student.name },
      enableMorningAdhkar
    )
  );

  preparedRows.forEach(({ student, stats, studentAdhkar, statusesForRow, dayLabels }, idx) => {
    const supId = hasGroups ? autoSplit.studentToSupervisorId.get(student.id) : undefined;
    const groupLabel = hasGroups
      ? (supId && autoSplit.supervisorById.get(supId)?.name) || ''
      : '';
    const rowValues: (string | number)[] = [
      idx + 1,
      student.name,
      ...(hasGroups ? [groupLabel] : []),
      student.phone || '-',
      student.note || '-',
      ...dayLabels,
      stats.present,
      stats.absent,
      stats.excused,
      stats.recorded,
      `${stats.commitment}%`,
      stats.currentStreak,
    ];
    if (enableMorningAdhkar) {
      rowValues.push(studentAdhkar);
    }

    const row = sheet.addRow(rowValues);
    row.height = 24;

    const noteCol = hasGroups ? 5 : 4;
    row.eachCell((cell, colNumber) => {
      cell.border = THIN_BORDER;
      cell.font = { name: 'Tajawal', size: 10, color: { argb: 'FF0D1B2E' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };

      if (colNumber === 2 || colNumber === noteCol || (hasGroups && colNumber === 3)) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      }
      if (colNumber === 2) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF0D1B2E' } };
      }

      if (colNumber >= dayStartCol && colNumber < summaryStartCol) {
        const st = statusesForRow[colNumber - dayStartCol];
        if (st === AttendanceStatus.PRESENT) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
          cell.font = { name: 'Cairo', size: 9, bold: true, color: { argb: 'FF15803D' } };
        } else if (st === AttendanceStatus.ABSENT) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
          cell.font = { name: 'Cairo', size: 9, bold: true, color: { argb: 'FFDC2626' } };
        } else if (st === AttendanceStatus.EXCUSED) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
          cell.font = { name: 'Cairo', size: 9, bold: true, color: { argb: 'FFB45309' } };
        } else {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
          cell.font = { name: 'Tajawal', size: 9, color: { argb: 'FF94A3B8' } };
        }
      }

      if (colNumber === summaryStartCol) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF15803D' } };
      } else if (colNumber === summaryStartCol + 1) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFDC2626' } };
      } else if (colNumber === summaryStartCol + 2) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
      } else if (colNumber === summaryStartCol + 4) {
        const c = getCommitmentColors(stats.commitment);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.fill } };
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: c.font } };
      } else if (colNumber === summaryStartCol + 5) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB77B0C' } };
      } else if (enableMorningAdhkar && colNumber === summaryStartCol + 6) {
        if (studentAdhkar > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
          cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
        } else {
          cell.font = { name: 'Tajawal', size: 10, color: { argb: 'FF94A3B8' } };
        }
      }
    });
  });

  const overallCommitment =
    grandRecorded > 0 ? Math.floor((grandPresent * 100) / grandRecorded) : 0;

  const totalsRow = sheet.addRow([
    '',
    'الإجمالي',
    ...(hasGroups ? [''] : []),
    '',
    '',
    ...dailyPresentTotals,
    grandPresent,
    grandAbsent,
    grandExcused,
    grandRecorded,
    `${overallCommitment}%`,
    '-',
    ...(enableMorningAdhkar ? [grandAdhkar] : []),
  ]);
  totalsRow.height = 28;
  totalsRow.eachCell((cell, colNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6EFF8' } };
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF102A52' } };
    cell.alignment = {
      horizontal: colNumber === 2 ? 'right' : 'center',
      vertical: 'middle',
    };
    cell.border = THIN_BORDER;
  });

  return { grandPresent, grandAbsent, grandExcused, grandRecorded, overallCommitment };
}

export type ExcelExportScope = 'all' | 'month';

function sanitizeFileSegment(raw: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'رجال_الفجر';
}

function formatDateColHeader(dateKey: string, includeYear: boolean): string {
  const [y, m, d] = dateKey.split('-');
  if (!y || !m || !d) return dateKey;
  return includeYear ? `${d}/${m}/${y}` : `${d}/${m}`;
}

function collectAllRecordedDateKeys(
  students: Student[],
  attendance: AttendanceRecord[],
  includeAdhkarDates: boolean = false
): string[] {
  const validStudentIds = new Set(students.map((s) => s.id));
  const dateSet = new Set<string>();

  for (const rec of attendance) {
    if (!validStudentIds.has(rec.studentId)) continue;
    const isRecordedStatus =
      rec.status === AttendanceStatus.PRESENT ||
      rec.status === AttendanceStatus.ABSENT ||
      rec.status === AttendanceStatus.EXCUSED;
    if (!isRecordedStatus && !(includeAdhkarDates && rec.morningAdhkar)) {
      continue;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(rec.dateKey)) {
      dateSet.add(rec.dateKey);
    }
  }

  return Array.from(dateSet).sort((a, b) => a.localeCompare(b));
}

/**
 * Generates and downloads a single-sheet, RTL, mobile-friendly (NO freeze panes) .xlsx report
 * for a single mosque:
 * - scope = 'all' (default): collects ALL recorded dates across all months/years chronologically
 * - scope = 'month': exports the currently selected month's days
 * Columns: م | اسم الطالب | الفئة / الملاحظة | الجوال | ...days... | أيام الحضور | أيام الغياب | أيام العذر | نسبة الالتزام % [| أذكار الصباح]
 */
export async function exportMonthlyExcel(
  students: Student[],
  attendance: AttendanceRecord[],
  year: number,
  monthIndex: number,
  mosqueName?: string | null,
  scope: ExcelExportScope = 'all',
  enableMorningAdhkar: boolean = false,
  enableAutoSplit: boolean = false,
  supervisors: MosqueGroup[] = []
): Promise<string> {
  const today = getTodayDate();
  const todayKey = toDateKey(today);
  const monthNumber = monthIndex + 1;
  const monthLabel = formatArabicMonthYear(year, monthIndex);
  const exportDateLabel = formatArabicFullDate(today);
  const index = buildAttendanceIndex(attendance);
  const adhkarIndex = enableMorningAdhkar ? buildMorningAdhkarIndex(attendance) : null;
  const autoSplit = computeAutoSplit(students, supervisors, enableAutoSplit);
  const hasGroups = autoSplit.isActive;
  const dayStartCol = hasGroups ? 6 : 5;

  const mosqueLabel = mosqueName?.trim() || 'رجال الفجر';

  const dateKeys: string[] =
    scope === 'month'
      ? getMonthDays(year, monthIndex, todayKey).map((d) => d.dateKey)
      : collectAllRecordedDateKeys(students, attendance, enableMorningAdhkar);

  const firstDateKey = dateKeys[0] ?? null;
  const lastDateKey = dateKeys.length > 0 ? dateKeys[dateKeys.length - 1] : null;
  const spansMultipleYears =
    Boolean(firstDateKey && lastDateKey) &&
    firstDateKey!.slice(0, 4) !== lastDateKey!.slice(0, 4);

  let mainTitle: string;
  if (scope === 'month') {
    mainTitle = `تقرير الحضور الشهري - ${mosqueLabel} (${monthLabel})`;
  } else if (firstDateKey && lastDateKey) {
    mainTitle =
      firstDateKey === lastDateKey
        ? `تقرير الحضور الشامل - ${mosqueLabel} (${firstDateKey})`
        : `تقرير الحضور الشامل - ${mosqueLabel} (من ${firstDateKey} إلى ${lastDateKey})`;
  } else {
    mainTitle = `تقرير الحضور الشامل - ${mosqueLabel}`;
  }

  const metaLine =
    dateKeys.length > 0
      ? `تاريخ التصدير: ${exportDateLabel}  |  عدد الطلاب: ${students.length}  |  عدد الأيام المرصودة: ${dateKeys.length}`
      : `تاريخ التصدير: ${exportDateLabel}  |  عدد الطلاب: ${students.length}  |  لا توجد سجلات حضور مسجلة بعد`;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'رجال الفجر';
  workbook.created = new Date();

  const sheetTitle = scope === 'month' ? 'تقرير الحضور الشهري' : 'تقرير الحضور الشامل';

  // Single Worksheet: strictly RTL, landscape print-ready, NO freeze panes
  const sheet = workbook.addWorksheet(sheetTitle, {
    views: [{ rightToLeft: true }],
    pageSetup: PRINT_PAGE_SETUP,
  });

  const dayHeaders = dateKeys.map((dk) => formatDateColHeader(dk, spansMultipleYears));
  const sheetHeaders = [
    'م',
    'اسم الطالب',
    ...(hasGroups ? ['المشرف'] : []),
    'الفئة / الملاحظة',
    'الجوال',
    ...dayHeaders,
    'أيام الحضور',
    'أيام الغياب',
    'أيام العذر',
    'نسبة الالتزام %',
    ...(enableMorningAdhkar ? ['أذكار الصباح'] : []),
  ];

  applyBannerRows(sheet, sheetHeaders.length, mainTitle, metaLine);

  const headerRow = sheet.getRow(3);
  headerRow.values = sheetHeaders;
  headerRow.height = 32;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A52' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  // Track max lengths for clean auto-fit column widths
  let maxNameLen = 'اسم الطالب'.length;
  let maxGroupLen = 'المشرف'.length;
  let maxNoteLen = 'الفئة / الملاحظة'.length;
  let maxPhoneLen = 'الجوال'.length;

  const dailyPresentTotals = new Array<number>(dateKeys.length).fill(0);
  let grandPresent = 0;
  let grandAbsent = 0;
  let grandExcused = 0;
  let grandRecorded = 0;
  let grandAdhkar = 0;

  const isSingleDayExport = dateKeys.length === 1;
  const summaryStartCol = dayStartCol + dateKeys.length;

  const preparedRows = students.map((student) => {
    const supId = hasGroups ? autoSplit.studentToSupervisorId.get(student.id) : undefined;
    const groupLabel = hasGroups
      ? (supId && autoSplit.supervisorById.get(supId)?.name) || ''
      : '';
    if (student.name.length > maxNameLen) maxNameLen = student.name.length;
    if (hasGroups && groupLabel.length > maxGroupLen) maxGroupLen = groupLabel.length;
    if (student.note.length > maxNoteLen) maxNoteLen = student.note.length;
    if (student.phone.length > maxPhoneLen) maxPhoneLen = student.phone.length;

    let studentPresent = 0;
    let studentAbsent = 0;
    let studentExcused = 0;
    let studentAdhkar = 0;

    const statusesForRow: number[] = [];
    const daySymbols: string[] = [];

    dateKeys.forEach((dk, dIdx) => {
      const st = getStatusFromIndex(index, student.id, dk);
      statusesForRow.push(st);
      if (st === AttendanceStatus.PRESENT) {
        studentPresent++;
        dailyPresentTotals[dIdx]++;
        daySymbols.push('ح');
      } else if (st === AttendanceStatus.ABSENT) {
        studentAbsent++;
        daySymbols.push('غ');
      } else if (st === AttendanceStatus.EXCUSED) {
        studentExcused++;
        daySymbols.push('ع');
      } else {
        daySymbols.push('');
      }
      if (adhkarIndex && getMorningAdhkarFromIndex(adhkarIndex, student.id, dk)) {
        studentAdhkar++;
      }
    });

    const studentRecorded = studentPresent + studentAbsent + studentExcused;
    const commitment =
      studentRecorded > 0 ? Math.floor((studentPresent * 100) / studentRecorded) : 0;

    grandPresent += studentPresent;
    grandAbsent += studentAbsent;
    grandExcused += studentExcused;
    grandRecorded += studentRecorded;
    grandAdhkar += studentAdhkar;

    return {
      student,
      studentPresent,
      studentAbsent,
      studentExcused,
      studentAdhkar,
      commitment,
      statusesForRow,
      daySymbols,
    };
  });

  preparedRows.sort((a, b) =>
    compareExcelStudentRows(
      { present: a.studentPresent, adhkar: a.studentAdhkar, name: a.student.name },
      { present: b.studentPresent, adhkar: b.studentAdhkar, name: b.student.name },
      enableMorningAdhkar
    )
  );

  preparedRows.forEach(
    (
      {
        student,
        studentPresent,
        studentAbsent,
        studentExcused,
        studentAdhkar,
        commitment,
        statusesForRow,
        daySymbols,
      },
      idx
    ) => {
      const supId = hasGroups ? autoSplit.studentToSupervisorId.get(student.id) : undefined;
      const groupLabel = hasGroups
        ? (supId && autoSplit.supervisorById.get(supId)?.name) || ''
        : '';
      const rowValues: (string | number)[] = [
        idx + 1,
        student.name,
        ...(hasGroups ? [groupLabel] : []),
        student.note || '',
        student.phone || '',
        ...daySymbols,
        studentPresent,
        studentAbsent,
        studentExcused,
        `${commitment}%`,
      ];
      if (enableMorningAdhkar) {
        rowValues.push(isSingleDayExport ? (studentAdhkar > 0 ? 'نعم' : 'لا') : studentAdhkar);
      }

      const row = sheet.addRow(rowValues);
      row.height = 24;

      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.border = THIN_BORDER;
        cell.font = { name: 'Tajawal', size: 10, color: { argb: 'FF0D1B2E' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };

        if (colNumber === 2 || colNumber === 3 || (hasGroups && colNumber === 4)) {
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
        }
        if (colNumber === 2) {
          cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF0D1B2E' } };
        }

        if (colNumber >= dayStartCol && colNumber < summaryStartCol) {
          const st = statusesForRow[colNumber - dayStartCol];
          if (st === AttendanceStatus.PRESENT) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
            cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF15803D' } };
          } else if (st === AttendanceStatus.ABSENT) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
            cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFDC2626' } };
          } else if (st === AttendanceStatus.EXCUSED) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
            cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
          } else {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
          }
        }

        if (colNumber === summaryStartCol) {
          cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF15803D' } };
        } else if (colNumber === summaryStartCol + 1) {
          cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFDC2626' } };
        } else if (colNumber === summaryStartCol + 2) {
          cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
        } else if (colNumber === summaryStartCol + 3) {
          const c = getCommitmentColors(commitment);
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.fill } };
          cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: c.font } };
        } else if (enableMorningAdhkar && colNumber === summaryStartCol + 4) {
          if (studentAdhkar > 0) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
            cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
          } else {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
            cell.font = { name: 'Tajawal', size: 10, color: { argb: 'FF94A3B8' } };
          }
        }
      });
    }
  );

  const overallCommitment =
    grandRecorded > 0 ? Math.floor((grandPresent * 100) / grandRecorded) : 0;

  // Bottom Totals Row
  const totalsRow = sheet.addRow([
    '',
    'الإجمالي',
    ...(hasGroups ? [''] : []),
    '',
    '',
    ...dailyPresentTotals,
    grandPresent,
    grandAbsent,
    grandExcused,
    `${overallCommitment}%`,
    ...(enableMorningAdhkar ? [grandAdhkar] : []),
  ]);
  totalsRow.height = 28;
  totalsRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6EFF8' } };
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF102A52' } };
    cell.alignment = {
      horizontal: colNumber === 2 ? 'right' : 'center',
      vertical: 'middle',
    };
    cell.border = THIN_BORDER;
  });

  // Auto-fit column widths so Arabic names & date headers never truncate
  sheet.getColumn(1).width = Math.max(5, String(students.length).length + 3);
  sheet.getColumn(2).width = Math.max(20, Math.min(44, Math.ceil(maxNameLen * 1.15) + 4));
  if (hasGroups) {
    sheet.getColumn(3).width = Math.max(16, Math.min(30, Math.ceil(maxGroupLen * 1.15) + 4));
    sheet.getColumn(4).width = Math.max(16, Math.min(34, Math.ceil(maxNoteLen * 1.1) + 4));
    sheet.getColumn(5).width = Math.max(13, Math.min(20, maxPhoneLen + 3));
  } else {
    sheet.getColumn(3).width = Math.max(16, Math.min(34, Math.ceil(maxNoteLen * 1.1) + 4));
    sheet.getColumn(4).width = Math.max(13, Math.min(20, maxPhoneLen + 3));
  }

  const dayColWidth = spansMultipleYears ? 12 : 8.5;
  for (let i = 0; i < dateKeys.length; i++) {
    sheet.getColumn(dayStartCol + i).width = dayColWidth;
  }

  sheet.getColumn(summaryStartCol).width = 12.5;
  sheet.getColumn(summaryStartCol + 1).width = 12.5;
  sheet.getColumn(summaryStartCol + 2).width = 12.5;
  sheet.getColumn(summaryStartCol + 3).width = 15;
  if (enableMorningAdhkar) {
    sheet.getColumn(summaryStartCol + 4).width = 14;
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  const safeMosque = sanitizeFileSegment(mosqueLabel);
  const monthStr = String(monthNumber).padStart(2, '0');
  const filename =
    scope === 'month'
      ? `تقرير_شهري_${safeMosque}_${year}-${monthStr}.xlsx`
      : `تقرير_شامل_${safeMosque}_${todayKey}.xlsx`;

  triggerFileDownload(blob, filename);
  return filename;
}

/**
 * Super Admin Combined Excel (.xlsx) across ALL mosques:
 * - Sheet 1: ملخص المساجد (all mosques comparison + grand totals)
 * - Sheet 2: تفاصيل طلاب جميع المساجد (all students with mosque name + stats)
 * - Additional sheets: one full monthly daily matrix sheet per mosque
 * Every sheet is strictly RTL, Landscape, fitToWidth: 1, NO freeze panes.
 */
export async function exportAllMosquesExcel(
  aggregates: MosqueAggregate[],
  year: number,
  monthIndex: number
): Promise<string> {
  const today = getTodayDate();
  const todayKey = toDateKey(today);
  const monthNumber = monthIndex + 1;
  const monthLabel = formatArabicMonthYear(year, monthIndex);
  const exportDateLabel = formatArabicFullDate(today);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'رجال الفجر — المشرف العام';
  workbook.created = new Date();

  const usedSheetNames = new Set<string>(['ملخص المساجد', 'تفاصيل طلاب جميع المساجد']);

  // =========================================================================
  // Sheet 1: ملخص المساجد
  // =========================================================================
  const summarySheet = workbook.addWorksheet('ملخص المساجد', {
    views: [{ rightToLeft: true }],
    pageSetup: PRINT_PAGE_SETUP,
  });

  const anyMosqueHasAdhkar = aggregates.some((a) => Boolean(a.mosque.enableMorningAdhkar));
  const monthDaysForAll = getMonthDays(year, monthIndex, todayKey);
  const totalStudentsAll = aggregates.reduce((s, a) => s + a.students.length, 0);
  const summaryHeaders = [
    '#',
    'اسم المسجد',
    'بريد المشرف',
    'عدد الطلاب',
    'حضور اليوم',
    'حضور الشهر',
    'غياب الشهر',
    'بعذر / متأخر',
    'الأيام المسجلة',
    'نسبة الالتزام (%)',
    ...(anyMosqueHasAdhkar ? ['أذكار الصباح'] : []),
  ];

  applyBannerRows(
    summarySheet,
    summaryHeaders.length,
    `التقرير المجمّع لجميع المساجد — رجال الفجر (${monthLabel})`,
    `تاريخ التصدير: ${exportDateLabel}  |  عدد المساجد: ${aggregates.length}  |  إجمالي الطلاب: ${totalStudentsAll}`
  );

  const headerRow1 = summarySheet.getRow(3);
  headerRow1.values = summaryHeaders;
  headerRow1.height = 32;
  headerRow1.eachCell((cell) => {
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A52' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  const summaryWidths = [
    6,
    28,
    24,
    13,
    13,
    13,
    13,
    13,
    14,
    16,
    ...(anyMosqueHasAdhkar ? [14] : []),
  ];
  summaryWidths.forEach((w, i) => {
    summarySheet.getColumn(i + 1).width = w;
  });

  let grandTodayPresent = 0;
  let grandMonthPresent = 0;
  let grandMonthAbsent = 0;
  let grandMonthExcused = 0;
  let grandMonthRecorded = 0;
  let grandMonthAdhkar = 0;

  interface DetailedStudentRow {
    mosqueName: string;
    studentName: string;
    phone: string;
    note: string;
    present: number;
    absent: number;
    excused: number;
    commitment: number;
    currentStreak: number;
    bestStreak: number;
    morningAdhkarEnabled: boolean;
    morningAdhkarCount: number;
  }

  const allStudentRows: DetailedStudentRow[] = [];

  const mosqueSummaryRows = aggregates.map((agg) => {
    const index = buildAttendanceIndex(agg.attendance);
    const hasAdhkar = Boolean(agg.mosque.enableMorningAdhkar);
    const adhkarIndex = hasAdhkar ? buildMorningAdhkarIndex(agg.attendance) : null;
    let presentToday = 0;
    let presentMonth = 0;
    let absentMonth = 0;
    let excusedMonth = 0;
    let recordedMonth = 0;
    let adhkarMonth = 0;

    const ranked = getRankedMonthStats(agg.students, index, year, monthIndex, today);
    for (const st of ranked) {
      if (getStatusFromIndex(index, st.student.id, todayKey) === AttendanceStatus.PRESENT) {
        presentToday++;
      }
      presentMonth += st.present;
      absentMonth += st.absent;
      excusedMonth += st.excused;
      recordedMonth += st.recorded;

      let stuAdhkar = 0;
      if (adhkarIndex) {
        for (const d of monthDaysForAll) {
          if (getMorningAdhkarFromIndex(adhkarIndex, st.student.id, d.dateKey)) {
            stuAdhkar++;
          }
        }
        adhkarMonth += stuAdhkar;
      }

      allStudentRows.push({
        mosqueName: agg.mosque.name,
        studentName: st.student.name,
        phone: st.student.phone || '-',
        note: st.student.note || '-',
        present: st.present,
        absent: st.absent,
        excused: st.excused,
        commitment: st.commitment,
        currentStreak: st.currentStreak,
        bestStreak: st.bestStreak,
        morningAdhkarEnabled: hasAdhkar,
        morningAdhkarCount: stuAdhkar,
      });
    }

    const commitment =
      recordedMonth > 0 ? Math.floor((presentMonth * 100) / recordedMonth) : 0;

    return {
      mosque: agg.mosque,
      studentCount: agg.students.length,
      presentToday,
      presentMonth,
      absentMonth,
      excusedMonth,
      recordedMonth,
      adhkarMonth,
      hasAdhkar,
      commitment,
    };
  });

  mosqueSummaryRows.sort((a, b) => {
    if (b.commitment !== a.commitment) return b.commitment - a.commitment;
    if (b.presentMonth !== a.presentMonth) return b.presentMonth - a.presentMonth;
    return a.mosque.name.localeCompare(b.mosque.name, 'ar');
  });

  mosqueSummaryRows.forEach((m, idx) => {
    grandTodayPresent += m.presentToday;
    grandMonthPresent += m.presentMonth;
    grandMonthAbsent += m.absentMonth;
    grandMonthExcused += m.excusedMonth;
    grandMonthRecorded += m.recordedMonth;
    if (m.hasAdhkar) grandMonthAdhkar += m.adhkarMonth;

    const row = summarySheet.addRow([
      idx + 1,
      m.mosque.name,
      m.mosque.supervisorEmail,
      m.studentCount,
      m.presentToday,
      m.presentMonth,
      m.absentMonth,
      m.excusedMonth,
      m.recordedMonth,
      `${m.commitment}%`,
      ...(anyMosqueHasAdhkar ? [m.hasAdhkar ? m.adhkarMonth : '-'] : []),
    ]);
    row.height = 25;

    row.eachCell((cell, colNumber) => {
      cell.border = THIN_BORDER;
      cell.font = { name: 'Tajawal', size: 10, color: { argb: 'FF0D1B2E' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };

      if (colNumber === 2) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF0D1B2E' } };
      } else if (colNumber === 5 || colNumber === 6) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF15803D' } };
      } else if (colNumber === 7) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFDC2626' } };
      } else if (colNumber === 8) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
      } else if (colNumber === 10) {
        const c = getCommitmentColors(m.commitment);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.fill } };
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: c.font } };
      } else if (anyMosqueHasAdhkar && colNumber === 11 && m.hasAdhkar) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
      }
    });
  });

  const overallCommitmentAll =
    grandMonthRecorded > 0 ? Math.floor((grandMonthPresent * 100) / grandMonthRecorded) : 0;

  const grandRow = summarySheet.addRow([
    '',
    'الإجمالي العام',
    '',
    totalStudentsAll,
    grandTodayPresent,
    grandMonthPresent,
    grandMonthAbsent,
    grandMonthExcused,
    grandMonthRecorded,
    `${overallCommitmentAll}%`,
    ...(anyMosqueHasAdhkar ? [grandMonthAdhkar] : []),
  ]);
  grandRow.height = 28;
  grandRow.eachCell((cell, colNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6EFF8' } };
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF102A52' } };
    cell.alignment = {
      horizontal: colNumber === 2 ? 'right' : 'center',
      vertical: 'middle',
    };
    cell.border = THIN_BORDER;
  });

  // =========================================================================
  // Sheet 2: تفاصيل طلاب جميع المساجد
  // =========================================================================
  const studentsSheet = workbook.addWorksheet('تفاصيل طلاب جميع المساجد', {
    views: [{ rightToLeft: true }],
    pageSetup: PRINT_PAGE_SETUP,
  });

  const detailHeaders = [
    '#',
    'المسجد',
    'اسم الطالب',
    'رقم الجوال',
    'ملاحظة',
    'مجموع الحضور',
    'مجموع الغياب',
    'بعذر / متأخر',
    'نسبة الالتزام (%)',
    'السلسلة الحالية',
    'أطول سلسلة',
    ...(anyMosqueHasAdhkar ? ['أذكار الصباح'] : []),
  ];

  applyBannerRows(
    studentsSheet,
    detailHeaders.length,
    `تفاصيل التزام طلاب جميع المساجد — رجال الفجر (${monthLabel})`,
    `تاريخ التصدير: ${exportDateLabel}  |  إجمالي الطلاب: ${allStudentRows.length}`
  );

  const headerRow2 = studentsSheet.getRow(3);
  headerRow2.values = detailHeaders;
  headerRow2.height = 32;
  headerRow2.eachCell((cell) => {
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A52' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  const detailWidths = [
    6,
    22,
    26,
    15,
    22,
    13,
    13,
    13,
    15,
    13,
    13,
    ...(anyMosqueHasAdhkar ? [14] : []),
  ];
  detailWidths.forEach((w, i) => {
    studentsSheet.getColumn(i + 1).width = w;
  });

  allStudentRows.sort((a, b) =>
    compareExcelStudentRows(
      {
        present: a.present,
        adhkar: a.morningAdhkarEnabled ? a.morningAdhkarCount : -1,
        name: a.studentName,
      },
      {
        present: b.present,
        adhkar: b.morningAdhkarEnabled ? b.morningAdhkarCount : -1,
        name: b.studentName,
      },
      anyMosqueHasAdhkar
    )
  );

  allStudentRows.forEach((s, idx) => {
    const row = studentsSheet.addRow([
      idx + 1,
      s.mosqueName,
      s.studentName,
      s.phone,
      s.note,
      s.present,
      s.absent,
      s.excused,
      `${s.commitment}%`,
      s.currentStreak,
      s.bestStreak,
      ...(anyMosqueHasAdhkar ? [s.morningAdhkarEnabled ? s.morningAdhkarCount : '-'] : []),
    ]);
    row.height = 24;

    row.eachCell((cell, colNumber) => {
      cell.border = THIN_BORDER;
      cell.font = { name: 'Tajawal', size: 10, color: { argb: 'FF0D1B2E' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };

      if (colNumber === 2 || colNumber === 3 || colNumber === 5) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      }
      if (colNumber === 3) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF0D1B2E' } };
      } else if (colNumber === 6) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF15803D' } };
      } else if (colNumber === 7) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFDC2626' } };
      } else if (colNumber === 8) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
      } else if (colNumber === 9) {
        const c = getCommitmentColors(s.commitment);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.fill } };
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: c.font } };
      } else if (colNumber === 10 || colNumber === 11) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB77B0C' } };
      } else if (
        anyMosqueHasAdhkar &&
        colNumber === 12 &&
        s.morningAdhkarEnabled &&
        s.morningAdhkarCount > 0
      ) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
      }
    });
  });

  // =========================================================================
  // Additional Sheets: Full Monthly Daily Matrix for Each Mosque
  // =========================================================================
  aggregates.forEach((agg) => {
    const sheetTitle = sanitizeSheetName(agg.mosque.name, usedSheetNames);
    const mosqueSheet = workbook.addWorksheet(sheetTitle, {
      views: [{ rightToLeft: true }],
      pageSetup: PRINT_PAGE_SETUP,
    });

    populateMonthlyMatrixSheet(
      mosqueSheet,
      agg.students,
      agg.attendance,
      year,
      monthIndex,
      today,
      `تقرير حضور وغياب صلاة الفجر — ${agg.mosque.name} (${monthLabel})`,
      exportDateLabel,
      Boolean(agg.mosque.enableMorningAdhkar),
      Boolean(agg.mosque.enableAutoSplit),
      getMosqueSupervisors(agg.mosque)
    );
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const filename = `rijal_al_fajr_all_mosques_${year}_${monthNumber}.xlsx`;
  triggerFileDownload(blob, filename);
  return filename;
}

/**
 * Standalone single-sheet RTL Excel (.xlsx) export for Ambassadors (سفير الفجر).
 * Strictly horizontal RTL with NO freeze panes:
 * Columns: م | اسم السفير | الملاحظة | مجموع المدعوين + bottom totals row.
 */
export async function exportAmbassadorsExcel(
  ambassadors: Ambassador[],
  mosqueName?: string | null
): Promise<string> {
  const today = getTodayDate();
  const todayKey = toDateKey(today);
  const exportDateLabel = formatArabicFullDate(today);
  const mosqueLabel = mosqueName?.trim() || 'رجال الفجر';

  const ranked = [...ambassadors]
    .map((amb) => ({
      amb,
      count:
        typeof amb.count === 'number' && Number.isFinite(amb.count)
          ? Math.max(0, Math.trunc(amb.count))
          : 0,
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.amb.name.localeCompare(b.amb.name, 'ar');
    });

  const grandTotal = ranked.reduce((s, r) => s + r.count, 0);

  const mainTitle = `كشف سفراء الفجر - ${mosqueLabel}`;
  const metaLine = `تاريخ التصدير: ${exportDateLabel}  |  عدد السفراء: ${ranked.length}  |  إجمالي المدعوين: ${grandTotal}`;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'رجال الفجر';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('سفير الفجر', {
    views: [{ rightToLeft: true }],
    pageSetup: PRINT_PAGE_SETUP,
  });

  const sheetHeaders = ['م', 'اسم السفير', 'الملاحظة', 'مجموع المدعوين'];

  applyBannerRows(sheet, sheetHeaders.length, mainTitle, metaLine);

  const headerRow = sheet.getRow(3);
  headerRow.values = sheetHeaders;
  headerRow.height = 32;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A52' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  let maxNameLen = 'اسم السفير'.length;
  let maxNoteLen = 'الملاحظة'.length;

  ranked.forEach((item, idx) => {
    const note = item.amb.note ?? '';
    if (item.amb.name.length > maxNameLen) maxNameLen = item.amb.name.length;
    if (note.length > maxNoteLen) maxNoteLen = note.length;

    const row = sheet.addRow([idx + 1, item.amb.name, note, item.count]);
    row.height = 24;

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.border = THIN_BORDER;
      cell.font = { name: 'Tajawal', size: 10, color: { argb: 'FF0D1B2E' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };

      if (colNumber === 2 || colNumber === 3) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      }
      if (colNumber === 2) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF0D1B2E' } };
      } else if (colNumber === 4) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
      }
    });
  });

  const totalsRow = sheet.addRow(['', 'الإجمالي', '', grandTotal]);
  totalsRow.height = 28;
  totalsRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6EFF8' } };
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF102A52' } };
    cell.alignment = {
      horizontal: colNumber === 2 ? 'right' : 'center',
      vertical: 'middle',
    };
    cell.border = THIN_BORDER;
  });

  sheet.getColumn(1).width = Math.max(6, String(ranked.length).length + 3);
  sheet.getColumn(2).width = Math.max(22, Math.min(44, Math.ceil(maxNameLen * 1.15) + 4));
  sheet.getColumn(3).width = Math.max(18, Math.min(36, Math.ceil(maxNoteLen * 1.1) + 4));
  sheet.getColumn(4).width = 18;

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  const safeMosque = sanitizeFileSegment(mosqueLabel);
  const filename = `سفراء_الفجر_${safeMosque}_${todayKey}.xlsx`;
  triggerFileDownload(blob, filename);
  return filename;
}
