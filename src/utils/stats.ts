import {
  AttendanceRecord,
  AttendanceStatus,
  AttendanceStatusValue,
  Student,
  StudentMonthStats,
} from '../types';
import { addDays, dateKeyToDayNumber, getMonthPrefix, getTodayDate, toDateKey } from './dates';

/**
 * Build fast lookup: studentId -> Map<dateKey, status>
 */
export function buildAttendanceIndex(
  attendance: AttendanceRecord[]
): Map<number, Map<string, 1 | 2 | 3>> {
  const index = new Map<number, Map<string, 1 | 2 | 3>>();
  for (const rec of attendance) {
    if (
      rec.status !== AttendanceStatus.PRESENT &&
      rec.status !== AttendanceStatus.ABSENT &&
      rec.status !== AttendanceStatus.EXCUSED
    ) {
      continue;
    }
    let map = index.get(rec.studentId);
    if (!map) {
      map = new Map();
      index.set(rec.studentId, map);
    }
    map.set(rec.dateKey, rec.status);
  }
  return index;
}

export function getStatusFromIndex(
  index: Map<number, Map<string, 1 | 2 | 3>>,
  studentId: number,
  dateKey: string
): AttendanceStatusValue {
  return index.get(studentId)?.get(dateKey) ?? AttendanceStatus.EMPTY;
}

/**
 * Build fast lookup for Morning Adhkar: studentId -> Set<dateKey> where morningAdhkar === true
 */
export function buildMorningAdhkarIndex(
  attendance: AttendanceRecord[]
): Map<number, Set<string>> {
  const index = new Map<number, Set<string>>();
  for (const rec of attendance) {
    if (!rec.morningAdhkar) continue;
    let set = index.get(rec.studentId);
    if (!set) {
      set = new Set();
      index.set(rec.studentId, set);
    }
    set.add(rec.dateKey);
  }
  return index;
}

export function getMorningAdhkarFromIndex(
  index: Map<number, Set<string>>,
  studentId: number,
  dateKey: string
): boolean {
  return index.get(studentId)?.has(dateKey) ?? false;
}

/**
 * Current consecutive PRESENT streak:
 * - If today is ABSENT or EXCUSED -> 0
 * - If today is PRESENT -> count consecutive PRESENT days backwards from today
 * - If today is EMPTY -> count consecutive PRESENT days backwards from yesterday
 */
export function calculateCurrentStreak(
  studentMap: Map<string, 1 | 2 | 3> | undefined,
  referenceDate: Date = getTodayDate()
): number {
  if (!studentMap || studentMap.size === 0) return 0;

  const todayKey = toDateKey(referenceDate);
  const todayStatus = studentMap.get(todayKey) ?? AttendanceStatus.EMPTY;

  if (todayStatus === AttendanceStatus.ABSENT || todayStatus === AttendanceStatus.EXCUSED) {
    return 0;
  }

  let cursor = todayStatus === AttendanceStatus.PRESENT ? referenceDate : addDays(referenceDate, -1);
  let streak = 0;

  while (true) {
    const key = toDateKey(cursor);
    if (studentMap.get(key) === AttendanceStatus.PRESENT) {
      streak++;
      cursor = addDays(cursor, -1);
    } else {
      break;
    }
  }

  return streak;
}

/**
 * Longest consecutive sequence of PRESENT days across the entire attendance history
 */
export function calculateBestStreak(
  studentMap: Map<string, 1 | 2 | 3> | undefined
): number {
  if (!studentMap || studentMap.size === 0) return 0;

  const presentDayNums: number[] = [];
  for (const [dateKey, status] of studentMap.entries()) {
    if (status === AttendanceStatus.PRESENT) {
      const dayNum = dateKeyToDayNumber(dateKey);
      if (!Number.isNaN(dayNum)) {
        presentDayNums.push(dayNum);
      }
    }
  }

  if (presentDayNums.length === 0) return 0;
  presentDayNums.sort((a, b) => a - b);

  let best = 1;
  let current = 1;
  for (let i = 1; i < presentDayNums.length; i++) {
    const diff = presentDayNums[i] - presentDayNums[i - 1];
    if (diff === 1) {
      current++;
      if (current > best) best = current;
    } else if (diff > 1) {
      current = 1;
    }
  }

  return best;
}

/**
 * Compute student statistics for a given Gregorian month (year, monthIndex 0..11)
 */
