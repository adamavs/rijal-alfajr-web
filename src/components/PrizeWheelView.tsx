import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Gift,
  RotateCcw,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AttendanceStatus, PrizeWinner, Student } from '../types';
import { AutoSplitResult } from '../utils/autoSplit';
import { formatArabicMonthYear, getMonthPrefix } from '../utils/dates';
import { getStatusFromIndex } from '../utils/stats';
import { GROUP_FILTER_ALL, GroupFilterBar } from './GroupFilterBar';

type FilterMode = 'present_today' | 'month_min' | 'all';

interface PrizeWheelViewProps {
  mosqueName: string;
  students: Student[];
  autoSplit?: AutoSplitResult;
  attendanceIndex: Map<number, Map<string, 1 | 2 | 3>>;
  todayKey: string;
  todayReferenceDate: Date;
  prizeWinners: PrizeWinner[];
  onAddWinner: (winner: PrizeWinner) => void;
  onDeleteWinner: (winnerId: string) => void;
  onClearWinners: () => void;
}

interface WheelParticipant {
  student: Student;
  allTimePresent: number;
  monthPresent: number;
  weight: number;
  startAngle: number;
  endAngle: number;
}

const TWO_PI = Math.PI * 2;
const MUTE_STORAGE_KEY = 'rijal_al_fajr_wheel_muted_v1';

// Navy & gold harmonious slice palette matching #071020 / #0D1B31 / #F5C249 / #FFE199
const SLICE_PALETTE = [
  { bg: '#13284A', text: '#F8FAFC' },
  { bg: '#D4A02A', text: '#071020' },
  { bg: '#1D3C6E', text: '#FFE199' },
  { bg: '#0E203D', text: '#F5C249' },
  { bg: '#B9851C', text: '#071020' },
  { bg: '#244A85', text: '#FFFFFF' },
];

function getSecureRandomUnit(): number {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] / (0xffffffff + 1);
  }
  return Math.random();
}

function loadMutedPreference(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveMutedPreference(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // ignore storage quota
  }
}

function findSegmentIndexAtTop(segments: WheelParticipant[], rotation: number): number {
  if (segments.length === 0) return -1;
  const pointerAngle = (((-Math.PI / 2 - rotation) % TWO_PI) + TWO_PI) % TWO_PI;
  for (let i = 0; i < segments.length; i++) {
    if (pointerAngle >= segments[i].startAngle && pointerAngle < segments[i].endAngle) {
      return i;
    }
  }
  return segments.length - 1;
}

