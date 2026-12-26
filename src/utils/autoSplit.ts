import { MosqueDoc, MosqueGroup, Student } from '../types';

export const DEFAULT_AUTO_SPLIT_SUPERVISORS: MosqueGroup[] = [
  { id: 'sup_1', name: 'المشرف 1' },
  { id: 'sup_2', name: 'المشرف 2' },
];

export interface AutoSplitSupervisorInfo {
  id: string;
  name: string;
  count: number;
  letterRange: string; // e.g. "أ - ع" or "م" or ""
  displayLabel: string; // e.g. "المشرف 1 (أ - ع)"
}

export interface AutoSplitResult {
  isActive: boolean;
  supervisors: MosqueGroup[];
  supervisorInfoList: AutoSplitSupervisorInfo[];
  studentToSupervisorId: Map<number, string>;
  supervisorById: Map<string, AutoSplitSupervisorInfo>;
  counts: {
    all: number;
    unassigned: number;
    byGroup: Record<string, number>;
  };
  rangeLabelsById: Record<string, string>;
}

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/**
 * Extracts a clean display initial Arabic letter for alphabetical range badges (e.g. "أ - ع").
 */
export function getArabicRangeLetter(name: string): string {
  const cleaned = name.replace(ARABIC_DIACRITICS_REGEX, '').trim();
  if (!cleaned) return '';
  const chars = Array.from(cleaned);
  for (const ch of chars) {
    if (/[ء-ي\u0621-\u064A\u0671a-zA-Z]/.test(ch)) {
      if (ch === 'إ' || ch === 'آ' || ch === 'ٱ' || ch === 'ا') return 'أ';
      return ch;
    }
  }
  return chars[0] ?? '';
}

/**
 * Resolves the configured supervisors list for a mosque with safe defaults.
 */
export function getMosqueSupervisors(
  mosque: Pick<MosqueDoc, 'supervisors' | 'groups'> | null | undefined
): MosqueGroup[] {
  if (!mosque) return [];
  if (Array.isArray(mosque.supervisors) && mosque.supervisors.length >= 2) {
    return mosque.supervisors;
  }
  if (Array.isArray(mosque.groups) && mosque.groups.length >= 2) {
    return mosque.groups;
  }
  return DEFAULT_AUTO_SPLIT_SUPERVISORS.map((s) => ({ ...s }));
}

/**
 * Dynamically and continuously splits all mosque students across supervisors in Arabic alphabetical order:
 * - Equal chunks: for 2 supervisors -> Math.ceil(total/2) and Math.floor(total/2); generalizes cleanly to 3+.
 * - Respects optional `student.pinnedSupervisorId` (e.g., keeping brothers together) while keeping
 *   overall supervisor counts as balanced as possible.
 * - Computes each supervisor's Arabic alphabetical letter range (e.g. "أ - ع") from their auto-assigned block.
 * - Automatically updates whenever any student is added, renamed, pinned, or deleted.
 */
