import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  CloudFog,
  CloudRain,
  Eye,
  EyeOff,
  FastForward,
  Flame,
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
import GanyanRadarLogo from '../components/GanyanRadarLogo';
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
  onReturnToBulletin?: () => void;
  onGoHome?: () => void;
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
  onReturnToBulletin,
  onGoHome,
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
  const isNarrowPortrait = !isLandscape && viewport.w < 410;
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

  const handleConfirmBulletin = useCallback(() => {
    setExitConfirmOpen(false);
    controllerRef.current?.setPaused(false);
    controllerRef.current?.silenceCommentaryAndSfx();
    onReturnToBulletin?.();
  }, [controllerRef, onReturnToBulletin]);

  const handleConfirmGoHome = useCallback(() => {
    setExitConfirmOpen(false);
    controllerRef.current?.setPaused(false);
    controllerRef.current?.silenceCommentaryAndSfx();
    onGoHome?.();
  }, [controllerRef, onGoHome]);

  useEffect(() => {
    if (!exitConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.stopPropagation();
        handleCancelExit();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [exitConfirmOpen, handleCancelExit]);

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
  const [pushActive, setPushActive] = useState(false);
  const [pushPopSeq, setPushPopSeq] = useState(0);
  const [balanceActive, setBalanceActive] = useState(false);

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
          isCompactLandscape ? 'w-14 h-14' : 'w-14 h-14'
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

  // Left Denge Barı (Balance Bar) + Hold Control + Stamina Preservation
  const rhythmProgressClamped = Math.max(0, Math.min(100, hud.rhythmProgress));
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

  const balanceLevelClamped = Math.max(0, Math.min(100, hud.balanceLevel ?? 54));
  const greenMinPct = Math.max(0, Math.min(90, hud.balanceGreenMin ?? 42));
  const greenMaxPct = Math.max(greenMinPct + 8, Math.min(100, hud.balanceGreenMax ?? 68));
  const inBalanceGreen = Boolean(hud.inBalanceGreen);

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
            className="min-h-[34px] px-2.5 rounded-full clay-card-dark text-[9.5px] font-extrabold text-slate-100 whitespace-nowrap touch-none"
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
            className="min-h-[34px] px-2.5 rounded-full clay-card-dark text-[9.5px] font-extrabold text-slate-100 whitespace-nowrap touch-none"
          >
            E<Eye className="w-2.5 h-2.5 inline ml-0.5" />
          </button>
        </div>
      )}

      {/* Vertical Denge Barı with Highlighted Green Stamina-Save Sweet Spot */}
      <div className="flex items-end gap-2">
        <div className="flex flex-col items-center gap-1">
          <span
            className={`px-1.5 py-0.5 rounded-full text-[8px] font-black tracking-wide whitespace-nowrap border ${
              hud.postCornerRushReady
                ? 'bg-amber-400 text-amber-950 border-white/80'
                : inBalanceGreen
                  ? 'bg-emerald-500/90 text-emerald-950 border-emerald-200/80'
                  : 'bg-slate-900/85 text-sky-100 border-white/20'
            }`}
          >
            {hud.postCornerRushReady
              ? 'KAMÇI HAZIR'
              : inBalanceGreen
                ? 'YEŞİL DENGE'
                : balanceLevelClamped < greenMinPct
                  ? 'BASILI TUT ▲'
                  : 'BIRAK ▼'}
          </span>

          <div
            className={`relative rounded-full clay-inset-dark border border-white/25 overflow-hidden shadow-lg ${
              isCompactLandscape || isNarrowPortrait ? 'w-6 h-[78px]' : 'w-7 h-[96px]'
            }`}
            role="meter"
            aria-label="Denge Barı"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(balanceLevelClamped)}
          >
            {/* Target Green Band */}
            <div
              className="absolute inset-x-0 bg-emerald-500/40 border-y-2 border-emerald-300/95"
              style={{
                bottom: `${greenMinPct}%`,
                height: `${greenMaxPct - greenMinPct}%`,
              }}
            />
            {/* Fill below needle */}
            <div
              className={`absolute inset-x-0 bottom-0 transition-none ${
                inBalanceGreen
                  ? 'bg-gradient-to-t from-emerald-500/85 to-emerald-300/90'
                  : balanceLevelClamped > greenMaxPct
                    ? 'bg-gradient-to-t from-amber-500/80 to-rose-400/90'
                    : 'bg-gradient-to-t from-sky-600/80 to-sky-400/85'
              }`}
              style={{ height: `${balanceLevelClamped}%` }}
            />
            {/* Crisp horizontal needle */}
            <div
              className="absolute inset-x-0.5 h-1.5 -translate-y-1/2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.95)]"
              style={{ bottom: `${balanceLevelClamped}%` }}
            />
          </div>
        </div>

        {/* Left Ergonomic Hold Button ("DENGE") */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            if (hud.phase === 'countdown' && !hud.startGate.locked) {
              controllerRef.current?.triggerStartGate();
              return;
            }
            setBalanceActive(true);
            triggerHaptic([10]);
            controllerRef.current?.setBalanceHeld(true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            setBalanceActive(false);
            controllerRef.current?.setBalanceHeld(false);
          }}
          onPointerLeave={() => {
            setBalanceActive(false);
            controllerRef.current?.setBalanceHeld(false);
          }}
          onPointerCancel={() => {
            setBalanceActive(false);
            controllerRef.current?.setBalanceHeld(false);
          }}
          aria-label="Denge Kontrolü (Basılı Tut)"
          title="Basılı Tut: Barı yeşil alanda tutarak stamina koru ve viraj çıkışında hız kazan (Space)"
          className={`relative overflow-visible rounded-full flex items-center justify-center transition-transform active:scale-92 select-none touch-none drop-shadow-[0_10px_18px_rgba(12,24,48,0.52)] ${
            isCompactLandscape || isNarrowPortrait ? 'w-[74px] h-[74px]' : 'w-[82px] h-[82px]'
          }`}
        >
          <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none">
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke={
                inBalanceGreen
                  ? 'rgba(52,211,153,0.9)'
                  : balanceActive
                    ? 'rgba(56,189,248,0.85)'
                    : 'rgba(148,163,184,0.4)'
              }
              strokeWidth={inBalanceGreen || balanceActive ? '4.5' : '3'}
              strokeDasharray="24 14"
              strokeLinecap="round"
            />
          </svg>
          <div
            className={`relative z-10 w-[78%] h-[78%] rounded-full border-2 flex flex-col items-center justify-center text-center px-1 shadow-[inset_0_4px_7px_rgba(255,255,255,0.45),inset_0_-5px_8px_rgba(0,0,0,0.35)] ${
              balanceActive || inBalanceGreen
                ? inBalanceGreen
                  ? 'bg-gradient-to-b from-emerald-300 via-emerald-400 to-emerald-600 border-white text-emerald-950'
                  : 'bg-gradient-to-b from-sky-300 via-sky-400 to-sky-600 border-white text-sky-950'
                : 'bg-gradient-to-b from-[#2b3f70] to-[#172546] border-sky-200/50 text-white'
            }`}
          >
            <span className="text-[10.5px] font-black tracking-wider leading-none">
              {hud.phase === 'countdown' && !hud.startGate.locked ? 'ÇIKIŞ' : 'DENGE'}
            </span>
            <span
              className={`font-mono text-[8.5px] font-extrabold tabular-nums leading-none mt-1 ${
                balanceActive || inBalanceGreen ? 'text-slate-950/90' : 'text-emerald-300'
              }`}
            >
              %{Math.round(balanceLevelClamped)}
            </span>
          </div>
        </button>
      </div>
    </div>
  );

  // Tactical Right Thumb Cluster: [Kamçı + Sür] Row above Large Circular Dizgin
  const rightActionStack = (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto flex flex-col items-center ${
        isCompactLandscape ? 'gap-1' : 'gap-1.5'
      } shrink-0 ${settings.leftHandedMobile ? 'order-1' : 'order-3'}`}
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex items-center gap-1.5">
        {/* 1. Circular Kamçı Vur (Final Burst / Whip Charges) */}
        <button
          type="button"
          disabled={hud.sprintCharges < 1}
          onPointerDown={(e) => {
            e.stopPropagation();
            setWhipPopSeq((s) => s + 1);
            controllerRef.current?.triggerSprint();
          }}
          aria-label="Kamçı Vur"
          title="Kamçı Vur — Patlayıcı Sprint (Shift)"
          className={`relative overflow-visible rounded-full flex items-center justify-center transition-transform active:scale-92 select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.6)] ${
            isCompactLandscape || isNarrowPortrait ? 'w-[52px] h-[52px]' : 'w-[60px] h-[60px]'
          } ${hud.sprintCharges < 1 ? 'cursor-not-allowed' : 'cursor-pointer'}`}
        >
          {(hud.specialFinalAvailable || hud.postCornerRushReady) && hud.sprintCharges > 0 && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute -top-4 px-1.5 py-0.5 rounded-full border border-white/80 text-[8px] font-black tracking-wider text-white shadow-md whitespace-nowrap anim-clay-pulse ${
                hud.postCornerRushReady ? 'bg-amber-500 text-amber-950' : 'bg-rose-500'
              }`}
            >
              {hud.postCornerRushReady ? 'VİRAJ ÇIKIŞI!' : 'DÜZLÜK!'}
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
            {(hud.isSprinting || hud.specialFinalAvailable || hud.postCornerRushReady) && (
              <circle
                cx="50"
                cy="50"
                r="48"
                fill="none"
                stroke={
                  hud.specialFinalAvailable
                    ? 'rgba(251,113,133,0.9)'
                    : 'rgba(251,191,36,0.88)'
                }
                strokeWidth="2.2"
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

        {/* 1b. Hand-Push Urge ("SÜR") Hold Button — urges gallop without spending whip charges */}
        <button
          type="button"
          disabled={hud.stamina <= 6}
          onPointerDown={(e) => {
            e.stopPropagation();
            setPushActive(true);
            setPushPopSeq((s) => s + 1);
            triggerHaptic([12]);
            controllerRef.current?.setPushHeld(true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            setPushActive(false);
            controllerRef.current?.setPushHeld(false);
          }}
          onPointerLeave={() => {
            setPushActive(false);
            controllerRef.current?.setPushHeld(false);
          }}
          onPointerCancel={() => {
            setPushActive(false);
            controllerRef.current?.setPushHeld(false);
          }}
          aria-label="Atı Sür"
          title="Basılı Tut: Kamçı harcamadan atı elle teşvik et (W / Yukarı Ok)"
          className={`relative overflow-visible rounded-full flex items-center justify-center transition-transform active:scale-92 select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.6)] ${
            isCompactLandscape || isNarrowPortrait ? 'w-[52px] h-[52px]' : 'w-[58px] h-[58px]'
          } ${hud.stamina <= 6 ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
        >
          {pushPopSeq > 0 && (
            <span
              key={pushPopSeq}
              aria-hidden="true"
              className="anim-clay-pop-ring pointer-events-none absolute inset-[-4px] rounded-full border-[3px] border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.85)]"
            />
          )}
          <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none">
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke={pushActive || hud.isPushing ? 'rgba(52,211,153,0.95)' : 'rgba(16,185,129,0.45)'}
              strokeWidth={pushActive || hud.isPushing ? '4.5' : '2.6'}
              strokeDasharray="24 14"
              strokeLinecap="round"
              className={
                pushActive || hud.isPushing
                  ? 'origin-center animate-[spin_1.4s_linear_infinite]'
                  : ''
              }
            />
          </svg>
          <div
            className={`relative z-10 w-[76%] h-[76%] rounded-full border-2 flex flex-col items-center justify-center text-center shadow-[inset_0_4px_7px_rgba(255,255,255,0.5),inset_0_-5px_8px_rgba(0,0,0,0.34)] ${
              pushActive || hud.isPushing
                ? 'bg-gradient-to-b from-emerald-300 via-emerald-400 to-emerald-500 border-white text-emerald-950'
                : 'bg-gradient-to-b from-[#1e4942] to-[#112e2a] border-emerald-300/75 text-white'
            }`}
          >
            <Flame
              className={`w-3 h-3 shrink-0 ${
                pushActive || hud.isPushing ? 'text-emerald-950' : 'text-emerald-300'
              }`}
            />
            <span className="text-[9.5px] font-black tracking-wide leading-none mt-0.5">
              SÜR
            </span>
          </div>
        </button>
      </div>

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
          isCompactLandscape || isNarrowPortrait ? 'w-[70px] h-[70px]' : 'w-[82px] h-[82px]'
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

      {/* 3. Left / Right Dual Whip Hand Selector (Responsive across mobile portrait & desktop) */}
      <div
        className={`grid grid-cols-2 gap-1 ${
          isCompactLandscape || isNarrowPortrait ? 'w-[76px]' : 'w-[88px]'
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
          className={`min-h-[32px] rounded-full text-[9px] font-black tracking-tight transition-transform active:scale-95 select-none ${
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
          className={`min-h-[32px] rounded-full text-[9px] font-black tracking-tight transition-transform active:scale-95 select-none ${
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

              <div className="h-4 w-px bg-white/25 shrink-0" />
              <div
                className="flex items-baseline gap-1 shrink-0 px-2 py-0.5 rounded-full bg-white/10 border border-white/15"
                title="Finişe Kalan Mesafe"
              >
                <span className="text-[9px] font-black uppercase tracking-wider text-sky-200 hidden sm:inline">
                  Kalan
                </span>
                <span
                  className={`font-display-turf text-sm sm:text-base font-black italic tabular-nums leading-none ${
                    hud.remainingMeters <= 200
                      ? 'text-rose-300'
                      : hud.remainingMeters <= 450
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                  }`}
                >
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
                className="lg:hidden min-h-[30px] flex items-center gap-0.5 px-2.5 py-0.5 rounded-full clay-btn-sky text-[9.5px] font-black whitespace-nowrap shrink-0"
                title="Kamera Değiştir (C)"
              >
                <Camera className="w-3 h-3 shrink-0" />
                <span>{activeCamObj.short}</span>
              </button>

              {hud.cameraMode === 'tv' && (
                <button
                  type="button"
                  onClick={() => controllerRef.current?.cycleTvAngle()}
                  className="min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full clay-btn-amber text-[9.5px] font-black whitespace-nowrap shrink-0"
                  title="TV Yayın Açısını Değiştir"
                >
                  <span>TV Açı: {hud.tvAngleLabel ?? 'Dış Tele'}</span>
                </button>
              )}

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

          {/* Prominent Decreasing Race Distance Ribbon during Live Race */}
          {hud.phase === 'racing' && hud.distanceMeters > 0 && (
            <div className="pointer-events-none flex items-center gap-2 px-2.5 py-1 rounded-full clay-card-dark w-full max-w-[360px]">
              <div className="relative flex-1 h-2 rounded-full bg-slate-950/90 overflow-hidden border border-white/15">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-300 to-rose-400 transition-all duration-100"
                  style={{
                    width: `${Math.max(
                      2,
                      Math.min(100, ((hud.distanceMeters - hud.remainingMeters) / hud.distanceMeters) * 100)
                    )}%`,
                  }}
                />
                {hud.distanceMeters > 260 && (
                  <div
                    className="absolute inset-y-0 w-0.5 bg-white/85"
                    style={{
                      left: `${((hud.distanceMeters - 200) / hud.distanceMeters) * 100}%`,
                    }}
                    title="Son 200m"
                  />
                )}
              </div>
              <span
                className={`font-mono text-[10px] font-black tabular-nums whitespace-nowrap ${
                  hud.remainingMeters <= 200 ? 'text-rose-300' : 'text-amber-300'
                }`}
              >
                {hud.remainingMeters}m / {hud.distanceMeters}m
              </span>
            </div>
          )}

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

          {/* Unified Single-Line Priority Cue + Persistent Live Commentary Banner */}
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
            return null;
          })()}

          {(hud.phase === 'racing' || hud.phase === 'cooldown') && !cleanHud && commentary && (
            <div className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full clay-card-dark text-[9.5px] sm:text-[10px] text-white w-fit max-w-[min(440px,88vw)]">
              <span className="font-display-turf text-[9px] font-black tracking-wider text-amber-300 shrink-0">
                SPİKER
              </span>
              <span className="truncate font-semibold">{commentary.text}</span>
            </div>
          )}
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
                className={`min-h-[42px] px-4 py-1.5 rounded-full text-xs font-black whitespace-nowrap shrink-0 transition-transform active:scale-95 ${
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
              <div className="absolute inset-y-0 left-[60%] w-[36%] bg-emerald-700/75 border-x border-emerald-400/50" />
              <div className="absolute inset-y-0 left-[75%] w-[17%] bg-amber-400/95 border-x-2 border-white" />
              <div
                className={`absolute inset-y-0 left-0 transition-none ${
                  (hud.startGate.locked ? hud.startGate.lockedCursor : hud.startGate.cursor) >= 75 &&
                  (hud.startGate.locked ? hud.startGate.lockedCursor : hud.startGate.cursor) <= 92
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
              : hud.replayScope === 'last200m'
                ? 'Son 200m 360° Tekrar'
                : 'Son 26sn Tekrar'}{' '}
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
          {hud.cameraMode === 'tv' && (
            <button
              type="button"
              onClick={() => controllerRef.current?.cycleTvAngle()}
              className="min-h-[32px] px-2.5 py-1 rounded-full clay-btn-sky text-[10.5px] font-extrabold whitespace-nowrap shrink-0"
              title="TV Açısını Değiştir"
            >
              {hud.tvAngleLabel ?? 'Açı'}
            </button>
          )}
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
              onClick={() => controllerRef.current?.startReplay('last200m')}
              className="min-h-[32px] flex items-center gap-1 px-3 py-1 rounded-full clay-btn-coral text-[11px] font-black whitespace-nowrap shrink-0"
            >
              <Play className="w-3 h-3" />
              <span>Son 200m</span>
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
              onClick={() => {
                controllerRef.current?.silenceCommentaryAndSfx();
                onMainMenu();
              }}
              className="min-h-[32px] flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/14 hover:bg-white/24 text-white text-[11px] font-extrabold whitespace-nowrap shrink-0"
            >
              <Home className="w-3 h-3 text-amber-300" />
              <span>Oyun Menüsü</span>
            </button>
          )}
          {onReturnToBulletin && (
            <button
              type="button"
              onClick={() => {
                controllerRef.current?.silenceCommentaryAndSfx();
                onReturnToBulletin();
              }}
              className="min-h-[32px] flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/14 hover:bg-white/24 text-white text-[11px] font-extrabold whitespace-nowrap shrink-0"
            >
              <CalendarDays className="w-3 h-3 text-emerald-300" />
              <span>Bülten</span>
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
              {hud.isSavedReplay ? '10SN' : hud.replayScope === 'last200m' ? '200M' : '26SN'}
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
                    onClick={() => controllerRef.current?.setReplayScope('last200m')}
                    className={`min-h-[26px] px-2.5 rounded-full text-[10px] font-extrabold whitespace-nowrap ${
                      hud.replayScope === 'last200m'
                        ? 'clay-btn-coral'
                        : 'text-sky-100 hover:text-white'
                    }`}
                  >
                    200m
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
                    26sn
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

            {/* Bottom-Center Lane Steer Quick Buttons + Soft-3D Clay Speed + Tempo & Stamina Pill */}
            <div
              className="order-2 flex-1 min-w-0 flex flex-col items-center justify-end gap-1"
              style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
            >
              {showSteeringJoystick ? (
                <div className="flex items-center justify-center">{orbitJoystickCenter}</div>
              ) : hud.phase === 'racing' ? (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="pointer-events-auto lg:hidden flex items-center gap-2"
                >
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      controllerRef.current?.setJoystickSteer(-0.92);
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      controllerRef.current?.setJoystickSteer(0);
                    }}
                    onPointerLeave={() => controllerRef.current?.setJoystickSteer(0)}
                    onPointerCancel={() => controllerRef.current?.setJoystickSteer(0)}
                    aria-label="İç Kulvara Geç"
                    className={`min-h-[40px] px-3.5 rounded-full text-[11px] font-black active:scale-95 select-none whitespace-nowrap flex items-center gap-1 transition-all ${
                      hud.laneAdvice === 'inside_open'
                        ? 'clay-card-dark border-2 border-emerald-400 text-emerald-200 shadow-[0_0_12px_rgba(52,211,153,0.55)]'
                        : 'clay-card-dark text-sky-100'
                    }`}
                  >
                    <ChevronLeft
                      className={`w-3.5 h-3.5 ${
                        hud.laneAdvice === 'inside_open' ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    />
                    <span>İç</span>
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      controllerRef.current?.setJoystickSteer(0.92);
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      controllerRef.current?.setJoystickSteer(0);
                    }}
                    onPointerLeave={() => controllerRef.current?.setJoystickSteer(0)}
                    onPointerCancel={() => controllerRef.current?.setJoystickSteer(0)}
                    aria-label="Dış Kulvara Geç"
                    className={`min-h-[40px] px-3.5 rounded-full text-[11px] font-black active:scale-95 select-none whitespace-nowrap flex items-center gap-1 transition-all ${
                      hud.laneAdvice === 'outside_open'
                        ? 'clay-card-dark border-2 border-emerald-400 text-emerald-200 shadow-[0_0_12px_rgba(52,211,153,0.55)]'
                        : 'clay-card-dark text-sky-100'
                    }`}
                  >
                    <span>Dış</span>
                    <ChevronRight
                      className={`w-3.5 h-3.5 ${
                        hud.laneAdvice === 'outside_open' ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    />
                  </button>
                </div>
              ) : null}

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

              {hud.phase === 'racing' && (
                <div className="hidden md:flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-slate-950/80 border border-white/10 text-[9px] font-bold text-slate-200 tracking-wide whitespace-nowrap">
                  <span>A/D Kulvar</span>
                  <span className="text-slate-500">·</span>
                  <span>Space Basılı Denge</span>
                  <span className="text-slate-500">·</span>
                  <span>W Sür</span>
                  <span className="text-slate-500">·</span>
                  <span>F Dizgin</span>
                  <span className="text-slate-500">·</span>
                  <span>Shift Kamçı</span>
                  <span className="text-slate-500">·</span>
                  <span>C Kamera</span>
                </div>
              )}
            </div>

            {rightActionStack}
          </div>
        </div>
      )}

      {exitConfirmOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute inset-0 z-40 bg-[#0d1c38]/78 flex items-center justify-center p-4"
        >
          <div className="anim-modal-enter w-full max-w-sm clay-card p-5 flex flex-col gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-full clay-btn-coral flex items-center justify-center shrink-0">
                  <LogOut className="w-4 h-4" />
                </div>
                <div className="min-w-0 text-left">
                  <h3 className="font-display-turf text-xl font-black italic text-slate-900 leading-tight">
                    Yarıştan Çıkış
                  </h3>
                  <p className="text-[11px] font-semibold text-slate-600 leading-snug">
                    Nereye dönmek istersiniz?
                  </p>
                </div>
              </div>
              {onGoHome && (
                <button
                  type="button"
                  onClick={handleConfirmGoHome}
                  title="Ana Sayfaya Dön"
                  aria-label="Ana Sayfaya Dön"
                  className="min-h-[38px] px-2.5 clay-btn-cream clay-press flex items-center gap-1 shrink-0 text-[11px] font-extrabold text-slate-800"
                >
                  <GanyanRadarLogo size={20} className="w-5 h-5" />
                  <span>Ana Sayfa</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleCancelExit}
              className="min-h-[46px] w-full py-2.5 clay-btn-emerald clay-press font-black text-xs flex items-center justify-center gap-1.5 mt-1 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> Yarışa Devam Et
            </button>

            <div className="pt-1 border-t border-slate-200/80 flex flex-col gap-2">
              {onMainMenu && (
                <button
                  type="button"
                  onClick={handleConfirmExit}
                  className="min-h-[44px] w-full py-2.5 clay-btn-sky clay-press font-extrabold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5" /> Oyun Menüsüne Dön
                </button>
              )}
              {onReturnToBulletin && (
                <button
                  type="button"
                  onClick={handleConfirmBulletin}
                  className="min-h-[44px] w-full py-2.5 clay-btn-cream clay-press font-extrabold text-xs text-emerald-700 flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <CalendarDays className="w-3.5 h-3.5 text-emerald-600" /> Bültene Dön
                </button>
              )}
              {onGoHome && (
                <button
                  type="button"
                  onClick={handleConfirmGoHome}
                  className="min-h-[44px] w-full py-2.5 clay-btn-cream clay-press font-extrabold text-xs text-rose-700 flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <GanyanRadarLogo size={18} className="w-[18px] h-[18px]" /> Ana Sayfaya Dön
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
