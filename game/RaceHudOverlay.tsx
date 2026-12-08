import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  CloudFog,
  CloudRain,
  Eye,
  EyeOff,
  FastForward,
  Home,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { CameraMode, CommentaryEvent, GameSettings } from '../types/game';
import { formatRaceTime } from '../utils/timeFormat';
import { HudSnapshot, RaceControllerHandle } from './RaceCanvas3D';

interface RaceHudOverlayProps {
  hud: HudSnapshot;
  commentary: CommentaryEvent | null;
  settings: GameSettings;
  controllerRef: React.MutableRefObject<RaceControllerHandle | null>;
  onPause: () => void;
  onExitReplay?: () => void;
  onOpenResults?: () => void;
  onMainMenu?: () => void;
  tutorialStep?: string | null;
}

const CAMERA_OPTIONS: { id: CameraMode; short: string; label: string }[] = [
  { id: 'follow', short: 'Takip', label: 'Yakın Takip / Geniş' },
  { id: 'drone', short: 'Dron', label: 'Dron Çekimi' },
  { id: 'jockey', short: 'Jokey', label: 'Jokey Gözü' },
  { id: 'tv', short: 'TV', label: 'TV Yayın' },
  { id: 'orbit360', short: '360°', label: '360° Serbest' },
];

