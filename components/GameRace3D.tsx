import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Gauge,
  Globe,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sliders,
  Trophy,
  Tv,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { exitMobileLandscapeFullscreen, requestMobileLandscapeFullscreen } from './Race3D';
import {
  getFinishZ,
  getTrackFrame,
  TRACK_FINISH_S,
} from '../services/racePhysics';
import {
  applyLightingPreset,
  buildHippodromeScene,
  HippodromeSceneRefs,
  LightingPreset,
  updateParticlesAndCrowd,
} from '../services/trackScene3D';
import { formatSecondsToTjkTime, estimateRaceTargetDurationSec } from '../services/scoringEngine';
import {
  createGameHorseRig3D,
  GameHorseRig3D,
  triggerGameHorseWhip3D,
  updateGameHorseAnimation3D,
} from '../services/gameHorse3D';
import {
  applyStartGateTiming,
  GameHorsePhysicsState,
  initializeGameRaceStates,
  PlayerJockeyInput,
  ReinControlState,
  StartGateFeedback,
  stepGamePhysics,
  TempoHitQuality,
  trimReplayBuffer,
  WhipHitQuality,
} from '../services/gamePhysics';
import { createSeededRng } from '../services/gamePowerEngine';
import { gameAudio } from '../services/gameAudio';
import {
  GameAudioMix,
  GameFinishRow,
  GameGraphicsQuality,
  GamePlayMode,
  GameRaceSnapshot,
  GameRaceSummary,
  GameReplayFrame,
  GameVarianceMode,
  RaceFieldRunnerInput,
} from '../services/gameTypes';
import { savePhotoFinishToIdb, saveReplayToIdb } from '../services/gameStorage';
import RaceRankOverlay3D from './RaceRankOverlay3D';

export type GameCameraMode = 'chase' | 'jockey' | 'orbit360' | 'tv' | 'finish';

interface GameRace3DProps {
  snapshot: GameRaceSnapshot;
  playMode: GamePlayMode;
  playerHorseId: string | null;
  p2HorseId?: string | null;
  predictedTop3Ids: string[];
  varianceMode: GameVarianceMode;
  graphicsQuality: GameGraphicsQuality;
  vibrationEnabled?: boolean;
  controlSensitivity?: number;
  isFirstRaceTutorial?: boolean;
  seed: number;
  initialAudioMix: GameAudioMix;
  onUpdateAudioMix: (mix: GameAudioMix) => void;
  onRaceFinished: (summary: GameRaceSummary) => void;
  onLiveFieldUpdate?: (runners: RaceFieldRunnerInput[], elapsedSec: number, isRunning: boolean) => void;
  onClose: () => void;
}

type RacePhase = 'countdown' | 'running' | 'photofreeze' | 'finished' | 'replay';

interface RadarMiniDot {
  id: string;
  startNumber: string;
  color: string;
  x: number;
  y: number;
  rank: number;
  isPlayer: boolean;
}

const _camDesiredPos = new THREE.Vector3();
const _camDesiredLook = new THREE.Vector3();
const _camCurrentLook = new THREE.Vector3();
const _cam2CurrentLook = new THREE.Vector3();
const _eyeWorldPos = new THREE.Vector3();
const _eyeWorldDir = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    const soft = /swiftshader|llvmpipe|softpipe|mesa|software/i.test(rendererStr);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return soft;
  } catch {
    return true;
  }
}

function inferGameLighting(raceTime: string, isNight?: boolean): LightingPreset {
  const m = raceTime.trim().match(/^(\d{1,2}):(\d{2})/);
  if (m) {
    const mins = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    if (mins >= 18 * 60 + 30) return 'night';
    if (mins >= 16 * 60 + 45) return 'sunset';
    return 'day';
  }
  return isNight ? 'night' : 'day';
}

function getAdaptiveFov(baseFov: number, aspect: number): number {
  if (!Number.isFinite(aspect) || aspect <= 0) return baseFov;
  return aspect < 0.98
    ? Math.min(78, baseFov / Math.max(0.56, Math.sqrt(aspect)))
    : baseFov;
}

function projectMinimapPoint(x3d: number, z3d: number): { x: number; y: number } {
  const px = 8 + ((z3d + 104) / 290) * 144;
  const py = 7 + ((x3d + 112) / 140) * 46;
  return { x: Number(px.toFixed(1)), y: Number(py.toFixed(1)) };
}

function buildMinimapPaths() {
  const pts: string[] = [];
  for (let s = 0; s <= TRACK_FINISH_S; s += 10) {
    const f = getTrackFrame(s, 8);
    const pt = projectMinimapPoint(f.x, f.z);
    pts.push(`${pts.length === 0 ? 'M' : 'L'}${pt.x},${pt.y}`);
  }
  const fFin = getTrackFrame(TRACK_FINISH_S, 8);
  const pFin = projectMinimapPoint(fFin.x, fFin.z);
  pts.push(`L${pFin.x},${pFin.y}`);
  const finA = projectMinimapPoint(getTrackFrame(TRACK_FINISH_S, 0).x, getTrackFrame(TRACK_FINISH_S, 0).z);
  const finB = projectMinimapPoint(getTrackFrame(TRACK_FINISH_S, 18).x, getTrackFrame(TRACK_FINISH_S, 18).z);
  return { trackPath: pts.join(' '), finA, finB };
}

const MINIMAP_GEOM = buildMinimapPaths();

function createJerseyBadgeSprite(startNumber: string, name: string, silkHex: string, isPlayer: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 224;
  canvas.height = 48;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 224, 48);
  ctx.fillStyle = isPlayer ? 'rgba(245, 158, 11, 0.94)' : 'rgba(8, 13, 20, 0.88)';
  ctx.beginPath();
  ctx.roundRect(4, 5, 216, 38, 9);
  ctx.fill();
  ctx.strokeStyle = isPlayer ? '#ffffff' : 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = silkHex;
  ctx.fillRect(10, 11, 7, 26);

  ctx.fillStyle = isPlayer ? '#080d14' : '#f59e0b';
  ctx.font = 'bold 19px JetBrains Mono, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(`#${startNumber}`, 24, 24);

  ctx.fillStyle = isPlayer ? '#080d14' : '#f8fafc';
  ctx.font = 'bold 16px Outfit, sans-serif';
  ctx.fillText(name.slice(0, 11), 70, 24, 142);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.05, 0.44, 1);
  sprite.position.set(0, 2.32, 0);
  return sprite;
}

