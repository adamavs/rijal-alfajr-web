import ExcelJS from 'exceljs';
import { AttendanceRecord, AttendanceStatus, MosqueAggregate, Student } from '../types';
import {
  formatArabicFullDate,
  formatArabicMonthYear,
  getMonthDays,
  getTodayDate,
  toDateKey,
} from './dates';
import {
  buildAttendanceIndex,
  calculateStudentMonthStats,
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

function populateMonthlyMatrixSheet(
  sheet: ExcelJS.Worksheet,
  students: Student[],
  attendance: AttendanceRecord[],
  year: number,
  monthIndex: number,
  today: Date,
  titleText: string,
  exportDateLabel: string
) {
  const todayKey = toDateKey(today);
  const monthNumber = monthIndex + 1;
  const days = getMonthDays(year, monthIndex, todayKey);
  const index = buildAttendanceIndex(attendance);

  const sheetHeaders = [
    '#',
    'اسم الطالب',
    'رقم الجوال',
    'ملاحظة',
    ...days.map((d) => `${d.day}/${monthNumber}\n${d.weekdayShort}`),
    'مجموع الحضور',
    'مجموع الغياب',
    'بعذر / متأخر',
    'الأيام المسجلة',
    'نسبة الالتزام (%)',
    'السلسلة الحالية',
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
  sheet.getColumn(3).width = 14;
  sheet.getColumn(4).width = 22;
  for (let i = 0; i < days.length; i++) {
    sheet.getColumn(5 + i).width = 7.5;
  }
  const summaryStartCol = 5 + days.length;
  sheet.getColumn(summaryStartCol).width = 11;
  sheet.getColumn(summaryStartCol + 1).width = 11;
  sheet.getColumn(summaryStartCol + 2).width = 11;
  sheet.getColumn(summaryStartCol + 3).width = 11;
  sheet.getColumn(summaryStartCol + 4).width = 13;
  sheet.getColumn(summaryStartCol + 5).width = 12;

  const dailyPresentTotals = new Array<number>(days.length).fill(0);
  let grandPresent = 0;
  let grandAbsent = 0;
  let grandExcused = 0;
  let grandRecorded = 0;

  students.forEach((student, idx) => {
    const stats = calculateStudentMonthStats(student, index, year, monthIndex, today);
    grandPresent += stats.present;
    grandAbsent += stats.absent;
    grandExcused += stats.excused;
    grandRecorded += stats.recorded;

    const rowValues: (string | number)[] = [
      idx + 1,
      student.name,
      student.phone || '-',
      student.note || '-',
    ];

    const statusesForRow: number[] = [];
    days.forEach((d, dIdx) => {
      const st = getStatusFromIndex(index, student.id, d.dateKey);
      statusesForRow.push(st);
      if (st === AttendanceStatus.PRESENT) {
        dailyPresentTotals[dIdx]++;
        rowValues.push('حاضر');
      } else if (st === AttendanceStatus.ABSENT) {
        rowValues.push('غائب');
      } else if (st === AttendanceStatus.EXCUSED) {
        rowValues.push('بعذر');
      } else {
        rowValues.push('-');
      }
    });

    rowValues.push(
      stats.present,
      stats.absent,
      stats.excused,
      stats.recorded,
      `${stats.commitment}%`,
      stats.currentStreak
    );

    const row = sheet.addRow(rowValues);
    row.height = 24;

    row.eachCell((cell, colNumber) => {
      cell.border = THIN_BORDER;
      cell.font = { name: 'Tajawal', size: 10, color: { argb: 'FF0D1B2E' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };

      if (colNumber === 2 || colNumber === 4) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      }
      if (colNumber === 2) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF0D1B2E' } };
      }

      if (colNumber >= 5 && colNumber < summaryStartCol) {
        const st = statusesForRow[colNumber - 5];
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
      }
    });
  });

  const overallCommitment =
    grandRecorded > 0 ? Math.floor((grandPresent * 100) / grandRecorded) : 0;

  const totalsRow = sheet.addRow([
    '',
    'الإجمالي',
    '',
    '',
    ...dailyPresentTotals,
    grandPresent,
    grandAbsent,
    grandExcused,
    grandRecorded,
    `${overallCommitment}%`,
    '-',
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

/**
 * Generates and downloads a print-ready styled .xlsx workbook for a single mosque:
 * - Two RTL worksheets, NO freeze panes
 * - Landscape print layout, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:3'
 */
export async function exportMonthlyExcel(
  students: Student[],
  attendance: AttendanceRecord[],
  year: number,
  monthIndex: number,
  mosqueName?: string | null
): Promise<string> {
  const today = getTodayDate();
  const monthNumber = monthIndex + 1;
  const monthLabel = formatArabicMonthYear(year, monthIndex);
  const exportDateLabel = formatArabicFullDate(today);
  const index = buildAttendanceIndex(attendance);

  const scopeTitle = mosqueName?.trim()
    ? `رجال الفجر — ${mosqueName.trim()}`
    : 'رجال الفجر';
  const mainTitle = `تقرير حضور وغياب صلاة الفجر — ${scopeTitle} (${monthLabel})`;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'رجال الفجر';
  workbook.created = new Date();

  // Sheet 1: جدول الحضور الشهري (RTL, landscape, NO freeze panes)
  const sheet1 = workbook.addWorksheet('جدول الحضور الشهري', {
    views: [{ rightToLeft: true }],
    pageSetup: PRINT_PAGE_SETUP,
  });

  const totals = populateMonthlyMatrixSheet(
    sheet1,
    students,
    attendance,
    year,
    monthIndex,
    today,
    mainTitle,
    exportDateLabel
  );

  // Sheet 2: ملخص الطلاب والإحصائيات (RTL, landscape, NO freeze panes)
  const sheet2 = workbook.addWorksheet('ملخص الطلاب والإحصائيات', {
    views: [{ rightToLeft: true }],
    pageSetup: PRINT_PAGE_SETUP,
  });

  const sheet2Headers = [
    'الترتيب',
    'اسم الطالب',
    'رقم الجوال',
    'ملاحظة',
    'مجموع الحضور',
    'مجموع الغياب',
    'بعذر / متأخر',
    'نسبة الالتزام (%)',
    'السلسلة الحالية',
    'أطول سلسلة',
  ];

  applyBannerRows(
    sheet2,
    sheet2Headers.length,
    mainTitle,
    `تاريخ التصدير: ${exportDateLabel}  |  عدد الطلاب: ${students.length}`
  );

  const headerRow2 = sheet2.getRow(3);
  headerRow2.values = sheet2Headers;
  headerRow2.height = 32;
  headerRow2.eachCell((cell) => {
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A52' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  const colWidths2 = [10, 28, 16, 26, 14, 14, 14, 16, 14, 14];
  colWidths2.forEach((w, idx) => {
    sheet2.getColumn(idx + 1).width = w;
  });

  const rankedStats = getRankedMonthStats(students, index, year, monthIndex, today);
  let maxCurrentStreak = 0;
  let maxBestStreak = 0;

  rankedStats.forEach((item, idx) => {
    if (item.currentStreak > maxCurrentStreak) maxCurrentStreak = item.currentStreak;
    if (item.bestStreak > maxBestStreak) maxBestStreak = item.bestStreak;

    const row = sheet2.addRow([
      idx + 1,
      item.student.name,
      item.student.phone || '-',
      item.student.note || '-',
      item.present,
      item.absent,
      item.excused,
      `${item.commitment}%`,
      item.currentStreak,
      item.bestStreak,
    ]);
    row.height = 24;

    row.eachCell((cell, colNumber) => {
      cell.border = THIN_BORDER;
      cell.font = { name: 'Tajawal', size: 10, color: { argb: 'FF0D1B2E' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };

      if (colNumber === 2 || colNumber === 4) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      }
      if (colNumber === 1 || colNumber === 2) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF0D1B2E' } };
      }
      if (colNumber === 5) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF15803D' } };
      } else if (colNumber === 6) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFDC2626' } };
      } else if (colNumber === 7) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB45309' } };
      } else if (colNumber === 8) {
        const c = getCommitmentColors(item.commitment);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.fill } };
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: c.font } };
      } else if (colNumber === 9 || colNumber === 10) {
        cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFB77B0C' } };
      }
    });
  });

  const summaryRow2 = sheet2.addRow([
    '',
    'الإجمالي',
    '',
    '',
    totals.grandPresent,
    totals.grandAbsent,
    totals.grandExcused,
    `${totals.overallCommitment}%`,
    maxCurrentStreak,
    maxBestStreak,
  ]);
  summaryRow2.height = 28;
  summaryRow2.eachCell((cell, colNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6EFF8' } };
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF102A52' } };
    cell.alignment = {
      horizontal: colNumber === 2 ? 'right' : 'center',
      vertical: 'middle',
    };
    cell.border = THIN_BORDER;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const filename = `rijal_al_fajr_${year}_${monthNumber}.xlsx`;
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

  const summaryWidths = [6, 28, 24, 13, 13, 13, 13, 13, 14, 16];
  summaryWidths.forEach((w, i) => {
    summarySheet.getColumn(i + 1).width = w;
  });

  let grandTodayPresent = 0;
  let grandMonthPresent = 0;
  let grandMonthAbsent = 0;
  let grandMonthExcused = 0;
  let grandMonthRecorded = 0;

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
  }

  const allStudentRows: DetailedStudentRow[] = [];

  const mosqueSummaryRows = aggregates.map((agg) => {
    const index = buildAttendanceIndex(agg.attendance);
    let presentToday = 0;
    let presentMonth = 0;
    let absentMonth = 0;
    let excusedMonth = 0;
    let recordedMonth = 0;

    const ranked = getRankedMonthStats(agg.students, index, year, monthIndex, today);
    for (const st of ranked) {
      if (getStatusFromIndex(index, st.student.id, todayKey) === AttendanceStatus.PRESENT) {
        presentToday++;
      }
      presentMonth += st.present;
      absentMonth += st.absent;
      excusedMonth += st.excused;
      recordedMonth += st.recorded;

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

  const detailWidths = [6, 22, 26, 15, 22, 13, 13, 13, 15, 13, 13];
  detailWidths.forEach((w, i) => {
    studentsSheet.getColumn(i + 1).width = w;
  });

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
      exportDateLabel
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