export function calculateStudentMonthStats(
  student: Student,
  index: Map<number, Map<string, 1 | 2 | 3>>,
  year: number,
  monthIndex: number,
  referenceDate: Date = getTodayDate()
): StudentMonthStats {
  const studentMap = index.get(student.id);
  const prefix = getMonthPrefix(year, monthIndex);

  let present = 0;
  let absent = 0;
  let excused = 0;

  if (studentMap) {
    for (const [dateKey, status] of studentMap.entries()) {
      if (!dateKey.startsWith(prefix)) continue;
      if (status === AttendanceStatus.PRESENT) present++;
      else if (status === AttendanceStatus.ABSENT) absent++;
      else if (status === AttendanceStatus.EXCUSED) excused++;
    }
  }

  const recorded = present + absent + excused;
  const commitment = recorded > 0 ? Math.floor((present * 100) / recorded) : 0;
  const currentStreak = calculateCurrentStreak(studentMap, referenceDate);
  const bestStreak = calculateBestStreak(studentMap);

  return {
    student,
    present,
    absent,
    excused,
    recorded,
    commitment,
    currentStreak,
    bestStreak,
  };
}

/**
 * Compute comprehensive student statistics across ALL recorded months & years
 */
export function calculateStudentAllTimeStats(
  student: Student,
  index: Map<number, Map<string, 1 | 2 | 3>>,
  referenceDate: Date = getTodayDate()
): StudentMonthStats {
  const studentMap = index.get(student.id);

  let present = 0;
  let absent = 0;
  let excused = 0;

  if (studentMap) {
    for (const status of studentMap.values()) {
      if (status === AttendanceStatus.PRESENT) present++;
      else if (status === AttendanceStatus.ABSENT) absent++;
      else if (status === AttendanceStatus.EXCUSED) excused++;
    }
  }

  const recorded = present + absent + excused;
  const commitment = recorded > 0 ? Math.floor((present * 100) / recorded) : 0;
  const currentStreak = calculateCurrentStreak(studentMap, referenceDate);
  const bestStreak = calculateBestStreak(studentMap);

  return {
    student,
    present,
    absent,
    excused,
    recorded,
    commitment,
    currentStreak,
    bestStreak,
  };
}

/**
 * Sort comparator for monthly stats:
 * 1. commitment desc
 * 2. currentStreak desc
 * 3. present desc
 * 4. student name asc (Arabic)
 */
export function compareStudentStats(a: StudentMonthStats, b: StudentMonthStats): number {
  if (b.commitment !== a.commitment) return b.commitment - a.commitment;
  if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
  if (b.present !== a.present) return b.present - a.present;
  return a.student.name.localeCompare(b.student.name, 'ar');
}

/**
 * Sort comparator for All-Time Heroes of Fajr:
 * 1. total present across all months desc
 * 2. overall commitment % desc
 * 3. bestStreak desc (then currentStreak desc)
 * 4. student name asc (Arabic)
 */
export function compareAllTimeHeroesStats(a: StudentMonthStats, b: StudentMonthStats): number {
  if (b.present !== a.present) return b.present - a.present;
  if (b.commitment !== a.commitment) return b.commitment - a.commitment;
  if (b.bestStreak !== a.bestStreak) return b.bestStreak - a.bestStreak;
  if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
  return a.student.name.localeCompare(b.student.name, 'ar');
}

/**
 * Sort comparator for Today's Attendance view:
 * 1. total present across all months/years desc
 * 2. total absent asc (then overall commitment % desc)
 * 3. longest consecutive streak desc (bestStreak, then currentStreak)
 * 4. student name asc (Arabic)
 */
export function compareTodayAttendanceOrder(a: StudentMonthStats, b: StudentMonthStats): number {
  if (b.present !== a.present) return b.present - a.present;
  if (a.absent !== b.absent) return a.absent - b.absent;
  if (b.commitment !== a.commitment) return b.commitment - a.commitment;
  if (b.bestStreak !== a.bestStreak) return b.bestStreak - a.bestStreak;
  if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
  return a.student.name.localeCompare(b.student.name, 'ar');
}

export function getRankedMonthStats(
  students: Student[],
  index: Map<number, Map<string, 1 | 2 | 3>>,
  year: number,
  monthIndex: number,
  referenceDate: Date = getTodayDate()
): StudentMonthStats[] {
  return students
    .map((s) => calculateStudentMonthStats(s, index, year, monthIndex, referenceDate))
    .sort(compareStudentStats);
}

export function getRankedAllTimeStats(
  students: Student[],
  index: Map<number, Map<string, 1 | 2 | 3>>,
  referenceDate: Date = getTodayDate()
): StudentMonthStats[] {
  return students
    .map((s) => calculateStudentAllTimeStats(s, index, referenceDate))
    .sort(compareAllTimeHeroesStats);
}

export function getNextCycledStatus(current: AttendanceStatusValue): AttendanceStatusValue {
  switch (current) {
    case AttendanceStatus.EMPTY:
      return AttendanceStatus.PRESENT;
    case AttendanceStatus.PRESENT:
      return AttendanceStatus.ABSENT;
    case AttendanceStatus.ABSENT:
      return AttendanceStatus.EXCUSED;
    case AttendanceStatus.EXCUSED:
    default:
      return AttendanceStatus.EMPTY;
  }
}

export function getArabicFirstLetter(name: string): string {
  const trimmed = name.trim();
  return trimmed ? Array.from(trimmed)[0] : 'ط';
}
