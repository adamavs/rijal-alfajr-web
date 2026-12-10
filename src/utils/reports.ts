import { Ambassador, AttendanceRecord, AttendanceStatus, Student } from '../types';
import {
  formatArabicFullDate,
  formatArabicMonthYear,
  getMonthDays,
  getTodayDate,
  toDateKey,
} from './dates';
import {
  buildAttendanceIndex,
  calculateCurrentStreak,
  calculateStudentMonthStats,
  getStatusFromIndex,
} from './stats';
import { triggerFileDownload } from './storage';

/**
 * Generates formatted Arabic WhatsApp daily attendance report
 */
export function buildWhatsAppDailyReport(
  students: Student[],
  attendance: AttendanceRecord[],
  targetDate: Date = getTodayDate(),
  mosqueName?: string | null
): string {
  const dateKey = toDateKey(targetDate);
  const index = buildAttendanceIndex(attendance);

  const presentList: { name: string; streak: number }[] = [];
  const excusedList: string[] = [];
  const absentList: string[] = [];
  const unrecordedList: string[] = [];

  for (const student of students) {
    const status = getStatusFromIndex(index, student.id, dateKey);
    if (status === AttendanceStatus.PRESENT) {
      const streak = calculateCurrentStreak(index.get(student.id), targetDate);
      presentList.push({ name: student.name, streak });
    } else if (status === AttendanceStatus.EXCUSED) {
      excusedList.push(student.name);
    } else if (status === AttendanceStatus.ABSENT) {
      absentList.push(student.name);
    } else {
      unrecordedList.push(student.name);
    }
  }

  const total = students.length;
  const percentage = total > 0 ? Math.floor((presentList.length * 100) / total) : 0;
  const fullDate = formatArabicFullDate(targetDate);
  const titleScope = mosqueName?.trim()
    ? `رجال الفجر — ${mosqueName.trim()}`
    : 'رجال الفجر';

  const lines: string[] = [
    `🌙 *تقرير حضور صلاة الفجر — ${titleScope}*`,
    `📅 ${fullDate}`,
    '━━━━━━━━━━━━━━━━━━━━',
    `📊 *الملخص:* حاضر ${presentList.length} من ${total} (${percentage}%)`,
    `✅ حاضر: ${presentList.length}  |  🟡 بعذر: ${excusedList.length}  |  ❌ غائب: ${absentList.length}  |  ⚪ لم يُسجّل: ${unrecordedList.length}`,
  ];

  if (presentList.length > 0) {
    lines.push('', `✅ *الحاضرون (${presentList.length}):*`);
    presentList.forEach((item, i) => {
      const streakTag = item.streak >= 2 ? ` 🔥 (${item.streak} أيام)` : '';
      lines.push(`${i + 1}. ${item.name}${streakTag}`);
    });
  }

  if (excusedList.length > 0) {
    lines.push('', `🟡 *بعذر / متأخر (${excusedList.length}):*`);
    excusedList.forEach((name, i) => {
      lines.push(`${i + 1}. ${name}`);
    });
  }

  if (absentList.length > 0) {
    lines.push('', `❌ *الغائبون (${absentList.length}):*`);
    absentList.forEach((name, i) => {
      lines.push(`${i + 1}. ${name}`);
    });
  }

  if (unrecordedList.length > 0) {
    lines.push('', `⚪ *لم يُسجّل (${unrecordedList.length}):*`);
    unrecordedList.forEach((name, i) => {
      lines.push(`${i + 1}. ${name}`);
    });
  }

  lines.push(
    '',
    '━━━━━━━━━━━━━━━━━━━━',
    '✨ «مَن صلَّى الصُّبحَ فهو في ذِمَّةِ الله» — بارك الله في همتكم وثباتكم 🤲'
  );

  return lines.join('\n');
}

/**
 * Generates formatted Arabic WhatsApp ranking report for Ambassadors (سفير الفجر)
 */
