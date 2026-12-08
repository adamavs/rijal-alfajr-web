export const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

export const ARABIC_WEEKDAYS_FULL = [
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

export const ARABIC_WEEKDAYS_SHORT = [
  'أحد',
  'إثن',
  'ثلا',
  'أرب',
  'خمي',
  'جمع',
  'سبت',
] as const;

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function getTodayDate(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function getTodayKey(): string {
  return toDateKey(getTodayDate());
}

export function parseDateKey(dateKey: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [yStr, mStr, dStr] = dateKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    return null;
  }
  return dt;
}

export function isValidDateKey(dateKey: string): boolean {
  return parseDateKey(dateKey) !== null;
}

export function addDays(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
}

export function dateKeyToDayNumber(dateKey: string): number {
  const dt = parseDateKey(dateKey);
  if (!dt) return NaN;
  return Math.floor(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()) / 86_400_000);
}

export function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export interface MonthDayInfo {
  day: number;
  dateKey: string;
  weekdayShort: string;
  weekdayFull: string;
  isFriday: boolean;
  isToday: boolean;
}

export function getMonthDays(year: number, monthIndex: number, todayKey: string): MonthDayInfo[] {
  const total = getDaysInMonth(year, monthIndex);
  const days: MonthDayInfo[] = [];
  for (let d = 1; d <= total; d++) {
    const dt = new Date(year, monthIndex, d);
    const wd = dt.getDay();
    const dateKey = toDateKey(dt);
    days.push({
      day: d,
      dateKey,
      weekdayShort: ARABIC_WEEKDAYS_SHORT[wd],
      weekdayFull: ARABIC_WEEKDAYS_FULL[wd],
      isFriday: wd === 5,
      isToday: dateKey === todayKey,
    });
  }
  return days;
}

export function formatArabicFullDate(date: Date): string {
  const weekday = ARABIC_WEEKDAYS_FULL[date.getDay()];
  const day = date.getDate();
  const month = ARABIC_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `${weekday}، ${day} ${month} ${year}`;
}

export function formatArabicMonthYear(year: number, monthIndex: number): string {
  return `${ARABIC_MONTHS[monthIndex]} ${year}`;
}

export function getMonthPrefix(year: number, monthIndex: number): string {
  return `${year}-${pad2(monthIndex + 1)}-`;
}