export const RaceHudOverlay: React.FC<RaceHudOverlayProps> = ({
  hud,
  commentary,
  settings,
  controllerRef,
  onPause,
  onExitReplay,
  onOpenResults,
  onMainMenu,
  tutorialStep,
}) => {
  const [muted, setMuted] = useState(false);
  const [cleanHud, setCleanHud] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [joyOffset, setJoyOffset] = useState({ x: 0, y: 0 });
  const joyPointerIdRef = useRef<number | null>(null);
  const joyCenterRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 400,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    let settleTimerA = 0;
    let settleTimerB = 0;
    const syncViewport = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    const onOrientation = () => {
      syncViewport();
      window.clearTimeout(settleTimerA);
      window.clearTimeout(settleTimerB);
      settleTimerA = window.setTimeout(syncViewport, 120);
      settleTimerB = window.setTimeout(syncViewport, 300);
    };
    const screenOrient = typeof screen !== 'undefined' ? screen.orientation : undefined;
    const landscapeMql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(orientation: landscape)')
        : null;
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', onOrientation);
    screenOrient?.addEventListener?.('change', onOrientation);
    window.visualViewport?.addEventListener('resize', onOrientation);
    landscapeMql?.addEventListener?.('change', onOrientation);
    return () => {
      window.clearTimeout(settleTimerA);
      window.clearTimeout(settleTimerB);
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', onOrientation);
      screenOrient?.removeEventListener?.('change', onOrientation);
      window.visualViewport?.removeEventListener('resize', onOrientation);
      landscapeMql?.removeEventListener?.('change', onOrientation);
    };
  }, []);

  const isLandscape = viewport.w > viewport.h;
  const isCompactLandscape = isLandscape && viewport.h < 520;
  const joyRadius = isCompactLandscape ? 16 : 19;
  // Screen horizontal swipe steers kulvar in all live cameras except orbit360 (where drag orbits camera)
  const showSteeringJoystick = hud.cameraMode === 'orbit360';

  const handleRequestExit = useCallback(() => {
    controllerRef.current?.setPaused(true);
    setExitConfirmOpen(true);
  }, [controllerRef]);

  const handleCancelExit = useCallback(() => {
    setExitConfirmOpen(false);
    controllerRef.current?.setPaused(false);
  }, [controllerRef]);

  const handleConfirmExit = useCallback(() => {
    setExitConfirmOpen(false);
    controllerRef.current?.setPaused(false);
    controllerRef.current?.silenceCommentaryAndSfx();
    onMainMenu?.();
  }, [controllerRef, onMainMenu]);

  const triggerHaptic = useCallback(
    (pattern: number | number[]) => {
      if (!settings.vibrationEnabled) return;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(pattern);
        } catch {
          // Ignore unsupported browser context
        }
      }
    },
    [settings.vibrationEnabled]
  );

  const prevRhythmAttemptsRef = useRef(hud.rhythmAttempts);
  const prevSprintingRef = useRef(hud.isSprinting);
  const prevGateLockedRef = useRef(hud.startGate.locked);
  const prevContactSideRef = useRef<HudSnapshot['contactSide']>(null);
  const lastRhythmPopMsRef = useRef(0);
  const [rhythmPopSeq, setRhythmPopSeq] = useState(0);
  const [rhythmPopPalette, setRhythmPopPalette] = useState<'perfect' | 'good' | 'early' | 'tap'>('tap');
  const [reinPopSeq, setReinPopSeq] = useState(0);
  const [whipPopSeq, setWhipPopSeq] = useState(0);

  const fireRhythmPop = useCallback(
    (palette: 'perfect' | 'good' | 'early' | 'tap', fromPointer = false) => {
      const now = performance.now();
      if (!fromPointer && now - lastRhythmPopMsRef.current < 95) return;
      lastRhythmPopMsRef.current = now;
      setRhythmPopPalette(palette);
      setRhythmPopSeq((s) => s + 1);
    },
    []
  );

  useEffect(() => {
    if (
      hud.phase === 'racing' &&
      hud.contactSide &&
      hud.contactFlash > 0.78 &&
      !prevContactSideRef.current
    ) {
      triggerHaptic([28, 16, 28]);
    }
    prevContactSideRef.current = hud.contactSide;
  }, [hud.phase, hud.contactSide, hud.contactFlash, triggerHaptic]);

  useEffect(() => {
    if (hud.phase !== 'racing') {
      prevRhythmAttemptsRef.current = hud.rhythmAttempts;
      return;
    }
    if (hud.rhythmAttempts > prevRhythmAttemptsRef.current) {
      prevRhythmAttemptsRef.current = hud.rhythmAttempts;
      if (hud.rhythmLastQuality === 'perfect') {
        fireRhythmPop('perfect');
        triggerHaptic(hud.rhythmStreak >= 2 ? [22, 26, 42] : [18, 28, 34]);
      } else if (hud.rhythmLastQuality === 'good') {
        fireRhythmPop('good');
        triggerHaptic([16]);
      } else if (hud.rhythmLastQuality === 'short') {
        fireRhythmPop('tap');
        triggerHaptic([10]);
      } else if (hud.rhythmLastQuality === 'early') {
        fireRhythmPop('early');
        triggerHaptic([26, 18, 26]);
      }
    }
  }, [hud.phase, hud.rhythmAttempts, hud.rhythmLastQuality, hud.rhythmStreak, triggerHaptic, fireRhythmPop]);

  useEffect(() => {
    if (hud.phase === 'racing' && hud.isSprinting && !prevSprintingRef.current) {
      triggerHaptic(hud.specialFinalAvailable ? [30, 22, 52] : [24, 20, 42]);
    }
    prevSprintingRef.current = hud.isSprinting;
  }, [hud.phase, hud.isSprinting, hud.specialFinalAvailable, triggerHaptic]);

  useEffect(() => {
    if (hud.phase === 'countdown' && hud.startGate.locked && !prevGateLockedRef.current) {
      if (hud.startGate.quality === 'perfect') triggerHaptic([24, 28, 42]);
      else if (hud.startGate.quality === 'good') triggerHaptic([18]);
      else triggerHaptic([22, 18, 22]);
    }
    prevGateLockedRef.current = hud.startGate.locked;
  }, [hud.phase, hud.startGate.locked, hud.startGate.quality, triggerHaptic]);

  const updateJoy = (cx: number, cy: number) => {
    const dx = cx - joyCenterRef.current.x;
    const dy = cy - joyCenterRef.current.y;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(joyRadius, dist);
    const angle = Math.atan2(dy, dx);
    const nx = Math.cos(angle) * clampedDist;
    const ny = Math.sin(angle) * clampedDist;
    setJoyOffset({ x: nx, y: ny });

    const normX = nx / joyRadius;
    const deadzone = 0.06;
    const linear =
      Math.abs(normX) < deadzone ? 0 : (normX - Math.sign(normX) * deadzone) / (1 - deadzone);
    const progressive = Math.sign(linear) * Math.pow(Math.abs(linear), 1.12);
    const steer = Math.max(-1, Math.min(1, progressive * settings.joystickSensitivity));
    controllerRef.current?.setJoystickSteer(steer);
  };

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    joyPointerIdRef.current = e.pointerId;
    const rect = e.currentTarget.getBoundingClientRect();
    joyCenterRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateJoy(e.clientX, e.clientY);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateJoy(e.clientX, e.clientY);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    joyPointerIdRef.current = null;
    setJoyOffset({ x: 0, y: 0 });
    controllerRef.current?.setJoystickSteer(0);
  };

  const outline = hud.minimapOutline;
  let minX = -200,
    maxX = 200,
    minZ = -200,
    maxZ = 200;
  if (outline.length > 0) {
    minX = Infinity;
    maxX = -Infinity;
    minZ = Infinity;
    maxZ = -Infinity;
    for (const pt of outline) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }
  }
  const pad = 22;
  const vbW = Math.max(10, maxX - minX + pad * 2);
  const vbH = Math.max(10, maxZ - minZ + pad * 2);
  const mapPoints = outline
    .map((p) => `${(p.x - minX + pad).toFixed(1)},${(p.z - minZ + pad).toFixed(1)}`)
    .join(' ');

  const qualityBadge =
    hud.rhythmLastQuality === 'perfect'
      ? { label: 'MÜKEMMEL', cls: 'text-amber-300' }
      : hud.rhythmLastQuality === 'good'
        ? { label: 'İYİ', cls: 'text-emerald-300' }
        : hud.rhythmLastQuality === 'short'
          ? { label: 'KISA', cls: 'text-sky-300' }
          : hud.rhythmLastQuality === 'early'
            ? { label: 'ERKEN', cls: 'text-rose-300' }
            : null;

  const activeCamObj =
    CAMERA_OPTIONS.find((c) => c.id === hud.cameraMode) ?? CAMERA_OPTIONS[0];

  const [reinActive, setReinActive] = useState(false);

  const absCurve = Math.abs(hud.curvature ?? 0);
  const isCornering = hud.phase === 'racing' && absCurve > 0.0038;
  const cornerIntensity = isCornering ? Math.min(1, (absCurve - 0.0038) * 145) : 0;
  const isSprintAction = hud.phase === 'racing' && (hud.isSprinting || hud.specialFinalAvailable);
  const isBlockedAction = hud.phase === 'racing' && hud.blockedAhead;
  const contactActive =
    hud.phase === 'racing' && hud.contactFlash > 0 && hud.contactSide !== null;
  const actionFocusActive = isSprintAction || isBlockedAction || isCornering || contactActive;

  const cbMode = settings.colorBlindPalette ?? 'none';
  const hudLargeText = settings.hudTextScale === 'large';
  const playerMarkerHex =
    cbMode === 'deuteranopia' ? '#38bdf8' : cbMode === 'tritanopia' ? '#f472b6' : '#fbbf24';
  const alertEdgeRgba =
    cbMode === 'deuteranopia'
      ? 'rgba(56, 189, 248, 0.54)'
      : cbMode === 'tritanopia'
        ? 'rgba(232, 121, 249, 0.54)'
        : 'rgba(239, 68, 68, 0.52)';

  const sprintGlowColor = hud.specialFinalAvailable
    ? cbMode === 'deuteranopia'
      ? 'rgba(56, 189, 248, 0.28)'
      : 'rgba(244, 63, 94, 0.24)'
    : 'rgba(245, 158, 11, 0.22)';
  const blockedGlowColor =
    cbMode === 'deuteranopia' ? 'rgba(56, 189, 248, 0.22)' : 'rgba(239, 68, 68, 0.20)';
  const cornerGlowColor = `rgba(56, 189, 248, ${(0.12 + cornerIntensity * 0.14).toFixed(2)})`;

  const sortedStandings =
    hud.runners.length > 0 ? [...hud.runners].sort((a, b) => a.rank - b.rank) : [];
  const tickerLimit = viewport.w >= 760 ? 5 : 3;
  const compactStandings =
    sortedStandings.length === 0
      ? []
      : (() => {
          const topList = sortedStandings.slice(0, tickerLimit);
          const playerRow = sortedStandings.find((r) => r.isPlayer);
          if (playerRow && playerRow.rank > tickerLimit) {
            return [...topList, playerRow];
          }
          return topList;
        })();

  const orbitJoystickCenter = (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto flex flex-col items-center gap-0.5 shrink-0"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div
        onPointerDown={handleJoyDown}
        onPointerMove={handleJoyMove}
        onPointerUp={handleJoyUp}
        onPointerCancel={handleJoyUp}
        className={`relative rounded-full clay-card-dark flex items-center justify-center touch-none cursor-pointer ${
          isCompactLandscape ? 'w-11 h-11' : 'w-12 h-12'
        }`}
        aria-label="Kulvar Yönlendirme Analog Çubuk"
      >
        <div className="w-6 h-0.5 rounded-full bg-white/25" />
        <div
          className="absolute w-5 h-5 rounded-full clay-btn-amber shadow-md"
          style={{
            transform: `translate(${joyOffset.x}px, ${joyOffset.y}px)`,
          }}
        />
      </div>
    </div>
  );

  // Circular animated Rhythm button (Left side, or Right when leftHandedMobile)
  const rhythmProgressClamped = Math.max(0, Math.min(100, hud.rhythmProgress));
  const rhythmRingCirc = 2 * Math.PI * 41; // 257.61
  const rhythmDashOffset = rhythmRingCirc * (1 - rhythmProgressClamped / 100);
  const rhythmStrokeColor =
    rhythmProgressClamped >= 82
      ? '#fbbf24'
      : rhythmProgressClamped >= 64
        ? '#34d399'
        : rhythmProgressClamped >= 38
          ? '#38bdf8'
          : '#94a3b8';
  const sprintRingCirc = 2 * Math.PI * 43; // 270.18
  const sprintSegArc = 44;

  const leftRhythmControl = (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto flex flex-col items-center gap-1.5 shrink-0 ${
        settings.leftHandedMobile ? 'order-3' : 'order-1'
      }`}
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      {hud.cameraMode === 'jockey' && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              controllerRef.current?.setLookYaw(-1);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              controllerRef.current?.setLookYaw(0);
            }}
            onPointerLeave={() => controllerRef.current?.setLookYaw(0)}
            onPointerCancel={() => controllerRef.current?.setLookYaw(0)}
            className="min-h-[26px] px-2 rounded-full clay-card-dark text-[9px] font-extrabold text-slate-100 whitespace-nowrap"
          >
            <Eye className="w-2.5 h-2.5 inline mr-0.5" />Q
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              controllerRef.current?.setLookYaw(1);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              controllerRef.current?.setLookYaw(0);
            }}
            onPointerLeave={() => controllerRef.current?.setLookYaw(0)}
            onPointerCancel={() => controllerRef.current?.setLookYaw(0)}
            className="min-h-[26px] px-2 rounded-full clay-card-dark text-[9px] font-extrabold text-slate-100 whitespace-nowrap"
          >
            E<Eye className="w-2.5 h-2.5 inline ml-0.5" />
          </button>
        </div>
      )}

      <button
        type="button"
        onPointerDown={(e) => {
          e.stopPropagation();
          const hint: 'perfect' | 'good' | 'early' | 'tap' =
            rhythmProgressClamped >= 82
              ? 'perfect'
              : rhythmProgressClamped >= 64
                ? 'good'
                : rhythmProgressClamped < 34
                  ? 'early'
                  : 'tap';
          fireRhythmPop(hint, true);
          controllerRef.current?.triggerRhythm();
        }}
        aria-label="Ritim Zamanlama"
        className={`relative overflow-visible rounded-full flex items-center justify-center transition-transform active:scale-90 select-none drop-shadow-[0_10px_18px_rgba(12,24,48,0.48)] ${
          isCompactLandscape ? 'w-[72px] h-[72px]' : 'w-[84px] h-[84px]'
        }`}
      >
        {/* Clay Bubble-Pop Burst Feedback on Every Rhythm Tap */}
        {rhythmPopSeq > 0 && (
          <span
            key={rhythmPopSeq}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-visible"
          >
            <span
              className={`anim-clay-pop-ring absolute inset-[-4px] rounded-full border-[3.5px] ${
                rhythmPopPalette === 'perfect'
                  ? 'border-amber-300 shadow-[0_0_20px_rgba(251,191,36,0.9)]'
                  : rhythmPopPalette === 'good'
                    ? 'border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.85)]'
                    : rhythmPopPalette === 'early'
                      ? 'border-rose-400 shadow-[0_0_14px_rgba(251,113,133,0.8)]'
                      : 'border-sky-300 shadow-[0_0_14px_rgba(56,189,248,0.8)]'
              }`}
            />
            <span
              className={`anim-clay-pop-ring absolute inset-1 rounded-full border-2 opacity-80 ${
                rhythmPopPalette === 'perfect'
                  ? 'border-yellow-100'
                  : rhythmPopPalette === 'good'
                    ? 'border-emerald-100'
                    : 'border-white'
              }`}
            />
            {[
              { dx: '0px', dy: '-52px', sz: 'w-3 h-3' },
              { dx: '37px', dy: '-37px', sz: 'w-2.5 h-2.5' },
              { dx: '52px', dy: '0px', sz: 'w-3 h-3' },
              { dx: '37px', dy: '37px', sz: 'w-2.5 h-2.5' },
              { dx: '0px', dy: '52px', sz: 'w-2.5 h-2.5' },
              { dx: '-37px', dy: '37px', sz: 'w-2.5 h-2.5' },
              { dx: '-52px', dy: '0px', sz: 'w-3 h-3' },
              { dx: '-37px', dy: '-37px', sz: 'w-2.5 h-2.5' },
            ].map((b, i) => (
              <span
                key={i}
                style={{ '--dx': b.dx, '--dy': b.dy } as React.CSSProperties}
                className={`anim-clay-pop-drop absolute ${b.sz} rounded-full border border-white/80 shadow-sm ${
                  rhythmPopPalette === 'perfect'
                    ? i % 2 === 0
                      ? 'bg-amber-300'
                      : 'bg-yellow-200'
                    : rhythmPopPalette === 'good'
                      ? i % 2 === 0
                        ? 'bg-emerald-300'
                        : 'bg-teal-200'
                      : rhythmPopPalette === 'early'
                        ? 'bg-rose-300'
                        : 'bg-sky-300'
                }`}
              />
            ))}
            <span
              className={`anim-clay-pop-label absolute -top-5 px-2 py-0.5 rounded-full text-[10px] font-black tracking-wide whitespace-nowrap border border-white/80 shadow-md ${
                rhythmPopPalette === 'perfect'
                  ? 'bg-amber-400 text-amber-950'
                  : rhythmPopPalette === 'good'
                    ? 'bg-emerald-400 text-emerald-950'
                    : rhythmPopPalette === 'early'
                      ? 'bg-rose-500 text-white'
                      : 'bg-sky-400 text-sky-950'
              }`}
            >
              {rhythmPopPalette === 'perfect'
                ? 'MÜKEMMEL!'
                : rhythmPopPalette === 'good'
                  ? 'İYİ!'
                  : rhythmPopPalette === 'early'
                    ? 'ERKEN'
                    : 'PİT!'}
            </span>
          </span>
        )}
        {/* Outer rotating orbital ring & animated perimeter gauge */}
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none">
          {/* Continuously orbiting outer halo ring */}
          <g
            className={
              rhythmProgressClamped >= 82
                ? 'origin-center animate-[spin_2.2s_linear_infinite]'
                : 'origin-center animate-[spin_5.2s_linear_infinite]'
            }
          >
            <circle
              cx="50"
              cy="50"
              r="47.5"
              fill="none"
              stroke={rhythmProgressClamped >= 82 ? 'rgba(251,191,36,0.75)' : 'rgba(56,189,248,0.45)'}
              strokeWidth="1.6"
              strokeDasharray="34 26 14 26"
              strokeLinecap="round"
            />
            <circle
              cx="50"
              cy="2.5"
              r="2.2"
              fill={rhythmProgressClamped >= 82 ? '#fde68a' : '#7dd3fc'}
            />
          </g>

          {/* Counter-rotating fine inner orbital ticks */}
          <circle
            cx="50"
            cy="50"
            r="44.2"
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="1"
            strokeDasharray="3 7"
            className="origin-center animate-[spin_9s_linear_infinite_reverse]"
          />

          {/* Base gauge track */}
          <circle
            cx="50"
            cy="50"
            r="41"
            fill="none"
            stroke="rgba(15,23,42,0.85)"
            strokeWidth="5.2"
          />

          {/* Good zone arc (64% - 82%) */}
          <circle
            cx="50"
            cy="50"
            r="41"
            fill="none"
            stroke="rgba(52,211,153,0.34)"
            strokeWidth="5.2"
            strokeDasharray={`${rhythmRingCirc * 0.18} ${rhythmRingCirc}`}
            transform="rotate(140.4 50 50)"
          />

          {/* Perfect sweet-spot arc (82% - 100%) */}
          <circle
            cx="50"
            cy="50"
            r="41"
            fill="none"
            stroke="rgba(251,191,36,0.52)"
            strokeWidth="5.6"
            strokeDasharray={`${rhythmRingCirc * 0.18} ${rhythmRingCirc}`}
            transform="rotate(205.2 50 50)"
          />

          {/* Live animated progress fill arc */}
          <circle
            cx="50"
            cy="50"
            r="41"
            fill="none"
            stroke={rhythmStrokeColor}
            strokeWidth="5.4"
            strokeDasharray={rhythmRingCirc}
            strokeDashoffset={rhythmDashOffset}
            strokeLinecap="round"
            transform="rotate(-90 50 50)"
          />

          {/* Leading orbiting progress tip */}
          <g transform={`rotate(${rhythmProgressClamped * 3.6} 50 50)`}>
            <circle cx="50" cy="9" r="3.4" fill="#ffffff" stroke={rhythmStrokeColor} strokeWidth="1.6" />
          </g>
        </svg>

        {/* Circular Soft-3D Clay Inner Face */}
        <div
          className={`relative z-10 w-[72%] h-[72%] rounded-full border-2 flex flex-col items-center justify-center text-center px-1 shadow-[inset_0_4px_7px_rgba(255,255,255,0.45),inset_0_-5px_8px_rgba(0,0,0,0.35)] ${
            rhythmProgressClamped >= 82
              ? 'bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 border-amber-100 text-amber-950'
              : rhythmProgressClamped >= 64
                ? 'bg-gradient-to-b from-emerald-400 to-emerald-600 border-emerald-100 text-emerald-950'
                : 'bg-gradient-to-b from-[#2b3f70] to-[#172546] border-sky-200/45 text-white'
          }`}
        >
          <span
            className={`font-mono text-[8px] font-extrabold leading-none ${
              rhythmProgressClamped >= 64 ? 'opacity-85' : 'text-emerald-300'
            }`}
          >
            %{hud.harmony}
          </span>
          <span className="text-[10px] font-black tracking-wider leading-tight mt-0.5">
            RİTİM
          </span>
          {qualityBadge ? (
            <span
              className={`font-display-turf text-[8.5px] font-black leading-none mt-0.5 ${
                rhythmProgressClamped >= 64 ? 'text-slate-950' : qualityBadge.cls
              }`}
            >
              {qualityBadge.label}
              {hud.rhythmStreak > 1 ? ` x${hud.rhythmStreak}` : ''}
            </span>
          ) : (
            <span
              className={`font-mono text-[9px] font-extrabold tabular-nums leading-none mt-0.5 ${
                rhythmProgressClamped >= 64 ? 'opacity-90' : 'text-sky-100'
              }`}
            >
              %{Math.round(hud.rhythmProgress)}
            </span>
          )}
        </div>
      </button>
    </div>
  );

  // Stacked Circular Kamçı Vur (Top — Straightaway Burst) + Oversized Dizgin (Bottom — Rapid Tempo Tap)
  const rightActionStack = (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto flex flex-col items-center ${
        isCompactLandscape ? 'gap-1.5' : 'gap-2'
      } shrink-0 ${settings.leftHandedMobile ? 'order-1' : 'order-3'}`}
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* 1. Circular Kamçı Vur (TOP — Reserved for Final Straightaway Burst) */}
      <button
        type="button"
        disabled={hud.sprintCharges < 1}
        onPointerDown={(e) => {
          e.stopPropagation();
          setWhipPopSeq((s) => s + 1);
          controllerRef.current?.triggerSprint();
        }}
        aria-label="Kamçı Vur"
        title="Kamçı Vur — Son Düzlükte Patlayıcı Sprint (Shift)"
        className={`relative overflow-visible rounded-full flex items-center justify-center transition-transform active:scale-92 select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.6)] ${
          isCompactLandscape ? 'w-[56px] h-[56px]' : 'w-[64px] h-[64px]'
        } ${hud.sprintCharges < 1 ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      >
        {hud.specialFinalAvailable && hud.sprintCharges > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-4 px-1.5 py-0.5 rounded-full bg-rose-500 border border-white/80 text-[8px] font-black tracking-wider text-white shadow-md whitespace-nowrap anim-clay-pulse"
          >
            DÜZLÜK!
          </span>
        )}
        {whipPopSeq > 0 && (
          <span
            key={whipPopSeq}
            aria-hidden="true"
            className="anim-clay-pop-ring pointer-events-none absolute inset-[-4px] rounded-full border-[3px] border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.9)]"
          />
        )}
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none">
          {(hud.isSprinting || hud.specialFinalAvailable) && (
            <circle
              cx="50"
              cy="50"
              r="48"
              fill="none"
              stroke={hud.specialFinalAvailable ? 'rgba(251,113,133,0.9)' : 'rgba(251,191,36,0.75)'}
              strokeWidth="2.0"
              strokeDasharray="20 18"
              strokeLinecap="round"
              className="origin-center animate-[spin_2.0s_linear_infinite]"
            />
          )}

          {/* 5 curved whip charge segments around the Kamçı Vur circle */}
          {[0, 1, 2, 3, 4].map((idx) => {
            const rotDeg = -90 + idx * 72 + 4;
            const filled = idx < hud.sprintCharges;
            const charging = idx === hud.sprintCharges;
            const activeStroke = hud.specialFinalAvailable ? '#fb7185' : '#fbbf24';
            return (
              <React.Fragment key={idx}>
                <circle
                  cx="50"
                  cy="50"
                  r="43"
                  fill="none"
                  stroke="rgba(15,23,42,0.86)"
                  strokeWidth="5.4"
                  strokeDasharray={`${sprintSegArc} ${sprintRingCirc}`}
                  strokeLinecap="round"
                  transform={`rotate(${rotDeg} 50 50)`}
                />
                {filled && (
                  <circle
                    cx="50"
                    cy="50"
                    r="43"
                    fill="none"
                    stroke={activeStroke}
                    strokeWidth="5.4"
                    strokeDasharray={`${sprintSegArc} ${sprintRingCirc}`}
                    strokeLinecap="round"
                    transform={`rotate(${rotDeg} 50 50)`}
                  />
                )}
                {charging && hud.sprintRegenFrac > 0.02 && (
                  <circle
                    cx="50"
                    cy="50"
                    r="43"
                    fill="none"
                    stroke="rgba(251,191,36,0.58)"
                    strokeWidth="5.4"
                    strokeDasharray={`${sprintSegArc * Math.min(1, hud.sprintRegenFrac)} ${sprintRingCirc}`}
                    strokeLinecap="round"
                    transform={`rotate(${rotDeg} 50 50)`}
                  />
                )}
              </React.Fragment>
            );
          })}
        </svg>

        <div
          className={`relative z-10 w-[74%] h-[74%] rounded-full border-2 flex flex-col items-center justify-center text-center px-0.5 shadow-[inset_0_4px_7px_rgba(255,255,255,0.5),inset_0_-5px_8px_rgba(0,0,0,0.34)] ${
            hud.sprintCharges < 1
              ? 'bg-gradient-to-b from-slate-700 to-slate-800 border-white/20 text-slate-400'
              : hud.specialFinalAvailable
                ? 'bg-gradient-to-b from-rose-400 to-rose-600 border-rose-100 text-white'
                : 'bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 border-amber-100 text-amber-950'
          }`}
        >
          <Zap
            className={`w-2.5 h-2.5 shrink-0 ${
              hud.sprintCharges < 1
                ? 'text-slate-400'
                : hud.specialFinalAvailable
                  ? 'text-white'
                  : 'text-amber-900'
            }`}
          />
          <span className="text-[7.5px] sm:text-[8px] font-black tracking-tight leading-none mt-0.5">
            {hud.specialFinalAvailable ? 'FİNAL' : 'KAMÇI'}
          </span>
          <span
            className={`font-mono text-[8px] font-extrabold tabular-nums leading-none mt-0.5 ${
              hud.sprintCharges < 1
                ? 'text-slate-400'
                : hud.specialFinalAvailable
                  ? 'text-rose-50'
                  : 'text-amber-950'
            }`}
          >
            {hud.sprintCharges}/5
          </span>
        </div>
      </button>

      {/* 2. Large Circular Dizgin (BOTTOM — Primary Rapid-Tap Tempo Control) */}
      <button
        type="button"
        onPointerDown={(e) => {
          e.stopPropagation();
          setReinActive(true);
          setReinPopSeq((s) => s + 1);
          triggerHaptic(hud.rhythmProgress >= 72 ? [14, 18, 12] : [14]);
          controllerRef.current?.triggerRein();
          controllerRef.current?.setEasePace(true);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          setReinActive(false);
          controllerRef.current?.setEasePace(false);
        }}
        onPointerLeave={() => {
          setReinActive(false);
          controllerRef.current?.setEasePace(false);
        }}
        onPointerCancel={() => {
          setReinActive(false);
          controllerRef.current?.setEasePace(false);
        }}
        aria-label="Dizgin Kontrolü"
        title="Hızlı Dokun veya Basılı Tut: Tempoyu Doldur ve Ritim Kur (F / S)"
        className={`relative overflow-visible rounded-full flex items-center justify-center transition-transform active:scale-90 select-none drop-shadow-[0_10px_18px_rgba(12,24,48,0.52)] ${
          isCompactLandscape ? 'w-[70px] h-[70px]' : 'w-[82px] h-[82px]'
        }`}
      >
        {reinPopSeq > 0 && (
          <span
            key={reinPopSeq}
            aria-hidden="true"
            className="anim-clay-pop-ring pointer-events-none absolute inset-[-4px] rounded-full border-[3px] border-sky-300 shadow-[0_0_16px_rgba(56,189,248,0.85)]"
          />
        )}
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none">
          <circle
            cx="50"
            cy="50"
            r="46.5"
            fill="none"
            stroke={reinActive ? 'rgba(125,211,252,0.95)' : 'rgba(56,189,248,0.56)'}
            strokeWidth={reinActive ? '3.6' : '2.4'}
            strokeDasharray="26 14 12 14"
            strokeLinecap="round"
            className={
              reinActive
                ? 'origin-center animate-[spin_1.3s_linear_infinite]'
                : 'origin-center animate-[spin_6.5s_linear_infinite]'
            }
          />
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="none"
            stroke="rgba(15,23,42,0.82)"
            strokeWidth="4.2"
          />
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="4.2"
            strokeDasharray={`${2 * Math.PI * 42 * (Math.min(100, Math.max(8, hud.rhythmProgress)) / 100)} ${2 * Math.PI * 42}`}
            strokeLinecap="round"
            transform="rotate(-90 50 50)"
          />
        </svg>
        <div
          className={`relative z-10 w-[76%] h-[76%] rounded-full border-2 flex flex-col items-center justify-center text-center shadow-[inset_0_4px_7px_rgba(255,255,255,0.5),inset_0_-5px_8px_rgba(0,0,0,0.34)] ${
            reinActive
              ? 'bg-gradient-to-b from-sky-300 via-sky-400 to-sky-500 border-white text-sky-950'
              : 'bg-gradient-to-b from-[#2b4275] to-[#172546] border-sky-300/80 text-white'
          }`}
        >
          <span className="text-[11px] font-black tracking-wide leading-none">DİZGİN</span>
          <span
            className={`text-[8px] font-extrabold mt-0.5 leading-none ${
              reinActive ? 'text-sky-950' : 'text-sky-300'
            }`}
          >
            HIZ · TEMPO+
          </span>
        </div>
      </button>

      {/* 3. Left / Right Dual Whip Hand Selector (Landscape/Desktop only — portrait uses clean touch drag + main whip button) */}
      {isLandscape && (
        <div
          className={`grid grid-cols-2 gap-1 ${
            isCompactLandscape ? 'w-[70px]' : 'w-[84px]'
          }`}
        >
          <button
            type="button"
            disabled={hud.sprintCharges < 1}
            onPointerDown={(e) => {
              e.stopPropagation();
              controllerRef.current?.triggerSprint('left');
            }}
            aria-label="Sol Kamçı"
            title="Sol Elde Kamçı (Z)"
            className={`min-h-[24px] rounded-full text-[8.5px] font-black tracking-tight transition-transform active:scale-95 select-none ${
              hud.sprintCharges < 1
                ? 'bg-slate-800/80 border border-white/15 text-slate-400 cursor-not-allowed'
                : hud.whipSide === 'left'
                  ? 'clay-btn-amber'
                  : 'clay-card-dark hover:brightness-110'
            }`}
          >
            ◄ SOL
          </button>
          <button
            type="button"
            disabled={hud.sprintCharges < 1}
            onPointerDown={(e) => {
              e.stopPropagation();
              controllerRef.current?.triggerSprint('right');
            }}
            aria-label="Sağ Kamçı"
            title="Sağ Elde Kamçı (X)"
            className={`min-h-[24px] rounded-full text-[8.5px] font-black tracking-tight transition-transform active:scale-95 select-none ${
              hud.sprintCharges < 1
                ? 'bg-slate-800/80 border border-white/15 text-slate-400 cursor-not-allowed'
                : hud.whipSide === 'right'
                  ? 'clay-btn-amber'
                  : 'clay-card-dark hover:brightness-110'
            }`}
          >
            SAĞ ►
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`absolute inset-0 pointer-events-none flex flex-col justify-between p-1.5 sm:p-2.5 overflow-hidden ${
        hudLargeText ? 'text-[15px] sm:text-base' : ''
      }`}
    >
      {/* PERIPHERAL EDGE CUES (pure CSS gradients, zero backdrop-filter over WebGL) */}
      {actionFocusActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-150"
        >
          {(isSprintAction || isBlockedAction || isCornering) && (
            <div
              className="absolute inset-0"
              style={{
                background: isSprintAction
                  ? `radial-gradient(ellipse 76% 72% at 50% 50%, transparent 56%, ${sprintGlowColor} 92%, rgba(15, 23, 42, 0.34) 100%)`
                  : isBlockedAction
                    ? `radial-gradient(ellipse 78% 74% at 50% 50%, transparent 60%, ${blockedGlowColor} 94%, rgba(15, 23, 42, 0.26) 100%)`
                    : `radial-gradient(ellipse 80% 76% at 50% 50%, transparent 62%, ${cornerGlowColor} 95%, rgba(15, 23, 42, 0.22) 100%)`,
              }}
            />
          )}

          {contactActive && (hud.contactSide === 'left' || hud.contactSide === 'both') && (
            <div
              className="absolute inset-y-0 left-0 w-2 sm:w-3"
              style={{
                opacity: Math.max(0.32, Math.min(0.8, hud.contactFlash)),
                background: `linear-gradient(90deg, ${alertEdgeRgba} 0%, transparent 100%)`,
                boxShadow: `inset 4px 0 12px ${alertEdgeRgba}`,
              }}
            />
          )}
          {contactActive && (hud.contactSide === 'right' || hud.contactSide === 'both') && (
            <div
              className="absolute inset-y-0 right-0 w-2 sm:w-3"
              style={{
                opacity: Math.max(0.32, Math.min(0.8, hud.contactFlash)),
                background: `linear-gradient(270deg, ${alertEdgeRgba} 0%, transparent 100%)`,
                boxShadow: `inset -4px 0 12px ${alertEdgeRgba}`,
              }}
            />
          )}

          {isSprintAction && (
            <>
              <div
                className="absolute inset-y-0 left-0 w-4 sm:w-6"
                style={{
                  background: `linear-gradient(90deg, ${sprintGlowColor} 0%, transparent 100%)`,
                  boxShadow: hud.specialFinalAvailable
                    ? 'inset 3px 0 12px rgba(244, 63, 94, 0.28)'
                    : 'inset 3px 0 12px rgba(251, 191, 36, 0.24)',
                }}
              />
              <div
                className="absolute inset-y-0 right-0 w-4 sm:w-6"
                style={{
                  background: `linear-gradient(270deg, ${sprintGlowColor} 0%, transparent 100%)`,
                  boxShadow: hud.specialFinalAvailable
                    ? 'inset -3px 0 12px rgba(244, 63, 94, 0.28)'
                    : 'inset -3px 0 12px rgba(251, 191, 36, 0.24)',
                }}
              />
            </>
          )}

          {isCornering && (
            <div
              className="absolute inset-y-0 left-0 w-4 sm:w-7 transition-opacity duration-150"
              style={{
                opacity: 0.35 + cornerIntensity * 0.45,
                background:
                  'linear-gradient(90deg, rgba(56, 189, 248, 0.18) 0%, rgba(251, 191, 36, 0.06) 45%, transparent 100%)',
              }}
            />
          )}

          {isBlockedAction && (
            <div
              className="absolute inset-0"
              style={{
                boxShadow:
                  hud.laneAdvice === 'inside_open'
                    ? 'inset 0 6px 20px rgba(244, 63, 94, 0.26), inset 8px 0 22px rgba(52, 211, 153, 0.26)'
                    : hud.laneAdvice === 'outside_open'
                      ? 'inset 0 6px 20px rgba(244, 63, 94, 0.26), inset -8px 0 22px rgba(52, 211, 153, 0.26)'
                      : 'inset 0 8px 24px rgba(244, 63, 94, 0.28), inset 0 -6px 18px rgba(244, 63, 94, 0.16)',
              }}
            />
          )}
        </div>
      )}

      {/* TOP BROADCAST BUG + MINIMAP */}
      <div className="flex items-start justify-between gap-1 sm:gap-1.5 w-full">
        <div className="flex flex-col gap-1 min-w-0 flex-1 max-w-[calc(100%-64px)] sm:max-w-[calc(100%-96px)]">
          {/* Primary Clay Telemetry & Controls Pill */}
          <div className="pointer-events-auto flex flex-nowrap items-center justify-between gap-1 sm:gap-2 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full clay-card-dark w-full overflow-hidden">
            {/* Clean Broadcast Top Telemetry Numerals (Speed/Tempo/Stamina anchored at Bottom Center) */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 whitespace-nowrap">
              <div className="flex items-baseline gap-0.5 shrink-0" title="Sıralama">
                <span className="font-display-turf text-sm sm:text-base font-black italic tabular-nums text-amber-300 leading-none">
                  {hud.rank}
                </span>
                <span className="font-mono text-[9px] text-sky-200/75 tabular-nums">
                  /{hud.totalRunners}
                </span>
              </div>

              <div className="h-3.5 w-px bg-white/20 shrink-0" />
              <div className="flex items-baseline gap-0.5 shrink-0" title="Finişe Kalan Mesafe">
                <span className="text-[8.5px] font-bold uppercase text-sky-200/75 hidden sm:inline">
                  Kalan
                </span>
                <span className="font-mono text-[10.5px] sm:text-xs font-extrabold tabular-nums text-emerald-300">
                  {hud.remainingMeters}m
                </span>
              </div>

              <div className="hidden min-[420px]:block h-3.5 w-px bg-white/20 shrink-0" />
              <div className="hidden min-[420px]:flex items-baseline gap-1 font-mono text-[10px] sm:text-[11px] text-white tabular-nums shrink-0" title="Koşu Süresi (dk:sn)">
                <span>{formatRaceTime(hud.raceTimeSec, 1)}</span>
              </div>

              <div className="hidden sm:block h-3.5 w-px bg-white/20 shrink-0" />
              <div className="hidden sm:flex items-baseline gap-1 font-mono text-[11px] tabular-nums shrink-0">
                <span className="font-bold text-amber-300">
                  {hud.rank === 1 ? 'LİDER' : `+${hud.gapToLeaderSec.toFixed(2)}s`}
                </span>
              </div>
            </div>

            {/* Compact Clay Utility Controls */}
            <div className="flex items-center gap-1 shrink-0 ml-auto">
              {!cleanHud && hud.weatherEventLabel && (
                <span
                  className="hidden sm:inline-flex items-center justify-center w-5 h-5 text-sky-300 shrink-0"
                  title={hud.weatherEventLabel}
                >
                  {hud.weatherEventType === 'drizzle' ? (
                    <CloudRain className="w-3.5 h-3.5 text-sky-300" />
                  ) : hud.weatherEventType === 'sun_glare' ? (
                    <Sun className="w-3.5 h-3.5 text-amber-300" />
                  ) : (
                    <CloudFog className="w-3.5 h-3.5 text-slate-200" />
                  )}
                </span>
              )}

              <div className="hidden lg:flex items-center gap-0.5 clay-inset-dark rounded-full px-1 py-0.5">
                {CAMERA_OPTIONS.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => controllerRef.current?.setCameraMode(cam.id)}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold transition-colors whitespace-nowrap shrink-0 ${
                      hud.cameraMode === cam.id
                        ? 'clay-btn-amber'
                        : 'text-sky-100/80 hover:text-white'
                    }`}
                  >
                    {cam.short}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => controllerRef.current?.cycleCamera()}
                className="lg:hidden min-h-[28px] flex items-center gap-0.5 px-2 py-0.5 rounded-full clay-btn-sky text-[9.5px] font-black whitespace-nowrap shrink-0"
                title="Kamera Değiştir (C)"
              >
                <Camera className="w-3 h-3 shrink-0" />
                <span>{activeCamObj.short}</span>
              </button>

              <button
                type="button"
                onClick={() => setCleanHud((v) => !v)}
                className={`min-h-[28px] min-w-[28px] flex items-center justify-center rounded-full shrink-0 ${
                  cleanHud
                    ? 'clay-btn-amber'
                    : 'bg-white/14 hover:bg-white/24 text-white border border-white/20'
                }`}
                title={cleanHud ? 'Detaylı HUD Göster' : 'Sade Görünüm'}
              >
                {cleanHud ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (controllerRef.current) setMuted(controllerRef.current.toggleMute());
                }}
                className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-full bg-white/14 hover:bg-white/24 border border-white/20 shrink-0"
                title="Sesi Kapat / Aç"
              >
                {muted ? (
                  <VolumeX className="w-3 h-3 text-rose-300" />
                ) : (
                  <Volume2 className="w-3 h-3 text-white" />
                )}
              </button>

              {hud.phase === 'replay' ? (
                <button
                  type="button"
                  onClick={() => {
                    controllerRef.current?.stopReplay();
                    onExitReplay?.();
                  }}
                  className="min-h-[28px] flex items-center gap-1 px-2.5 py-0.5 rounded-full clay-btn-amber text-[10px] font-black whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{hud.isSavedReplay ? 'Geçmiş' : 'Sonuç'}</span>
                </button>
              ) : hud.phase === 'cooldown' ? (
                <button
                  type="button"
                  onClick={() => {
                    controllerRef.current?.silenceCommentaryAndSfx();
                    if (!hud.postFinishReady) {
                      controllerRef.current?.skipPostFinishCooldown();
                    }
                    onOpenResults?.();
                  }}
                  className="min-h-[28px] flex items-center gap-1 px-2.5 py-0.5 rounded-full clay-btn-amber text-[10px] font-black whitespace-nowrap shrink-0"
                >
                  <FastForward className="w-3 h-3" />
                  <span>Sonuçlar</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onPause}
                    className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-full bg-white/14 hover:bg-white/24 border border-white/20 shrink-0"
                    title="Duraklat (Esc)"
                  >
                    <Pause className="w-3 h-3 text-white" />
                  </button>
                  {onMainMenu && (
                    <button
                      type="button"
                      onClick={handleRequestExit}
                      className="min-h-[28px] flex items-center gap-0.5 px-2 py-0.5 rounded-full clay-btn-coral text-[9.5px] font-black whitespace-nowrap shrink-0"
                      title="Yarıştan Çık"
                    >
                      <LogOut className="w-3 h-3 shrink-0" />
                      <span className="hidden xs:inline sm:inline">Çık</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Slim Rounded Order Ticker — LIVE RACING ONLY & hidden in Clean HUD */}
          {hud.phase === 'racing' && !cleanHud && compactStandings.length > 0 && (
            <div className="pointer-events-none inline-flex items-center gap-1.5 sm:gap-2 px-2.5 py-1 rounded-full clay-card-dark w-fit max-w-full overflow-hidden">
              {compactStandings.map((r, idx) => (
                <React.Fragment key={r.id}>
                  {idx > 0 && <span className="w-px h-2.5 bg-white/20 shrink-0" />}
                  <div
                    className={`inline-flex items-center gap-1 text-[9.5px] leading-none whitespace-nowrap shrink-0 ${
                      r.isPlayer ? 'text-amber-300 font-black' : 'text-sky-100 font-semibold'
                    }`}
                  >
                    <span className="font-mono tabular-nums text-sky-200/80">{r.rank}.</span>
                    <span
                      className="w-1.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: r.silkColor }}
                    />
                    <span className="max-w-[54px] truncate">{r.name.split(' ')[0]}</span>
                  </div>
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Unified Single-Line Priority Pill under Standings (keeps center horse & track 100% clear) */}
          {hud.phase === 'racing' && !cleanHud && (() => {
            if (hud.sameSideWhipWarn) {
              return (
                <div className="pointer-events-none inline-flex items-center px-3 py-0.5 rounded-full clay-btn-coral text-[9.5px] font-black tracking-wide w-fit max-w-full truncate">
                  Aynı Taraf Kamçı · El Değiştir ({hud.whipSide === 'right' ? '◄ SOL' : 'SAĞ ►'})
                </div>
              );
            }
            if (hud.blockedAhead && hud.laneAdvice) {
              return (
                <div className="pointer-events-none inline-flex items-center px-3 py-0.5 rounded-full clay-btn-amber text-[9.5px] font-black tracking-wide w-fit max-w-full truncate">
                  {hud.laneAdvice === 'inside_open' ? '◄ İÇ KULVAR AÇIK' : 'DIŞ KULVAR AÇIK ►'}
                </div>
              );
            }
            if (Math.abs(hud.tiredDriftDir) > 0.1) {
              return (
                <div className="pointer-events-none inline-flex items-center px-3 py-0.5 rounded-full clay-btn-amber text-[9.5px] font-black tracking-wide w-fit max-w-full truncate">
                  {hud.tiredDriftDir > 0 ? 'Dışa Yatıyor ◄ Sürükle' : 'İçe Yatıyor ► Sürükle'}
                </div>
              );
            }
            if (hud.scenarioCue) {
              return (
                <div
                  key={hud.scenarioCue.label}
                  className={`anim-hud-callout pointer-events-none inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[9.5px] font-black tracking-wide w-fit max-w-full truncate ${
                    hud.scenarioCue.tone === 'rose'
                      ? 'clay-btn-coral'
                      : hud.scenarioCue.tone === 'sky'
                        ? 'clay-btn-sky'
                        : hud.scenarioCue.tone === 'emerald'
                          ? 'clay-btn-emerald'
                          : 'clay-btn-amber'
                  }`}
                >
                  <span className="truncate">{hud.scenarioCue.label}</span>
                </div>
              );
            }
            if (commentary) {
              return (
                <div className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full clay-card-dark text-[9.5px] text-white w-fit max-w-[min(360px,82vw)]">
                  <span className="font-display-turf text-[9px] font-black tracking-wider text-amber-300 shrink-0">
                    SPİKER
                  </span>
                  <span className="truncate font-medium">{commentary.text}</span>
                </div>
              );
            }
            return null;
          })()}
        </div>

        {/* Compact Top-Right Real Track Minimap */}
        <div
          className={`${
            isLandscape ? 'w-20 sm:w-24 p-1.5' : 'w-[60px] sm:w-20 p-1.5'
          } rounded-2xl clay-card-dark shrink-0`}
        >
          <svg
            viewBox={`0 0 ${vbW} ${vbH}`}
            className={isLandscape ? 'w-full h-10 sm:h-12' : 'w-full h-9 sm:h-11'}
          >
            {outline.length > 0 && (
              <polygon
                points={mapPoints}
                fill="none"
                stroke="#64748b"
                strokeWidth={Math.max(4, vbW * 0.032)}
                strokeLinejoin="round"
              />
            )}
            {hud.runners.map((r) => {
              const cx = r.x - minX + pad;
              const cy = r.z - minZ + pad;
              return (
                <circle
                  key={r.id}
                  cx={cx}
                  cy={cy}
                  r={r.isPlayer ? Math.max(6, vbW * 0.028) : Math.max(4, vbW * 0.019)}
                  fill={r.isPlayer ? playerMarkerHex : r.silkColor}
                  stroke={r.isPlayer ? '#ffffff' : '#0f172a'}
                  strokeWidth={r.isPlayer ? 2.5 : 1}
                />
              );
            })}
          </svg>
        </div>
      </div>

      {/* LOWER-THIRD COMPACT STATUS OVERLAYS (UNOBSTRUCTED CENTER TRACK VIEW) */}
      <div className={`flex flex-col items-center gap-1.5 mt-auto ${isCompactLandscape ? 'mb-1' : 'mb-1.5'}`}>
        {hud.phase === 'countdown' && (
          <div
            className={`pointer-events-auto w-[min(360px,92vw)] clay-card-dark flex flex-col ${
              isCompactLandscape ? 'px-3 py-2 gap-1.5' : 'px-3.5 py-2.5 gap-2'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-display-turf text-2xl font-black italic tabular-nums text-amber-300 leading-none shrink-0">
                  {Math.ceil(hud.countdownSec)}
                </span>
                <div className="min-w-0">
                  <div className="text-[9.5px] font-black tracking-widest text-amber-300 uppercase leading-none">
                    Start Refleksi
                  </div>
                  <div className="text-[10.5px] text-sky-100 truncate mt-0.5 font-semibold">
                    {!hud.startGate.locked
                      ? 'Sarı alanda SPACE veya tıkla!'
                      : hud.startGate.quality === 'perfect'
                        ? 'PATLAYICI ÇIKIŞ KİLİTLENDİ!'
                        : hud.startGate.quality === 'good'
                          ? 'TEMİZ ÇIKIŞ KİLİTLENDİ!'
                          : 'ERKEN TEPKİ · Dengeli çıkış'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={hud.startGate.locked}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  controllerRef.current?.triggerStartGate();
                }}
                className={`min-h-[34px] px-3.5 py-1 rounded-full text-[11px] font-black whitespace-nowrap shrink-0 transition-transform active:scale-95 ${
                  hud.startGate.locked
                    ? hud.startGate.quality === 'perfect'
                      ? 'clay-btn-amber'
                      : hud.startGate.quality === 'good'
                        ? 'clay-btn-emerald'
                        : 'bg-slate-700 text-slate-300'
                    : 'clay-btn-amber'
                }`}
              >
                {hud.startGate.locked ? 'KİLİTLİ' : 'ÇIKIŞ'}
              </button>
            </div>

            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                controllerRef.current?.triggerStartGate();
              }}
              className="relative h-4 w-full rounded-full clay-inset-dark overflow-hidden cursor-pointer select-none"
              role="button"
              tabIndex={0}
              aria-label="Start Refleksi Zamanlama Çubuğu"
            >
              <div className="absolute inset-y-0 left-[64%] w-[32%] bg-emerald-700/75 border-x border-emerald-400/50" />
              <div className="absolute inset-y-0 left-[78%] w-[12%] bg-amber-400/95 border-x-2 border-white" />
              <div
                className={`absolute inset-y-0 left-0 transition-none ${
                  (hud.startGate.locked ? hud.startGate.lockedCursor : hud.startGate.cursor) >= 78 &&
                  (hud.startGate.locked ? hud.startGate.lockedCursor : hud.startGate.cursor) <= 90
                    ? 'bg-amber-300/85'
                    : 'bg-sky-400/80'
                }`}
                style={{
                  width: `${hud.startGate.locked ? hud.startGate.lockedCursor : hud.startGate.cursor}%`,
                }}
              />
              <div
                className="absolute top-0 bottom-0 w-1.5 -translate-x-1/2 bg-white rounded-full"
                style={{
                  left: `${hud.startGate.locked ? hud.startGate.lockedCursor : hud.startGate.cursor}%`,
                }}
              />
            </div>
          </div>
        )}

        {hud.phase === 'racing' &&
          hud.startGate.feedbackTimer > 0 &&
          hud.startGate.quality !== 'none' && (
            <div
              className={`px-3.5 py-1 rounded-full text-[10.5px] font-display-turf font-black tracking-wide ${
                hud.startGate.quality === 'perfect'
                  ? 'clay-btn-amber'
                  : hud.startGate.quality === 'good'
                    ? 'clay-btn-emerald'
                    : 'clay-card-dark'
              }`}
            >
              {hud.startGate.quality === 'perfect'
                ? 'PATLAYICI ÇIKIŞ! +11.5 km/sa Avantaj'
                : hud.startGate.quality === 'good'
                  ? 'İYİ ÇIKIŞ! +5.2 km/sa İvme'
                  : hud.startGate.quality === 'early'
                    ? 'ERKEN TEPKİ · Dengeli Çıkış'
                    : 'STANDART ÇIKIŞ'}
            </div>
          )}

        {hud.phase === 'replay' && (
          <div className="px-3 py-1 rounded-full clay-card-dark text-[10.5px] font-extrabold tracking-wide text-amber-300 whitespace-nowrap">
            {hud.isSavedReplay
              ? 'Kayıtlı 10sn 360° Tekrar'
              : hud.replayScope === 'last100m'
                ? 'Son 100m 360° Tekrar'
                : 'Son 16sn Tekrar'}{' '}
            · {hud.replaySpeed.toFixed(2)}x
          </div>
        )}

        {tutorialStep && (
          <div className="max-w-md px-3.5 py-1.5 rounded-2xl clay-btn-amber text-[10.5px] font-extrabold text-center">
            {tutorialStep}
          </div>
        )}
      </div>

      {/* BOTTOM CLAY RAIL: COOLDOWN / REPLAY / LIVE RACING */}
      {hud.phase === 'cooldown' ? (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto mx-auto mb-0.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full clay-card-dark max-w-[98vw] overflow-x-auto"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <span className="hidden sm:inline-flex items-center px-2 font-mono text-[10.5px] font-extrabold tabular-nums text-amber-300 whitespace-nowrap shrink-0">
            {hud.rank}. · {hud.speedKmh.toFixed(0)} km/s
          </span>

          <button
            type="button"
            onClick={() => controllerRef.current?.setCameraMode('tv')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-[11px] font-extrabold whitespace-nowrap shrink-0 ${
              hud.cameraMode === 'tv'
                ? 'clay-btn-amber'
                : 'bg-white/12 hover:bg-white/22 text-white'
            }`}
          >
            TV
          </button>
          <button
            type="button"
            onClick={() => controllerRef.current?.setCameraMode('drone')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-[11px] font-extrabold whitespace-nowrap shrink-0 ${
              hud.cameraMode === 'drone'
                ? 'clay-btn-amber'
                : 'bg-white/12 hover:bg-white/22 text-white'
            }`}
          >
            Dron
          </button>
          <button
            type="button"
            onClick={() => controllerRef.current?.setCameraMode('orbit360')}
            className={`min-h-[32px] px-3 py-1 rounded-full text-[11px] font-extrabold whitespace-nowrap shrink-0 ${
              hud.cameraMode === 'orbit360'
                ? 'clay-btn-amber'
                : 'bg-white/12 hover:bg-white/22 text-white'
            }`}
          >
            360°
          </button>
          {hud.postFinishReady && (
            <button
              type="button"
              onClick={() => controllerRef.current?.startReplay('last100m')}
              className="min-h-[32px] flex items-center gap-1 px-3 py-1 rounded-full clay-btn-coral text-[11px] font-black whitespace-nowrap shrink-0"
            >
              <Play className="w-3 h-3" />
              <span>Son 100m</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              controllerRef.current?.silenceCommentaryAndSfx();
              if (!hud.postFinishReady) {
                controllerRef.current?.skipPostFinishCooldown();
              }
              onOpenResults?.();
            }}
            className="min-h-[32px] flex items-center gap-1 px-3 py-1 rounded-full clay-btn-emerald text-[11px] font-black whitespace-nowrap shrink-0"
          >
            <span>Sonuçlar</span>
            <FastForward className="w-3 h-3" />
          </button>
          {onMainMenu && (
            <button
              type="button"
              onClick={onMainMenu}
              className="min-h-[32px] flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/14 hover:bg-white/24 text-white text-[11px] font-extrabold whitespace-nowrap shrink-0"
            >
              <Home className="w-3 h-3 text-amber-300" />
              <span>Menü</span>
            </button>
          )}
        </div>
      ) : hud.phase === 'replay' ? (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto mx-auto mb-0.5 w-full max-w-4xl px-3 py-2 clay-card-dark flex flex-col gap-2"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-extrabold text-amber-300 tabular-nums shrink-0">
              {hud.isSavedReplay ? '10SN' : hud.replayScope === 'last100m' ? '100M' : '16SN'}
            </span>
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(hud.replayProgressFrac * 1000)}
              onChange={(e) => controllerRef.current?.seekReplayFrac(Number(e.target.value) / 1000)}
              className="flex-1 accent-amber-400 cursor-pointer h-2"
              aria-label="Tekrar Zaman Çizelgesi"
            />
            <span className="font-mono text-[10px] text-sky-100 tabular-nums w-8 text-right shrink-0">
              %{Math.round(hud.replayProgressFrac * 100)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => controllerRef.current?.stepReplayFrame(-1)}
                className="min-h-[30px] px-2 py-1 rounded-full bg-white/14 hover:bg-white/24 text-[10px] font-extrabold text-white flex items-center gap-0.5 whitespace-nowrap"
                title="Önceki Kare"
              >
                <ChevronLeft className="w-3 h-3" /> 1K
              </button>
              <button
                type="button"
                onClick={() => controllerRef.current?.toggleReplayPause()}
                className="min-h-[30px] px-2.5 py-1 rounded-full bg-white/14 hover:bg-white/24 text-[11px] font-extrabold text-white flex items-center gap-1 whitespace-nowrap"
              >
                {hud.replayPaused ? (
                  <>
                    <Play className="w-3 h-3 text-amber-300" /> Oynat
                  </>
                ) : (
                  <>
                    <Pause className="w-3 h-3 text-amber-300" /> Durdur
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => controllerRef.current?.stepReplayFrame(1)}
                className="min-h-[30px] px-2 py-1 rounded-full bg-white/14 hover:bg-white/24 text-[10px] font-extrabold text-white flex items-center gap-0.5 whitespace-nowrap"
                title="Sonraki Kare"
              >
                1K <ChevronRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => controllerRef.current?.restartReplay()}
                className="min-h-[30px] px-2.5 py-1 rounded-full bg-white/14 hover:bg-white/24 text-[11px] font-bold text-white flex items-center gap-1 whitespace-nowrap"
                title="Tekrarı Başa Sar"
              >
                <RotateCcw className="w-3 h-3" /> Başa
              </button>

              <div className="flex items-center clay-inset-dark rounded-full p-0.5">
                {[0.35, 0.55, 1.0].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => controllerRef.current?.setReplaySpeed(spd)}
                    className={`min-h-[26px] px-2 rounded-full text-[10px] font-mono font-extrabold transition-colors whitespace-nowrap ${
                      Math.abs(hud.replaySpeed - spd) < 0.08
                        ? 'clay-btn-amber'
                        : 'text-sky-100 hover:text-white'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {!hud.isSavedReplay && (
                <div className="flex items-center clay-inset-dark rounded-full p-0.5">
                  <button
                    type="button"
                    onClick={() => controllerRef.current?.setReplayScope('last100m')}
                    className={`min-h-[26px] px-2.5 rounded-full text-[10px] font-extrabold whitespace-nowrap ${
                      hud.replayScope === 'last100m'
                        ? 'clay-btn-coral'
                        : 'text-sky-100 hover:text-white'
                    }`}
                  >
                    100m
                  </button>
                  <button
                    type="button"
                    onClick={() => controllerRef.current?.setReplayScope('full')}
                    className={`min-h-[26px] px-2.5 rounded-full text-[10px] font-extrabold whitespace-nowrap ${
                      hud.replayScope === 'full'
                        ? 'clay-btn-coral'
                        : 'text-sky-100 hover:text-white'
                    }`}
                  >
                    16sn
                  </button>
                </div>
              )}

              <div className="flex items-center clay-inset-dark rounded-full p-0.5">
                <button
                  type="button"
                  onClick={() => controllerRef.current?.setReplayFocus('player')}
                  className={`min-h-[26px] px-2 rounded-full text-[10px] font-extrabold whitespace-nowrap ${
                    hud.replayFocus === 'player'
                      ? 'clay-btn-emerald'
                      : 'text-sky-100 hover:text-white'
                  }`}
                >
                  Atım
                </button>
                <button
                  type="button"
                  onClick={() => controllerRef.current?.setReplayFocus('leader')}
                  className={`min-h-[26px] px-2 rounded-full text-[10px] font-extrabold whitespace-nowrap ${
                    hud.replayFocus === 'leader'
                      ? 'clay-btn-emerald'
                      : 'text-sky-100 hover:text-white'
                  }`}
                >
                  Lider
                </button>
              </div>

              <div className="flex items-center clay-inset-dark rounded-full p-0.5">
                {(
                  [
                    { id: 'orbit360', label: '360°' },
                    { id: 'drone', label: 'Dron' },
                    { id: 'tv', label: 'TV' },
                    { id: 'photofinish', label: 'Ayna' },
                    { id: 'follow', label: 'Takip' },
                  ] as { id: CameraMode; label: string }[]
                ).map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => controllerRef.current?.setCameraMode(cam.id)}
                    className={`min-h-[26px] px-2 rounded-full text-[10px] font-extrabold whitespace-nowrap ${
                      hud.cameraMode === cam.id
                        ? 'clay-btn-amber'
                        : 'text-sky-100 hover:text-white'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  controllerRef.current?.stopReplay();
                  onExitReplay?.();
                }}
                className="min-h-[30px] px-3 py-1 rounded-full clay-btn-amber text-[11px] font-black whitespace-nowrap"
              >
                {hud.isSavedReplay ? 'Geçmişe Dön' : 'Sonuçlar'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center w-full">
          <div className="flex items-end justify-between gap-1.5 sm:gap-2.5 w-full px-1 sm:px-2">
            {leftRhythmControl}

            {/* Bottom-Center Soft-3D Clay Speed + Tempo & Stamina Pill */}
            <div
              className="order-2 flex-1 min-w-0 flex flex-col items-center justify-end gap-1"
              style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
            >
              {showSteeringJoystick && (
                <div className="flex items-center justify-center">{orbitJoystickCenter}</div>
              )}

              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto w-full max-w-[200px] sm:max-w-[240px] rounded-2xl clay-card-dark px-2.5 sm:px-3 py-1.5 flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-1.5 leading-none">
                  <div className="flex items-baseline gap-0.5 shrink-0">
                    <span
                      className={`font-display-turf text-sm sm:text-base font-black italic tabular-nums ${
                        hud.isSprinting ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {hud.speedKmh.toFixed(0)}
                    </span>
                    <span className="text-[8.5px] sm:text-[9px] font-bold text-sky-200/80">
                      km/sa
                    </span>
                  </div>

                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-[8.5px] sm:text-[9px] font-bold uppercase tracking-wide text-sky-200/80">
                      Tempo
                    </span>
                    <span
                      className={`font-mono text-[10px] sm:text-[11px] font-extrabold tabular-nums ${
                        rhythmProgressClamped >= 82
                          ? 'text-amber-300'
                          : rhythmProgressClamped >= 64
                            ? 'text-emerald-300'
                            : 'text-sky-300'
                      }`}
                    >
                      %{Math.round(hud.rhythmProgress)}
                    </span>
                  </div>
                </div>

                {/* Slim Live Tempo Gauge directly above Stamina */}
                <div className="relative h-1.5 w-full rounded-full clay-inset-dark overflow-hidden">
                  <div
                    className="h-full rounded-full transition-none"
                    style={{
                      width: `${rhythmProgressClamped}%`,
                      backgroundColor: rhythmStrokeColor,
                    }}
                  />
                </div>

                {/* Bottom-Center Stamina Bar */}
                <div className="flex flex-col gap-0.5 pt-0.5 border-t border-white/15">
                  <div className="flex items-center justify-between text-[8.5px] sm:text-[9px] leading-none">
                    <span className="font-extrabold tracking-wider uppercase text-sky-100">
                      Stamina
                    </span>
                    <span
                      className={`font-mono font-extrabold tabular-nums ${
                        hud.stamina > 45
                          ? 'text-emerald-300'
                          : hud.stamina > 20
                            ? 'text-amber-300'
                            : 'text-rose-300'
                      }`}
                    >
                      %{Math.round(hud.stamina)}
                    </span>
                  </div>
                  <div
                    className="h-2 sm:h-2.5 w-full rounded-full clay-inset-dark overflow-hidden"
                    role="progressbar"
                    aria-valuenow={Math.round(hud.stamina)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="At Stamina Durumu"
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-100 ${
                        hud.stamina > 45
                          ? 'bg-emerald-400'
                          : hud.stamina > 20
                            ? 'bg-amber-400'
                            : 'bg-rose-400'
                      }`}
                      style={{ width: `${Math.max(0, Math.min(100, hud.stamina))}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {rightActionStack}
          </div>
        </div>
      )}

      {exitConfirmOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute inset-0 z-40 bg-[#0d1c38]/75 flex items-center justify-center p-4"
        >
          <div className="anim-modal-enter w-full max-w-xs clay-card p-5 flex flex-col gap-2.5 text-center">
            <div className="mx-auto w-12 h-12 rounded-full clay-btn-coral flex items-center justify-center">
              <LogOut className="w-5 h-5" />
            </div>
            <h3 className="font-display-turf text-2xl font-black italic text-slate-900">
              Yarıştan Çıkılsın mı?
            </h3>
            <p className="text-xs font-semibold text-slate-600 leading-relaxed">
              Aktif yarış sonlandırılacak ve ana menüye dönülecektir.
            </p>
            <button
              type="button"
              onClick={handleCancelExit}
              className="min-h-[46px] w-full py-2.5 clay-cushion-amber font-black text-xs flex items-center justify-center gap-1.5 mt-1 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> Yarışa Devam Et
            </button>
            <button
              type="button"
              onClick={handleConfirmExit}
              className="min-h-[44px] w-full py-2.5 clay-btn-coral clay-press font-extrabold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" /> Evet, Yarıştan Çık
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