export function buildWhatsAppAmbassadorsReport(
  ambassadors: Ambassador[],
  mosqueName?: string | null
): string {
  const titleScope = mosqueName?.trim()
    ? `رجال الفجر — ${mosqueName.trim()}`
    : 'رجال الفجر';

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

  const grandTotal = ranked.reduce((sum, item) => sum + item.count, 0);

  const lines: string[] = [
    `⭐ *ترتيب سفراء الفجر — ${titleScope}*`,
    '━━━━━━━━━━━━━━━━━━━━',
    `👥 *عدد السفراء:* ${ranked.length}`,
    `🌟 *إجمالي المدعوين في المسجد:* ${grandTotal} مصلٍّ`,
  ];

  if (ranked.length > 0) {
    lines.push('', '🏆 *قائمة سفراء الفجر:*');
    ranked.forEach((item, idx) => {
      const rankPrefix =
        idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`;
      lines.push(`${rankPrefix} ${item.amb.name} — *${item.count}* مدعو`);
    });
  }

  lines.push(
    '',
    '━━━━━━━━━━━━━━━━━━━━',
    '✨ «مَن دَلَّ على خيرٍ فله مثلُ أجرِ فاعلِه» — جزاكم الله خيراً على همتكم في الدعوة لصلاة الفجر 🤲'
  );

  return lines.join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function shareOrCopyReport(text: string): Promise<'shared' | 'copied' | 'failed'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: 'تقرير حضور صلاة الفجر — رجال الفجر',
        text,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
      // Fall back to copy
    }
  }

  const copied = await copyTextToClipboard(text);
  return copied ? 'copied' : 'failed';
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Export monthly attendance table as UTF-8 CSV with BOM (\uFEFF)
 */
export function exportMonthlyCsv(
  students: Student[],
  attendance: AttendanceRecord[],
  year: number,
  monthIndex: number,
  mosqueName?: string | null
): string {
  const today = getTodayDate();
  const todayKey = toDateKey(today);
  const days = getMonthDays(year, monthIndex, todayKey);
  const index = buildAttendanceIndex(attendance);
  const monthNumber = monthIndex + 1;
  const titleScope = mosqueName?.trim()
    ? `رجال الفجر — ${mosqueName.trim()}`
    : 'رجال الفجر';

  const header = [
    '#',
    'اسم الطالب',
    'رقم الجوال',
    'ملاحظة',
    ...days.map((d) => `${d.day}/${monthNumber} (${d.weekdayShort})`),
    'مجموع الحضور',
    'مجموع الغياب',
    'بعذر / متأخر',
    'الأيام المسجلة',
    'نسبة الالتزام (%)',
    'السلسلة الحالية',
  ];

  const rows: string[][] = [
    [`تقرير حضور وغياب صلاة الفجر — ${titleScope} (${formatArabicMonthYear(year, monthIndex)})`],
    header,
  ];

  const dailyPresentTotals = new Array<number>(days.length).fill(0);
  let totalPresent = 0;
  let totalAbsent = 0;
  let totalExcused = 0;
  let totalRecorded = 0;

  students.forEach((student, idx) => {
    const stats = calculateStudentMonthStats(student, index, year, monthIndex, today);
    totalPresent += stats.present;
    totalAbsent += stats.absent;
    totalExcused += stats.excused;
    totalRecorded += stats.recorded;

    const dayCells = days.map((d, dIdx) => {
      const status = getStatusFromIndex(index, student.id, d.dateKey);
      if (status === AttendanceStatus.PRESENT) {
        dailyPresentTotals[dIdx]++;
        return 'حاضر';
      }
      if (status === AttendanceStatus.ABSENT) return 'غائب';
      if (status === AttendanceStatus.EXCUSED) return 'بعذر';
      return '-';
    });

    rows.push([
      String(idx + 1),
      student.name,
      student.phone || '',
      student.note || '',
      ...dayCells,
      String(stats.present),
      String(stats.absent),
      String(stats.excused),
      String(stats.recorded),
      `${stats.commitment}%`,
      String(stats.currentStreak),
    ]);
  });

  const overallCommitment =
    totalRecorded > 0 ? Math.floor((totalPresent * 100) / totalRecorded) : 0;

  rows.push([
    '',
    'الإجمالي',
    '',
    '',
    ...dailyPresentTotals.map(String),
    String(totalPresent),
    String(totalAbsent),
    String(totalExcused),
    String(totalRecorded),
    `${overallCommitment}%`,
    '',
  ]);

  const csvBody = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8' });
  const filename = `rijal_al_fajr_${year}_${monthNumber}.csv`;
  triggerFileDownload(blob, filename);
  return filename;
}