export function computeAutoSplit(
  students: Student[],
  supervisors: MosqueGroup[] | undefined,
  enabled: boolean
): AutoSplitResult {
  const validSupervisors =
    enabled && Array.isArray(supervisors)
      ? supervisors.filter((s) => s && s.id.trim() && s.name.trim())
      : [];

  if (!enabled || validSupervisors.length < 2) {
    return {
      isActive: false,
      supervisors: [],
      supervisorInfoList: [],
      studentToSupervisorId: new Map(),
      supervisorById: new Map(),
      counts: { all: students.length, unassigned: 0, byGroup: {} },
      rangeLabelsById: {},
    };
  }

  const supervisorCount = validSupervisors.length;
  const supervisorIndexById = new Map<string, number>();
  validSupervisors.forEach((sup, idx) => supervisorIndexById.set(sup.id, idx));

  // 1. Sort all students alphabetically in Arabic
  const sortedAll = [...students].sort(
    (a, b) => a.name.localeCompare(b.name, 'ar') || a.id - b.id
  );

  const pinnedBuckets: Student[][] = Array.from({ length: supervisorCount }, () => []);
  const autoBuckets: Student[][] = Array.from({ length: supervisorCount }, () => []);
  const unpinnedSorted: Student[] = [];

  for (const student of sortedAll) {
    const pinnedId = student.pinnedSupervisorId?.trim();
    if (pinnedId && supervisorIndexById.has(pinnedId)) {
      pinnedBuckets[supervisorIndexById.get(pinnedId)!].push(student);
    } else {
      unpinnedSorted.push(student);
    }
  }

  // 2. Compute balanced target capacities for each supervisor
  const total = sortedAll.length;
  const baseTarget = Math.floor(total / supervisorCount);
  const remainder = total % supervisorCount;
  const targetCapacities = validSupervisors.map(
    (_, idx) => baseTarget + (idx < remainder ? 1 : 0)
  );

  // 3. Allocate unpinned alphabetically-sorted students to fill remaining balanced slots
  const desiredSlots = targetCapacities.map((target, idx) =>
    Math.max(0, target - pinnedBuckets[idx].length)
  );
  const totalDesired = desiredSlots.reduce((sum, n) => sum + n, 0);

  let finalSlots: number[];
  if (totalDesired === unpinnedSorted.length) {
    finalSlots = desiredSlots;
  } else if (totalDesired > unpinnedSorted.length) {
    // Some supervisors were over-pinned above target; scale down proportionally while preserving total === unpinnedSorted.length
    finalSlots = [...desiredSlots];
    let excess = totalDesired - unpinnedSorted.length;
    while (excess > 0) {
      let maxIdx = -1;
      let maxVal = 0;
      for (let i = 0; i < finalSlots.length; i++) {
        if (finalSlots[i] > maxVal) {
          maxVal = finalSlots[i];
          maxIdx = i;
        }
      }
      if (maxIdx === -1) break;
      finalSlots[maxIdx] -= 1;
      excess -= 1;
    }
  } else {
    // Fewer desired slots than unpinned (defensive fallback)
    finalSlots = [...desiredSlots];
    let left = unpinnedSorted.length - totalDesired;
    let cursorIdx = 0;
    while (left > 0) {
      finalSlots[cursorIdx % supervisorCount] += 1;
      cursorIdx++;
      left--;
    }
  }

  let cursor = 0;
  for (let i = 0; i < supervisorCount; i++) {
    const countForSup = finalSlots[i];
    for (let j = 0; j < countForSup && cursor < unpinnedSorted.length; j++, cursor++) {
      autoBuckets[i].push(unpinnedSorted[cursor]);
    }
  }

  // 4. Build maps, counts, and Arabic letter ranges
  const studentToSupervisorId = new Map<number, string>();
  const supervisorInfoList: AutoSplitSupervisorInfo[] = [];
  const supervisorById = new Map<string, AutoSplitSupervisorInfo>();
  const byGroup: Record<string, number> = {};
  const rangeLabelsById: Record<string, string> = {};

  for (let i = 0; i < supervisorCount; i++) {
    const sup = validSupervisors[i];
    const autoList = autoBuckets[i];
    const pinnedList = pinnedBuckets[i];
    const combined = [...autoList, ...pinnedList];

    for (const s of combined) {
      studentToSupervisorId.set(s.id, sup.id);
    }

    // Use the auto-assigned alphabetical block for the range badge (falls back to combined if all are pinned)
    const rangeSource =
      autoList.length > 0
        ? autoList
        : [...pinnedList].sort((a, b) => a.name.localeCompare(b.name, 'ar') || a.id - b.id);

    let letterRange = '';
    if (rangeSource.length > 0) {
      const firstLetter = getArabicRangeLetter(rangeSource[0].name);
      const lastLetter = getArabicRangeLetter(rangeSource[rangeSource.length - 1].name);
      if (firstLetter && lastLetter) {
        letterRange = firstLetter === lastLetter ? firstLetter : `${firstLetter} - ${lastLetter}`;
      }
    }

    const displayLabel = letterRange ? `${sup.name} (${letterRange})` : sup.name;
    const info: AutoSplitSupervisorInfo = {
      id: sup.id,
      name: sup.name,
      count: combined.length,
      letterRange,
      displayLabel,
    };

    supervisorInfoList.push(info);
    supervisorById.set(sup.id, info);
    byGroup[sup.id] = combined.length;
    if (letterRange) {
      rangeLabelsById[sup.id] = letterRange;
    }
  }

  return {
    isActive: true,
    supervisors: validSupervisors,
    supervisorInfoList,
    studentToSupervisorId,
    supervisorById,
    counts: {
      all: students.length,
      unassigned: 0,
      byGroup,
    },
    rangeLabelsById,
  };
}
