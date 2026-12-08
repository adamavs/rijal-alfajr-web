import ExcelJS from 'exceljs';
import { AttendanceRecord, AttendanceStatus, Student } from '../types';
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

function getCommitmentColors(commitment: number): { fill: string; font: string } {
  if (commitment >= 80) return { fill: 'FFDCFCE7', font: 'FF15803D' };
  if (commitment >= 50) return { fill: 'FFFEF3C7', font: 'FFB45309' };
  return { fill: 'FFFEE2E2', font: 'FFDC2626' };
}

function applyBannerRows(
  sheet: ExcelJS.Worksheet,
  totalCols: number,
  monthLabel: string,
  exportDateLabel: string,
  studentCount: number
) {
  // Row 1: Main Title merged across full width
  sheet.mergeCells(1, 1, 1, totalCols);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = `تقرير حضور وغياب صلاة الفجر — رجال الفجر (${monthLabel})`;
  titleCell.font = { name: 'Cairo', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B182E' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 34;

  // Row 2: Export Metadata merged across full width
  sheet.mergeCells(2, 1, 2, totalCols);
  const metaCell = sheet.getCell(2, 1);
  metaCell.value = `تاريخ التصدير: ${exportDateLabel}  |  عدد الطلاب: ${studentCount}`;
  metaCell.font = { name: 'Cairo', size: 11, bold: true, color: { argb: 'FF102A52' } };
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF0C7' } };
  metaCell.alignment = { horizontal: 'center', vertical: 'middle' };
  metaCell.border = THIN_BORDER;
  sheet.getRow(2).height = 26;
}

/**
 * Generates and downloads a print-ready styled .xlsx workbook matching all exact specs:
 * - Two RTL worksheets, NO freeze panes
 * - Landscape print layout, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:3'
 */
export async function exportMonthlyExcel(
  students: Student[],
  attendance: AttendanceRecord[],
  year: number,
  monthIndex: number
): Promise<string> {
  const today = getTodayDate();
  const todayKey = toDateKey(today);
  const monthNumber = monthIndex + 1;
  const monthLabel = formatArabicMonthYear(year, monthIndex);
  const exportDateLabel = formatArabicFullDate(today);
  const days = getMonthDays(year, monthIndex, todayKey);
  const index = buildAttendanceIndex(attendance);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'رجال الفجر';
  workbook.created = new Date();

  // =========================================================================
  // Sheet 1: جدول الحضور الشهري
  // =========================================================================
  const sheet1 = workbook.addWorksheet('جدول الحضور الشهري', {
    views: [{ rightToLeft: true }],
    pageSetup: {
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
    },
  });

  const sheet1Headers = [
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

  const totalCols1 = sheet1Headers.length;
  applyBannerRows(sheet1, totalCols1, monthLabel, exportDateLabel, students.length);

  // Row 3: Column Headers
  const headerRow1 = sheet1.getRow(3);
  headerRow1.values = sheet1Headers;
  headerRow1.height = 36;
  headerRow1.eachCell((cell) => {
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A52' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  // Set balanced column widths
  sheet1.getColumn(1).width = 5;
  sheet1.getColumn(2).width = 26;
  sheet1.getColumn(3).width = 14;
  sheet1.getColumn(4).width = 22;
  for (let i = 0; i < days.length; i++) {
    sheet1.getColumn(5 + i).width = 7.5;
  }
  const summaryStartCol = 5 + days.length;
  sheet1.getColumn(summaryStartCol).width = 11;
  sheet1.getColumn(summaryStartCol + 1).width = 11;
  sheet1.getColumn(summaryStartCol + 2).width = 11;
  sheet1.getColumn(summaryStartCol + 3).width = 11;
  sheet1.getColumn(summaryStartCol + 4).width = 13;
  sheet1.getColumn(summaryStartCol + 5).width = 12;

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

    const row = sheet1.addRow(rowValues);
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

      // Day columns color coding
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

      // Summary columns styling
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

  // Grand Totals row
  const overallCommitment =
    grandRecorded > 0 ? Math.floor((grandPresent * 100) / grandRecorded) : 0;

  const totalsRowValues: (string | number)[] = [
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
  ];

  const totalsRow1 = sheet1.addRow(totalsRowValues);
  totalsRow1.height = 28;
  totalsRow1.eachCell((cell, colNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6EFF8' } };
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: 'FF102A52' } };
    cell.alignment = {
      horizontal: colNumber === 2 ? 'right' : 'center',
      vertical: 'middle',
    };
    cell.border = THIN_BORDER;
  });

  // =========================================================================
  // Sheet 2: ملخص الطلاب والإحصائيات
  // =========================================================================
  const sheet2 = workbook.addWorksheet('ملخص الطلاب والإحصائيات', {
    views: [{ rightToLeft: true }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
      printTitlesRow: '1:3',
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.45,
        bottom: 0.45,
        header: 0.25,
        footer: 0.25,
      },
    },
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

  applyBannerRows(sheet2, sheet2Headers.length, monthLabel, exportDateLabel, students.length);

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
    grandPresent,
    grandAbsent,
    grandExcused,
    `${overallCommitment}%`,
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