export const GameRace3D: React.FC<GameRace3DProps> = ({
  snapshot,
  playMode,
  playerHorseId,
  p2HorseId = null,
  predictedTop3Ids,
  varianceMode,
  graphicsQuality,
  vibrationEnabled = true,
  controlSensitivity = 1.0,
  isFirstRaceTutorial = false,
  seed,
  initialAudioMix,
  onUpdateAudioMix,
  onRaceFinished,
  onLiveFieldUpdate,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const isHumanMode =
    playMode === 'jockey' || playMode === 'career' || playMode === 'free' || playMode === 'vs';

  const [phase, setPhase] = useState<RacePhase>('countdown');
  const [countdownNum, setCountdownNum] = useState<number | string>(3);
  const [countdownRingPct, setCountdownRingPct] = useState(100);
  const [countdownGreenWindow, setCountdownGreenWindow] = useState(false);
  const [startGateMsg, setStartGateMsg] = useState<StartGateFeedback>('');
  const [tutorialDismissed, setTutorialDismissed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [speedMult, setSpeedMult] = useState<0.5 | 1 | 2>(1);
  const [cameraMode, setCameraMode] = useState<GameCameraMode>(isHumanMode ? 'chase' : 'tv');
  const [lighting, setLighting] = useState<LightingPreset>(() =>
    inferGameLighting(snapshot.raceTime, snapshot.weather?.isNight)
  );
  const [audioMix, setAudioMix] = useState<GameAudioMix>(initialAudioMix);
  const [showMixer, setShowMixer] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPortrait, setIsPortrait] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const [isMobileScreen, setIsMobileScreen] = useState(() =>
    typeof window !== 'undefined'
      ? Math.min(window.innerWidth, window.innerHeight) <= 760 ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
      : false
  );
  const [manualPortrait, setManualPortrait] = useState(false);
  const [isRotatingToPortrait, setIsRotatingToPortrait] = useState(false);
  const rotateTimerRef = useRef<number | null>(null);
  const [tvShotLabel, setTvShotLabel] = useState('TV Yayını');
  const [webglLost, setWebglLost] = useState(false);

  // Live Telemetry
  const [commentary, setCommentary] = useState(
    `${snapshot.hippodromeName} ${snapshot.raceNumber}. Koşu — Start kapısında hazırlıklar tamamlanıyor.`
  );
  const [liveElapsedSec, setLiveElapsedSec] = useState(0);
  const [remainingMeters, setRemainingMeters] = useState(snapshot.distanceMeters);
  const [liveFieldRunners, setLiveFieldRunners] = useState<RaceFieldRunnerInput[]>([]);
  const [radarDots, setRadarDots] = useState<RadarMiniDot[]>([]);
  const [swipeDirHint, setSwipeDirHint] = useState<-1 | 0 | 1>(0);
  const [playerTelemetry, setPlayerTelemetry] = useState<{
    rank: number;
    totalRunners: number;
    speedKmh: number;
    desiredPaceKmh: number;
    paceZone: 'green' | 'yellow' | 'red';
    inFlow: boolean;
    isCutOff: boolean;
    isBoxedIn: boolean;
    swerveDir: -1 | 0 | 1;
    staminaPct: number;
    sprintCharges: number;
    sprintMaxCharges: number;
    sprintRechargePct: number;
    sprinting: boolean;
    drafting: boolean;
    contactAlert: boolean;
    reiningActive: boolean;
    easingActive: boolean;
    reinState: ReinControlState;
    tempoGauge: number;
    tempoSurgeActive: boolean;
    tempoCombo: number;
    tempoFeedback: TempoHitQuality;
    whipQuality: WhipHitQuality;
    startGateFeedback: StartGateFeedback;
    lastWhipSide: 'left' | 'right' | null;
    gapLabel: string;
  }>({
    rank: 1,
    totalRunners: snapshot.runners.length,
    speedKmh: 0,
    desiredPaceKmh: 52,
    paceZone: 'green',
    inFlow: false,
    isCutOff: false,
    isBoxedIn: false,
    swerveDir: 0,
    staminaPct: 100,
    sprintCharges: 5,
    sprintMaxCharges: 5,
    sprintRechargePct: 0,
    sprinting: false,
    drafting: false,
    contactAlert: false,
    reiningActive: false,
    easingActive: false,
    reinState: 'idle',
    tempoGauge: 34,
    tempoSurgeActive: false,
    tempoCombo: 0,
    tempoFeedback: '',
    whipQuality: '',
    startGateFeedback: '',
    lastWhipSide: null,
    gapLabel: 'Lider',
  });
  const [p2Telemetry, setP2Telemetry] = useState<{
    rank: number;
    name: string;
    startNumber: string;
    speedKmh: number;
    staminaPct: number;
    sprintCharges: number;
    paceZone: 'green' | 'yellow' | 'red';
    inFlow: boolean;
    whipQuality: WhipHitQuality;
  } | null>(null);

  // Post-Race Data & Auto-Return
  const [finishRows, setFinishRows] = useState<GameFinishRow[]>([]);
  const [earnedPoints, setEarnedPoints] = useState<number | null>(null);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [replayFrames, setReplayFrames] = useState<GameReplayFrame[]>([]);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [autoReturnSec, setAutoReturnSec] = useState<number | null>(null);
  const [autoReturnPaused, setAutoReturnPaused] = useState(false);
  const [runNonce, setRunNonce] = useState(0);

  // Mutable refs for 60 FPS loop
  const phaseRef = useRef<RacePhase>('countdown');
  const pausedRef = useRef(false);
  const speedMultRef = useRef<number>(1);
  const cameraModeRef = useRef<GameCameraMode>(cameraMode);
  const lightingRef = useRef<LightingPreset>(lighting);
  const hippoRef = useRef<HippodromeSceneRefs | null>(null);
  const lastTvShotRef = useRef<string>('');
  const playerInputRef = useRef<PlayerJockeyInput>({
    paceBias: 0,
    steerDir: 0,
    sprintRequested: false,
    gateLaunchPulse: false,
    reiningActive: false,
    reinHolding: false,
    easeHolding: false,
    reinReleasedPulse: false,
    tempoRequested: false,
    leftWhipRequested: false,
    rightWhipRequested: false,
    p2Input: {
      paceBias: 0,
      steerDir: 0,
      sprintRequested: false,
      gateLaunchPulse: false,
      reiningActive: false,
      reinHolding: false,
      easeHolding: false,
      reinReleasedPulse: false,
      tempoRequested: false,
      leftWhipRequested: false,
      rightWhipRequested: false,
    },
  });
  const countdownElapsedRef = useRef(0);
  const vibrationEnabledRef = useRef(vibrationEnabled);
  vibrationEnabledRef.current = vibrationEnabled;
  const controlSensitivityRef = useRef(controlSensitivity);
  controlSensitivityRef.current = controlSensitivity;
  const p2HorseIdRef = useRef(p2HorseId);
  p2HorseIdRef.current = p2HorseId;
  const swipeOriginRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const forceCssLandscapeRef = useRef(false);
  const replayPlayTimeRef = useRef(0);
  const replayDataRef = useRef<GameReplayFrame[]>([]);
  const statesRef = useRef<GameHorsePhysicsState[]>([]);
  const rigsRef = useRef<Array<{ id: string; rig: GameHorseRig3D; tag: THREE.Sprite }>>([]);
  const lastCommentaryRef = useRef('');
  const lastStrideHapticAtRef = useRef(0);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const onRaceFinishedRef = useRef(onRaceFinished);
  onRaceFinishedRef.current = onRaceFinished;
  const onLiveFieldUpdateRef = useRef(onLiveFieldUpdate);
  onLiveFieldUpdateRef.current = onLiveFieldUpdate;
  const onUpdateAudioMixRef = useRef(onUpdateAudioMix);
  onUpdateAudioMixRef.current = onUpdateAudioMix;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const predictedTop3IdsRef = useRef(predictedTop3Ids);
  predictedTop3IdsRef.current = predictedTop3Ids;
  const isRainyRef = useRef(false);

  const estimatedTargetSec = useMemo(() => {
    const sourceRace = snapshot.runners[0]?.sourceRace;
    if (sourceRace) return estimateRaceTargetDurationSec(sourceRace);
    return (snapshot.distanceMeters / 100) * 6.2;
  }, [snapshot.distanceMeters, snapshot.runners]);

  const isRainy = useMemo(() => {
    const cond = `${snapshot.trackCondition} ${snapshot.weather?.text || ''}`.toLocaleUpperCase('tr-TR');
    return cond.includes('YAĞMUR') || cond.includes('YAGM') || cond.includes('SAĞANAK') || (snapshot.weather?.hourly?.rain3hMm || 0) > 0.6;
  }, [snapshot.trackCondition, snapshot.weather]);
  const estimatedTargetSecRef = useRef(estimatedTargetSec);
  estimatedTargetSecRef.current = estimatedTargetSec;
  isRainyRef.current = isRainy;

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  useEffect(() => {
    speedMultRef.current = speedMult;
  }, [speedMult]);
  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);
  useEffect(() => {
    lightingRef.current = lighting;
    if (hippoRef.current) {
      // Lighting applies cleanly in scene setup/effect via scene reference stored on group parent
    }
  }, [lighting]);
  useEffect(() => {
    gameAudio.setMix(audioMix);
  }, [audioMix]);

  const updateAudioMix = (updater: (prev: GameAudioMix) => GameAudioMix) => {
    const next = updater(audioMix);
    setAudioMix(next);
    gameAudio.setMix(next);
    onUpdateAudioMixRef.current(next);
  };

  const triggerHaptic = (pattern: number | number[] = 24) => {
    if (!vibrationEnabledRef.current) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore unsupported vibrate
    }
  };

  const triggerPortraitTransition = () => {
    exitMobileLandscapeFullscreen();
    const wasRotated = forceCssLandscapeRef.current;
    setManualPortrait(true);
    if (!wasRotated) return;
    setIsRotatingToPortrait(true);
    if (rotateTimerRef.current !== null) {
      window.clearTimeout(rotateTimerRef.current);
    }
    rotateTimerRef.current = window.setTimeout(() => {
      setIsRotatingToPortrait(false);
      rotateTimerRef.current = null;
    }, 700);
  };

  const handleSafeClose = () => {
    if (rotateTimerRef.current !== null) {
      window.clearTimeout(rotateTimerRef.current);
      rotateTimerRef.current = null;
    }
    exitMobileLandscapeFullscreen();
    onCloseRef.current();
  };

  // Auto-landscape & resize/orientation listeners + portrait cleanup on unmount
  useEffect(() => {
    requestMobileLandscapeFullscreen();
    const onFsChange = () => {
      const anyDoc = document as unknown as { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || anyDoc.webkitFullscreenElement));
    };
    const onOrientOrResize = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
      setIsMobileScreen(
        Math.min(window.innerWidth, window.innerHeight) <= 760 ||
          (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
      );
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('resize', onOrientOrResize);
    window.addEventListener('orientationchange', onOrientOrResize);
    return () => {
      if (rotateTimerRef.current !== null) {
        window.clearTimeout(rotateTimerRef.current);
        rotateTimerRef.current = null;
      }
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      window.removeEventListener('resize', onOrientOrResize);
      window.removeEventListener('orientationchange', onOrientOrResize);
      exitMobileLandscapeFullscreen();
    };
  }, []);

  const resetHeldInputs = () => {
    swipeOriginRef.current = null;
    setSwipeDirHint(0);
    const inp = playerInputRef.current;
    inp.paceBias = 0;
    inp.steerDir = 0;
    inp.reinHolding = false;
    inp.reiningActive = false;
    inp.easeHolding = false;
    if (inp.p2Input) {
      inp.p2Input.paceBias = 0;
      inp.p2Input.steerDir = 0;
      inp.p2Input.reinHolding = false;
      inp.p2Input.reiningActive = false;
      inp.p2Input.easeHolding = false;
    }
    setPlayerTelemetry((p) => ({ ...p, reiningActive: false, easingActive: false }));
  };

  const startRaceNow = (skipGatePulse = false) => {
    if (phaseRef.current !== 'countdown') return;
    phaseRef.current = 'running';
    setPhase('running');
    setCountdownNum('');
    setPaused(false);
    if (!skipGatePulse) {
      playerInputRef.current.gateLaunchPulse = true;
    }
    gameAudio.playStartingBell();
    triggerHaptic(28);
  };

  const triggerCountdownGateTap = (forP2 = false) => {
    if (phaseRef.current !== 'countdown') return;
    const offsetMs = (countdownElapsedRef.current - 1.95) * 1000;
    const fb = applyStartGateTiming(statesRef.current, offsetMs, forP2);
    if (fb) setStartGateMsg(fb);
    gameAudio.playCountdownTick(fb === 'MÜKEMMEL ÇIKIŞ' || fb === 'İYİ');
    triggerHaptic(fb === 'MÜKEMMEL ÇIKIŞ' ? 25 : 14);
    if (!forP2) {
      startRaceNow(true);
    }
  };

  const startReinHold = (e?: React.PointerEvent<HTMLElement>, forP2 = false) => {
    if (e) {
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore unsupported capture
      }
    }
    if (phaseRef.current === 'countdown') return;
    const target = forP2 ? playerInputRef.current.p2Input : playerInputRef.current;
    if (!target || target.reinHolding) return;
    target.easeHolding = false;
    target.reinHolding = true;
    target.reiningActive = true;
    target.paceBias = -1;
    if (!forP2) {
      setPlayerTelemetry((p) => ({ ...p, reiningActive: true, easingActive: false, reinState: 'reining' }));
    }
    triggerHaptic([12]);
  };

  const releaseReinHold = (e?: React.PointerEvent<HTMLElement>, forP2 = false) => {
    if (e) {
      e.stopPropagation();
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }
    const target = forP2 ? playerInputRef.current.p2Input : playerInputRef.current;
    if (!target || !target.reinHolding) return;
    target.reinHolding = false;
    target.reiningActive = false;
    target.paceBias = target.easeHolding ? 1 : 0;
    if (phaseRef.current === 'running') {
      target.reinReleasedPulse = true;
    }
    if (!forP2) {
      setPlayerTelemetry((p) => ({ ...p, reiningActive: false }));
    }
  };

  const startEaseHold = (e?: React.PointerEvent<HTMLElement>, forP2 = false) => {
    if (e) {
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    if (phaseRef.current === 'countdown') return;
    const target = forP2 ? playerInputRef.current.p2Input : playerInputRef.current;
    if (!target) return;
    target.reinHolding = false;
    target.reiningActive = false;
    target.easeHolding = true;
    target.paceBias = 1;
    if (!forP2) {
      setPlayerTelemetry((p) => ({ ...p, easingActive: true, reiningActive: false }));
    }
  };

  const releaseEaseHold = (e?: React.PointerEvent<HTMLElement>, forP2 = false) => {
    if (e) {
      e.stopPropagation();
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }
    const target = forP2 ? playerInputRef.current.p2Input : playerInputRef.current;
    if (!target) return;
    target.easeHolding = false;
    if (!target.reinHolding) target.paceBias = 0;
    if (!forP2) {
      setPlayerTelemetry((p) => ({ ...p, easingActive: false }));
    }
  };

  const triggerWhipAction = (side: 'left' | 'right', forP2 = false) => {
    if (phaseRef.current === 'countdown') {
      triggerCountdownGateTap(forP2);
      return;
    }
    const target = forP2 ? playerInputRef.current.p2Input : playerInputRef.current;
    if (!target) return;
    if (side === 'left') target.leftWhipRequested = true;
    else target.rightWhipRequested = true;
  };

  const triggerTempoAction = () => {
    if (phaseRef.current === 'countdown') {
      triggerCountdownGateTap(false);
      return;
    }
    playerInputRef.current.tempoRequested = true;
  };

  const triggerSprintAction = () => {
    if (phaseRef.current === 'countdown') {
      triggerCountdownGateTap(false);
      return;
    }
    playerInputRef.current.sprintRequested = true;
  };

  // Auto-return countdown to main Game Race Menu once finish modal appears
  useEffect(() => {
    if (!showFinishModal) {
      setAutoReturnSec(null);
      setAutoReturnPaused(false);
      return;
    }
    setAutoReturnSec(10);
    setAutoReturnPaused(false);
  }, [showFinishModal]);

  useEffect(() => {
    if (!showFinishModal || autoReturnPaused || autoReturnSec === null) return;
    if (autoReturnSec <= 0) {
      handleSafeClose();
      return;
    }
    const timer = window.setTimeout(() => {
      setAutoReturnSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [showFinishModal, autoReturnPaused, autoReturnSec]);

  // Multi-touch safety reset on tab background / window blur
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) resetHeldInputs();
    };
    window.addEventListener('blur', resetHeldInputs);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', resetHeldInputs);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Desktop & VS 2-Player Keyboard Jockey Controls
  useEffect(() => {
    const isVs = playMode === 'vs';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleSafeClose();
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setHudHidden((p) => !p);
        return;
      }
      if (e.key === 'c' || e.key === 'C') {
        const order: GameCameraMode[] = ['chase', 'jockey', 'tv', 'orbit360', 'finish'];
        setCameraMode((prev) => order[(order.indexOf(prev) + 1) % order.length]);
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (phaseRef.current === 'countdown') {
          triggerCountdownGateTap(false);
        } else {
          playerInputRef.current.sprintRequested = true;
        }
        return;
      }

      if (isVs && playerInputRef.current.p2Input) {
        // VS Mode: P1 = WASD + Q/E, P2 = Arrows + ,/.
        if (e.key === 'a' || e.key === 'A') {
          playerInputRef.current.steerDir = 1;
          setSwipeDirHint(-1);
        } else if (e.key === 'd' || e.key === 'D') {
          playerInputRef.current.steerDir = -1;
          setSwipeDirHint(1);
        } else if (e.key === 'w' || e.key === 'W') {
          startEaseHold(undefined, false);
        } else if (e.key === 's' || e.key === 'S') {
          if (!e.repeat) startReinHold(undefined, false);
        } else if ((e.key === 'q' || e.key === 'Q') && !e.repeat) {
          triggerWhipAction('left', false);
        } else if ((e.key === 'e' || e.key === 'E') && !e.repeat) {
          triggerWhipAction('right', false);
        } else if (e.key === 'ArrowLeft') {
          playerInputRef.current.p2Input.steerDir = 1;
        } else if (e.key === 'ArrowRight') {
          playerInputRef.current.p2Input.steerDir = -1;
        } else if (e.key === 'ArrowUp') {
          startEaseHold(undefined, true);
        } else if (e.key === 'ArrowDown') {
          if (!e.repeat) startReinHold(undefined, true);
        } else if ((e.key === ',' || e.key === '<') && !e.repeat) {
          triggerWhipAction('left', true);
        } else if ((e.key === '.' || e.key === '>') && !e.repeat) {
          triggerWhipAction('right', true);
        }
        return;
      }

      // Single-player: WASD + Arrow keys + Q/J Left Whip + E/L Right Whip + R/Shift Dizgin + T/Enter Tempo
      if (e.key === 'r' || e.key === 'R' || e.key === 'Shift' || e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        if (!e.repeat) startReinHold();
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        startEaseHold();
      } else if ((e.key === 'q' || e.key === 'Q' || e.key === 'j' || e.key === 'J') && !e.repeat) {
        triggerWhipAction('left');
      } else if ((e.key === 'e' || e.key === 'E' || e.key === 'l' || e.key === 'L') && !e.repeat) {
        triggerWhipAction('right');
      } else if (e.key === 't' || e.key === 'T' || e.key === 'Enter') {
        if (phaseRef.current === 'running') {
          playerInputRef.current.tempoRequested = true;
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        playerInputRef.current.steerDir = 1;
        setSwipeDirHint(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        playerInputRef.current.steerDir = -1;
        setSwipeDirHint(1);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (isVs && playerInputRef.current.p2Input) {
        if (['a', 'A', 'd', 'D'].includes(e.key)) {
          playerInputRef.current.steerDir = 0;
          setSwipeDirHint(0);
        } else if (e.key === 'w' || e.key === 'W') {
          releaseEaseHold(undefined, false);
        } else if (e.key === 's' || e.key === 'S') {
          releaseReinHold(undefined, false);
        } else if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
          playerInputRef.current.p2Input.steerDir = 0;
        } else if (e.key === 'ArrowUp') {
          releaseEaseHold(undefined, true);
        } else if (e.key === 'ArrowDown') {
          releaseReinHold(undefined, true);
        }
        return;
      }

      if (['ArrowLeft', 'ArrowRight', 'a', 'A', 'd', 'D'].includes(e.key)) {
        playerInputRef.current.steerDir = 0;
        setSwipeDirHint(0);
      }
      if (['ArrowUp', 'w', 'W'].includes(e.key)) {
        releaseEaseHold();
      }
      if (['r', 'R', 'Shift', 'ArrowDown', 's', 'S'].includes(e.key)) {
        releaseReinHold();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [playMode]);

  // Main Three.js WebGL + Physics Lifecycle (keyed on stable primitives so background bulletin sync never resets race)
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const activeSnap = snapshotRef.current;

    const isSoftwareGl = detectSoftwareWebGL();
    const isSplitVs = playMode === 'vs';
    const runnerCount = activeSnap.runners.length;
    const trackWidth = Math.max(12.5, Math.min(23.5, runnerCount * 1.45 + 4));
    let viewportW = Math.max(1, mount.clientWidth);
    let viewportH = Math.max(1, mount.clientHeight);
    let effAspect = isSplitVs ? (viewportW * 0.5) / viewportH : viewportW / viewportH;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      getAdaptiveFov(46, effAspect),
      effAspect,
      0.2,
      1400
    );
    const camera2 = new THREE.PerspectiveCamera(
      getAdaptiveFov(46, effAspect),
      effAspect,
      0.2,
      1400
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && graphicsQuality !== 'low',
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true, // Needed for instant Photo-Finish PNG capture
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    const maxDpr = graphicsQuality === 'high' ? 2 : graphicsQuality === 'medium' ? 1.5 : 1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(viewportW, viewportH, false);
    renderer.shadowMap.enabled = !isSoftwareGl && graphicsQuality !== 'low';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    mount.innerHTML = '';
    mount.appendChild(canvas);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    // Mandatory RoomEnvironment IBL
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const hippo = buildHippodromeScene(
      scene,
      trackWidth,
      runnerCount,
      activeSnap.surfaceLabel,
      anisotropy,
      isSoftwareGl,
      activeSnap.hippodromeName.toLocaleUpperCase('tr-TR'),
      activeSnap.trackCondition,
      {
        distanceMeters: activeSnap.distanceMeters,
        raceNumber: activeSnap.raceNumber,
        raceTime: activeSnap.raceTime,
        windKmh: activeSnap.weather?.hourly?.windSpeedKmh,
        surfaceLabel: activeSnap.surfaceLabel,
      }
    );
    hippoRef.current = hippo;
    applyLightingPreset(scene, hippo, lightingRef.current);
    gameAudio.playCallToPostFanfare();

    // Rain Particle Overlay System when weather is wet
    let rainPoints: THREE.Points | null = null;
    if (isRainyRef.current) {
      const rainCount = isSoftwareGl ? 250 : 900;
      const rainPos = new Float32Array(rainCount * 3);
      for (let i = 0; i < rainCount; i++) {
        rainPos[i * 3] = (Math.random() - 0.5) * 240;
        rainPos[i * 3 + 1] = Math.random() * 38;
        rainPos[i * 3 + 2] = (Math.random() - 0.5) * 320;
      }
      const rainGeo = new THREE.BufferGeometry();
      rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
      const rainMat = new THREE.PointsMaterial({
        color: 0xcbd5e1,
        size: 0.28,
        transparent: true,
        opacity: 0.52,
      });
      rainPoints = new THREE.Points(rainGeo, rainMat);
      scene.add(rainPoints);
      hippo.disposables.push(rainGeo, rainMat);
    }

    // Build Articulated 3D Horses + Jockeys from live bulletin runners
    const states = initializeGameRaceStates(
      activeSnap,
      trackWidth,
      seed + runNonce * 7919,
      varianceMode,
      playMode,
      playerHorseId,
      p2HorseIdRef.current ?? null
    );
    statesRef.current = states;

    const builtRigs: Array<{ id: string; rig: GameHorseRig3D; tag: THREE.Sprite }> = states.map((st) => {
      const rig = createGameHorseRig3D(st.entry.horse, st.entry.power, st.isPlayer || Boolean(st.isPlayer2), anisotropy);
      const tag = createJerseyBadgeSprite(
        st.entry.horse.startNumber,
        st.entry.horse.name,
        st.entry.power.silkPrimary,
        st.isPlayer || Boolean(st.isPlayer2)
      );
      rig.root.add(tag);
      scene.add(rig.root);
      return { id: st.entry.horse.id, rig, tag };
    });
    rigsRef.current = builtRigs;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 4;
    controls.maxDistance = 65;
    controls.enabled = cameraModeRef.current === 'orbit360';

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Initial Camera Snap: Elevated front-center view straight into the starting stalls so all horses are visible!
    const gateFrame = getTrackFrame(0, trackWidth * 0.5);
    camera.position.set(
      gateFrame.x - gateFrame.nx * 1.4 + gateFrame.tx * 13.5,
      4.75,
      gateFrame.z - gateFrame.nz * 1.4 + gateFrame.tz * 13.5
    );
    _camCurrentLook.set(gateFrame.x, 1.35, gateFrame.z - gateFrame.tz * 0.2);
    camera.lookAt(_camCurrentLook);
    camera2.position.copy(camera.position);
    _cam2CurrentLook.copy(_camCurrentLook);
    camera2.lookAt(_cam2CurrentLook);
    lastTvShotRef.current = '';

    // Reset race phase & timers (driven inside frame loop so it never stalls!)
    phaseRef.current = 'countdown';
    countdownElapsedRef.current = 0;
    setPhase('countdown');
    setShowFinishModal(false);
    setFinishRows([]);
    setEarnedPoints(null);
    setPhotoDataUrl(null);
    setCountdownNum(3);
    setCountdownRingPct(100);
    setCountdownGreenWindow(false);
    setStartGateMsg('');
    setLiveElapsedSec(0);
    setP2Telemetry(null);
    playerInputRef.current = {
      paceBias: 0,
      steerDir: 0,
      sprintRequested: false,
      gateLaunchPulse: false,
      reiningActive: false,
      reinHolding: false,
      easeHolding: false,
      reinReleasedPulse: false,
      tempoRequested: false,
      leftWhipRequested: false,
      rightWhipRequested: false,
      p2Input: {
        paceBias: 0,
        steerDir: 0,
        sprintRequested: false,
        gateLaunchPulse: false,
        reiningActive: false,
        reinHolding: false,
        easeHolding: false,
        reinReleasedPulse: false,
        tempoRequested: false,
        leftWhipRequested: false,
        rightWhipRequested: false,
      },
    };

    let countdownElapsedSec = 0;
    let lastShownCd: number | string = 3;
    let greenChimePlayed = false;
    let elapsedRaceSec = 0;
    let gateOpenProgress = 0;
    let photoFreezeLeft = 0;
    let photoCaptured = false;
    let capturedPhotoUrl: string | null = null;
    let finishedDispatched = false;
    let replaySampleAccum = 0;
    let hudSyncAccum = 0;
    let curQuality: GameGraphicsQuality = graphicsQuality;
    let perfAccumMs = 0;
    let perfFrames = 0;
    const milestones = new Set<string>();
    const replayBuffer: GameReplayFrame[] = [];
    replayDataRef.current = replayBuffer;
    const rng = createSeededRng(seed + runNonce * 997);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.round(entry.contentRect.width));
        const h = Math.max(1, Math.round(entry.contentRect.height));
        viewportW = w;
        viewportH = h;
        effAspect = isSplitVs ? (w * 0.5) / h : w / h;
        camera.aspect = effAspect;
        camera.fov = getAdaptiveFov(46, effAspect);
        camera.updateProjectionMatrix();
        camera2.aspect = effAspect;
        camera2.fov = getAdaptiveFov(46, effAspect);
        camera2.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    ro.observe(mount);

    let disposed = false;
    let rafId = 0;
    let lastNow = performance.now();
    let prevLighting = lightingRef.current;

    const gl2 = isSoftwareGl ? (renderer.getContext() as WebGL2RenderingContext) : null;
    const afterDraw = (cb: () => void) => {
      if (!gl2 || typeof gl2.fenceSync !== 'function') {
        rafId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl2.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl2.deleteSync(sync);
          return;
        }
        const st = sync ? gl2.clientWaitSync(sync, 0, 0) : gl2.ALREADY_SIGNALED;
        if (st === gl2.TIMEOUT_EXPIRED) {
          rafId = window.setTimeout(poll, 10);
        } else {
          if (sync) gl2.deleteSync(sync);
          rafId = window.setTimeout(cb, 32);
        }
      };
      rafId = window.setTimeout(poll, 0);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const frameDeltaMs = now - lastNow;
      const rawDt = Math.max(0.001, Math.min(frameDeltaMs / 1000, isSoftwareGl ? 0.2 : 0.08));
      lastNow = now;

      // Dynamic 2s auto-quality stepdown if frame time exceeds 20ms (<50 FPS)
      if (!isSoftwareGl && curQuality !== 'low') {
        perfAccumMs += frameDeltaMs;
        perfFrames += 1;
        if (perfAccumMs >= 2000 && perfFrames > 15) {
          const avgMs = perfAccumMs / perfFrames;
          perfAccumMs = 0;
          perfFrames = 0;
          if (avgMs > 20) {
            if (curQuality === 'high') {
              curQuality = 'medium';
              renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
            } else {
              curQuality = 'low';
              renderer.setPixelRatio(1);
              renderer.shadowMap.enabled = false;
            }
            renderer.setSize(viewportW, viewportH, false);
          }
        }
      }

      if (lightingRef.current !== prevLighting) {
        prevLighting = lightingRef.current;
        applyLightingPreset(scene, hippo, prevLighting);
      }

      if (rainPoints) {
        const arr = (rainPoints.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] -= 26 * rawDt;
          if (arr[i + 1] < 0) arr[i + 1] = 36;
        }
        rainPoints.geometry.attributes.position.needsUpdate = true;
      }

      let leaderProgress = 0;
      let curPhase = phaseRef.current;

      // Frame-driven reliable countdown with Start Gate Timing Ring
      if (curPhase === 'countdown') {
        countdownElapsedSec += rawDt;
        countdownElapsedRef.current = countdownElapsedSec;
        const ringPct = Math.max(0, Math.min(100, Math.round((1 - countdownElapsedSec / 2.0) * 100)));
        const inGreen = countdownElapsedSec >= 1.82 && countdownElapsedSec <= 2.02;
        const nextCd: number | string =
          countdownElapsedSec < 0.65
            ? 3
            : countdownElapsedSec < 1.3
              ? 2
              : countdownElapsedSec < 1.95
                ? 1
                : 'START!';
        if (nextCd !== lastShownCd) {
          lastShownCd = nextCd;
          setCountdownNum(nextCd);
          if (typeof nextCd === 'number') {
            gameAudio.playCountdownTick(false);
          }
        }
        if (inGreen && !greenChimePlayed) {
          greenChimePlayed = true;
          gameAudio.playCountdownTick(true);
        }
        if (Math.floor(countdownElapsedSec * 20) !== Math.floor((countdownElapsedSec - rawDt) * 20)) {
          setCountdownRingPct(ringPct);
          setCountdownGreenWindow(inGreen);
        }
        if (countdownElapsedSec >= 1.95) {
          phaseRef.current = 'running';
          curPhase = 'running';
          setPhase('running');
          setCountdownNum('');
          gameAudio.playStartingBell();
        }
      }

      if (curPhase === 'photofreeze') {
        photoFreezeLeft -= rawDt;
        if (photoFreezeLeft <= 0) {
          phaseRef.current = 'running';
          curPhase = 'running';
          setPhase('running');
        }
      }

      // Slow-motion last 100m 360° replay playback!
      if (curPhase === 'replay' && replayDataRef.current.length > 1) {
        const frames = replayDataRef.current;
        const firstT = frames[0].t;
        const lastT = frames[frames.length - 1].t;
        if (!pausedRef.current) {
          replayPlayTimeRef.current += rawDt * 0.42; // 0.42x slow-motion replay
          if (replayPlayTimeRef.current > lastT) {
            replayPlayTimeRef.current = firstT;
          }
        }
        const targetT = replayPlayTimeRef.current;
        let frameA = frames[0];
        let frameB = frames[frames.length - 1];
        for (let f = 0; f < frames.length - 1; f++) {
          if (frames[f].t <= targetT && frames[f + 1].t >= targetT) {
            frameA = frames[f];
            frameB = frames[f + 1];
            break;
          }
        }
        const span = Math.max(0.0001, frameB.t - frameA.t);
        const alpha = THREE.MathUtils.clamp((targetT - frameA.t) / span, 0, 1);

        for (let i = 0; i < states.length; i++) {
          const rA = frameA.runners[i];
          const rB = frameB.runners[i];
          if (!rA || !rB) continue;
          states[i].s = THREE.MathUtils.lerp(rA.s, rB.s, alpha);
          states[i].lateral = THREE.MathUtils.lerp(rA.lateral, rB.lateral, alpha);
          states[i].speed = THREE.MathUtils.lerp(rA.speed, rB.speed, alpha);
          states[i].gallopPhase = THREE.MathUtils.lerp(rA.gallopPhase, rB.gallopPhase, alpha);
          states[i].leanAngle = THREE.MathUtils.lerp(rA.leanAngle, rB.leanAngle, alpha);
          states[i].fatigue = THREE.MathUtils.lerp(rA.fatigue, rB.fatigue, alpha);
          states[i].rank = rB.rank;
        }
        leaderProgress = 0.94;
      } else {
        // 0.25x Photo-Finish Slow-Mo when top 2 duel tightly inside final ~18 track units
        let finishSlowFactor = 1.0;
        if (curPhase === 'running' && !photoCaptured && states.length >= 2) {
          let top1S = -1;
          let top2S = -1;
          for (let k = 0; k < states.length; k++) {
            const ks = states[k].s;
            if (ks > top1S) {
              top2S = top1S;
              top1S = ks;
            } else if (ks > top2S) {
              top2S = ks;
            }
          }
          if (top1S >= TRACK_FINISH_S - 18 && top1S - top2S < 3.4) {
            finishSlowFactor = 0.25;
          }
        }
        const simDt =
          curPhase === 'running' && !pausedRef.current
            ? rawDt * speedMultRef.current * finishSlowFactor
            : 0;

        if (simDt > 0) {
          elapsedRaceSec += simDt;
          if (gateOpenProgress < 1) {
            gateOpenProgress = Math.min(1, gateOpenProgress + simDt * 4.8);
            const ang = gateOpenProgress * 1.45;
            hippo.gateDoors.forEach((d, idx) => {
              d.rotation.y = idx % 2 === 0 ? -ang : ang;
            });
          }

          let rem = simDt;
          const halfRealTargetSec = estimatedTargetSecRef.current * 0.5;
          while (rem > 0.0001) {
            const sub = Math.min(rem, 1 / 60);
            rem -= sub;
            const stepOut = stepGamePhysics(
              states,
              sub,
              elapsedRaceSec - rem,
              activeSnap.distanceMeters,
              trackWidth,
              milestones,
              playerInputRef.current,
              rng,
              halfRealTargetSec,
              activeSnap
            );
            leaderProgress = stepOut.leaderProgress;
            playerInputRef.current.sprintRequested = false;
            playerInputRef.current.tempoRequested = false;
            playerInputRef.current.reinReleasedPulse = false;
            playerInputRef.current.gateLaunchPulse = false;
            playerInputRef.current.leftWhipRequested = false;
            playerInputRef.current.rightWhipRequested = false;
            if (playerInputRef.current.p2Input) {
              playerInputRef.current.p2Input.sprintRequested = false;
              playerInputRef.current.p2Input.tempoRequested = false;
              playerInputRef.current.p2Input.reinReleasedPulse = false;
              playerInputRef.current.p2Input.gateLaunchPulse = false;
              playerInputRef.current.p2Input.leftWhipRequested = false;
              playerInputRef.current.p2Input.rightWhipRequested = false;
            }

            if (stepOut.playerWhipSideTriggered) {
              const p1Rig = builtRigs.find((_, idx) => states[idx]?.isPlayer)?.rig;
              if (p1Rig) triggerGameHorseWhip3D(p1Rig, stepOut.playerWhipSideTriggered);
              gameAudio.playJockeySprintCue();
              if (rng() < 0.35) gameAudio.playHorseNeigh();
              const p1State = states.find((s) => s.isPlayer);
              triggerHaptic(p1State?.whipQuality === 'MÜKEMMEL' ? 25 : 18);
            } else if (stepOut.playerSprintTriggered || stepOut.playerReleaseSprintTriggered) {
              gameAudio.playJockeySprintCue();
              triggerHaptic([35, 20, 45]);
            }
            if (stepOut.player2WhipSideTriggered) {
              const p2Rig = builtRigs.find((_, idx) => states[idx]?.isPlayer2)?.rig;
              if (p2Rig) triggerGameHorseWhip3D(p2Rig, stepOut.player2WhipSideTriggered);
              gameAudio.playJockeySprintCue();
            }
            if (stepOut.playerWhipSpook) {
              triggerHaptic([20, 30, 20]);
            }
            if (stepOut.playerFlowActivated) {
              triggerHaptic([18, 24, 28]);
            } else if (stepOut.playerEnteredGreenZone) {
              triggerHaptic(8);
            }
            if (stepOut.playerTempoTriggered === 'ERKEN') {
              triggerHaptic([16, 18, 16]);
            }
            if (stepOut.playerContactEvent) {
              gameAudio.playContactBump();
              triggerHaptic(12);
            }
            if (stepOut.playerStrideTransitionEvent || stepOut.playerSharpTurnEvent) {
              if (now - lastStrideHapticAtRef.current >= 420) {
                lastStrideHapticAtRef.current = now;
                triggerHaptic([10]);
              }
            }
            if (stepOut.commentary && stepOut.commentary !== lastCommentaryRef.current) {
              lastCommentaryRef.current = stepOut.commentary;
              setCommentary(stepOut.commentary);
              gameAudio.playCommentaryCue(stepOut.commentaryUrgency, stepOut.commentary);
            }
          }

          // Final 200m dynamic heartbeat audio cue (EK E)
          const p1Live = states.find((s) => s.isPlayer);
          const remMetersNow = Math.max(0, Math.round(activeSnap.distanceMeters * (1 - leaderProgress)));
          if (p1Live && !p1Live.finished && remMetersNow <= 200 && remMetersNow > 0) {
            gameAudio.playHeartbeat(60 + 80 * p1Live.fatigue);
          }

          // Record ~20Hz replay frames
          replaySampleAccum += simDt;
          if (replaySampleAccum >= 0.05) {
            replaySampleAccum = 0;
            replayBuffer.push({
              t: Number(elapsedRaceSec.toFixed(3)),
              runners: states.map((s) => ({
                id: s.entry.horse.id,
                s: s.s,
                lateral: s.lateral,
                speed: s.speed,
                gallopPhase: s.gallopPhase,
                leanAngle: s.leanAngle,
                fatigue: s.fatigue,
                sprinting: s.sprintTimerSec > 0 || s.tempoSurgeSec > 0,
                rank: s.rank,
              })),
            });
            if (replayBuffer.length > 260) {
              const trimmed = trimReplayBuffer(replayBuffer, 11);
              replayBuffer.splice(0, replayBuffer.length, ...trimmed);
            }
          }

          // Photo-Finish wire snapshot when leader crosses!
          if (!photoCaptured && states.some((s) => s.finished)) {
            photoCaptured = true;
            gameAudio.playPhotoShutter();
            phaseRef.current = 'photofreeze';
            setPhase('photofreeze');
            photoFreezeLeft = 1.65;
            const finishZ = getFinishZ();
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, viewportW, viewportH);
            camera.aspect = viewportW / viewportH;
            camera.updateProjectionMatrix();
            camera.position.set(-10.5, 2.7, finishZ + 0.5);
            camera.lookAt(trackWidth * 0.45, 1.15, finishZ);
            renderer.render(scene, camera);
            try {
              capturedPhotoUrl = canvas.toDataURL('image/png');
              setPhotoDataUrl(capturedPhotoUrl);
            } catch {
              // Ignore tainted canvas error
            }
          }

          // Finalize full race results once all horses cross finish
          if (!finishedDispatched && states.every((s) => s.finished)) {
            finishedDispatched = true;
            phaseRef.current = 'finished';
            setPhase('finished');
            gameAudio.playFinishChime();
            triggerPortraitTransition();

            const ranked = [...states].sort((a, b) => a.rank - b.rank);
            const leaderMs = ranked[0]?.finishTimeMs || Math.round(elapsedRaceSec * 1000);
            const simExpected = TRACK_FINISH_S / 19.6;

            const powerOrder = [...activeSnap.runners].sort((a, b) => b.power.totalScore - a.power.totalScore);
            const powerRankMap = new Map<string, number>();
            powerOrder.forEach((r, idx) => powerRankMap.set(r.horse.id, idx + 1));

            const rows: GameFinishRow[] = ranked.map((st) => {
              const gapSec = Math.max(0, ((st.finishTimeMs || leaderMs) - leaderMs) / 1000);
              const officialSec =
                estimatedTargetSecRef.current * Math.max(0.96, Math.min(1.04, leaderMs / 1000 / simExpected)) +
                gapSec * 1.1;
              return {
                horseId: st.entry.horse.id,
                startNumber: st.entry.horse.startNumber,
                name: st.entry.horse.name,
                jockey: st.entry.horse.jockey,
                silkPrimary: st.entry.power.silkPrimary,
                silkSecondary: st.entry.power.silkSecondary,
                rank: st.rank,
                powerScore: st.entry.power.totalScore,
                effectiveRaceScore: st.effectiveRaceScore,
                raceScoreDeltaPct: st.raceScoreDeltaPct,
                powerRank: powerRankMap.get(st.entry.horse.id) || st.rank,
                finishTimeMs: st.finishTimeMs || leaderMs,
                officialTimeStr: formatSecondsToTjkTime(officialSec),
                marginLabel: st.rank === 1 ? 'Kazanan' : st.marginLabel,
                isPlayer: st.isPlayer,
                isPlayer2: Boolean(st.isPlayer2),
                officialRealRank: st.entry.horse.officialResult?.rank ?? null,
              };
            });

            // Compute game points earned (entertainment points, no money!)
            let pts = 25;
            const playerRow = rows.find((r) => r.isPlayer);
            const p2Row = rows.find((r) => r.isPlayer2);
            const predIds = predictedTop3IdsRef.current;
            if (isHumanMode && playerRow) {
              if (playerRow.rank === 1) pts = 150;
              else if (playerRow.rank === 2) pts = 95;
              else if (playerRow.rank === 3) pts = 65;
              else pts = 30;
            } else if (playMode === 'predict' && predIds.length > 0) {
              const simTop3 = rows.slice(0, 3).map((r) => r.horseId);
              let hits = 0;
              predIds.forEach((id, idx) => {
                if (simTop3[idx] === id) hits += 2;
                else if (simTop3.includes(id)) hits += 1;
              });
              pts = 20 + hits * 25;
            }

            const modelTop3Ids = powerOrder.slice(0, 3).map((r) => r.horse.id);
            const simTop3Ids = rows.slice(0, 3).map((r) => r.horseId);
            const modelTop3HitCount = modelTop3Ids.filter((id) => simTop3Ids.includes(id)).length;

            const realTop3Ids = activeSnap.runners
              .filter((r) => r.horse.officialResult && r.horse.officialResult.rank <= 3)
              .map((r) => r.horse.id);
            const realTop3MatchCount =
              realTop3Ids.length > 0
                ? realTop3Ids.filter((id) => simTop3Ids.includes(id)).length
                : null;

            const summaryId = `game_${Date.now()}_${activeSnap.raceKey}`;
            const finalReplay = trimReplayBuffer(replayBuffer, 10);
            setReplayFrames(finalReplay);
            setFinishRows(rows);
            setEarnedPoints(pts);

            void saveReplayToIdb(summaryId, finalReplay);
            if (capturedPhotoUrl) {
              void savePhotoFinishToIdb(summaryId, capturedPhotoUrl);
            }

            onRaceFinishedRef.current({
              id: summaryId,
              playedAt: Date.now(),
              raceKey: activeSnap.raceKey,
              dateStr: activeSnap.dateStr,
              hippodromeName: activeSnap.hippodromeName,
              raceNumber: activeSnap.raceNumber,
              raceTime: activeSnap.raceTime,
              distanceMeters: activeSnap.distanceMeters,
              surfaceLabel: activeSnap.surfaceLabel,
              playMode,
              playerHorseId,
              playerHorseName: playerRow?.name || null,
              playerFinishRank: playerRow?.rank || null,
              p2HorseId: p2HorseIdRef.current ?? null,
              p2HorseName: p2Row?.name || null,
              p2FinishRank: p2Row?.rank || null,
              predictedTop3Ids: predIds,
              pointsEarned: pts,
              seed: seed + runNonce * 7919,
              modelTop3HitCount,
              realTop3MatchCount,
              results: rows,
              hasReplay: finalReplay.length > 0,
              hasPhotoFinish: Boolean(capturedPhotoUrl),
            });

            window.setTimeout(() => setShowFinishModal(true), 450);
          }
        } else if (states.length > 0) {
          const lead = states.reduce((a, b) => (a.s > b.s ? a : b));
          leaderProgress = Math.min(1, lead.s / TRACK_FINISH_S);
        }
      }

      // Sync 3D Articulated Horse Transforms
      const activeParticles: Array<{ x: number; z: number; tx: number; tz: number; speed: number }> = [];
      for (let i = 0; i < states.length; i++) {
        const st = states[i];
        const rigObj = builtRigs[i];
        if (!rigObj) continue;

        const frame = getTrackFrame(st.s, st.lateral);
        rigObj.rig.root.position.set(frame.x, 0, frame.z);
        rigObj.rig.root.rotation.y = Math.atan2(frame.tx, frame.tz);

        updateGameHorseAnimation3D(
          rigObj.rig,
          st.gallopPhase,
          st.speed / 19.6,
          st.leanAngle,
          st.fatigue,
          st.sprintTimerSec > 0 || st.tempoSurgeSec > 0
        );

        rigObj.tag.visible =
          st.isPlayer ||
          Boolean(st.isPlayer2) ||
          st.rank <= 3 ||
          curPhase === 'photofreeze' ||
          curPhase === 'replay';

        if (st.speed > 4) {
          activeParticles.push({
            x: frame.x,
            z: frame.z,
            tx: frame.tx,
            tz: frame.tz,
            speed: st.speed,
          });
        }
      }

      if (curPhase === 'running' && !pausedRef.current) {
        updateParticlesAndCrowd(hippo, rawDt, elapsedRaceSec, leaderProgress, activeParticles);
      }

      // Update Camera
      const focusState =
        states.find((s) => s.isPlayer) ||
        states.reduce((a, b) => (a.rank < b.rank ? a : b), states[0]);
      const focusRig = focusState ? builtRigs[focusState.index]?.rig : null;
      const p2State = isSplitVs ? states.find((s) => s.isPlayer2) : undefined;
      const p2Rig = p2State ? builtRigs[p2State.index]?.rig : null;

      if (curPhase === 'replay' && focusState) {
        const fFrame = getTrackFrame(focusState.s, focusState.lateral);
        const angle = now * 0.0011;
        _camDesiredPos.set(
          fFrame.x + Math.cos(angle) * 8.5,
          3.2,
          fFrame.z + Math.sin(angle) * 8.5
        );
        _camDesiredLook.set(fFrame.x, 1.3, fFrame.z);
        camera.position.lerp(_camDesiredPos, 0.14);
        _camCurrentLook.lerp(_camDesiredLook, 0.18);
        camera.lookAt(_camCurrentLook);
      } else if (curPhase !== 'photofreeze' && focusState) {
        const camMode = cameraModeRef.current;
        const fFrame = getTrackFrame(focusState.s, focusState.lateral);
        const cFrame = getTrackFrame(focusState.s, trackWidth * 0.5);

        if (camMode === 'jockey' && focusRig && curPhase !== 'countdown') {
          focusRig.cameraEyeAnchor.getWorldPosition(_eyeWorldPos);
          _eyeWorldDir.set(fFrame.tx, -0.05, fFrame.tz).normalize();
          camera.position.copy(_eyeWorldPos);
          _camDesiredLook.copy(_eyeWorldPos).addScaledVector(_eyeWorldDir, 12);
          camera.lookAt(_camDesiredLook);
          const targetFov = getAdaptiveFov(
            focusState.sprintTimerSec > 0 || focusState.tempoSurgeSec > 0 ? 64 : 55,
            effAspect
          );
          if (Math.abs(camera.fov - targetFov) > 0.2) {
            camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 5, rawDt);
            camera.updateProjectionMatrix();
          }
        } else if (camMode === 'orbit360' && !isSplitVs) {
          controls.enabled = true;
          controls.target.set(fFrame.x, 1.35, fFrame.z);
          controls.update();
        } else if (curPhase === 'countdown' || focusState.s < 2.2) {
          const gateC = getTrackFrame(0, trackWidth * 0.5);
          const sway = Math.sin(now * 0.00055) * 1.1;
          _camDesiredPos.set(
            gateC.x - gateC.nx * 1.4 + gateC.tx * 13.5 + sway,
            4.75,
            gateC.z - gateC.nz * 1.4 + gateC.tz * 13.5
          );
          _camDesiredLook.set(gateC.x, 1.35, gateC.z - gateC.tz * 0.2);
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _camDesiredPos.x, 4.2, rawDt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _camDesiredPos.y, 4.2, rawDt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _camDesiredPos.z, 4.2, rawDt);
          _camCurrentLook.x = THREE.MathUtils.damp(_camCurrentLook.x, _camDesiredLook.x, 5.0, rawDt);
          _camCurrentLook.y = THREE.MathUtils.damp(_camCurrentLook.y, _camDesiredLook.y, 5.0, rawDt);
          _camCurrentLook.z = THREE.MathUtils.damp(_camCurrentLook.z, _camDesiredLook.z, 5.0, rawDt);
          camera.lookAt(_camCurrentLook);
        } else {
          let desiredFov = getAdaptiveFov(
            focusState.sprintTimerSec > 0 || focusState.tempoSurgeSec > 0 ? 52 : 44,
            effAspect
          );
          let hardCut = false;
          let shotLabel = '';

          if (camMode === 'finish') {
            const finishZ = getFinishZ();
            _camDesiredPos.set(-12.2, 3.4, finishZ + 4.8);
            _camDesiredLook.set(trackWidth * 0.46, 1.25, finishZ - 0.8);
            desiredFov = getAdaptiveFov(32, effAspect);
          } else if (camMode === 'tv' && !isSplitVs) {
            let shotId = 'tv-start';
            if (leaderProgress < 0.14) {
              shotId = 'tv-start';
              shotLabel = 'TV · Start Çıkış';
              desiredFov = getAdaptiveFov(38, effAspect);
              _camDesiredPos.set(
                cFrame.x - cFrame.nx * (trackWidth * 0.5 + 11.5) + cFrame.tx * 15,
                3.8,
                cFrame.z - cFrame.nz * (trackWidth * 0.5 + 11.5) + cFrame.tz * 15
              );
              _camDesiredLook.set(cFrame.x, 1.3, cFrame.z);
            } else if (leaderProgress < 0.36) {
              shotId = 'tv-heli';
              shotLabel = 'TV · Helikopter';
              desiredFov = getAdaptiveFov(36, effAspect);
              _camDesiredPos.set(
                cFrame.x - cFrame.nx * (trackWidth * 0.5 + 21) + cFrame.tx * 13,
                7.5,
                cFrame.z - cFrame.nz * (trackWidth * 0.5 + 21) + cFrame.tz * 13
              );
              _camDesiredLook.set(cFrame.x + cFrame.tx * 3, 1.25, cFrame.z + cFrame.tz * 3);
            } else if (leaderProgress < 0.64) {
              shotId = 'tv-turn';
              shotLabel = 'TV · Viraj Telefoto';
              desiredFov = getAdaptiveFov(34, effAspect);
              _camDesiredPos.set(-45, 7.1, -31);
              _camDesiredLook.set(cFrame.x + cFrame.tx * 3, 1.3, cFrame.z + cFrame.tz * 3);
            } else if (leaderProgress < 0.86) {
              shotId = 'tv-stretch';
              shotLabel = 'TV · Son Düzlük Raylı';
              desiredFov = getAdaptiveFov(35, effAspect);
              const finishZ = getFinishZ();
              _camDesiredPos.set(-12.8, 3.5, Math.min(finishZ - 12, fFrame.z + 12));
              _camDesiredLook.set(trackWidth * 0.45, 1.25, fFrame.z);
            } else {
              shotId = 'tv-finish';
              shotLabel = 'TV · Foto-Finiş Vinci';
              desiredFov = getAdaptiveFov(33, effAspect);
              const finishZ = getFinishZ();
              _camDesiredPos.set(-13.8, 4.3, finishZ + 13.0);
              _camDesiredLook.set(trackWidth * 0.46, 1.28, Math.min(finishZ + 1.5, Math.max(finishZ - 18, fFrame.z)));
            }
            if (lastTvShotRef.current !== '' && lastTvShotRef.current !== shotId) {
              hardCut = true;
            }
            if (lastTvShotRef.current !== shotId) {
              lastTvShotRef.current = shotId;
              setTvShotLabel(shotLabel);
            }
          } else {
            // Chase Camera behind player / leader
            _camDesiredPos.set(
              fFrame.x - fFrame.tx * 7.8 - fFrame.nx * 1.4,
              3.1,
              fFrame.z - fFrame.tz * 7.8 - fFrame.nz * 1.4
            );
            _camDesiredLook.set(fFrame.x + fFrame.tx * 8.5, 1.3, fFrame.z + fFrame.tz * 8.5);
          }

          if (hardCut) {
            camera.position.copy(_camDesiredPos);
            _camCurrentLook.copy(_camDesiredLook);
            camera.fov = desiredFov;
            camera.updateProjectionMatrix();
          } else {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, _camDesiredPos.x, 5.8, rawDt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _camDesiredPos.y, 5.8, rawDt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _camDesiredPos.z, 5.8, rawDt);
            _camCurrentLook.x = THREE.MathUtils.damp(_camCurrentLook.x, _camDesiredLook.x, 7.2, rawDt);
            _camCurrentLook.y = THREE.MathUtils.damp(_camCurrentLook.y, _camDesiredLook.y, 7.2, rawDt);
            _camCurrentLook.z = THREE.MathUtils.damp(_camCurrentLook.z, _camDesiredLook.z, 7.2, rawDt);
            if (Math.abs(camera.fov - desiredFov) > 0.2) {
              camera.fov = THREE.MathUtils.damp(camera.fov, desiredFov, 4, rawDt);
              camera.updateProjectionMatrix();
            }
          }
          camera.lookAt(_camCurrentLook);
        }

        // Update P2 camera in VS split-screen mode
        if (isSplitVs && p2State) {
          const p2Frame = getTrackFrame(p2State.s, p2State.lateral);
          if (camMode === 'jockey' && p2Rig && curPhase !== 'countdown') {
            p2Rig.cameraEyeAnchor.getWorldPosition(_eyeWorldPos);
            _eyeWorldDir.set(p2Frame.tx, -0.05, p2Frame.tz).normalize();
            camera2.position.copy(_eyeWorldPos);
            _camDesiredLook.copy(_eyeWorldPos).addScaledVector(_eyeWorldDir, 12);
            camera2.lookAt(_camDesiredLook);
          } else if (curPhase === 'countdown' || p2State.s < 2.2) {
            camera2.position.copy(camera.position);
            _cam2CurrentLook.copy(_camCurrentLook);
            camera2.lookAt(_cam2CurrentLook);
          } else {
            _camDesiredPos.set(
              p2Frame.x - p2Frame.tx * 7.8 - p2Frame.nx * 1.4,
              3.1,
              p2Frame.z - p2Frame.tz * 7.8 - p2Frame.nz * 1.4
            );
            _camDesiredLook.set(p2Frame.x + p2Frame.tx * 8.5, 1.3, p2Frame.z + p2Frame.tz * 8.5);
            camera2.position.x = THREE.MathUtils.damp(camera2.position.x, _camDesiredPos.x, 5.8, rawDt);
            camera2.position.y = THREE.MathUtils.damp(camera2.position.y, _camDesiredPos.y, 5.8, rawDt);
            camera2.position.z = THREE.MathUtils.damp(camera2.position.z, _camDesiredPos.z, 5.8, rawDt);
            _cam2CurrentLook.x = THREE.MathUtils.damp(_cam2CurrentLook.x, _camDesiredLook.x, 7.2, rawDt);
            _cam2CurrentLook.y = THREE.MathUtils.damp(_cam2CurrentLook.y, _camDesiredLook.y, 7.2, rawDt);
            _cam2CurrentLook.z = THREE.MathUtils.damp(_cam2CurrentLook.z, _camDesiredLook.z, 7.2, rawDt);
            camera2.lookAt(_cam2CurrentLook);
          }
        }
      }

      // Audio Loop (surface & track wetness calibrated)
      const avgSpeedRatio =
        states.reduce((acc, s) => acc + s.speed, 0) / Math.max(1, states.length) / 19.6;
      const condU = (activeSnap.trackCondition || '').toLocaleUpperCase('tr-TR');
      const isWetTrack =
        isRainyRef.current ||
        condU.includes('AĞIR') ||
        condU.includes('ISLAK') ||
        condU.includes('YUMUŞAK');
      gameAudio.updateLoop(
        curPhase === 'running' && !pausedRef.current,
        leaderProgress,
        avgSpeedRatio,
        activeSnap.surfaceType,
        isWetTrack
      );

      if (isSplitVs && p2State && curPhase !== 'photofreeze' && curPhase !== 'replay') {
        const halfW = Math.floor(viewportW / 2);
        renderer.setScissorTest(true);
        renderer.setViewport(0, 0, halfW, viewportH);
        renderer.setScissor(0, 0, halfW, viewportH);
        renderer.render(scene, camera);
        renderer.setViewport(halfW, 0, viewportW - halfW, viewportH);
        renderer.setScissor(halfW, 0, viewportW - halfW, viewportH);
        renderer.render(scene, camera2);
        renderer.setScissorTest(false);
      } else {
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, viewportW, viewportH);
        renderer.render(scene, camera);
      }

      // Sync React HUD at ~10 Hz
      hudSyncAccum += rawDt;
      if (hudSyncAccum >= 0.1) {
        hudSyncAccum = 0;
        controls.enabled = cameraModeRef.current === 'orbit360' && !isSplitVs;
        if (curPhase === 'running' || curPhase === 'finished') {
          setLiveElapsedSec(elapsedRaceSec);
          setRemainingMeters(Math.max(0, Math.round(activeSnap.distanceMeters * (1 - leaderProgress))));
        }

        const fieldRunners: RaceFieldRunnerInput[] = states.map((s) => ({
          id: s.entry.horse.id,
          startNumber: s.entry.horse.startNumber,
          name: s.entry.horse.name,
          silkPrimary: s.entry.power.silkPrimary,
          silkSecondary: s.entry.power.silkSecondary,
          s: s.s,
          distanceToFinishMeters: Math.max(
            0,
            Math.round(activeSnap.distanceMeters * (1 - Math.min(1, Math.max(0, s.s / TRACK_FINISH_S))))
          ),
          finishTimeMs: s.finishTimeMs,
          finished: s.finished,
          isPlayer: s.isPlayer || Boolean(s.isPlayer2),
          powerScore: s.effectiveRaceScore,
        }));
        setLiveFieldRunners(fieldRunners);
        onLiveFieldUpdateRef.current?.(fieldRunners, elapsedRaceSec, curPhase === 'running');

        const dots: RadarMiniDot[] = states.map((s) => {
          const fr = getTrackFrame(s.s, s.lateral);
          const p = projectMinimapPoint(fr.x, fr.z);
          return {
            id: s.entry.horse.id,
            startNumber: s.entry.horse.startNumber,
            color: s.entry.power.silkPrimary,
            x: p.x,
            y: p.y,
            rank: s.rank,
            isPlayer: s.isPlayer,
          };
        });
        setRadarDots(dots);

        const focusHud = states.find((s) => s.isPlayer) || states.find((s) => s.rank === 1) || states[0];
        if (focusHud) {
          setPlayerTelemetry({
            rank: focusHud.rank,
            totalRunners: states.length,
            speedKmh: Math.round(focusHud.speed * 3.15),
            desiredPaceKmh: Math.round(focusHud.desiredPaceKmh),
            paceZone: focusHud.paceZone,
            inFlow: focusHud.inFlow,
            isCutOff: focusHud.isCutOff,
            isBoxedIn: focusHud.isBoxedIn,
            swerveDir: focusHud.swerveDir,
            staminaPct: Math.round((focusHud.stamina / Math.max(1, focusHud.maxStamina)) * 100),
            sprintCharges: focusHud.sprintChargesLeft,
            sprintMaxCharges: focusHud.sprintMaxCharges,
            sprintRechargePct: Math.round(focusHud.sprintRechargeProgress * 100),
            sprinting: focusHud.sprintTimerSec > 0 || focusHud.tempoSurgeSec > 0,
            drafting: focusHud.isDrafting,
            contactAlert: focusHud.contactAlertSec > 0,
            reiningActive: Boolean(playerInputRef.current.reinHolding),
            easingActive: Boolean(playerInputRef.current.easeHolding),
            reinState: focusHud.reinState,
            tempoGauge: Math.round(focusHud.tempoGauge),
            tempoSurgeActive: focusHud.tempoSurgeSec > 0,
            tempoCombo: focusHud.tempoCombo,
            tempoFeedback: focusHud.lastTempoFeedback,
            whipQuality: focusHud.whipQuality,
            startGateFeedback: focusHud.startGateFeedback,
            lastWhipSide: focusHud.lastWhipSide,
            gapLabel: focusHud.rank === 1 ? 'Lider' : focusHud.marginLabel,
          });
        }

        if (isSplitVs && p2State) {
          setP2Telemetry({
            rank: p2State.rank,
            name: p2State.entry.horse.name,
            startNumber: p2State.entry.horse.startNumber,
            speedKmh: Math.round(p2State.speed * 3.15),
            staminaPct: Math.round((p2State.stamina / Math.max(1, p2State.maxStamina)) * 100),
            sprintCharges: p2State.sprintChargesLeft,
            paceZone: p2State.paceZone,
            inFlow: p2State.inFlow,
            whipQuality: p2State.whipQuality,
          });
        }
      }

      if (isSoftwareGl) afterDraw(tick);
      else rafId = requestAnimationFrame(tick);
    };

    if (isSoftwareGl) afterDraw(tick);
    else rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(rafId);
      ro.disconnect();
      controls.dispose();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      builtRigs.forEach(({ rig, tag }) => {
        rig.disposables.forEach((d) => d.dispose());
        (tag.material as THREE.SpriteMaterial).map?.dispose();
        tag.material.dispose();
      });
      hippo.disposables.forEach((d) => d.dispose());
      envTex.dispose();
      renderer.dispose();
      gameAudio.stopAll();
    };
  }, [snapshot.raceKey, playMode, playerHorseId, p2HorseId, varianceMode, graphicsQuality, seed, runNonce]);

  const toggleFullscreen = () => {
    const el = rootRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleRestart = () => {
    setShowFinishModal(false);
    setManualPortrait(false);
    setIsRotatingToPortrait(false);
    requestMobileLandscapeFullscreen();
    setRunNonce((n) => n + 1);
  };

  const handleStartReplay = () => {
    if (replayFrames.length < 2) return;
    setShowFinishModal(false);
    setManualPortrait(false);
    setIsRotatingToPortrait(false);
    requestMobileLandscapeFullscreen();
    replayPlayTimeRef.current = replayFrames[0].t;
    phaseRef.current = 'replay';
    setPhase('replay');
    setPaused(false);
  };

  const playerEntry = snapshot.runners.find((r) => r.horse.id === playerHorseId);
  const forceCssLandscape =
    playMode === 'vs' &&
    isPortrait &&
    isMobileScreen &&
    !isFullscreen &&
    !manualPortrait &&
    phase !== 'finished' &&
    !showFinishModal;
  forceCssLandscapeRef.current = forceCssLandscape;

  const handleSwipePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isHumanMode || cameraMode === 'orbit360') return;
    swipeOriginRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported capture
    }
  };

  const handleSwipePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = swipeOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const rawDx = forceCssLandscapeRef.current ? e.clientY - origin.y : e.clientX - origin.x;
    if (Math.abs(rawDx) < 8) {
      playerInputRef.current.steerDir = 0;
      setSwipeDirHint(0);
      return;
    }
    const effective = rawDx - Math.sign(rawDx) * 8;
    const sens = Math.max(0.6, Math.min(1.5, controlSensitivityRef.current || 1.0));
    const norm = Math.max(-1.35, Math.min(1.35, (effective / 38) * sens));
    playerInputRef.current.steerDir = -norm;
    setSwipeDirHint(rawDx < 0 ? -1 : 1);
  };

  const handleSwipePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (swipeOriginRef.current?.pointerId !== e.pointerId) return;
    swipeOriginRef.current = null;
    playerInputRef.current.steerDir = 0;
    setSwipeDirHint(0);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const stageStyle: React.CSSProperties = forceCssLandscape
    ? {
        position: 'fixed',
        top: '50%',
        left: '50%',
        width: '100dvh',
        height: '100vw',
        transformOrigin: 'center center',
      }
    : {
        position: 'fixed',
        top: '50%',
        left: '50%',
        width: '100%',
        height: '100%',
        transformOrigin: 'center center',
      };

  const stageContent = (
    <div
      ref={rootRef}
      className="fixed inset-0 z-[9999] bg-[#080d14] text-slate-100 select-none overflow-hidden"
      style={{ position: 'fixed', inset: 0, width: '100vw', height: '100dvh' }}
    >
      {/* Orientation-Adaptive Broadcast Stage with Framer Motion Screen-Rotation Transition */}
      <motion.div
        className="overflow-hidden bg-[#080d14]"
        style={stageStyle}
        initial={false}
        animate={{
          rotate: forceCssLandscape ? 90 : 0,
          x: '-50%',
          y: '-50%',
          scale: isRotatingToPortrait ? 0.94 : 1,
        }}
        transition={{
          type: 'spring',
          stiffness: 190,
          damping: 24,
          mass: 0.9,
        }}
        data-landscape-rotated={forceCssLandscape ? 'true' : 'false'}
      >
        {/* Subtle Portrait Rotation Transition Banner */}
        <AnimatePresence>
          {isRotatingToPortrait && (
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={{ duration: 0.22 }}
              className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-xl border border-amber-400/40 bg-[#080d14]/92 text-amber-300 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xl"
            >
              <RotateCcw className="w-3.5 h-3.5 animate-spin" />
              <span>Dikey Ekrana Geçiliyor</span>
            </motion.div>
          )}
        </AnimatePresence>
        {/* Isolated WebGL Viewport Container */}
        <div ref={mountRef} className="absolute inset-0 w-full h-full" />

        {/* Screen Swipe Lane-Change Interaction Surface (Zero Joystick; inactive during 360° orbit) */}
        {isHumanMode && cameraMode !== 'orbit360' && phase !== 'replay' && (
          <div
            onPointerDown={handleSwipePointerDown}
            onPointerMove={handleSwipePointerMove}
            onPointerUp={handleSwipePointerEnd}
            onPointerCancel={handleSwipePointerEnd}
            className="absolute inset-0 z-10 touch-none"
          />
        )}

        {/* VS Split-Screen Center Divider + Player Corner Tags */}
        {playMode === 'vs' && phase !== 'photofreeze' && phase !== 'replay' && (
          <>
            <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] bg-amber-400/55 z-10" />
            {p2Telemetry && !hudHidden && (
              <div className="pointer-events-none absolute top-14 right-2 z-20 rounded-xl border border-sky-400/35 bg-[#080d14]/90 px-2.5 py-1 text-[10.5px] font-mono tabular-nums shadow-lg">
                <div className="flex items-center gap-2">
                  <span className="font-sans font-extrabold text-sky-300">P2 #{p2Telemetry.startNumber}</span>
                  <span className="text-amber-300 font-bold">{p2Telemetry.rank}. Sıra</span>
                  <span className="text-white">{p2Telemetry.speedKmh} km/s</span>
                  <span className="text-emerald-400">%{p2Telemetry.staminaPct}</span>
                </div>
              </div>
            )}
          </>
        )}

        {/* Subtle Directional Swipe Feedback Indicator */}
        {isHumanMode && swipeDirHint !== 0 && phase === 'running' && (
          <div
            className={`absolute top-1/2 -translate-y-1/2 z-20 pointer-events-none px-3 py-1.5 rounded-lg border border-amber-400/50 bg-[#080d14]/85 text-amber-300 text-xs font-extrabold shadow-lg ${
              swipeDirHint < 0 ? 'left-3' : 'right-3'
            }`}
          >
            {swipeDirHint < 0 ? '← Dış Kulvar' : 'İç Kulvar →'}
          </div>
        )}

        {/* WebGL Context Lost Fallback */}
        {webglLost && (
          <div className="absolute inset-0 z-50 bg-[#080d14] flex flex-col items-center justify-center p-6 text-center gap-3">
            <AlertTriangle className="w-10 h-10 text-amber-400" />
            <p className="text-sm font-bold text-white">3D Grafik Bağlantısı Kesildi</p>
            <button
              type="button"
              onClick={handleRestart}
              className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
            >
              Yeniden Yükle
            </button>
          </div>
        )}

        {/* Skippable 1st-Race Quick Tutorial Overlay */}
        {isFirstRaceTutorial && !tutorialDismissed && (phase === 'countdown' || (phase === 'running' && liveElapsedSec < 8)) && (
          <div className="absolute top-[176px] sm:top-[152px] left-1/2 -translate-x-1/2 z-30 w-[min(360px,92vw)] rounded-xl border border-emerald-400/45 bg-[#080d14]/94 px-3 py-2 text-[11px] text-slate-100 shadow-2xl flex items-center justify-between gap-2 pointer-events-auto">
            <div className="leading-snug">
              <div className="font-extrabold text-emerald-300">Hızlı Başlangıç Rehberi</div>
              <div className="text-slate-200">
                Kaydır: Kulvar · DİZGİN / GEVŞET: Yeşil Tempo &amp; FLOW · Son 400m: SOL/SAĞ KAMÇI
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTutorialDismissed(true)}
              className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-bold text-[10.5px] shrink-0"
            >
              Atla
            </button>
          </div>
        )}

        {/* Start Gate Shrinking Timing Ring + ÇIKIŞ! Button */}
        {phase === 'countdown' && (
          <div className="absolute top-[108px] sm:top-[94px] left-1/2 -translate-x-1/2 z-30 pointer-events-auto max-w-[94vw]">
            <div className="px-3.5 py-2.5 rounded-2xl border border-amber-400/50 bg-[#080d14]/94 text-center shadow-2xl flex items-center gap-3">
              <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
                <svg viewBox="0 0 60 60" className="w-14 h-14 -rotate-90">
                  <circle cx="30" cy="30" r="24" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="4" />
                  <circle
                    cx="30"
                    cy="30"
                    r={Math.max(8, 10 + (countdownRingPct / 100) * 16)}
                    fill="none"
                    stroke={countdownGreenWindow ? '#34d399' : '#f59e0b'}
                    strokeWidth="3.5"
                  />
                </svg>
                <span className="absolute font-mono text-xl font-extrabold text-amber-300 tabular-nums leading-none">
                  {countdownNum === '' ? 1 : countdownNum}
                </span>
              </div>
              {isHumanMode && playerEntry && (
                <div className="text-left text-[11px] leading-tight max-w-[140px]">
                  <div className="text-white font-bold truncate">#{playerEntry.horse.startNumber} {playerEntry.horse.name}</div>
                  <div className={countdownGreenWindow ? 'text-emerald-300 font-bold' : 'text-slate-300'}>
                    {countdownGreenWindow ? 'YEŞİL HALKA · ÇIK!' : 'Halkayı Bekle · ÇIKIŞ!'}
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={() => triggerCountdownGateTap(false)}
                className={`min-h-[56px] min-w-[78px] px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1 whitespace-nowrap shadow transition ${
                  countdownGreenWindow
                    ? 'bg-emerald-400 text-slate-950 ring-2 ring-emerald-200'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>ÇIKIŞ!</span>
              </button>
            </div>
          </div>
        )}

        {/* TOP BROADCAST HUD: Prominent Rank + Telemetry + Camera Strip + Live Order Ticker */}
        {!hudHidden && (
          <div className="absolute top-1.5 left-1.5 right-1.5 z-20 flex flex-col gap-1 pointer-events-none">
            <div className="flex items-center justify-between gap-1.5">
              {/* Left: Prominent SIRA X/N + Speed + Remaining + Time + Gap */}
              <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 rounded-xl border border-white/15 bg-[#080d14]/90 px-2.5 py-1 text-[11px] font-mono tabular-nums shadow-lg overflow-x-auto no-scrollbar max-w-[60vw] sm:max-w-none">
                <div className="flex items-baseline gap-1 pr-1.5 border-r border-white/15 shrink-0">
                  <span className="text-[9.5px] font-sans font-bold text-slate-400 tracking-wide">SIRA</span>
                  <span className="text-base sm:text-lg font-extrabold text-amber-400 leading-none">
                    {playerTelemetry.rank}
                  </span>
                  <span className="text-[11px] text-slate-400">/{playerTelemetry.totalRunners}</span>
                </div>

                <div className="flex items-baseline gap-1 pr-1.5 border-r border-white/15 shrink-0">
                  <span className="font-bold text-white">{playerTelemetry.speedKmh}</span>
                  <span className="text-[9.5px] font-sans text-slate-400">km/s</span>
                </div>

                <div className="flex items-baseline gap-1 pr-1.5 border-r border-white/15 shrink-0">
                  <span className="text-[9.5px] font-sans text-slate-400">KALAN</span>
                  <span className="font-bold text-emerald-400">
                    {phase === 'replay' ? 'TEKRAR' : `${remainingMeters}m`}
                  </span>
                </div>

                <div className="flex items-baseline gap-1 pr-1.5 border-r border-white/15 shrink-0">
                  <span className="text-[9.5px] font-sans text-slate-400">SÜRE</span>
                  <span className="font-bold text-white">{liveElapsedSec.toFixed(1)}s</span>
                </div>

                <div className="flex items-baseline gap-1 shrink-0">
                  <span className="text-[9.5px] font-sans text-slate-400">FARK</span>
                  <span
                    className={`font-bold ${
                      playerTelemetry.rank === 1 ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {playerTelemetry.gapLabel}
                  </span>
                </div>
              </div>

              {/* Right: Compact Camera Strip + Utility Controls + Minimap */}
              <div className="flex items-center gap-1 pointer-events-auto shrink-0">
                <div className="flex items-center gap-0.5 rounded-lg border border-white/15 bg-[#080d14]/90 p-0.5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'chase', label: 'Takip', Icon: Video },
                      { id: 'jockey', label: 'Jokey', Icon: Flame },
                      { id: 'tv', label: 'TV', Icon: Tv },
                      { id: 'orbit360', label: '360°', Icon: Globe },
                      { id: 'finish', label: 'Finiş', Icon: Flag },
                    ] as Array<{ id: GameCameraMode; label: string; Icon: React.ElementType }>
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCameraMode(id)}
                      className={`h-6 px-1.5 rounded text-[10px] font-bold inline-flex items-center gap-0.5 whitespace-nowrap transition ${
                        cameraMode === id ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-2.5 h-2.5" />
                      <span className="hidden md:inline">{label}</span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => (phase === 'countdown' ? triggerCountdownGateTap(false) : setPaused((p) => !p))}
                  className="w-7 h-7 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center"
                  title={phase === 'countdown' ? 'Başlat' : paused ? 'Devam' : 'Duraklat'}
                >
                  {phase === 'countdown' || paused ? <Play className="w-3 h-3 fill-current" /> : <Pause className="w-3 h-3" />}
                </button>

                <button
                  type="button"
                  onClick={handleRestart}
                  className="w-7 h-7 rounded-lg border border-white/15 bg-[#080d14]/90 hover:bg-slate-800 text-slate-200 flex items-center justify-center"
                  title="Yeniden Başlat"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>

                <button
                  type="button"
                  onClick={() => setSpeedMult((m) => (m === 1 ? 2 : m === 2 ? 0.5 : 1))}
                  className="h-7 px-1.5 rounded-lg border border-white/15 bg-[#080d14]/90 text-amber-400 font-mono text-[10px] font-bold hidden sm:inline-flex items-center"
                  title="Hız"
                >
                  {speedMult}x
                </button>

                {phase === 'finished' && (
                  <button
                    type="button"
                    onClick={() => setShowFinishModal(true)}
                    className="h-7 px-2 rounded-lg bg-amber-500 text-slate-950 text-[10px] font-extrabold whitespace-nowrap"
                  >
                    Sonuç
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowMixer((s) => !s)}
                  className="w-7 h-7 rounded-lg border border-white/15 bg-[#080d14]/90 hover:bg-slate-800 flex items-center justify-center text-slate-200"
                  title="Ses Mikseri"
                >
                  <Sliders className="w-3 h-3" />
                </button>

                {isMobileScreen && !isFullscreen && (
                  <button
                    type="button"
                    onClick={() => setManualPortrait((p) => !p)}
                    className="w-7 h-7 rounded-lg border border-white/15 bg-[#080d14]/90 hover:bg-slate-800 flex items-center justify-center text-amber-300"
                    title="Yatay / Dikey Döndür"
                  >
                    <RotateCw className="w-3 h-3" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="w-7 h-7 rounded-lg border border-white/15 bg-[#080d14]/90 hover:bg-slate-800 hidden sm:flex items-center justify-center text-slate-200"
                  title="Tam Ekran"
                >
                  {isFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                </button>

                <button
                  type="button"
                  onClick={() => setHudHidden(true)}
                  className="w-7 h-7 rounded-lg border border-white/15 bg-[#080d14]/90 hover:bg-slate-800 hidden md:flex items-center justify-center text-slate-200"
                  title="Arayüzü Gizle (H)"
                >
                  <EyeOff className="w-3 h-3" />
                </button>

                <button
                  type="button"
                  onClick={handleSafeClose}
                  className="h-7 px-2 rounded-lg border border-rose-500/40 bg-rose-600 hover:bg-rose-500 inline-flex items-center gap-1 text-white text-[10.5px] font-bold"
                  title="Çıkış"
                >
                  <X className="w-3 h-3" />
                  <span className="hidden sm:inline">Çık</span>
                </button>

                <div className="hidden lg:block rounded-lg border border-white/15 bg-[#080d14]/90 p-1 w-[88px] shrink-0">
                  <svg viewBox="0 0 160 60" className="w-full h-[22px] overflow-visible">
                    <path
                      d={MINIMAP_GEOM.trackPath}
                      fill="none"
                      stroke={snapshot.surfaceType === 'ÇİM' ? '#15803d' : '#a17546'}
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.75}
                    />
                    <line
                      x1={MINIMAP_GEOM.finA.x}
                      y1={MINIMAP_GEOM.finA.y}
                      x2={MINIMAP_GEOM.finB.x}
                      y2={MINIMAP_GEOM.finB.y}
                      stroke="#ef4444"
                      strokeWidth="2.4"
                    />
                    {radarDots.map((d) => (
                      <circle
                        key={`mm-${d.id}`}
                        cx={d.x}
                        cy={d.y}
                        r={d.isPlayer ? 4.4 : d.rank === 1 ? 3.3 : 2.3}
                        fill={d.isPlayer ? '#f59e0b' : d.color}
                        stroke="#ffffff"
                        strokeWidth={d.isPlayer ? 1.2 : 0.5}
                      />
                    ))}
                  </svg>
                </div>
              </div>
            </div>

            {/* DISTANCE-RANKED LIVE OVERLAY + TV CAMERA SHOT LABEL */}
            {liveFieldRunners.length > 0 && (
              <div className="pointer-events-auto space-y-1">
                <RaceRankOverlay3D
                  variant="live"
                  runners={liveFieldRunners}
                  distanceMeters={snapshot.distanceMeters}
                  isLiveRace={phase === 'running'}
                />
                {cameraMode === 'tv' && (
                  <div className="inline-block px-2 py-0.5 rounded bg-[#080d14]/88 border border-white/10 text-[9.5px] text-amber-300 font-bold">
                    {tvShotLabel}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {hudHidden && (
          <button
            type="button"
            onClick={() => setHudHidden(false)}
            className="absolute top-2.5 right-2.5 z-30 w-8 h-8 rounded-lg border border-white/20 bg-[#080d14]/90 text-white flex items-center justify-center"
            title="Arayüzü Göster (H)"
          >
            <Eye className="w-4 h-4" />
          </button>
        )}

        {/* 3-CHANNEL AUDIO MIXER POPOVER */}
        {showMixer && !hudHidden && (
          <div className="absolute top-16 right-2 z-30 w-60 rounded-xl border border-white/15 bg-[#080d14]/95 p-3 space-y-2 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="font-bold text-amber-400">Ses Mikseri</span>
              <button
                type="button"
                onClick={() => updateAudioMix((m) => ({ ...m, muted: !m.muted }))}
                className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-bold"
              >
                {audioMix.muted ? 'Sesi Aç' : 'Sessiz'}
              </button>
            </div>
            {(
              [
                { key: 'crowd', label: 'Tribün' },
                { key: 'hooves', label: 'Nal Sesi' },
                { key: 'jockey', label: 'Jokey & Kamçı' },
              ] as Array<{ key: 'crowd' | 'hooves' | 'jockey'; label: string }>
            ).map((ch) => (
              <label key={ch.key} className="block space-y-0.5">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>{ch.label}</span>
                  <span className="font-mono tabular-nums">{Math.round(audioMix[ch.key] * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioMix[ch.key] * 100)}
                  onChange={(e) =>
                    updateAudioMix((prev) => ({ ...prev, [ch.key]: Number(e.target.value) / 100 }))
                  }
                  className="w-full accent-amber-400"
                />
              </label>
            ))}
            <label className="flex items-center justify-between pt-1 border-t border-white/10 text-[11px] text-slate-300 cursor-pointer">
              <span>Spiker Anons Efekti</span>
              <input
                type="checkbox"
                checked={audioMix.spikerFx !== false}
                onChange={(e) => updateAudioMix((prev) => ({ ...prev, spikerFx: e.target.checked }))}
                className="accent-emerald-500"
              />
            </label>
            <label className="flex items-center justify-between pt-1 text-[11px] text-slate-300 cursor-pointer">
              <span>Sesli Spiker (TTS)</span>
              <input
                type="checkbox"
                checked={Boolean(audioMix.ttsEnabled)}
                onChange={(e) => updateAudioMix((prev) => ({ ...prev, ttsEnabled: e.target.checked }))}
                className="accent-amber-400"
              />
            </label>
          </div>
        )}

        {/* HUMAN JOCKEY STATUS BADGES (Start Gate / FLOW / Alerts / Draft / Whip) */}
        {isHumanMode && phase === 'running' && !hudHidden && (
          <div className="absolute top-[106px] sm:top-[92px] left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-1.5 pointer-events-none max-w-[92vw]">
            {(playerTelemetry.startGateFeedback || startGateMsg) && liveElapsedSec < 2.8 && (
              <span className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 text-[10px] font-extrabold shadow">
                {playerTelemetry.startGateFeedback || startGateMsg}
              </span>
            )}
            {playerTelemetry.inFlow && (
              <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-extrabold shadow">
                FLOW · +%0.6 HIZ
              </span>
            )}
            {playerTelemetry.whipQuality && (
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-extrabold shadow ${
                  playerTelemetry.whipQuality === 'ÜRKME'
                    ? 'bg-rose-600 text-white'
                    : playerTelemetry.whipQuality === 'MÜKEMMEL'
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-amber-300 text-slate-950'
                }`}
              >
                KAMÇI: {playerTelemetry.whipQuality}
              </span>
            )}
            {playerTelemetry.isCutOff && (
              <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold">
                KESİLDİ!
              </span>
            )}
            {playerTelemetry.isBoxedIn && (
              <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-extrabold">
                KAPALI KORİDOR
              </span>
            )}
            {playerTelemetry.swerveDir !== 0 && (
              <span className="px-2 py-0.5 rounded bg-rose-500 text-white text-[10px] font-extrabold">
                SAVRULUYOR {playerTelemetry.swerveDir > 0 ? '◀' : '▶'}
              </span>
            )}
            {playerTelemetry.tempoSurgeActive && (
              <span className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 text-[10px] font-extrabold">
                Tempo İvmesi!
              </span>
            )}
            {playerTelemetry.drafting && (
              <span className="px-2 py-0.5 rounded bg-sky-600 text-white text-[10px] font-bold">
                Rüzgar Tüneli
              </span>
            )}
            {playerTelemetry.contactAlert && (
              <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-extrabold">
                Temas!
              </span>
            )}
          </div>
        )}

        {/* BOTTOM HUD: SLIM SPIKER + SYMMETRIC MOBILE/DESKTOP ERGONOMIC CONTROLS */}
        {!hudHidden && (
          <div className="absolute bottom-1.5 left-1.5 right-1.5 z-20 flex flex-col gap-1 pointer-events-none">
            {/* Single-Line Spiker Subtitle */}
            <div className="self-start max-w-[min(620px,95%)] px-2.5 py-0.5 rounded-md border border-white/10 bg-[#080d14]/88 text-[10.5px] text-slate-100 truncate">
              <span className="text-amber-400 font-bold mr-1">SPİKER</span>
              <span>{commentary}</span>
            </div>

            {isHumanMode ? (
              !dockCollapsed ? (
                playMode === 'vs' ? (
                  /* VS 2-PLAYER SPLIT CONTROLS */
                  <div className="pointer-events-auto w-full grid grid-cols-2 gap-2">
                    {/* P1 Left Cluster */}
                    <div className="rounded-xl border border-amber-400/30 bg-[#080d14]/92 p-1.5 flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onPointerDown={(e) => startReinHold(e, false)}
                          onPointerUp={(e) => releaseReinHold(e, false)}
                          onPointerCancel={(e) => releaseReinHold(e, false)}
                          onContextMenu={(e) => e.preventDefault()}
                          className="min-h-[56px] min-w-[58px] px-2 rounded-lg border border-sky-400/50 bg-slate-900 text-white text-[10px] font-extrabold touch-none"
                        >
                          DİZGİN
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerWhipAction('left', false)}
                          className="min-h-[56px] min-w-[48px] px-1.5 rounded-lg border border-amber-400/50 bg-slate-900 text-amber-300 text-[10px] font-extrabold touch-none"
                        >
                          ◀ SOL
                        </button>
                      </div>
                      <div className="hidden sm:block text-[9.5px] font-mono text-slate-300 text-center">
                        P1: WASD + Q/E
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => triggerWhipAction('right', false)}
                          className="min-h-[56px] min-w-[48px] px-1.5 rounded-lg border border-amber-400/50 bg-slate-900 text-amber-300 text-[10px] font-extrabold touch-none"
                        >
                          SAĞ ▶
                        </button>
                        <button
                          type="button"
                          onPointerDown={(e) => startEaseHold(e, false)}
                          onPointerUp={(e) => releaseEaseHold(e, false)}
                          onPointerCancel={(e) => releaseEaseHold(e, false)}
                          onContextMenu={(e) => e.preventDefault()}
                          className="min-h-[56px] min-w-[58px] px-2 rounded-lg border border-emerald-400/50 bg-slate-900 text-emerald-300 text-[10px] font-extrabold touch-none"
                        >
                          GEVŞET
                        </button>
                      </div>
                    </div>

                    {/* P2 Right Cluster */}
                    <div className="rounded-xl border border-sky-400/30 bg-[#080d14]/92 p-1.5 flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onPointerDown={(e) => startReinHold(e, true)}
                          onPointerUp={(e) => releaseReinHold(e, true)}
                          onPointerCancel={(e) => releaseReinHold(e, true)}
                          onContextMenu={(e) => e.preventDefault()}
                          className="min-h-[56px] min-w-[58px] px-2 rounded-lg border border-sky-400/50 bg-slate-900 text-white text-[10px] font-extrabold touch-none"
                        >
                          DİZGİN
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerWhipAction('left', true)}
                          className="min-h-[56px] min-w-[48px] px-1.5 rounded-lg border border-amber-400/50 bg-slate-900 text-amber-300 text-[10px] font-extrabold touch-none"
                        >
                          ◀ SOL
                        </button>
                      </div>
                      <div className="hidden sm:block text-[9.5px] font-mono text-slate-300 text-center">
                        P2: Oklar + ,/.
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => triggerWhipAction('right', true)}
                          className="min-h-[56px] min-w-[48px] px-1.5 rounded-lg border border-amber-400/50 bg-slate-900 text-amber-300 text-[10px] font-extrabold touch-none"
                        >
                          SAĞ ▶
                        </button>
                        <button
                          type="button"
                          onPointerDown={(e) => startEaseHold(e, true)}
                          onPointerUp={(e) => releaseEaseHold(e, true)}
                          onPointerCancel={(e) => releaseEaseHold(e, true)}
                          onContextMenu={(e) => e.preventDefault()}
                          className="min-h-[56px] min-w-[58px] px-2 rounded-lg border border-emerald-400/50 bg-slate-900 text-emerald-300 text-[10px] font-extrabold touch-none"
                        >
                          GEVŞET
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* SINGLE-PLAYER SYMMETRIC ERGONOMIC CONTROLS (2-row responsive dock on <sm mobile; 3-zone wide dock on sm+) */
                  <div className="w-full flex flex-col gap-1.5">
                    <div className="w-full flex flex-col sm:flex-row sm:items-end justify-between gap-1.5 sm:gap-2">
                      {/* Center Tempo Gauge rendered FIRST on <sm mobile (order-1 sm:order-2) so controls never clip */}
                      <div
                        className={`pointer-events-auto order-1 sm:order-2 w-full sm:flex-1 sm:max-w-[340px] rounded-xl border px-2.5 py-1.5 shadow-2xl ${
                          playerTelemetry.inFlow
                            ? 'border-amber-400 bg-[#141a0d]/95'
                            : 'border-white/15 bg-[#080d14]/94'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] mb-1">
                          <span
                            className={`font-bold ${
                              playerTelemetry.inFlow
                                ? 'text-amber-300'
                                : playerTelemetry.paceZone === 'green'
                                  ? 'text-emerald-400'
                                  : playerTelemetry.paceZone === 'yellow'
                                    ? 'text-amber-300'
                                    : 'text-rose-400'
                            }`}
                          >
                            {playerTelemetry.inFlow
                              ? 'FLOW (+%0.6)'
                              : playerTelemetry.paceZone === 'green'
                                ? 'YEŞİL TEMPO'
                                : playerTelemetry.paceZone === 'yellow'
                                  ? 'SARI TEMPO'
                                  : 'KIRMIZI TEMPO'}
                          </span>
                          <span className="font-mono tabular-nums text-slate-200">
                            {playerTelemetry.speedKmh} / <span className="text-emerald-300">{playerTelemetry.desiredPaceKmh}</span> km/s
                          </span>
                        </div>

                        {(() => {
                          const targetPct = Math.max(8, Math.min(92, ((playerTelemetry.desiredPaceKmh - 38) / 30) * 100));
                          const livePct = Math.max(4, Math.min(96, ((playerTelemetry.speedKmh - 38) / 30) * 100));
                          return (
                            <div className="relative h-2.5 sm:h-3 rounded-full bg-slate-800 overflow-hidden border border-white/10">
                              <div
                                className="absolute top-0 bottom-0 bg-emerald-500/30"
                                style={{ left: `${Math.max(0, targetPct - 11)}%`, width: '22%' }}
                              />
                              <div
                                className="absolute top-0 bottom-0 w-0.5 bg-emerald-300"
                                style={{ left: `${targetPct}%` }}
                              />
                              <div
                                className={`absolute top-0.5 bottom-0.5 w-2 -ml-1 rounded-full transition-[left] duration-75 ${
                                  playerTelemetry.paceZone === 'green'
                                    ? 'bg-emerald-400'
                                    : playerTelemetry.paceZone === 'yellow'
                                      ? 'bg-amber-400'
                                      : 'bg-rose-500'
                                }`}
                                style={{ left: `${livePct}%` }}
                              />
                            </div>
                          );
                        })()}

                        <div className="mt-1 flex items-center gap-1.5 text-[9.5px] text-slate-400">
                          <span className="shrink-0">Kondisyon</span>
                          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full transition-[width] duration-100 ${
                                playerTelemetry.staminaPct > 45
                                  ? 'bg-emerald-500'
                                  : playerTelemetry.staminaPct > 20
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500'
                              }`}
                              style={{ width: `${playerTelemetry.staminaPct}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-slate-200">%{playerTelemetry.staminaPct}</span>
                          <span className="font-mono tabular-nums text-amber-300 pl-1">
                            ⚡{playerTelemetry.sprintCharges}/{playerTelemetry.sprintMaxCharges}
                          </span>
                        </div>
                      </div>

                      {/* Controls Strip: Grid on <sm mobile (all 4 controls + collapse fit 100% width cleanly), Split Left/Right on sm+ */}
                      <div className="pointer-events-auto order-2 sm:order-1 sm:contents grid grid-cols-[1fr_1fr_1fr_1fr_auto] gap-1 w-full sm:w-auto">
                        <div className="contents sm:flex sm:items-stretch sm:gap-1.5 sm:shrink-0 sm:order-1">
                          <button
                            type="button"
                            onPointerDown={(e) => startReinHold(e, false)}
                            onPointerUp={(e) => releaseReinHold(e, false)}
                            onPointerCancel={(e) => releaseReinHold(e, false)}
                            onContextMenu={(e) => e.preventDefault()}
                            className={`min-h-[50px] sm:min-h-[56px] sm:min-w-[84px] px-1.5 sm:px-2.5 py-1.5 rounded-xl border text-center transition flex flex-col justify-center touch-none select-none ${
                              playerTelemetry.reinState === 'reining'
                                ? 'border-sky-300 bg-sky-600 text-white shadow-lg'
                                : playerTelemetry.reinState === 'sprinting'
                                  ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                                  : 'border-sky-400/50 bg-[#0f172a]/94 text-slate-100 hover:bg-slate-800'
                            }`}
                          >
                            <span className="text-[10.5px] sm:text-[11px] font-extrabold leading-tight">
                              {playerTelemetry.reinState === 'reining' && playerTelemetry.tempoGauge >= 70
                                ? 'BIRAK!'
                                : 'DİZGİN'}
                            </span>
                            <span className="text-[9px] opacity-85 font-mono tabular-nums leading-tight">
                              %{playerTelemetry.tempoGauge}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={playerTelemetry.sprintCharges <= 0 && phase !== 'countdown'}
                            onClick={() => triggerWhipAction('left', false)}
                            className={`min-h-[50px] sm:min-h-[56px] sm:min-w-[68px] px-1.5 sm:px-2 py-1.5 rounded-xl border transition flex flex-col items-center justify-center touch-none select-none ${
                              playerTelemetry.sprintCharges > 0
                                ? 'border-amber-500/60 bg-[#0f172a]/94 hover:bg-slate-800 text-amber-300'
                                : 'border-white/10 bg-[#0f172a]/70 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            <span className="text-[10px] sm:text-[10.5px] font-extrabold leading-tight">◀ SOL</span>
                            <span className="text-[8.5px] sm:text-[9px] text-slate-300 leading-tight">Kamçı</span>
                          </button>
                        </div>

                        <div className="contents sm:flex sm:items-stretch sm:gap-1.5 sm:shrink-0 sm:order-3">
                          <button
                            type="button"
                            disabled={playerTelemetry.sprintCharges <= 0 && phase !== 'countdown'}
                            onClick={() => triggerWhipAction('right', false)}
                            className={`min-h-[50px] sm:min-h-[56px] sm:min-w-[68px] px-1.5 sm:px-2 py-1.5 rounded-xl border transition flex flex-col items-center justify-center touch-none select-none ${
                              playerTelemetry.sprintCharges > 0
                                ? 'border-amber-500/60 bg-[#0f172a]/94 hover:bg-slate-800 text-amber-300'
                                : 'border-white/10 bg-[#0f172a]/70 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            <span className="text-[10px] sm:text-[10.5px] font-extrabold leading-tight">SAĞ ▶</span>
                            <span className="text-[8.5px] sm:text-[9px] text-slate-300 leading-tight">Kamçı</span>
                          </button>

                          <button
                            type="button"
                            onPointerDown={(e) => startEaseHold(e, false)}
                            onPointerUp={(e) => releaseEaseHold(e, false)}
                            onPointerCancel={(e) => releaseEaseHold(e, false)}
                            onContextMenu={(e) => e.preventDefault()}
                            className={`min-h-[50px] sm:min-h-[56px] sm:min-w-[84px] px-1.5 sm:px-2.5 py-1.5 rounded-xl border text-center transition flex flex-col justify-center touch-none select-none ${
                              playerTelemetry.easingActive
                                ? 'border-emerald-300 bg-emerald-500 text-slate-950 shadow-lg'
                                : 'border-emerald-500/50 bg-[#0f172a]/94 hover:bg-slate-800 text-emerald-300'
                            }`}
                          >
                            <span className="text-[10.5px] sm:text-[11px] font-extrabold leading-tight">GEVŞET</span>
                            <span className="text-[9px] opacity-85 leading-tight">Hızlan</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setDockCollapsed(true)}
                            className="w-7 min-h-[50px] sm:min-h-[56px] rounded-xl border border-white/10 bg-[#080d14]/88 text-slate-300 flex items-center justify-center shrink-0"
                            title="Kontrolleri Daralt"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {!isMobileScreen && (
                      <div className="hidden md:flex items-center justify-center gap-3 text-[10px] text-slate-300/90 font-mono">
                        <span>W/↑: Gevşet</span>
                        <span>S/↓: Dizgin</span>
                        <span>A/D veya ←/→: Kulvar</span>
                        <span>Q/J: Sol Kamçı</span>
                        <span>E/L: Sağ Kamçı</span>
                        <span>T: Tempo</span>
                        <span>C: Kamera</span>
                      </div>
                    )}
                  </div>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => setDockCollapsed(false)}
                  className="pointer-events-auto self-center px-3 py-1 rounded-lg border border-white/15 bg-[#080d14]/90 text-[11px] font-bold text-slate-200 inline-flex items-center gap-1"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Oyun Tuşları</span>
                </button>
              )
            ) : (
              <div className="text-[10px] text-slate-300 self-center rounded-lg border border-white/10 bg-[#080d14]/80 px-2.5 py-1">
                Canlı sıralamayı üst şeritten takip edebilirsiniz.
              </div>
            )}
          </div>
        )}

      {/* POST-RACE RESULTS & ANALYSIS MODAL (Smooth Portrait Entrance + Photo-Finish + 100m Replay) */}
      <AnimatePresence>
        {showFinishModal && finishRows.length > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="absolute inset-0 z-40 bg-[#080d14]/92 flex items-center justify-center p-2.5 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.93, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={{ duration: 0.36, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-2xl max-h-[92vh] rounded-2xl border border-white/15 bg-[#0f172a] overflow-hidden flex flex-col shadow-2xl"
            >
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                      Yarış Sonucu · {snapshot.hippodromeName} {snapshot.raceNumber}. Koşu
                    </h3>
                    <p className="text-[11px] text-slate-400 truncate">
                      {snapshot.distanceMeters}m {snapshot.surfaceLabel} ({snapshot.trackCondition}) · Süre: {liveElapsedSec.toFixed(1)}s · +{earnedPoints ?? 0} Puan
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAutoReturnPaused(true);
                    setShowFinishModal(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/10 text-xs font-bold text-slate-200 hover:bg-white/15 shrink-0"
                >
                  Pisti Gör
                </button>
              </div>

              <div className="p-3 sm:p-4 overflow-y-auto flex-1 space-y-3">
                {/* Player Outcome & Race-Day Luck Breakdown */}
                {isHumanMode && (() => {
                  const pr = finishRows.find((r) => r.isPlayer);
                  const p2r = finishRows.find((r) => r.isPlayer2);
                  if (!pr) return null;
                  const luckPct = pr.raceScoreDeltaPct ?? 0;
                  const luckText =
                    luckPct >= 8
                      ? 'Yarış günü formu yüksek geldi'
                      : luckPct <= -8
                        ? 'Yarış günü şansı düşük kaldı'
                        : 'Normal yarış günü formu';
                  return (
                    <div className="rounded-xl border border-amber-400/25 bg-slate-900/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="font-bold text-white">
                        {playMode === 'vs' ? 'P1 Atı: ' : 'Atın: '}
                        <span className="text-amber-300">#{pr.startNumber} {pr.name}</span> · {pr.rank}. Sırada Bitirdi
                        {playMode === 'vs' && p2r && (
                          <span className="ml-2 text-sky-300">
                            | P2: #{p2r.startNumber} {p2r.name} ({p2r.rank}.)
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-slate-300">
                        Güç Sırası #{pr.powerRank} · Şans:{' '}
                        <span className={luckPct >= 0 ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                          {luckPct >= 0 ? `+${luckPct}%` : `${luckPct}%`}
                        </span>{' '}
                        <span className="text-slate-400 font-sans">({luckText})</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Disclaimer */}
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  Bu uygulama TJK ile bağlantılı değildir; sonuçlar eğlence amaçlı bir simülasyondur ve gerçek yarış sonuçlarını tahmin etmez (Simülasyon ≠ Tahmin).
                </div>

                {/* Photo-Finish Frame + Replay CTA */}
                {photoDataUrl && (
                  <div className="rounded-xl border border-white/10 overflow-hidden bg-black/40 flex flex-col sm:flex-row items-center gap-3 p-2">
                    <img
                      src={photoDataUrl}
                      alt="Foto Finiş Karesi"
                      className="w-full sm:w-44 h-24 object-cover rounded-lg border border-white/15"
                    />
                    <div className="flex-1 min-w-0 space-y-1 text-xs">
                      <div className="font-bold text-amber-400 inline-flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5" />
                        <span>Foto-Finiş Karesi &amp; Son 100 m Tekrarı</span>
                      </div>
                      <p className="text-slate-300 text-[11px]">
                        1. #{finishRows[0].startNumber} {finishRows[0].name} ({finishRows[0].officialTimeStr})
                        {finishRows[1] ? ` · 2. #${finishRows[1].startNumber} ${finishRows[1].name} (${finishRows[1].marginLabel})` : ''}
                      </p>
                      {replayFrames.length > 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAutoReturnPaused(true);
                            handleStartReplay();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                        >
                          <Compass className="w-3.5 h-3.5" />
                          <span>Son 100 m Yavaş Çekim 360° Tekrar</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Simulation vs Real Official Result (if race already happened) */}
                {snapshot.runners.some((r) => r.horse.officialResult) && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-2.5 text-xs">
                    <span className="font-bold text-emerald-300">Gerçek Sonuçla Karşılaştırma: </span>
                    <span className="text-slate-200">
                      Gerçekte İlk 3:{' '}
                      {snapshot.runners
                        .filter((r) => r.horse.officialResult && r.horse.officialResult.rank <= 3)
                        .sort((a, b) => (a.horse.officialResult?.rank || 99) - (b.horse.officialResult?.rank || 99))
                        .map((r) => `${r.horse.officialResult?.rank}. #${r.horse.startNumber} ${r.horse.name}`)
                        .join(' · ')}{' '}
                      | Simülasyonda İlk 3:{' '}
                      {finishRows
                        .slice(0, 3)
                        .map((r) => `${r.rank}. #${r.startNumber} ${r.name}`)
                        .join(' · ')}
                    </span>
                  </div>
                )}

                {/* Results Table */}
                <div className="rounded-xl border border-white/10 overflow-hidden">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-slate-400 border-b border-white/10 text-[11px]">
                        <th className="py-1.5 px-2.5">Sıra</th>
                        <th className="py-1.5 px-2.5">Safkan / Jokey</th>
                        <th className="py-1.5 px-2.5 text-center">Güç Puanı</th>
                        <th className="py-1.5 px-2.5 text-right">Fark / Derece</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {finishRows.map((row) => (
                        <tr key={row.horseId} className={row.isPlayer ? 'bg-amber-500/15' : row.isPlayer2 ? 'bg-sky-500/15' : ''}>
                          <td className="py-1.5 px-2.5 font-mono font-extrabold text-amber-400 tabular-nums">
                            {row.rank}.
                          </td>
                          <td className="py-1.5 px-2.5">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-2 h-3.5 rounded-xs shrink-0"
                                style={{ backgroundColor: row.silkPrimary }}
                              />
                              <span className="font-mono font-bold text-slate-300">#{row.startNumber}</span>
                              <span className="font-bold text-white">{row.name}</span>
                              {row.isPlayer && (
                                <span className="text-[10px] font-bold text-amber-300">
                                  {playMode === 'vs' ? '(P1)' : '(Senin Atın)'}
                                </span>
                              )}
                              {row.isPlayer2 && (
                                <span className="text-[10px] font-bold text-sky-300">(P2)</span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 pl-3.5">{row.jockey}</div>
                          </td>
                          <td className="py-1.5 px-2.5 text-center font-mono tabular-nums text-emerald-300">
                            <div>{row.powerScore}p (#{row.powerRank})</div>
                            {row.raceScoreDeltaPct !== undefined && (
                              <div
                                className={`text-[10px] ${
                                  row.raceScoreDeltaPct >= 0 ? 'text-amber-300' : 'text-rose-300'
                                }`}
                              >
                                Yarış Günü {row.raceScoreDeltaPct >= 0 ? `+${row.raceScoreDeltaPct}` : row.raceScoreDeltaPct}% → {row.effectiveRaceScore}p
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                            <div className="text-slate-100 font-bold">{row.marginLabel}</div>
                            <div className="text-[10px] text-slate-400">{row.officialTimeStr}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="px-4 py-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 bg-slate-900">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAutoReturnPaused(true);
                      handleRestart();
                    }}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Tekrar Koş</span>
                  </button>
                  {!autoReturnPaused && autoReturnSec !== null && (
                    <button
                      type="button"
                      onClick={() => setAutoReturnPaused(true)}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300"
                    >
                      Burada Kal
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleSafeClose}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>
                    Ana Oyun Menüsüne Dön
                    {!autoReturnPaused && autoReturnSec !== null ? ` (${autoReturnSec}s)` : ''}
                  </span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      </motion.div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(stageContent, document.body) : stageContent;
};

export default GameRace3D;