function truncateArabicLabel(name: string, maxChars: number): string {
  const trimmed = name.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, Math.max(2, maxChars - 1))}…`;
}

export const PrizeWheelView: React.FC<PrizeWheelViewProps> = ({
  mosqueName,
  students,
  autoSplit,
  attendanceIndex,
  todayKey,
  todayReferenceDate,
  prizeWinners,
  onAddWinner,
  onDeleteWinner,
  onClearWinners,
}) => {
  const [filterMode, setFilterMode] = useState<FilterMode>('present_today');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(GROUP_FILTER_ALL);
  const [minMonthDays, setMinMonthDays] = useState<number>(5);
  const [excludePreviousWinners, setExcludePreviousWinners] = useState<boolean>(true);
  const [weightedByAttendance, setWeightedByAttendance] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(() => loadMutedPreference());

  const [isSpinning, setIsSpinning] = useState<boolean>(false);
  const [selectedWinner, setSelectedWinner] = useState<WheelParticipant | null>(null);
  const [prizeNote, setPrizeNote] = useState<string>('');
  const [confirmingReset, setConfirmingReset] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef<number>(0);
  const pointerKickRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const isMutedRef = useRef<boolean>(isMuted);

  useEffect(() => {
    isMutedRef.current = isMuted;
    saveMutedPreference(isMuted);
  }, [isMuted]);

  // Web Audio API offline sound synthesis (no external audio files)
  const ensureAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const playTickSound = useCallback(() => {
    if (isMutedRef.current) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1050, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.03);
    } catch {
      // ignore audio errors
    }
  }, [ensureAudioContext]);

  const playWinSound = useCallback(() => {
    if (isMutedRef.current) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      const base = ctx.currentTime + 0.02;
      notes.forEach((freq, i) => {
        const start = base + i * 0.09;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = i === notes.length - 1 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.11, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(
          0.001,
          start + (i === notes.length - 1 ? 0.55 : 0.28)
        );
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + (i === notes.length - 1 ? 0.6 : 0.3));
      });
    } catch {
      // ignore audio errors
    }
  }, [ensureAudioContext]);

  // Clean up animation frame & AudioContext on unmount
  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const currentYear = todayReferenceDate.getFullYear();
  const currentMonthIndex = todayReferenceDate.getMonth();
  const currentMonthPrefix = useMemo(
    () => getMonthPrefix(currentYear, currentMonthIndex),
    [currentYear, currentMonthIndex]
  );
  const currentMonthLabel = useMemo(
    () => formatArabicMonthYear(currentYear, currentMonthIndex),
    [currentYear, currentMonthIndex]
  );

  const previousWinnerIds = useMemo(
    () => new Set(prizeWinners.map((w) => w.studentId)),
    [prizeWinners]
  );

  const isSplitActive = Boolean(autoSplit?.isActive);

  const effectiveGroupId = useMemo(() => {
    if (!isSplitActive || !autoSplit) return GROUP_FILTER_ALL;
    if (selectedGroupId === GROUP_FILTER_ALL) return GROUP_FILTER_ALL;
    return autoSplit.supervisorById.has(selectedGroupId) ? selectedGroupId : GROUP_FILTER_ALL;
  }, [isSplitActive, autoSplit, selectedGroupId]);

  const scopedStudents = useMemo(() => {
    if (!isSplitActive || !autoSplit || effectiveGroupId === GROUP_FILTER_ALL) return students;
    return students.filter((s) => autoSplit.studentToSupervisorId.get(s.id) === effectiveGroupId);
  }, [students, isSplitActive, autoSplit, effectiveGroupId]);

  // Compute student attendance counts once per data change
  const enrichedStudents = useMemo(() => {
    return scopedStudents.map((student) => {
      const studentMap = attendanceIndex.get(student.id);
      let allTimePresent = 0;
      let monthPresent = 0;
      if (studentMap) {
        for (const [dk, status] of studentMap.entries()) {
          if (status === AttendanceStatus.PRESENT) {
            allTimePresent++;
            if (dk.startsWith(currentMonthPrefix)) {
              monthPresent++;
            }
          }
        }
      }
      const isPresentToday =
        getStatusFromIndex(attendanceIndex, student.id, todayKey) === AttendanceStatus.PRESENT;
      return {
        student,
        allTimePresent,
        monthPresent,
        isPresentToday,
      };
    });
  }, [scopedStudents, attendanceIndex, currentMonthPrefix, todayKey]);

  const { segments, excludedCount } = useMemo(() => {
    const safeMin = Math.max(1, Math.min(31, Number.isFinite(minMonthDays) ? minMonthDays : 1));
    let excluded = 0;

    const matching = enrichedStudents.filter((entry) => {
      if (filterMode === 'present_today' && !entry.isPresentToday) return false;
      if (filterMode === 'month_min' && entry.monthPresent < safeMin) return false;
      if (excludePreviousWinners && previousWinnerIds.has(entry.student.id)) {
        excluded++;
        return false;
      }
      return true;
    });

    const withWeights = matching.map((entry) => {
      const attendanceBasis =
        filterMode === 'month_min' ? entry.monthPresent : entry.allTimePresent;
      const weight = weightedByAttendance ? Math.max(1, attendanceBasis) : 1;
      return {
        student: entry.student,
        allTimePresent: entry.allTimePresent,
        monthPresent: entry.monthPresent,
        weight,
      };
    });

    const totalWeight = withWeights.reduce((sum, w) => sum + w.weight, 0);
    let cursorAngle = 0;
    const built: WheelParticipant[] = withWeights.map((item, idx) => {
      const sliceSpan = totalWeight > 0 ? (item.weight / totalWeight) * TWO_PI : 0;
      const startAngle = cursorAngle;
      const endAngle = idx === withWeights.length - 1 ? TWO_PI : cursorAngle + sliceSpan;
      cursorAngle = endAngle;
      return {
        ...item,
        startAngle,
        endAngle,
      };
    });

    return { segments: built, excludedCount: excluded };
  }, [
    enrichedStudents,
    filterMode,
    minMonthDays,
    excludePreviousWinners,
    previousWinnerIds,
    weightedByAttendance,
  ]);

  // Draw crisp HiDPI HTML5 Canvas wheel
  const drawWheel = useCallback(
    (rotation: number, pointerKick: number = 0) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const cssSize = canvas.clientWidth || 320;
      const targetPixels = Math.round(cssSize * dpr);

      if (canvas.width !== targetPixels || canvas.height !== targetPixels) {
        canvas.width = targetPixels;
        canvas.height = targetPixels;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssSize, cssSize);

      const cx = cssSize / 2;
      const cy = cssSize / 2 + 8; // slight room at top for pointer arrow
      const outerRadius = cssSize / 2 - 16;

      // Subtle outer glow ring
      const glow = ctx.createRadialGradient(cx, cy, outerRadius - 6, cx, cy, outerRadius + 10);
      glow.addColorStop(0, 'rgba(245, 194, 73, 0.35)');
      glow.addColorStop(1, 'rgba(245, 194, 73, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, outerRadius + 10, 0, TWO_PI);
      ctx.fill();

      // Gold metallic outer bezel
      const rimGrad = ctx.createLinearGradient(
        cx - outerRadius,
        cy - outerRadius,
        cx + outerRadius,
        cy + outerRadius
      );
      rimGrad.addColorStop(0, '#FFE199');
      rimGrad.addColorStop(0.5, '#F5C249');
      rimGrad.addColorStop(1, '#B88418');
      ctx.fillStyle = rimGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, outerRadius, 0, TWO_PI);
      ctx.fill();

      const wheelRadius = outerRadius - 8;

      if (segments.length === 0) {
        ctx.fillStyle = '#0D1B31';
        ctx.beginPath();
        ctx.arc(cx, cy, wheelRadius, 0, TWO_PI);
        ctx.fill();

        ctx.fillStyle = '#9DB0CB';
        ctx.font = '700 14px "Cairo", "Tajawal", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('لا يوجد طلاب مطابقون للفلتر', cx, cy);
      } else {
        // Draw slices
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rotation);

        const count = segments.length;
        const maxLabelChars = count <= 10 ? 15 : count <= 20 ? 12 : count <= 35 ? 10 : 8;
        const baseFontSize =
          count <= 8 ? 14 : count <= 14 ? 12.5 : count <= 22 ? 11 : count <= 34 ? 9.5 : 8;

        for (let i = 0; i < count; i++) {
          const seg = segments[i];
          const palette = SLICE_PALETTE[i % SLICE_PALETTE.length];

          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, wheelRadius, seg.startAngle, seg.endAngle);
          ctx.closePath();
          ctx.fillStyle = palette.bg;
          ctx.fill();

          ctx.lineWidth = count > 30 ? 0.9 : 1.5;
          ctx.strokeStyle = 'rgba(255, 225, 153, 0.55)';
          ctx.stroke();

          // Draw student Arabic name along the slice bisector
          const midAngle = (seg.startAngle + seg.endAngle) / 2;
          const arcSpan = seg.endAngle - seg.startAngle;
          if (arcSpan > 0.085) {
            ctx.save();
            ctx.rotate(midAngle);
            ctx.fillStyle = palette.text;
            const dynamicFont = Math.min(
              baseFontSize,
              Math.max(7.5, Math.floor((arcSpan * wheelRadius) / 2.2))
            );
            ctx.font = `700 ${dynamicFont}px "Cairo", "Tajawal", sans-serif`;
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            const label = truncateArabicLabel(seg.student.name, maxLabelChars);
            ctx.fillText(label, wheelRadius - 12, 0, wheelRadius - 42);
            ctx.restore();
          }
        }

        // Small decorative gold rim pegs at each boundary
        for (let i = 0; i < count; i++) {
          const angle = segments[i].startAngle;
          const px = Math.cos(angle) * (wheelRadius + 4);
          const py = Math.sin(angle) * (wheelRadius + 4);
          ctx.beginPath();
          ctx.arc(px, py, count > 28 ? 1.8 : 2.6, 0, TWO_PI);
          ctx.fillStyle = '#071020';
          ctx.fill();
        }

        ctx.restore();
      }

      // Center Medallion Hub
      const hubRadius = Math.max(22, wheelRadius * 0.17);
      const hubGrad = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, hubRadius);
      hubGrad.addColorStop(0, '#1D3C6E');
      hubGrad.addColorStop(1, '#071020');
      ctx.beginPath();
      ctx.arc(cx, cy, hubRadius, 0, TWO_PI);
      ctx.fillStyle = hubGrad;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#F5C249';
      ctx.stroke();

      // Inner gold dot in hub
      ctx.beginPath();
      ctx.arc(cx, cy, hubRadius * 0.34, 0, TWO_PI);
      ctx.fillStyle = '#F5C249';
      ctx.fill();

      // Top Pointer Arrow (12 o'clock) with spring kick when crossing pegs
      ctx.save();
      ctx.translate(cx, cy - outerRadius - 3);
      ctx.rotate(pointerKick);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;

      ctx.beginPath();
      ctx.moveTo(0, 22);
      ctx.lineTo(-13, -2);
      ctx.quadraticCurveTo(0, -8, 13, -2);
      ctx.closePath();

      const ptrGrad = ctx.createLinearGradient(0, -6, 0, 22);
      ptrGrad.addColorStop(0, '#FFE199');
      ptrGrad.addColorStop(0.55, '#F5C249');
      ptrGrad.addColorStop(1, '#D49A1C');
      ctx.fillStyle = ptrGrad;
      ctx.fill();

      ctx.lineWidth = 2;
      ctx.strokeStyle = '#071020';
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    },
    [segments]
  );

  // Redraw wheel whenever segments change or container resizes
  useEffect(() => {
    drawWheel(rotationRef.current, 0);
    const canvas = canvasRef.current;
    const handleResize = () => drawWheel(rotationRef.current, 0);
    window.addEventListener('resize', handleResize);

    let observer: ResizeObserver | null = null;
    if (canvas && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        drawWheel(rotationRef.current, 0);
      });
      observer.observe(canvas);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      if (observer) observer.disconnect();
    };
  }, [drawWheel]);

  const handleSpin = useCallback(() => {
    if (isSpinning || segments.length === 0) return;

    ensureAudioContext();
    setSelectedWinner(null);
    setPrizeNote('');
    setConfirmingReset(false);
    setIsSpinning(true);

    // Weighted random pick matching exact slice areas
    const totalWeight = segments.reduce((sum, s) => sum + s.weight, 0);
    const r = getSecureRandomUnit() * totalWeight;
    let accum = 0;
    let targetSeg = segments[segments.length - 1];
    for (const seg of segments) {
      accum += seg.weight;
      if (r < accum) {
        targetSeg = seg;
        break;
      }
    }

    // Pick a clean landing angle well inside the winning slice
    const span = targetSeg.endAngle - targetSeg.startAngle;
    const margin = Math.min(0.18, 0.25) * span;
    const landingLocalAngle =
      targetSeg.startAngle + margin + getSecureRandomUnit() * Math.max(0.001, span - 2 * margin);

    const startRotation = rotationRef.current;
    const currentMod = ((startRotation % TWO_PI) + TWO_PI) % TWO_PI;
    const desiredMod = (((-Math.PI / 2 - landingLocalAngle) % TWO_PI) + TWO_PI) % TWO_PI;
    const deltaMod = (desiredMod - currentMod + TWO_PI) % TWO_PI;
    const fullSpins = 6 + Math.floor(getSecureRandomUnit() * 4); // 6 to 9 full turns
    const targetRotation = startRotation + fullSpins * TWO_PI + deltaMod;

    const durationMs = 5200;
    const startTime = performance.now();
    let lastSegmentIndex = findSegmentIndexAtTop(segments, startRotation);

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Smooth gradual deceleration curve
      const eased = 1 - Math.pow(1 - t, 4.3);
      const currentRotation = startRotation + (targetRotation - startRotation) * eased;
      rotationRef.current = currentRotation;

      const currentIdx = findSegmentIndexAtTop(segments, currentRotation);
      if (currentIdx !== lastSegmentIndex && currentIdx !== -1) {
        lastSegmentIndex = currentIdx;
        pointerKickRef.current = -0.26;
        playTickSound();
      } else {
        pointerKickRef.current *= 0.78;
      }

      drawWheel(currentRotation, pointerKickRef.current);

      if (t < 1) {
        animFrameRef.current = requestAnimationFrame(step);
      } else {
        animFrameRef.current = null;
        rotationRef.current = targetRotation;
        pointerKickRef.current = 0;
        drawWheel(targetRotation, 0);

        const finalIdx = findSegmentIndexAtTop(segments, targetRotation);
        const winnerSeg = finalIdx >= 0 ? segments[finalIdx] : targetSeg;
        setIsSpinning(false);
        setSelectedWinner(winnerSeg);
        playWinSound();
      }
    };

    animFrameRef.current = requestAnimationFrame(step);
  }, [isSpinning, segments, ensureAudioContext, drawWheel, playTickSound, playWinSound]);

  const handleApproveWinner = useCallback(() => {
    if (!selectedWinner) return;
    const now = Date.now();
    const cleanedNote = prizeNote.trim();
    const winnerRecord: PrizeWinner = {
      id: `${now}_${selectedWinner.student.id}`,
      studentId: selectedWinner.student.id,
      studentName: selectedWinner.student.name,
      dateKey: todayKey,
      wonAt: now,
      ...(cleanedNote ? { prizeNote: cleanedNote } : {}),
    };
    onAddWinner(winnerRecord);
    setExcludePreviousWinners(true);
    setSelectedWinner(null);
    setPrizeNote('');
  }, [selectedWinner, prizeNote, todayKey, onAddWinner]);

  const handleNewSpinFromModal = useCallback(() => {
    setSelectedWinner(null);
    setPrizeNote('');
  }, []);

  return (
    <div className="space-y-6">
      {/* Prize Wheel Top Banner */}
      <section className="fajr-banner-gradient relative overflow-hidden rounded-3xl p-5 text-white shadow-lg sm:p-6">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/12 text-[#F5C249]">
              <Gift className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-xs font-semibold text-[#FFE199] truncate">
                {mosqueName} · سحب الجوائز التحفيزية
              </p>
              <h2 className="font-display text-xl font-extrabold text-white sm:text-2xl">
                دولاب القرعة
              </h2>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              className="font-display tabular-nums inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold"
              style={{
                backgroundColor:
                  segments.length > 0 ? 'rgba(245, 194, 73, 0.16)' : 'rgba(239, 68, 68, 0.18)',
                borderColor:
                  segments.length > 0 ? 'rgba(245, 194, 73, 0.45)' : 'rgba(248, 113, 113, 0.45)',
                color: segments.length > 0 ? '#FFE199' : '#FECACA',
              }}
            >
              <Users className="h-3.5 w-3.5 shrink-0" />
              <span>{segments.length} مشارك</span>
            </span>

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              title={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
              aria-label={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
              className="flex h-10 w-10 items-center justify-center rounded-xl border transition-colors active:scale-95"
              style={{
                backgroundColor: isMuted
                  ? 'rgba(148, 163, 184, 0.16)'
                  : 'rgba(245, 194, 73, 0.18)',
                borderColor: isMuted
                  ? 'rgba(148, 163, 184, 0.3)'
                  : 'rgba(245, 194, 73, 0.45)',
                color: isMuted ? '#CBD5E1' : '#F5C249',
              }}
            >
              {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </section>

      {/* Optional Lightweight Supervisor Filter (only when auto-split is enabled) */}
      {isSplitActive && autoSplit && (
        <GroupFilterBar
          groups={autoSplit.supervisors}
          selectedGroupId={effectiveGroupId}
          onSelectGroup={(gid) => {
            if (!isSpinning) setSelectedGroupId(gid);
          }}
          counts={autoSplit.counts}
          rangeLabelsById={autoSplit.rangeLabelsById}
          showUnassigned={false}
          label="نطاق القرعة:"
          compact
        />
      )}

      {/* Main Content Grid: Smart Filters + Wheel + Winners */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Wheel Stage Column (top on desktop left/right, centered cleanly on mobile) */}
        <section
          className="order-2 flex flex-col items-center gap-5 rounded-3xl border p-5 shadow-md sm:p-6 lg:order-1 lg:col-span-7"
          style={{
            backgroundColor: '#0D1B31',
            borderColor: 'rgba(245, 194, 73, 0.25)',
          }}
        >
          <div className="relative flex w-full max-w-[360px] items-center justify-center sm:max-w-[400px]">
            <canvas
              ref={canvasRef}
              className="aspect-square w-full max-w-[360px] select-none sm:max-w-[400px]"
            />
          </div>

          {segments.length === 0 && (
            <p className="text-center text-xs font-medium text-[#FCA5A5]">
              لا يوجد طلاب متاحون للسحب حسب الخيارات الحالية — جرّب تغيير الفلتر أو إعادة ضبط قائمة الفائزين.
            </p>
          )}

          <button
            type="button"
            onClick={handleSpin}
            disabled={isSpinning || segments.length === 0}
            className="font-display flex min-h-[54px] w-full max-w-sm items-center justify-center gap-2.5 rounded-2xl bg-[#F5C249] px-6 py-3 text-base font-extrabold text-[#071020] shadow-lg transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45 active:scale-[0.98]"
          >
            <Sparkles className={`h-5 w-5 shrink-0 ${isSpinning ? 'animate-spin' : ''}`} />
            <span>{isSpinning ? 'جاري السحب...' : 'أدِر الدولاب'}</span>
          </button>
        </section>

        {/* Controls & Winners History Column */}
        <div className="order-1 space-y-5 lg:order-2 lg:col-span-5">
          {/* Smart Filter Card */}
          <section
            className="space-y-3.5 rounded-3xl border p-4 sm:p-5"
            style={{
              backgroundColor: '#0D1B31',
              borderColor: 'rgba(148, 163, 184, 0.18)',
              color: '#F8FAFC',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-display text-xs font-extrabold text-[#FFE199]">
                اختيار الطلاب المشاركين تلقائياً
              </span>
              <span
                className="font-display tabular-nums inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold"
                style={{
                  backgroundColor:
                    segments.length > 0
                      ? 'rgba(245, 194, 73, 0.16)'
                      : 'rgba(239, 68, 68, 0.15)',
                  color: segments.length > 0 ? '#F5C249' : '#FCA5A5',
                }}
              >
                <Users className="h-3.5 w-3.5" />
                <span>المشاركون: {segments.length} طالب</span>
              </span>
            </div>

            {/* 3 Quick Filter Buttons */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              <button
                type="button"
                disabled={isSpinning}
                onClick={() => setFilterMode('present_today')}
                className="font-display min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-all disabled:opacity-50"
                style={
                  filterMode === 'present_today'
                    ? {
                        backgroundColor: '#F5C249',
                        borderColor: '#F5C249',
                        color: '#071020',
                      }
                    : {
                        backgroundColor: '#071020',
                        borderColor: 'rgba(148, 163, 184, 0.2)',
                        color: '#CBD5E1',
                      }
                }
              >
                حاضرون اليوم فقط
              </button>

              <button
                type="button"
                disabled={isSpinning}
                onClick={() => setFilterMode('month_min')}
                className="font-display min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-all disabled:opacity-50"
                style={
                  filterMode === 'month_min'
                    ? {
                        backgroundColor: '#F5C249',
                        borderColor: '#F5C249',
                        color: '#071020',
                      }
                    : {
                        backgroundColor: '#071020',
                        borderColor: 'rgba(148, 163, 184, 0.2)',
                        color: '#CBD5E1',
                      }
                }
              >
                ملتزمون هذا الشهر
              </button>

              <button
                type="button"
                disabled={isSpinning}
                onClick={() => setFilterMode('all')}
                className="font-display min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-all disabled:opacity-50"
                style={
                  filterMode === 'all'
                    ? {
                        backgroundColor: '#F5C249',
                        borderColor: '#F5C249',
                        color: '#071020',
                      }
                    : {
                        backgroundColor: '#071020',
                        borderColor: 'rgba(148, 163, 184, 0.2)',
                        color: '#CBD5E1',
                      }
                }
              >
                جميع طلاب المسجد
              </button>
            </div>

            {/* Minimum Monthly Days Input (only when month_min is selected) */}
            {filterMode === 'month_min' && (
              <div
                className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5"
                style={{
                  backgroundColor: '#071020',
                  borderColor: 'rgba(245, 194, 73, 0.28)',
                }}
              >
                <label
                  htmlFor="prize-wheel-min-days"
                  className="font-display text-xs font-bold text-[#FFE199]"
                >
                  الحد الأدنى لأيام الحضور في {currentMonthLabel}:
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="prize-wheel-min-days"
                    type="number"
                    min={1}
                    max={31}
                    disabled={isSpinning}
                    value={minMonthDays}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setMinMonthDays(Number.isFinite(val) ? Math.max(1, Math.min(31, val)) : 1);
                    }}
                    className="font-display tabular-nums h-9 w-20 rounded-lg border bg-[#0D1B31] px-2 text-center text-sm font-extrabold text-[#F5C249] outline-none"
                    style={{ borderColor: 'rgba(245, 194, 73, 0.4)' }}
                  />
                  <span className="text-xs text-[#9DB0CB]">يوم فأكثر</span>
                </div>
              </div>
            )}

            {/* 2 Smart Checkboxes */}
            <div className="flex flex-col gap-2.5 pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#E2E8F0] select-none">
                <input
                  type="checkbox"
                  disabled={isSpinning}
                  checked={excludePreviousWinners}
                  onChange={(e) => setExcludePreviousWinners(e.target.checked)}
                  className="h-4 w-4 accent-[#F5C249]"
                />
                <span>
                  استبعاد الفائزين السابقين
                  {excludePreviousWinners && excludedCount > 0 && (
                    <span className="mr-1 text-[#F5C249]">({excludedCount} مستبعد)</span>
                  )}
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#E2E8F0] select-none">
                <input
                  type="checkbox"
                  disabled={isSpinning}
                  checked={weightedByAttendance}
                  onChange={(e) => setWeightedByAttendance(e.target.checked)}
                  className="h-4 w-4 accent-[#F5C249]"
                />
                <span>مضاعفة الفرص حسب أيام الحضور</span>
              </label>
            </div>
          </section>

          {/* Recent Winners List */}
          <section
            className="space-y-3 rounded-3xl border p-4 sm:p-5"
            style={{
              backgroundColor: '#0D1B31',
              borderColor: 'rgba(148, 163, 184, 0.18)',
              color: '#F8FAFC',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-[#F5C249]" />
                <h3 className="font-display text-sm font-extrabold text-[#FFE199]">
                  سجل آخر الفائزين ({prizeWinners.length})
                </h3>
              </div>

              {prizeWinners.length > 0 &&
                (confirmingReset ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClearWinners();
                        setConfirmingReset(false);
                      }}
                      className="font-display rounded-lg bg-[#EF4444] px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      تأكيد المسح
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingReset(false)}
                      className="font-display rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-[#CBD5E1]"
                    >
                      إلغاء
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isSpinning}
                    onClick={() => setConfirmingReset(true)}
                    className="font-display inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold text-[#FFE199] transition-colors hover:bg-white/5 disabled:opacity-40"
                    style={{ borderColor: 'rgba(245, 194, 73, 0.35)' }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>إعادة ضبط القائمة</span>
                  </button>
                ))}
            </div>

            {prizeWinners.length === 0 ? (
              <p className="py-2 text-center text-xs text-[#9DB0CB]">
                لم يُعتمد أي فائز بعد — سيظهر هنا سجل الفائزين محفوظاً ومتزامناً تلقائياً.
              </p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pl-0.5">
                {prizeWinners.slice(0, 20).map((w, idx) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2"
                    style={{
                      backgroundColor: '#071020',
                      borderColor: 'rgba(245, 194, 73, 0.16)',
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="font-display tabular-nums flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold"
                        style={{
                          backgroundColor: 'rgba(245, 194, 73, 0.15)',
                          color: '#F5C249',
                        }}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="font-display truncate text-xs font-bold text-white sm:text-sm">
                          {w.studentName}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#9DB0CB]">
                          <span className="tabular-nums">{w.dateKey}</span>
                          {w.prizeNote && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[#FFE199]">{w.prizeNote}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onDeleteWinner(w.id)}
                      title="حذف من سجل الفائزين"
                      aria-label={`حذف ${w.studentName} من السجل`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Celebratory Winner Modal Overlay */}
      {selectedWinner && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(4, 10, 22, 0.86)', backdropFilter: 'blur(6px)' }}
          role="dialog"
          aria-modal="true"
          aria-label="إعلان الفائز في القرعة"
        >
          <div
            className="w-full max-w-md space-y-4 rounded-3xl border p-6 text-center shadow-2xl"
            style={{
              background: 'linear-gradient(160deg, #13284A 0%, #071020 100%)',
              borderColor: '#F5C249',
            }}
          >
            <div
              className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 shadow-lg"
              style={{
                backgroundColor: 'rgba(245, 194, 73, 0.18)',
                borderColor: '#F5C249',
                color: '#F5C249',
              }}
            >
              <Trophy className="h-8 w-8" />
            </div>

            <div>
              <p className="font-display text-xs font-bold text-[#FFE199]">
                مبارك للفائز في قرعة الفجر
              </p>
              <h3 className="font-display mt-1.5 text-2xl font-extrabold text-[#F5C249] sm:text-3xl">
                {selectedWinner.student.name}
              </h3>
              <p className="mt-1.5 text-xs text-[#CBD5E1]">
                إجمالي الحضور:{' '}
                <strong className="text-white">{selectedWinner.allTimePresent}</strong> يوم
                {' · '}حضور هذا الشهر:{' '}
                <strong className="text-white">{selectedWinner.monthPresent}</strong> يوم
              </p>
            </div>

            <div className="text-right">
              <label
                htmlFor="prize-winner-note"
                className="font-display mb-1.5 block text-xs font-bold text-[#FFE199]"
              >
                ملاحظة أو اسم الجائزة (اختياري)
              </label>
              <input
                id="prize-winner-note"
                type="text"
                value={prizeNote}
                onChange={(e) => setPrizeNote(e.target.value)}
                placeholder="مثال: مصحف شريف، هدية تحفيزية..."
                className="h-11 w-full rounded-xl border bg-[#071020] px-3.5 text-sm text-white placeholder-[#64748B] outline-none focus:border-[#F5C249]"
                style={{ borderColor: 'rgba(245, 194, 73, 0.35)' }}
              />
            </div>

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleApproveWinner}
                className="font-display flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#F5C249] px-4 py-2.5 text-sm font-extrabold text-[#071020] shadow-md transition-transform hover:brightness-105 active:scale-[0.98]"
              >
                <Check className="h-4 w-4 shrink-0" />
                <span>اعتماد الفائز واستبعاده من السحب القادم</span>
              </button>

              <button
                type="button"
                onClick={handleNewSpinFromModal}
                className="font-display flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold text-[#FFE199] transition-colors hover:bg-white/5 active:scale-[0.98]"
                style={{ borderColor: 'rgba(245, 194, 73, 0.35)' }}
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span>سحب جديد</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
