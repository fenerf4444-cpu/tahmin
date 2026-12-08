import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Compass,
  Eye,
  EyeOff,
  Flag,
  Globe,
  Maximize2,
  Minimize2,
  Moon,
  Navigation,
  Pause,
  Plane,
  Play,
  RotateCcw,
  RotateCw,
  Star,
  Sun,
  Sunset,
  Trophy,
  Tv,
  User,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Horse, SimScenarioMode, SimulatedRaceResult, SimulatedResultRow } from '../types';
import {
  getTrackFrame,
  initializeSimHorses,
  SimHorseState,
  SimReplayFrame,
  stepRacePhysics,
  TRACK_FINISH_S,
} from '../services/racePhysics';
import { buildHorseRig, HorseRig, updateHorseRigAnimation } from '../engine/HorseMeshBuilder';
import {
  HorseAnimState,
  HorseProfile,
  HorseVisuals,
  JockeyProfile,
} from '../types/game';
import {
  applyLightingPreset,
  buildHippodromeScene,
  HippodromeSceneRefs,
  LightingPreset,
  updateParticlesAndCrowd,
} from '../services/trackScene3D';
import { CameraMode, resetTVDirector, updateTVBroadcastCamera } from '../services/tvDirector';
import { raceAudio } from '../services/raceAudio';
import { estimateRaceTargetDurationSec, formatSecondsToTjkTime } from '../services/scoringEngine';

interface RadarDot {
  id: string;
  startNumber: string;
  color: string;
  x: number;
  y: number;
  rank: number;
}

interface PhotoFinishStripItem {
  id: string;
  startNumber: string;
  name: string;
  color: string;
  rank: number;
  gapSec: number;
  marginLabel: string;
  bulletinRank?: number;
  agfPct: number;
}

// Project 3D track coordinates (x, z) onto horizontal 180x72 SVG radar canvas
// Z goes -96..+180 (mapped left->right so finish wire sits cleanly on the right side)
// X goes -102..+24 (mapped top->bottom)
function projectRadarPoint(x3d: number, z3d: number): { x: number; y: number } {
  const minZ = -104;
  const maxZ = 186;
  const minX = -112;
  const maxX = 28;
  const px = 10 + ((z3d - minZ) / (maxZ - minZ)) * 160;
  const py = 8 + ((x3d - minX) / (maxX - minX)) * 56;
  return { x: Number(px.toFixed(1)), y: Number(py.toFixed(1)) };
}

function buildTrackRadarGeometry() {
  const centerPts: string[] = [];
  for (let s = 0; s <= TRACK_FINISH_S; s += 8) {
    const f = getTrackFrame(s, 8);
    const pt = projectRadarPoint(f.x, f.z);
    centerPts.push(`${centerPts.length === 0 ? 'M' : 'L'}${pt.x},${pt.y}`);
  }
  const fEnd = getTrackFrame(TRACK_FINISH_S, 8);
  const pEnd = projectRadarPoint(fEnd.x, fEnd.z);
  centerPts.push(`L${pEnd.x},${pEnd.y}`);

  const startInner = projectRadarPoint(getTrackFrame(0, 0).x, getTrackFrame(0, 0).z);
  const startOuter = projectRadarPoint(getTrackFrame(0, 18).x, getTrackFrame(0, 18).z);
  const finishInner = projectRadarPoint(getTrackFrame(TRACK_FINISH_S, 0).x, getTrackFrame(TRACK_FINISH_S, 0).z);
  const finishOuter = projectRadarPoint(getTrackFrame(TRACK_FINISH_S, 18).x, getTrackFrame(TRACK_FINISH_S, 18).z);

  return {
    trackPath: centerPts.join(' '),
    startLine: { x1: startInner.x, y1: startInner.y, x2: startOuter.x, y2: startOuter.y },
    finishLine: { x1: finishInner.x, y1: finishInner.y, x2: finishOuter.x, y2: finishOuter.y },
  };
}

const RADAR_GEOM = buildTrackRadarGeometry();

interface Race3DProps {
  horses: Horse[];
  distance: number;
  surface: string;
  raceNumber: number;
  raceTime?: string;
  raceBestTime?: string;
  hippodromeName: string;
  city?: string;
  raceKey?: string;
  isNightDefault?: boolean;
  luckPct?: number;
  sampledOrders?: {
    mostLikely: string[];
    singleDraw: string[];
    randomDraw: string[];
  };
  raceSeed?: number;
  starredHorseIds?: string[];
  onRaceComplete?: (result: SimulatedRaceResult) => void;
  onClose: () => void;
}

type RaceStatus = 'idle' | 'countdown' | 'running' | 'photofreeze' | 'replay5s' | 'finished';

function inferLightingFromRaceTime(raceTime?: string, isNightDefault = false): LightingPreset {
  if (raceTime) {
    const match = raceTime.trim().match(/^(\d{1,2}):(\d{2})/);
    if (match) {
      const mins = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
      if (mins >= 18 * 60 + 30) return 'night';
      if (mins >= 16 * 60 + 45) return 'sunset';
      return 'day';
    }
  }
  return isNightDefault ? 'night' : 'day';
}

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoft = /swiftshader|llvmpipe|softpipe|mesa|software/i.test(rendererStr);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return isSoft;
  } catch {
    return true;
  }
}

function tryEnterFullscreenAndLandscape(el: HTMLElement | null) {
  if (!el) return;
  try {
    const anyEl = el as any;
    const req =
      anyEl.requestFullscreen ||
      anyEl.webkitRequestFullscreen ||
      anyEl.mozRequestFullScreen ||
      anyEl.msRequestFullscreen;
    if (typeof req === 'function' && !document.fullscreenElement) {
      const p = req.call(el);
      if (p && typeof p.then === 'function') {
        p.then(() => {
          try {
            (screen.orientation as any)?.lock?.('landscape')?.catch?.(() => {});
          } catch {
            // Ignore unsupported lock
          }
        }).catch(() => {});
      }
    }
  } catch {
    // Ignore blocked fullscreen
  }
  try {
    (screen.orientation as any)?.lock?.('landscape')?.catch?.(() => {});
  } catch {
    // Ignore
  }
}

export function requestMobileLandscapeFullscreen() {
  if (typeof window === 'undefined') return;
  const isMobileLike =
    window.innerWidth <= 900 ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
  if (isMobileLike) {
    tryEnterFullscreenAndLandscape(document.documentElement);
  }
}

function tryExitFullscreenAndUnlock() {
  try {
    (screen.orientation as any)?.unlock?.();
  } catch {
    // Ignore
  }
  try {
    const anyDoc = document as any;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch?.(() => {});
    } else if (anyDoc.webkitFullscreenElement) {
      anyDoc.webkitExitFullscreen?.();
    }
  } catch {
    // Ignore
  }
}

export function exitMobileLandscapeFullscreen() {
  if (typeof window === 'undefined') return;
  tryExitFullscreenAndUnlock();
}

function createHorseTagSprite(
  startNumber: string,
  name: string,
  silkColor: string,
  anisotropy: number
): { sprite: THREE.Sprite; texture: THREE.CanvasTexture; material: THREE.SpriteMaterial } {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.beginPath();
  ctx.roundRect(6, 10, 244, 44, 12);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = silkColor;
  ctx.fillRect(14, 17, 10, 30);

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 24px JetBrains Mono, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`#${startNumber}`, 32, 33);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px Plus Jakarta Sans, sans-serif';
  ctx.fillText(name.slice(0, 11), 82, 33);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.05, 0.50, 1);
  sprite.position.set(0, 2.7, 0.15);
  return { sprite, texture, material };
}

const COAT_PALETTES: Record<
  HorseVisuals['coat'],
  { coatHex: string; secondaryCoatHex: string; maneHex: string; muzzleHex: string }
> = {
  doru: { coatHex: '#6b3b23', secondaryCoatHex: '#4c2614', maneHex: '#1c1614', muzzleHex: '#2b1e19' },
  al: { coatHex: '#9f4b23', secondaryCoatHex: '#7c3515', maneHex: '#682b12', muzzleHex: '#63301c' },
  kir: { coatHex: '#d6dae0', secondaryCoatHex: '#9aa2ad', maneHex: '#8a929e', muzzleHex: '#575e69' },
  yagiz: { coatHex: '#23252a', secondaryCoatHex: '#131519', maneHex: '#0c0d10', muzzleHex: '#16181d' },
  kula: { coatHex: '#b8945e', secondaryCoatHex: '#8d6c3c', maneHex: '#1a1511', muzzleHex: '#3c2e21' },
  siyah: { coatHex: '#1a1b1f', secondaryCoatHex: '#101114', maneHex: '#09090b', muzzleHex: '#141519' },
  boz: { coatHex: '#938c84', secondaryCoatHex: '#6e6760', maneHex: '#504b46', muzzleHex: '#4b453f' },
};

const SILK_PATTERNS_MAP: JockeyProfile['silkPattern'][] = [
  'sash',
  'stripes',
  'diamond',
  'stars',
  'halves',
];

function hashStringDeterministic(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildEngineProfilesForRunner(
  st: SimHorseState,
  idx: number
): { horseProfile: HorseProfile; jockeyProfile: JockeyProfile; saddleNum: number } {
  const h = hashStringDeterministic(`${st.horse.id || st.horse.name}_${idx}`);
  const isArabian = st.horse.breed === 'Arap';

  let coat: HorseVisuals['coat'] = 'doru';
  const rawCoat = (st.horse.coatColor || '').toLowerCase();
  if (rawCoat === 'al') coat = 'al';
  else if (rawCoat === 'kır' || rawCoat === 'kir') coat = 'kir';
  else if (rawCoat === 'yağız' || rawCoat === 'yagiz') coat = 'yagiz';
  else if (rawCoat === 'yağız-doru') coat = 'doru';
  else coat = (['doru', 'al', 'kir', 'yagiz'] as const)[h % 4];

  const palette = COAT_PALETTES[coat];
  const horseProfile: HorseProfile = {
    id: st.horse.id || `sim_${idx}`,
    name: st.horse.name,
    title: st.horse.age || 'Safkan',
    style:
      st.runningStyle === 'Kaçak'
        ? 'front_runner'
        : st.runningStyle === 'Takipçi'
          ? 'stalker'
          : st.runningStyle === 'Sprinter'
            ? 'closer'
            : 'balanced',
    idealRankRange: [1, 4],
    preferredDistances: [1200, 2200],
    preferredSurfaces: ['turf', 'dirt'],
    strengths: [],
    weaknesses: [],
    bio: '',
    careerHighlights: [],
    stats: {
      speed: 78,
      stamina: 78,
      sprint: 78,
      acceleration: 78,
      cornering: 78,
      wetTrack: 76,
    },
    traits: {
      startReaction: 75,
      rhythmSkill: 75,
      jockeySync: 75,
      competitiveness: 78,
      crowdComposure: 75,
      finalStretch: 78,
      sprintRecovery: 75,
      speedRetention: 76,
    },
    morphology: {
      breed: isArabian ? 'arap' : 'ingiliz',
      bodyLength: isArabian ? 0.96 : 1.03,
      neckLength: isArabian ? 0.96 : 1.03,
      muscleBulk: 0.96 + ((h % 7) * 0.015),
      legLength: isArabian ? 0.95 : 1.03,
      strideFrequencyBias: 1.0,
    },
    visuals: {
      coat,
      coatHex: palette.coatHex,
      secondaryCoatHex: palette.secondaryCoatHex,
      maneHex: palette.maneHex,
      muzzleHex: palette.muzzleHex,
      hasBlaze: h % 3 === 0,
      socks: [
        (h & 1) === 1,
        ((h >> 1) & 1) === 1,
        ((h >> 2) & 1) === 1,
        ((h >> 3) & 1) === 1,
      ],
      dappleIntensity: coat === 'kir' ? 0.45 : (h % 5) * 0.06,
    },
  };

  const jockeyProfile: JockeyProfile = {
    id: st.horse.jockeyCode || `sim_j_${idx}`,
    name: st.horse.jockey || 'Jokey',
    nickname: st.horse.jockey || 'Jokey',
    silkPrimary: st.color,
    silkSecondary: st.secondaryColor,
    silkPattern: SILK_PATTERNS_MAP[Math.abs(st.silkPattern) % SILK_PATTERNS_MAP.length],
    sleeveColor: st.secondaryColor,
    helmetColor: st.color,
    specialtyLabel: '',
    description: '',
    experience: 80,
    specialty: {
      energyManagement: 80,
      startTiming: 80,
      paceControl: 80,
      finalAttack: 80,
      railStrategy: 80,
      cornerControl: 80,
      contactAvoidance: 80,
      sprintEfficiency: 80,
      horseHarmony: 80,
    },
  };

  const parsedNo = parseInt(String(st.horse.startNumber || ''), 10);
  const saddleNum = Number.isFinite(parsedNo) && parsedNo > 0 ? parsedNo : st.startGate || idx + 1;

  return { horseProfile, jockeyProfile, saddleNum };
}

export const Race3D: React.FC<Race3DProps> = ({
  horses,
  distance,
  surface,
  raceNumber,
  raceTime = '',
  raceBestTime = '',
  hippodromeName,
  city = '',
  raceKey = '',
  isNightDefault = false,
  luckPct = 20,
  sampledOrders,
  raceSeed,
  starredHorseIds = [],
  onRaceComplete,
  onClose,
}) => {
  const starredSet = useMemo(() => new Set(starredHorseIds), [starredHorseIds]);
  const starredSetRef = useRef<Set<string>>(starredSet);
  starredSetRef.current = starredSet;
  const rootRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const horsesRef = useRef<Horse[]>(horses);
  const luckPctRef = useRef<number>(luckPct);
  const sampledOrdersRef = useRef(sampledOrders);
  const raceSeedRef = useRef(raceSeed);
  const onRaceCompleteRef = useRef(onRaceComplete);
  horsesRef.current = horses;
  luckPctRef.current = luckPct;
  sampledOrdersRef.current = sampledOrders;
  raceSeedRef.current = raceSeed;
  onRaceCompleteRef.current = onRaceComplete;

  const initialLighting = inferLightingFromRaceTime(raceTime, isNightDefault);
  const estimatedTargetSec = useMemo(
    () =>
      estimateRaceTargetDurationSec({
        distanceMeters: distance,
        surface,
        bestTime: raceBestTime,
      } as any),
    [distance, surface, raceBestTime]
  );

  // UI React State
  const [status, setStatus] = useState<RaceStatus>('idle');
  const [scenarioMode, setScenarioMode] = useState<SimScenarioMode>('Tek Senaryo');
  const [webglLost, setWebglLost] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [speedMult, setSpeedMult] = useState<number>(1);
  const [cameraMode, setCameraMode] = useState<CameraMode>('auto');
  const [lighting, setLighting] = useState<LightingPreset>(initialLighting);
  const [muted, setMuted] = useState<boolean>(false);
  const [hudHidden, setHudHidden] = useState<boolean>(false);
  const [showFinishList, setShowFinishList] = useState<boolean>(false);
  const [showPostRaceModal, setShowPostRaceModal] = useState<boolean>(false);
  const [showAllPostResults, setShowAllPostResults] = useState<boolean>(false);
  const [targetHorseId, setTargetHorseId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isPortrait, setIsPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const [isMobileScreen, setIsMobileScreen] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? Math.min(window.innerWidth, window.innerHeight) <= 760 ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
      : false
  );
  const [manualLandscapeOverride, setManualLandscapeOverride] = useState<boolean>(false);

  const forceCssLandscape = isMobileScreen && isPortrait && manualLandscapeOverride;
  const forceCssLandscapeRef = useRef<boolean>(forceCssLandscape);
  forceCssLandscapeRef.current = forceCssLandscape;

  // Live Broadcast HUD Telemetry
  const [leaderRows, setLeaderRows] = useState<SimulatedResultRow[]>([]);
  const [radarDots, setRadarDots] = useState<RadarDot[]>([]);
  const [liveOfficialClockStr, setLiveOfficialClockStr] = useState<string>('0.00');
  const [remainingMeters, setRemainingMeters] = useState<number>(distance);
  const [cameraLabel, setCameraLabel] = useState<string>('Start Çıkışı');
  const [commentary, setCommentary] = useState<string>('Safkanlar start makinesinde, start veriliyor!');
  const [finalResults, setFinalResults] = useState<SimulatedResultRow[]>([]);
  const [photoFinishBanner, setPhotoFinishBanner] = useState<string | null>(null);
  const [photoFinishStrip, setPhotoFinishStrip] = useState<PhotoFinishStripItem[]>([]);
  const [shutterFlashAlpha, setShutterFlashAlpha] = useState<number>(0);
  const [replayRemainingSec, setReplayRemainingSec] = useState<number>(5.0);

  // Mutable Refs for Zero-Teardown 3D Render Loop
  const statusRef = useRef<RaceStatus>('idle');
  const scenarioModeRef = useRef<SimScenarioMode>('Tek Senaryo');
  const runNonceRef = useRef<number>(0);
  const pausedRef = useRef<boolean>(false);
  const speedMultRef = useRef<number>(1);
  const cameraModeRef = useRef<CameraMode>('auto');
  const lightingRef = useRef<LightingPreset>(initialLighting);
  const targetHorseIdRef = useRef<string | null>(null);
  const autoStartTimersRef = useRef<number[]>([]);

  // Precomputed bulletin prediction ranks & AGF ranks for all runners
  const runnerRanksLookup = useMemo(() => {
    const active = [...horses].filter((h) => !h.scratched);
    const byScore = [...active].sort((a, b) => b.predictionScore - a.predictionScore);
    const byAgf = [...active].sort((a, b) => (b.agfPercentage || 0) - (a.agfPercentage || 0));
    const map = new Map<string, { bulletinRank: number; agfPct: number; agfRank: number }>();
    byScore.forEach((h, i) => {
      const agfIdx = byAgf.findIndex((x) => x.id === h.id);
      map.set(h.id, {
        bulletinRank: i + 1,
        agfPct: h.agfPercentage || 0,
        agfRank: h.agfRank > 0 ? h.agfRank : agfIdx >= 0 ? agfIdx + 1 : 0,
      });
    });
    return map;
  }, [horses]);
  const runnerRanksLookupRef = useRef(runnerRanksLookup);
  runnerRanksLookupRef.current = runnerRanksLookup;

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    hippo: HippodromeSceneRefs;
    rigs: Array<{
      state: SimHorseState;
      rig: HorseRig;
      horseProfile: HorseProfile;
      focusRing: THREE.Mesh;
      tagSprite: THREE.Sprite;
      disposables: Array<{ dispose: () => void }>;
    }>;
    trackWidth: number;
    anisotropy: number;
  } | null>(null);

  const simMetaRef = useRef<{
    milestones: Set<string>;
    elapsedRaceSec: number;
    gateOpenProgress: number;
    trackWidth: number;
    photoFreezeTriggered: boolean;
    photoFreezeRemainingSec: number;
    shutterFlash: number;
    finishBannerSent: boolean;
    replayFrames: SimReplayFrame[];
    lastReplaySampleSec: number;
    replayClip: SimReplayFrame[];
    replayElapsedSec: number;
    replayDurationSec: number;
  }>({
    milestones: new Set(),
    elapsedRaceSec: 0,
    gateOpenProgress: 0,
    trackWidth: 20,
    photoFreezeTriggered: false,
    photoFreezeRemainingSec: 0,
    shutterFlash: 0,
    finishBannerSent: false,
    replayFrames: [],
    lastReplaySampleSec: -1,
    replayClip: [],
    replayElapsedSec: 0,
    replayDurationSec: 5.0,
  });

  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    scenarioModeRef.current = scenarioMode;
  }, [scenarioMode]);
  useEffect(() => {
    pausedRef.current = isPaused;
  }, [isPaused]);
  useEffect(() => {
    speedMultRef.current = speedMult;
  }, [speedMult]);
  useEffect(() => {
    cameraModeRef.current = cameraMode;
    if (sceneRefs.current) {
      sceneRefs.current.controls.enabled = cameraMode === 'orbit';
      if (cameraMode === 'orbit') {
        const states = sceneRefs.current.rigs.map((r) => r.state);
        const ranked = [...states].sort((a, b) => a.rank - b.rank);
        const focus =
          (targetHorseIdRef.current
            ? states.find((h) => h.horse.id === targetHorseIdRef.current)
            : null) || ranked[0];
        if (focus) {
          const f = getTrackFrame(focus.s, focus.lateral);
          sceneRefs.current.controls.target.set(f.x, 1.4, f.z);
        }
      }
    }
  }, [cameraMode]);
  useEffect(() => {
    lightingRef.current = lighting;
    if (sceneRefs.current) {
      applyLightingPreset(sceneRefs.current.scene, sceneRefs.current.hippo, lighting);
    }
  }, [lighting]);
  useEffect(() => {
    targetHorseIdRef.current = targetHorseId;
  }, [targetHorseId]);
  useEffect(() => {
    const syncViewport = () => {
      const mount = mountRef.current;
      const refs = sceneRefs.current;
      if (!mount || !refs) return;
      const cw = Math.max(1, Math.round(mount.clientWidth));
      const ch = Math.max(1, Math.round(mount.clientHeight));
      refs.camera.aspect = cw / ch;
      refs.camera.updateProjectionMatrix();
      refs.renderer.setSize(cw, ch, false);
    };
    const id = window.requestAnimationFrame(syncViewport);
    return () => window.cancelAnimationFrame(id);
  }, [forceCssLandscape]);

  const handleClose = useCallback(() => {
    autoStartTimersRef.current.forEach((t) => window.clearTimeout(t));
    autoStartTimersRef.current = [];
    tryExitFullscreenAndUnlock();
    onClose();
  }, [onClose]);

  useEffect(() => {
    // Keep simulation natively upright / portrait-ready on mobile (ekran simulasyonda dik izlensin)
    const onFsChange = () => {
      const anyDoc = document as any;
      setIsFullscreen(Boolean(document.fullscreenElement || anyDoc.webkitFullscreenElement));
    };
    const onOrientOrResize = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
      setIsMobileScreen(
        Math.min(window.innerWidth, window.innerHeight) <= 760 ||
          (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') {
        setHudHidden((prev) => !prev);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((prev) => !prev);
      } else if (e.key === 'Escape') {
        handleClose();
      }
    };

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('resize', onOrientOrResize);
    window.addEventListener('orientationchange', onOrientOrResize);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      window.removeEventListener('resize', onOrientOrResize);
      window.removeEventListener('orientationchange', onOrientOrResize);
      window.removeEventListener('keydown', onKeyDown);
      tryExitFullscreenAndUnlock();
    };
  }, [handleClose]);

  const clearAutoTimers = () => {
    autoStartTimersRef.current.forEach((t) => window.clearTimeout(t));
    autoStartTimersRef.current = [];
  };

  const resetAndSpawnRunners = useCallback(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    // Dispose previous horse rigs cleanly
    refs.rigs.forEach((entry) => {
      refs.scene.remove(entry.rig.root);
      entry.rig.dispose();
      entry.disposables.forEach((d) => d.dispose());
    });

    const newStates = initializeSimHorses(horsesRef.current, refs.trackWidth, luckPctRef.current, {
      scenarioMode: scenarioModeRef.current,
      sampledOrders: sampledOrdersRef.current,
      raceSeed: raceSeedRef.current,
      runNonce: runNonceRef.current,
    });
    runNonceRef.current += 1;
    const nextRigs = newStates.map((st, idx) => {
      const { horseProfile, jockeyProfile, saddleNum } = buildEngineProfilesForRunner(st, idx);
      const rig = buildHorseRig(horseProfile, jockeyProfile, saddleNum, refs.anisotropy);

      const ringGeo = new THREE.RingGeometry(0.95, 1.15, 28);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#fbbf24',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      });
      const focusRing = new THREE.Mesh(ringGeo, ringMat);
      focusRing.position.y = 0.03;
      focusRing.visible = false;
      rig.root.add(focusRing);

      const tag = createHorseTagSprite(
        st.horse.startNumber,
        st.horse.name,
        st.color,
        refs.anisotropy
      );
      tag.sprite.position.set(0, 2.55 + (st.startGate % 2) * 0.34, 0);
      rig.root.add(tag.sprite);

      rig.root.userData.horseId = st.horse.id;
      rig.root.traverse((obj) => {
        obj.userData.horseId = st.horse.id;
      });

      const frame = getTrackFrame(st.s, st.lateral);
      rig.root.position.set(frame.x, 0, frame.z);
      // HorseMeshBuilder faces +X; align local +X along forward tangent (tx, tz)
      rig.root.rotation.y = Math.atan2(-frame.tz, frame.tx);
      tag.sprite.visible = idx === 0 || starredSetRef.current.has(st.horse.id);
      refs.scene.add(rig.root);

      return {
        state: st,
        rig,
        horseProfile,
        focusRing,
        tagSprite: tag.sprite,
        disposables: [ringGeo, ringMat, tag.texture, tag.material],
      };
    });

    refs.rigs = nextRigs;

    // Close starting gate doors
    refs.hippo.gateDoors.forEach((door) => {
      door.rotation.y = 0;
    });

    simMetaRef.current = {
      milestones: new Set(),
      elapsedRaceSec: 0,
      gateOpenProgress: 0,
      trackWidth: refs.trackWidth,
      photoFreezeTriggered: false,
      photoFreezeRemainingSec: 0,
      shutterFlash: 0,
      finishBannerSent: false,
      replayFrames: [],
      lastReplaySampleSec: -1,
      replayClip: [],
      replayElapsedSec: 0,
      replayDurationSec: 5.0,
    };

    setReplayRemainingSec(5.0);
    resetTVDirector();

    setLeaderRows(
      newStates.map((st, idx) => {
        const metaInfo = runnerRanksLookupRef.current.get(st.horse.id);
        return {
          id: st.horse.id,
          startNumber: st.horse.startNumber,
          name: st.horse.name,
          jockey: st.horse.jockey,
          color: st.color,
          rank: idx + 1,
          marginLabel: `St:${st.startGate}`,
          runningStyle: st.runningStyle,
          score: st.horse.predictionScore,
          agfPct: metaInfo?.agfPct ?? st.horse.agfPercentage,
          agfRank: metaInfo?.agfRank ?? st.horse.agfRank,
          bulletinRank: metaInfo?.bulletinRank,
          luckModifierPct: st.luckModifierPct,
          finishTimeMs: null,
          officialTimeStr: '-',
        };
      })
    );
    setRadarDots(
      newStates.map((st, idx) => {
        const f = getTrackFrame(st.s, st.lateral);
        const pt = projectRadarPoint(f.x, f.z);
        return {
          id: st.horse.id,
          startNumber: st.horse.startNumber,
          color: st.color,
          x: pt.x,
          y: pt.y,
          rank: idx + 1,
        };
      })
    );
    setFinalResults([]);
    setPhotoFinishBanner(null);
    setPhotoFinishStrip([]);
    setShutterFlashAlpha(0);
    setShowFinishList(false);
    setShowPostRaceModal(false);
    setShowAllPostResults(false);
    setLiveOfficialClockStr('0.00');
    setRemainingMeters(distance);
    setCommentary('Safkanlar start makinesinde, start veriliyor!');
  }, [distance, starredSet]);

  const launchRace = useCallback(
    (rebuild = false) => {
      clearAutoTimers();
      if (rebuild) {
        resetAndSpawnRunners();
      }
      setIsPaused(false);
      setShowFinishList(false);
      setShowPostRaceModal(false);
      setStatus('countdown');
      statusRef.current = 'countdown';
      const t1 = window.setTimeout(() => {
        raceAudio.playStartingBell();
        statusRef.current = 'running';
        setStatus('running');
      }, 600);
      autoStartTimersRef.current.push(t1);
    },
    [resetAndSpawnRunners]
  );

  // Main Three.js 3D WebGL Scene Setup & Render Loop
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const w = mount.clientWidth || window.innerWidth || 1280;
    const h = mount.clientHeight || window.innerHeight || 720;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = !isSoftwareGl;
    if (!isSoftwareGl) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);
    mount.appendChild(renderer.domElement);

    const anisotropy = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const scene = new THREE.Scene();

    // RoomEnvironment IBL on every device so coat sheen, steel bits & glass pop naturally
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(40, w / Math.max(1, h), 0.35, 950);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minDistance = 5;
    controls.maxDistance = 190;
    controls.enabled = cameraModeRef.current === 'orbit';

    const activeCount = Math.max(
      2,
      horsesRef.current.filter((x) => !x.scratched).length || horsesRef.current.length
    );
    const trackWidth = Math.max(16, activeCount * 1.85 + 4.5);

    const hippo = buildHippodromeScene(
      scene,
      trackWidth,
      activeCount,
      surface,
      anisotropy,
      isSoftwareGl,
      hippodromeName
    );
    applyLightingPreset(scene, hippo, lightingRef.current);

    sceneRefs.current = {
      scene,
      camera,
      renderer,
      controls,
      hippo,
      rigs: [],
      trackWidth,
      anisotropy,
    };

    resetAndSpawnRunners();

    // Render immediate Frame 0 so mount never flashes an unrendered black canvas
    const initStates = sceneRefs.current.rigs.map((r) => r.state);
    updateTVBroadcastCamera(
      camera,
      cameraModeRef.current,
      initStates,
      targetHorseIdRef.current,
      trackWidth,
      0,
      'countdown',
      0.016
    );
    sceneRefs.current.rigs.forEach(({ state: st, rig, horseProfile }) => {
      updateHorseRigAnimation(rig, {
        animState: 'gate_wait',
        stridePhase: st.gallopPhase,
        speedKmh: 0,
        curvature: 0,
        jockeyLean: 0.15,
        jockeyLookYaw: 0,
        jockeyCelebrate: 0,
        isWet: false,
        legLength: horseProfile.morphology.legLength,
        bodyLength: horseProfile.morphology.bodyLength,
        elapsedSec: 0,
      });
      rig.updateLod?.(camera);
    });
    renderer.render(scene, camera);

    // Pre-compile shaders on hardware GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    launchRace(false);

    // Click / tap a 3D horse to lock broadcast camera onto it
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 8) return; // Ignore drag gestures
      const rect = renderer.domElement.getBoundingClientRect();
      if (forceCssLandscapeRef.current) {
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        const wLocal = Math.max(1, renderer.domElement.clientWidth);
        const hLocal = Math.max(1, renderer.domElement.clientHeight);
        const localX = dy + wLocal * 0.5;
        const localY = -dx + hLocal * 0.5;
        ndc.x = (localX / wLocal) * 2 - 1;
        ndc.y = -(localY / hLocal) * 2 + 1;
      } else {
        ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      }
      raycaster.setFromCamera(ndc, camera);
      const roots = sceneRefs.current?.rigs.map((r) => r.rig.root) || [];
      const hits = raycaster.intersectObjects(roots, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData?.horseId) {
          obj = obj.parent;
        }
        if (obj?.userData?.horseId) {
          const pickedId = String(obj.userData.horseId);
          setTargetHorseId((prev) => (prev === pickedId ? null : pickedId));
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver keeps 3D viewport crisp when toggling fullscreen or rotating phone
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cw = Math.max(1, Math.round(entry.contentRect.width));
        const ch = Math.max(1, Math.round(entry.contentRect.height));
        camera.aspect = cw / ch;
        camera.updateProjectionMatrix();
        renderer.setSize(cw, ch, false);
      }
    });
    ro.observe(mount);

    // Software WebGL GPU-completion fence pacing (from threejs/SKILL.md)
    const gl2 = isSoftwareGl ? (renderer.getContext() as WebGL2RenderingContext) : null;
    const afterDraw = (cb: () => void) => {
      if (!gl2 || typeof gl2.fenceSync !== 'function') {
        setTimeout(cb, 80);
        return;
      }
      const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl2.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl2.deleteSync(sync);
          return;
        }
        const res = sync ? gl2.clientWaitSync(sync, 0, 0) : gl2.ALREADY_SIGNALED;
        if (res === gl2.TIMEOUT_EXPIRED) {
          setTimeout(poll, 12);
        } else {
          if (sync) gl2.deleteSync(sync);
          setTimeout(cb, 32);
        }
      };
      setTimeout(poll, 0);
    };

    let disposed = false;
    let rafId = 0;
    let lastTime = performance.now();
    let hudSyncAccum = 0;

    const tick = () => {
      if (disposed || !sceneRefs.current) return;

      const now = performance.now();
      const maxFrameDt = isSoftwareGl ? 0.25 : 0.08;
      const rawDt = Math.max(0.001, Math.min((now - lastTime) / 1000, maxFrameDt));
      lastTime = now;

      const meta = simMetaRef.current;
      const rigs = sceneRefs.current.rigs;
      const states = rigs.map((r) => r.state);
      const curStatus = statusRef.current;

      // Decay shutter strobe flash cleanly
      if (meta.shutterFlash > 0) {
        meta.shutterFlash = Math.max(0, meta.shutterFlash - rawDt * 2.5);
        setShutterFlashAlpha(Number(meta.shutterFlash.toFixed(2)));
      }

      // Photo Finish Freeze Frame countdown (1.0s crisp shutter snapshot at the finish mirror)
      if (curStatus === 'photofreeze' && !pausedRef.current) {
        meta.photoFreezeRemainingSec -= rawDt;
        if (meta.photoFreezeRemainingSec <= 0) {
          statusRef.current = 'running';
          setStatus('running');
          setPhotoFinishBanner(null);
        }
      }

      // Compute dynamic pacing: slow-mo final meters before photo -> 1s mirror snapshot -> fast finish for trailing horses
      let leaderProgressNow = 0;
      if (states.length > 0) {
        let maxS = 0;
        for (let i = 0; i < states.length; i++) {
          if (states[i].s > maxS) maxS = states[i].s;
        }
        leaderProgressNow = THREE.MathUtils.clamp(maxS / TRACK_FINISH_S, 0, 1);
      }

      const simTimeScale =
        meta.photoFreezeTriggered
          ? 1.85 // Trailing horses gallop swiftly across the line after the finish photo
          : leaderProgressNow >= 0.89
            ? THREE.MathUtils.lerp(1.0, 0.42, THREE.MathUtils.smoothstep(leaderProgressNow, 0.89, 0.99))
            : 1.0;

      const effectiveDt =
        curStatus === 'photofreeze' || curStatus === 'replay5s'
          ? 0
          : pausedRef.current
            ? 0
            : rawDt * speedMultRef.current * simTimeScale;

      let leaderProgress = leaderProgressNow;
      let replayNormProgress = 0;

      if (curStatus === 'replay5s' && !pausedRef.current && meta.replayClip.length > 0) {
        meta.replayElapsedSec += rawDt;
        replayNormProgress = THREE.MathUtils.clamp(
          meta.replayElapsedSec / meta.replayDurationSec,
          0,
          1
        );
        const clipLen = meta.replayClip.length;
        const fFloat = replayNormProgress * (clipLen - 1);
        const idx0 = Math.min(clipLen - 1, Math.floor(fFloat));
        const idx1 = Math.min(clipLen - 1, idx0 + 1);
        const alpha = fFloat - idx0;
        const fr0 = meta.replayClip[idx0];
        const fr1 = meta.replayClip[idx1];
        leaderProgress = THREE.MathUtils.lerp(fr0.leaderProgress, fr1.leaderProgress, alpha);

        for (let rIdx = 0; rIdx < states.length; rIdx++) {
          const st = states[rIdx];
          const s0 = fr0.runners[rIdx];
          const s1 = fr1.runners[rIdx];
          if (s0 && s1) {
            st.s = THREE.MathUtils.lerp(s0.s, s1.s, alpha);
            st.lateral = THREE.MathUtils.lerp(s0.lateral, s1.lateral, alpha);
            st.speed = THREE.MathUtils.lerp(s0.speed, s1.speed, alpha);
            st.gallopPhase = THREE.MathUtils.lerp(s0.gallopPhase, s1.gallopPhase, alpha);
            st.leanAngle = THREE.MathUtils.lerp(s0.leanAngle, s1.leanAngle, alpha);
            st.rank = alpha < 0.5 ? s0.rank : s1.rank;
            st.finished = alpha < 0.5 ? s0.finished : s1.finished;
            st.marginLabel = alpha < 0.5 ? s0.marginLabel : s1.marginLabel;
          }
        }

        if (meta.replayElapsedSec >= meta.replayDurationSec) {
          statusRef.current = 'finished';
          setStatus('finished');
          setShowPostRaceModal(true);
        }
      } else if ((statusRef.current === 'running' || statusRef.current === 'finished') && effectiveDt > 0) {
        meta.elapsedRaceSec += effectiveDt;
        if (meta.gateOpenProgress < 1) {
          meta.gateOpenProgress = Math.min(1, meta.gateOpenProgress + effectiveDt * 4.5);
          const openAngle = meta.gateOpenProgress * 1.45;
          hippo.gateDoors.forEach((door, dIdx) => {
            door.rotation.y = dIdx % 2 === 0 ? -openAngle : openAngle;
          });
        }

        let remainingStep = effectiveDt;
        while (remainingStep > 0.0001) {
          const subDt = Math.min(remainingStep, 0.045);
          remainingStep -= subDt;
          const stepRes = stepRacePhysics(
            states,
            subDt,
            meta.elapsedRaceSec - remainingStep,
            distance,
            meta.trackWidth,
            meta.milestones
          );
          leaderProgress = stepRes.leaderProgress;
          if (stepRes.newCommentary) {
            setCommentary(stepRes.newCommentary);
          }
        }

        // Record circular ring buffer (~25Hz) of last ~7s for mandatory 5s closing replay
        if (
          statusRef.current === 'running' &&
          (meta.lastReplaySampleSec < 0 || meta.elapsedRaceSec - meta.lastReplaySampleSec >= 0.04)
        ) {
          meta.lastReplaySampleSec = meta.elapsedRaceSec;
          meta.replayFrames.push({
            elapsedSec: meta.elapsedRaceSec,
            leaderProgress,
            runners: states.map((st) => ({
              id: st.horse.id,
              s: st.s,
              lateral: st.lateral,
              speed: st.speed,
              gallopPhase: st.gallopPhase,
              leanAngle: st.leanAngle,
              rank: st.rank,
              finished: st.finished,
              marginLabel: st.marginLabel,
            })),
          });
          if (meta.replayFrames.length > 220) {
            meta.replayFrames.shift();
          }
        }

        // Photo Finish Freeze (1.0 second shutter moment at mirror) when first horse crosses finish wire!
        const anyFinished = states.some((s) => s.finished);
        if (anyFinished && !meta.photoFreezeTriggered) {
          meta.photoFreezeTriggered = true;
          meta.photoFreezeRemainingSec = 1.0;
          meta.shutterFlash = 0.92;
          setShutterFlashAlpha(0.92);
          statusRef.current = 'photofreeze';
          setStatus('photofreeze');
          raceAudio.playShutterClick();
          const rankedNow = [...states].sort((a, b) => a.rank - b.rank);
          const leaderS = rankedNow[0]?.s || TRACK_FINISH_S;
          const strip: PhotoFinishStripItem[] = rankedNow.slice(0, 6).map((st, idx) => {
            const distGapUnits = Math.max(0, leaderS - st.s);
            const approxSpeed = Math.max(14, st.speed || 19);
            const gapSec = idx === 0 ? 0 : Number((distGapUnits / approxSpeed).toFixed(2));
            const lengths = gapSec * 6.72;
            const marginText =
              idx === 0
                ? 'Ayna 1.'
                : lengths < 0.15
                  ? 'Burun'
                  : lengths < 0.35
                    ? 'Baş'
                    : lengths < 0.65
                      ? 'Boyun'
                      : lengths < 1.15
                        ? '1/2 Boy'
                        : `${lengths.toFixed(1)} Boy`;
            const metaInfo = runnerRanksLookupRef.current.get(st.horse.id);
            return {
              id: st.horse.id,
              startNumber: st.horse.startNumber,
              name: st.horse.name,
              color: st.color,
              rank: idx + 1,
              gapSec,
              marginLabel: marginText,
              bulletinRank: metaInfo?.bulletinRank,
              agfPct: metaInfo?.agfPct ?? st.horse.agfPercentage,
            };
          });
          setPhotoFinishStrip(strip);
          if (rankedNow[0]) {
            setPhotoFinishBanner(
              rankedNow[1]
                ? `AYNA FOTOFİNİŞ · 1. #${rankedNow[0].horse.startNumber} ${rankedNow[0].horse.name} | 2. #${rankedNow[1].horse.startNumber} ${rankedNow[1].horse.name} (${strip[1]?.marginLabel || ''})`
                : `AYNA FOTOFİNİŞ · 1. #${rankedNow[0].horse.startNumber} ${rankedNow[0].horse.name}`
            );
          }
        }

        // Once ALL horses cross finish, launch mandatory 5-second final-moments replay BEFORE results modal
        if (states.every((h) => h.finished) && !meta.finishBannerSent) {
          meta.finishBannerSent = true;
          raceAudio.playFinishChime();

          const rankedStates = [...states].sort((a, b) => a.rank - b.rank);
          const leaderState = rankedStates[0];
          const leaderMs = leaderState?.finishTimeMs || Math.round(meta.elapsedRaceSec * 1000);
          const expectedSimSec =
            TRACK_FINISH_S / (19.5 * Math.max(0.9, Math.min(1.12, 1550 / Math.max(1000, distance))));
          const winnerOfficialSec =
            estimatedTargetSec * Math.max(0.965, Math.min(1.035, leaderMs / 1000 / expectedSimSec));

          const sortedRows: SimulatedResultRow[] = rankedStates.map((st) => {
            const gapSimSec = Math.max(0, ((st.finishTimeMs || leaderMs) - leaderMs) / 1000);
            const lengths = gapSimSec * 6.72;
            const officialSec = st.rank === 1 ? winnerOfficialSec : winnerOfficialSec + lengths * 0.17;
            const metaInfo = runnerRanksLookupRef.current.get(st.horse.id);
            return {
              id: st.horse.id,
              startNumber: st.horse.startNumber,
              name: st.horse.name,
              jockey: st.horse.jockey,
              color: st.color,
              rank: st.rank,
              marginLabel: st.marginLabel,
              runningStyle: st.runningStyle,
              score: st.horse.predictionScore,
              agfPct: metaInfo?.agfPct ?? st.horse.agfPercentage,
              agfRank: metaInfo?.agfRank ?? st.horse.agfRank,
              bulletinRank: metaInfo?.bulletinRank,
              luckModifierPct: st.luckModifierPct,
              finishTimeMs: st.finishTimeMs,
              officialTimeStr: formatSecondsToTjkTime(officialSec),
            };
          });
          setFinalResults(sortedRows);
          setPhotoFinishStrip((prev) =>
            sortedRows.slice(0, 6).map((row, idx) => {
              const old = prev.find((p) => p.id === row.id);
              const gapSec =
                idx === 0
                  ? 0
                  : old
                    ? old.gapSec
                    : Number((Math.max(0, ((row.finishTimeMs || leaderMs) - leaderMs) / 1000)).toFixed(2));
              return {
                id: row.id,
                startNumber: row.startNumber,
                name: row.name,
                color: row.color,
                rank: row.rank,
                gapSec,
                marginLabel: row.rank === 1 ? 'Kazanan' : row.marginLabel,
                bulletinRank: row.bulletinRank,
                agfPct: row.agfPct || 0,
              };
            })
          );

          if (onRaceCompleteRef.current) {
            onRaceCompleteRef.current({
              raceKey: raceKey || `${hippodromeName}_${raceNumber}`,
              hippodromeName,
              city: city || hippodromeName,
              raceNumber,
              raceTime,
              distanceMeters: distance,
              surface,
              luckPct: luckPctRef.current,
              scenarioMode: scenarioModeRef.current,
              simulatedAt: Date.now(),
              rows: sortedRows,
            });
          }

          // Extract closing stretch-to-wire window (~last 3.0s around mirror finish) for 5-second replay
          const mirrorTimeSec = leaderMs / 1000;
          const windowStartSec = Math.max(0, mirrorTimeSec - 2.4);
          const windowEndSec = mirrorTimeSec + 0.85;
          const selectedFrames = meta.replayFrames.filter(
            (fr) => fr.elapsedSec >= windowStartSec && fr.elapsedSec <= windowEndSec
          );
          if (selectedFrames.length >= 2) {
            meta.replayClip = selectedFrames;
            meta.replayElapsedSec = 0;
            meta.replayDurationSec = 5.0;
            setReplayRemainingSec(5.0);
            statusRef.current = 'replay5s';
            setStatus('replay5s');
            setCommentary('Son anlar ağır çekim tekrar ekranında!');
          } else {
            statusRef.current = 'finished';
            setStatus('finished');
            setShowPostRaceModal(true);
          }
        }
      } else if (states.length > 0) {
        const leader = states.reduce((p, c) => (p.s > c.s ? p : c));
        leaderProgress = Math.min(1, leader.s / TRACK_FINISH_S);
      }

      // Update TV Camera OR OrbitControls BEFORE sprite-horse camera-facing billboard update
      let camLbl = 'Serbest Kamera';
      if (cameraModeRef.current === 'orbit' && statusRef.current !== 'photofreeze' && statusRef.current !== 'replay5s') {
        controls.update();
      } else {
        const tvOut = updateTVBroadcastCamera(
          camera,
          cameraModeRef.current,
          states,
          targetHorseIdRef.current,
          meta.trackWidth,
          leaderProgress,
          statusRef.current,
          rawDt,
          replayNormProgress
        );
        camLbl = tvOut.angleLabel;
      }

      // Sync 3D Horse Transforms + Realistic Anatomical Gallop + Dust Particles
      const activeHorseParticles: Array<{ x: number; z: number; tx: number; tz: number; speed: number }> = [];
      for (let i = 0; i < rigs.length; i++) {
        const { state: st, rig, horseProfile, focusRing, tagSprite } = rigs[i];
        const frame = getTrackFrame(st.s, st.lateral);
        rig.root.position.set(frame.x, 0, frame.z);
        // HorseMeshBuilder faces +X; align local +X along forward tangent (tx, tz)
        rig.root.rotation.y = Math.atan2(-frame.tz, frame.tx);

        const isWaitingGate = statusRef.current === 'countdown' || statusRef.current === 'idle';
        const inStretchAttack = !st.finished && leaderProgress > 0.65 && st.speed > 18.6;
        const speedKmh = isWaitingGate ? 0 : Math.min(76, st.speed * 3.15);

        let animState: HorseAnimState = 'cruise';
        if (isWaitingGate) {
          animState = 'gate_wait';
        } else if (st.s < 14) {
          animState = 'gate_break';
        } else if (st.finished) {
          animState = 'cruise';
        } else if (inStretchAttack) {
          animState = 'finish_drive';
        } else if (Math.abs(frame.curvature) > 0.005) {
          animState = 'corner';
        } else if (Math.abs(st.targetLateral - st.lateral) > 0.35) {
          animState = 'lane_shift';
        } else {
          animState = 'rhythm';
        }

        updateHorseRigAnimation(rig, {
          animState,
          stridePhase: st.gallopPhase,
          speedKmh,
          curvature: frame.curvature,
          jockeyLean: isWaitingGate ? 0.15 : Math.min(1, st.speed / 19.5),
          jockeyLookYaw: 0,
          jockeyCelebrate: st.finished && st.rank === 1 ? 1 : 0,
          isWet: false,
          legLength: horseProfile.morphology.legLength,
          bodyLength: horseProfile.morphology.bodyLength,
          elapsedSec: meta.elapsedRaceSec,
          whipSide: i % 2 === 0 ? 'right' : 'left',
        });
        rig.updateLod?.(camera);

        const isFocused = targetHorseIdRef.current === st.horse.id;
        const isStarred = starredSetRef.current.has(st.horse.id);
        focusRing.visible = isFocused || isStarred;
        tagSprite.visible =
          isFocused ||
          isStarred ||
          statusRef.current === 'photofreeze' ||
          statusRef.current === 'replay5s' ||
          (st.s < 8 ? st.rank === 1 : st.rank <= 3);

        if (effectiveDt > 0 && st.speed > 4) {
          activeHorseParticles.push({
            x: frame.x,
            z: frame.z,
            tx: frame.tx,
            tz: frame.tz,
            speed: st.speed,
          });
        }
      }

      if (effectiveDt > 0) {
        updateParticlesAndCrowd(hippo, effectiveDt, meta.elapsedRaceSec, leaderProgress, activeHorseParticles);
      }

      // Audio Loop
      const avgSpeed =
        states.length > 0
          ? states.reduce((sum, h) => sum + h.speed, 0) / states.length / 19.6
          : 0;
      raceAudio.updateLoop(
        statusRef.current === 'running' && !pausedRef.current,
        leaderProgress,
        avgSpeed
      );

      // Render 3D Frame
      renderer.render(scene, camera);

      // Throttle React HUD Telemetry Updates (~10 Hz)
      hudSyncAccum += rawDt;
      if (hudSyncAccum >= 0.1) {
        hudSyncAccum = 0;
        setCameraLabel(camLbl);
        if (statusRef.current === 'replay5s') {
          setReplayRemainingSec(
            Number(Math.max(0, meta.replayDurationSec - meta.replayElapsedSec).toFixed(1))
          );
        }
        if (statusRef.current === 'running' || statusRef.current === 'finished') {
          setLiveOfficialClockStr(formatSecondsToTjkTime(leaderProgress * estimatedTargetSec));
          setRemainingMeters(Math.max(0, Math.round(distance * (1 - leaderProgress))));
          const sortedTop: SimulatedResultRow[] = [...states]
            .sort((a, b) => a.rank - b.rank)
            .map((st) => {
              const metaInfo = runnerRanksLookupRef.current.get(st.horse.id);
              return {
                id: st.horse.id,
                startNumber: st.horse.startNumber,
                name: st.horse.name,
                jockey: st.horse.jockey,
                color: st.color,
                rank: st.rank,
                marginLabel: st.marginLabel,
                runningStyle: st.runningStyle,
                score: st.horse.predictionScore,
                agfPct: metaInfo?.agfPct ?? st.horse.agfPercentage,
                agfRank: metaInfo?.agfRank ?? st.horse.agfRank,
                bulletinRank: metaInfo?.bulletinRank,
                luckModifierPct: st.luckModifierPct,
                finishTimeMs: st.finishTimeMs,
                officialTimeStr: '-',
              };
            });
          setLeaderRows(sortedTop);
          setRadarDots(
            states.map((st) => {
              const f = getTrackFrame(st.s, st.lateral);
              const pt = projectRadarPoint(f.x, f.z);
              return {
                id: st.horse.id,
                startNumber: st.horse.startNumber,
                color: st.color,
                x: pt.x,
                y: pt.y,
                rank: st.rank,
              };
            })
          );
        }
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      clearAutoTimers();
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      raceAudio.stopAll();

      if (sceneRefs.current) {
        sceneRefs.current.rigs.forEach((entry) => {
          entry.rig.dispose();
          entry.disposables.forEach((d) => d.dispose());
        });
        sceneRefs.current.hippo.disposables.forEach((d) => d.dispose());
      }
      controls.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      sceneRefs.current = null;
    };
  }, [
    city,
    distance,
    estimatedTargetSec,
    hippodromeName,
    launchRace,
    raceKey,
    raceNumber,
    raceTime,
    resetAndSpawnRunners,
    surface,
  ]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    raceAudio.setMuted(next);
  };

  const toggleFullscreen = () => {
    if (isFullscreen) {
      tryExitFullscreenAndUnlock();
    } else {
      tryEnterFullscreenAndLandscape(rootRef.current);
    }
  };

  const toggleTargetHorse = (id: string) => {
    setTargetHorseId((prev) => (prev === id ? null : id));
  };

  const cycleSpeed = () => {
    setSpeedMult((prev) => (prev === 1 ? 2 : prev === 2 ? 0.5 : 1));
  };

  const top6Live = leaderRows.slice(0, 6);
  const appTop4Map = useMemo(() => {
    const sorted = [...horses]
      .filter((h) => !h.scratched)
      .sort((a, b) => b.predictionScore - a.predictionScore)
      .slice(0, 4);
    const map = new Map<string, number>();
    sorted.forEach((h, i) => map.set(h.id, i + 1));
    return map;
  }, [horses]);
  const isTurfTrack = /çim|cim/i.test(surface);
  const postRaceDisplayed = showAllPostResults ? finalResults : finalResults.slice(0, 6);

  const stageStyle: React.CSSProperties = forceCssLandscape
    ? {
        position: 'fixed',
        top: '50%',
        left: '50%',
        width: '100dvh',
        height: '100vw',
        transform: 'translate(-50%, -50%) rotate(90deg)',
        transformOrigin: 'center center',
      }
    : {
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
      };

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-50 bg-slate-950 text-white select-none overflow-hidden font-sans"
      style={{ position: 'fixed', inset: 0, width: '100vw', height: '100dvh' }}
    >
      {/* Orientation-Adaptive Broadcast Stage (Automatically Rotates Horizontal on Mobile Portrait) */}
      <div
        className="overflow-hidden bg-slate-950"
        style={stageStyle}
        data-landscape-rotated={forceCssLandscape ? 'true' : 'false'}
      >
        {/* 3D WebGL Canvas Mount */}
        <div
          ref={mountRef}
          className={`absolute inset-0 w-full h-full ${
            cameraMode === 'orbit' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
          }`}
        />

        {webglLost && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/90 p-6 text-center">
            <div className="max-w-sm space-y-2 rounded-xl border border-white/15 bg-slate-900 p-5">
              <div className="font-display text-sm font-bold text-white">3D Görüntü Bağlantısı Durakladı</div>
              <p className="text-xs text-slate-300">
                WebGL bağlamı yenileniyor. Koşu sonuçlarını ve olasılıkları bülten ekranından da inceleyebilirsiniz.
              </p>
            </div>
          </div>
        )}

        {/* Compact Non-Blocking Mirror Photo-Finish Moment (1.0s at mirror line) */}
        {status === 'photofreeze' && (
          <div className="absolute inset-0 z-10 pointer-events-none flex flex-col items-center justify-start pt-14 sm:pt-16 px-3">
            <div
              className="absolute top-0 bottom-0 right-[18%] w-[2.5px]"
              style={{
                background:
                  'repeating-linear-gradient(to bottom, #ef4444 0px, #ef4444 10px, rgba(255,255,255,0.6) 10px, rgba(255,255,255,0.6) 14px)',
                boxShadow: '0 0 12px rgba(239,68,68,0.85)',
              }}
            />

            <div
              className="w-full max-w-md rounded-xl border border-rose-400/50 shadow-2xl overflow-hidden"
              style={{ backgroundColor: 'rgba(10, 15, 30, 0.90)' }}
            >
              <div className="px-3 py-1 bg-gradient-to-r from-rose-700 via-red-600 to-rose-700 flex items-center justify-between text-[10px] sm:text-xs font-extrabold tracking-wide">
                <span className="flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5" />
                  <span>AYNA FOTOFİNİŞ ÇEKİMİ</span>
                </span>
                <span className="font-mono text-amber-200 tabular-nums">{liveOfficialClockStr}</span>
              </div>
              {photoFinishBanner && (
                <div className="px-3 py-1.5 text-[11px] font-bold text-slate-100 truncate">
                  {photoFinishBanner}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 5-Second Final-Moments Replay Overlay Banner (plays before Results modal) */}
        {status === 'replay5s' && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-30 pointer-events-auto flex items-center gap-2 rounded-xl border border-amber-400/45 px-3 py-1.5 shadow-xl" style={{ backgroundColor: 'rgba(10, 15, 30, 0.92)' }}>
            <span className="font-display text-[11px] sm:text-xs font-extrabold text-amber-300 whitespace-nowrap">
              SON ANLAR TEKRARI · {replayRemainingSec.toFixed(1)}s
            </span>
            <button
              type="button"
              onClick={() => {
                statusRef.current = 'finished';
                setStatus('finished');
                setShowPostRaceModal(true);
              }}
              className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold whitespace-nowrap transition"
            >
              Sonuçlara Geç →
            </button>
          </div>
        )}

        {/* Camera Shutter White Flash Overlay */}
        {shutterFlashAlpha > 0.02 && (
          <div
            className="absolute inset-0 z-30 pointer-events-none"
            style={{ backgroundColor: `rgba(255, 255, 255, ${shutterFlashAlpha})` }}
          />
        )}

        {/* TOP COMPACT BAR + LIVE 2D PİST HARİTASI RADAR */}
        <div className="absolute top-2 left-2 right-2 z-20 flex items-start justify-between gap-2 pointer-events-none">
          {!hudHidden && (
            <div className="flex flex-col items-start gap-1.5 pointer-events-auto max-w-[58%] sm:max-w-none">
              <div
                className="rounded-lg border border-white/15 px-2.5 py-1 flex items-center gap-1.5 text-[10.5px] sm:text-xs shadow-lg overflow-hidden"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.84)' }}
              >
                <span className="font-display font-bold text-white truncate">
                  {hippodromeName} {raceNumber}.K
                </span>
                <span className="text-slate-400 hidden sm:inline">·</span>
                <span className="text-slate-300 hidden sm:inline whitespace-nowrap">
                  {distance}m {surface}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-mono font-bold text-emerald-400 tabular-nums whitespace-nowrap">
                  {liveOfficialClockStr}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-mono font-semibold text-amber-300 tabular-nums whitespace-nowrap">
                  {remainingMeters}m
                </span>
              </div>

              {/* Scenario Mode Switcher + Honest 3D Disclaimer */}
              <div
                className="rounded-lg border border-white/15 px-1.5 py-1 flex flex-wrap items-center gap-1 text-[9.5px] shadow-md"
                style={{ backgroundColor: 'rgba(10, 15, 28, 0.80)' }}
              >
                {(
                  [
                    { id: 'En Olası Senaryo', short: 'En Olası' },
                    { id: 'Tek Senaryo', short: 'Tek Senaryo' },
                    { id: 'Rastgele Çekim', short: 'Rastgele' },
                  ] as Array<{ id: SimScenarioMode; short: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      scenarioModeRef.current = m.id;
                      setScenarioMode(m.id);
                      launchRace(true);
                    }}
                    className={`px-2 py-0.5 rounded font-semibold whitespace-nowrap transition ${
                      scenarioMode === m.id
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {m.short}
                  </button>
                ))}
                <span className="hidden md:inline text-slate-400 pl-1 whitespace-nowrap">
                  · Temsili 3D senaryo · Simüle süre
                </span>
              </div>

              {/* LIVE 2D PİST HARİTASI (TRACK RADAR) */}
              <div
                className="rounded-lg border border-white/15 px-1.5 py-1 shadow-lg w-[144px] sm:w-[178px]"
                style={{ backgroundColor: 'rgba(10, 15, 28, 0.78)' }}
                aria-label="Canlı Pist Haritası"
              >
                <div className="flex items-center justify-between text-[8.5px] font-bold text-slate-300 px-0.5 mb-0.5">
                  <span className="text-emerald-300">PİST HARİTASI</span>
                  <span className="font-mono text-amber-300 tabular-nums">
                    {remainingMeters > 0 ? `${remainingMeters}m kaldı` : 'FİNİŞ'}
                  </span>
                </div>
                <svg viewBox="0 0 180 72" className="w-full h-[46px] sm:h-[58px] overflow-visible">
                  {/* Track outer turf/dirt base ribbon */}
                  <path
                    d={RADAR_GEOM.trackPath}
                    fill="none"
                    stroke={isTurfTrack ? '#15803d' : '#a17546'}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.78}
                  />
                  {/* Inner rail highlight */}
                  <path
                    d={RADAR_GEOM.trackPath}
                    fill="none"
                    stroke="rgba(255,255,255,0.28)"
                    strokeWidth="1.2"
                    strokeDasharray="3 3"
                  />
                  {/* Start line */}
                  <line
                    x1={RADAR_GEOM.startLine.x1}
                    y1={RADAR_GEOM.startLine.y1}
                    x2={RADAR_GEOM.startLine.x2}
                    y2={RADAR_GEOM.startLine.y2}
                    stroke="#22c55e"
                    strokeWidth="2.2"
                  />
                  {/* Finish line */}
                  <line
                    x1={RADAR_GEOM.finishLine.x1}
                    y1={RADAR_GEOM.finishLine.y1}
                    x2={RADAR_GEOM.finishLine.x2}
                    y2={RADAR_GEOM.finishLine.y2}
                    stroke="#ef4444"
                    strokeWidth="2.5"
                  />
                  {/* Live horse dots */}
                  {radarDots.map((dot) => {
                    const isLeader = dot.rank === 1;
                    const isFocused = targetHorseId === dot.id;
                    return (
                      <g key={`radar-${dot.id}`}>
                        {(isLeader || isFocused) && (
                          <circle
                            cx={dot.x}
                            cy={dot.y}
                            r={isFocused ? 6 : 5}
                            fill="none"
                            stroke={isFocused ? '#fbbf24' : '#ffffff'}
                            strokeWidth="1.2"
                          />
                        )}
                        <circle
                          cx={dot.x}
                          cy={dot.y}
                          r={isLeader ? 3.5 : 2.6}
                          fill={dot.color}
                          stroke="#0f172a"
                          strokeWidth="0.9"
                        />
                        {isLeader && (
                          <text
                            x={dot.x}
                            y={dot.y - 5.5}
                            textAnchor="middle"
                            fill="#fde047"
                            fontSize="7"
                            fontWeight="800"
                            fontFamily="monospace"
                          >
                            #{dot.startNumber}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          )}

          <div className="pointer-events-auto flex items-center gap-1.5 ml-auto">
            {!hudHidden && status === 'finished' && finalResults.length > 0 && (
              <div
                className="rounded-lg border border-amber-400/40 px-2.5 py-1 flex items-center gap-1.5 text-[11px] sm:text-xs shadow-lg"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.90)' }}
              >
                <span className="font-bold text-amber-300 whitespace-nowrap truncate max-w-[120px] sm:max-w-none">
                  1. #{finalResults[0].startNumber} {finalResults[0].name}
                </span>
                <button
                  onClick={() => setShowPostRaceModal(true)}
                  className="px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 font-semibold transition whitespace-nowrap"
                >
                  Sonuçlar
                </button>
                <button
                  onClick={() => launchRace(true)}
                  className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition whitespace-nowrap"
                >
                  Tekrar
                </button>
              </div>
            )}

            {!hudHidden && isMobileScreen && isPortrait && (
              <button
                onClick={() => {
                  setManualLandscapeOverride((p) => !p);
                }}
                className="rounded-lg border border-white/20 px-2 py-1 text-[10px] font-semibold text-slate-200 flex items-center gap-1 whitespace-nowrap"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.86)' }}
                title={forceCssLandscape ? 'Dikey moda geç' : 'Yatay moda geç'}
              >
                <RotateCw className="w-3 h-3" strokeWidth={2.2} />
                <span>{forceCssLandscape ? 'Dikey' : 'Yatay'}</span>
              </button>
            )}

            {hudHidden && (
              <button
                onClick={() => setHudHidden(false)}
                className="w-8 h-8 rounded-full border border-white/20 flex items-center justify-center text-white/80 hover:text-white transition"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
                title="Şeridi Göster (H)"
                aria-label="Şeridi Göster"
              >
                <Eye className="w-4 h-4" strokeWidth={2.2} />
              </button>
            )}

            <button
              onClick={handleClose}
              className="w-8 h-8 rounded-full border border-white/20 flex items-center justify-center text-white hover:bg-rose-600 hover:border-rose-500 transition shadow-lg"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.84)' }}
              title="Bültene Dön (ESC)"
              aria-label="Bültene Dön"
            >
              <X className="w-4 h-4" strokeWidth={2.4} />
            </button>
          </div>
        </div>

        {/* POST-RACE FULL RESULTS OVERLAY: İLK 6 + FOTOFİNİŞ + BÜLTEN TAHMİNİ & AGF + "BÜLTENE DÖN" */}
        {showPostRaceModal && status === 'finished' && finalResults.length > 0 && (
          <div className="absolute inset-0 z-40 flex items-center justify-center p-2 sm:p-4 bg-slate-950/88 pointer-events-auto">
            <div
              className="w-full max-w-2xl max-h-[95%] rounded-2xl border border-white/15 shadow-2xl overflow-hidden flex flex-col"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.98)' }}
            >
              {/* Compact Modal Header */}
              <div className="px-3 py-2 bg-slate-900 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                    <Trophy className="w-4 h-4" strokeWidth={2.3} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-xs sm:text-sm font-extrabold text-white truncate">
                      Koşu Sonuçları (İlk {postRaceDisplayed.length}) · {hippodromeName} {raceNumber}. Koşu
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {distance}m {surface} · Temsili 3D senaryo ({scenarioMode}) · Simüle süre: {finalResults[0].officialTimeStr} — model olasılıklarını değiştirmez
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setShowPostRaceModal(false)}
                  className="text-[11px] font-semibold text-slate-300 hover:text-white px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 transition shrink-0"
                >
                  Pisti Gör
                </button>
              </div>

              {/* Body: Mini Fotofiniş Bar + Compact İlk 6 Table */}
              <div className="overflow-y-auto flex-1 p-2.5 sm:p-3 space-y-2">
                {/* Compact Photo Finish Wire Bar */}
                {photoFinishStrip.length > 1 && (
                  <div className="rounded-xl border border-rose-500/35 bg-slate-950/80 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] overflow-x-auto no-scrollbar">
                    <span className="inline-flex items-center gap-1 font-extrabold text-rose-400 shrink-0">
                      <Flag className="w-3 h-3" />
                      <span>FOTOFİNİŞ:</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {photoFinishStrip.slice(0, 4).map((pf) => (
                        <span key={`mod-pf-${pf.id}`} className="inline-flex items-center gap-1 font-mono text-slate-200">
                          <span className={pf.rank === 1 ? 'text-amber-300 font-extrabold' : 'text-slate-400 font-bold'}>
                            {pf.rank}.
                          </span>
                          <span className="font-bold">#{pf.startNumber}</span>
                          <span className="text-slate-400">
                            ({pf.rank === 1 ? '0.00s' : `+${pf.gapSec.toFixed(2)}s`})
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Top-6 Results Table with Bülten Tahmini & AGF */}
                <div className="rounded-xl border border-white/10 overflow-hidden bg-slate-900/70">
                  <table className="w-full text-[11px] sm:text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-800/80 text-[10px] text-slate-300 border-b border-white/10">
                        <th className="py-1.5 px-2 font-bold">Sıra</th>
                        <th className="py-1.5 px-2 font-bold">Safkan / Jokey</th>
                        <th className="py-1.5 px-2 font-bold text-center whitespace-nowrap">Bülten Tahmini</th>
                        <th className="py-1.5 px-2 font-bold text-right whitespace-nowrap">AGF</th>
                        <th className="py-1.5 px-2 font-bold text-right whitespace-nowrap">Fark / Derece</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {postRaceDisplayed.map((res, rIdx) => {
                        const predRank = res.bulletinRank ?? appTop4Map.get(res.id);
                        const isStarred = starredSet.has(res.id);
                        const agfVal = res.agfPct || 0;
                        return (
                          <tr
                            key={`post-${res.id}-${res.startNumber}-${rIdx}`}
                            className={res.rank === 1 ? 'bg-emerald-950/40' : ''}
                          >
                            <td className="py-1 px-2">
                              <span
                                className={`w-5 h-5 sm:w-6 sm:h-6 rounded-md font-mono text-[10px] sm:text-[11px] font-extrabold inline-flex items-center justify-center ${
                                  res.rank === 1
                                    ? 'bg-amber-400 text-slate-950'
                                    : res.rank === 2
                                      ? 'bg-slate-200 text-slate-900'
                                      : res.rank === 3
                                        ? 'bg-amber-700 text-white'
                                        : 'bg-slate-800 text-slate-300'
                                }`}
                              >
                                {res.rank}.
                              </span>
                            </td>
                            <td className="py-1 px-2 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="w-1.5 h-3.5 rounded-xs shrink-0"
                                  style={{ backgroundColor: res.color }}
                                />
                                <span className="font-mono font-bold text-amber-300 shrink-0">
                                  #{res.startNumber}
                                </span>
                                {isStarred && (
                                  <Star className="w-3 h-3 text-amber-400 shrink-0" fill="currentColor" strokeWidth={2} />
                                )}
                                <span className="font-bold text-white truncate max-w-[100px] sm:max-w-[170px]">
                                  {res.name}
                                </span>
                              </div>
                              <div className="text-[9.5px] text-slate-400 truncate pl-3">
                                {res.jockey}
                              </div>
                            </td>
                            <td className="py-1 px-2 text-center whitespace-nowrap font-mono tabular-nums">
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                  predRank === 1
                                    ? 'bg-emerald-600/85 text-white'
                                    : predRank && predRank <= 3
                                      ? 'bg-blue-600/75 text-white'
                                      : predRank === 4
                                        ? 'bg-amber-600/75 text-white'
                                        : 'bg-slate-800 text-slate-300'
                                }`}
                              >
                                <span>{predRank ? `T${predRank}` : '-'}</span>
                                <span className="text-[9px] opacity-85">({Math.round(res.score)}p)</span>
                              </span>
                            </td>
                            <td className="py-1 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-[10.5px] font-bold text-emerald-300">
                                {agfVal > 0 ? `%${agfVal.toFixed(1)}` : '-'}
                              </div>
                              {res.agfRank ? (
                                <div className="text-[9px] text-slate-400">AGF {res.agfRank}.</div>
                              ) : null}
                            </td>
                            <td className="py-1 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-[10.5px] font-bold text-slate-100">
                                {res.rank === 1 ? 'Kazanan' : res.marginLabel}
                              </div>
                              <div className="text-[9.5px] text-slate-400">{res.officialTimeStr}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-3 py-2 bg-slate-900 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
                {finalResults.length > 6 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllPostResults((prev) => !prev)}
                    className="min-h-[32px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-300 transition"
                  >
                    {showAllPostResults ? 'İlk 6’ya Daralt' : `Tüm Sıralama (${finalResults.length})`}
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => launchRace(true)}
                    className="min-h-[34px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-xs font-bold text-slate-100 inline-flex items-center gap-1.5 transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.2} />
                    <span>Tekrar Koş</span>
                  </button>
                  <button
                    onClick={handleClose}
                    className="min-h-[34px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-extrabold text-white inline-flex items-center gap-1.5 shadow-lg transition"
                  >
                    <ArrowLeft className="w-4 h-4" strokeWidth={2.3} />
                    <span>Bültene Dön</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* OPTIONAL COMPACT FINISH DRAWER (legacy toggle if user hides post-race modal) */}
        {showFinishList && finalResults.length > 0 && !showPostRaceModal && (
          <div
            className="absolute top-12 right-2.5 z-30 w-72 sm:w-80 max-h-[65%] rounded-xl border border-white/15 shadow-2xl overflow-hidden flex flex-col pointer-events-auto"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.94)' }}
          >
            <div className="px-3 py-2 bg-slate-800 border-b border-white/10 flex items-center justify-between text-xs font-bold">
              <span>Simülasyon Sıralaması (Şans ±%{luckPct})</span>
              <button
                onClick={() => setShowFinishList(false)}
                className="text-slate-400 hover:text-white p-0.5 rounded"
                aria-label="Sıralamayı Kapat"
              >
                <X className="w-3.5 h-3.5" strokeWidth={2.2} />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-white/10 p-1.5">
              {finalResults.map((res, rIdx) => (
                <div
                  key={`drawer-${res.id}-${res.startNumber}-${rIdx}`}
                  className="py-1.5 px-2 flex items-center justify-between text-xs gap-2"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-5 font-mono font-bold text-amber-300 shrink-0">{res.rank}.</span>
                    <span
                      className="w-2 h-3.5 rounded-xs shrink-0"
                      style={{ backgroundColor: res.color }}
                    />
                    <span className="font-mono text-slate-400 shrink-0">#{res.startNumber}</span>
                    {starredSet.has(res.id) && (
                      <Star className="w-3 h-3 text-amber-400 shrink-0" fill="currentColor" strokeWidth={2} />
                    )}
                    <span className="font-semibold text-white truncate">{res.name}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-300 tabular-nums shrink-0">
                    {res.rank === 1 ? res.officialTimeStr : res.marginLabel}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SLIM BOTTOM OVERLAY STACK: Ultra-compact spiker + Top-6 ranking + Mini control dock */}
        {!hudHidden && (
          <div className="absolute bottom-1 left-1.5 right-1.5 z-20 flex flex-col items-center gap-0.5 pointer-events-none">
            {/* Ultra-slim single-line spiker subtitle */}
            <div
              className="px-2 py-0.5 rounded-full border border-white/10 text-[9.5px] sm:text-[10.5px] text-slate-100 max-w-[90%] truncate shadow leading-tight"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.72)' }}
            >
              <span className="text-rose-400 font-bold mr-1">{cameraLabel}</span>
              <span className="text-slate-400 mr-1">·</span>
              <span>{commentary}</span>
            </div>

            {/* SLIM BOTTOM TOP-6 RIGHT-TO-LEFT LIVE RANKING STRIP */}
            {top6Live.length > 0 && (
              <div
                className="pointer-events-auto w-fit max-w-full rounded-md border border-white/12 px-1 py-0.5 shadow-md overflow-x-auto no-scrollbar"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
                aria-label="İlk 6 Sıralama (Sağdan Sola)"
              >
                <div className="flex flex-row-reverse items-center justify-start gap-0.5 sm:gap-1 min-w-max">
                  {top6Live.map((row, rIdx) => {
                    const isFocused = targetHorseId === row.id;
                    const isStarred = starredSet.has(row.id);
                    const compactMargin = row.marginLabel.replace(/\s*Boy/i, 'B');
                    return (
                      <button
                        key={`top6-${row.id}-${row.startNumber}-${rIdx}`}
                        onClick={() => toggleTargetHorse(row.id)}
                        className={`h-5 sm:h-6 px-1 sm:px-1.5 rounded flex items-center gap-0.5 sm:gap-1 text-[8.5px] sm:text-[10px] transition shrink-0 border ${
                          isFocused
                            ? 'bg-amber-500/30 border-amber-400 text-white'
                            : isStarred
                              ? 'bg-amber-400/10 border-amber-400/35 text-white hover:bg-amber-400/20'
                              : 'bg-slate-800/90 border-white/10 text-slate-100 hover:bg-slate-700'
                        }`}
                        title={`#${row.startNumber} ${row.name} (${row.marginLabel}) — Kamerayı kilitle`}
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded-xs font-mono text-[8px] sm:text-[9.5px] font-extrabold flex items-center justify-center shrink-0 ${
                            row.rank === 1
                              ? 'bg-amber-400 text-slate-950'
                              : row.rank === 2
                                ? 'bg-slate-200 text-slate-900'
                                : row.rank === 3
                                  ? 'bg-amber-700 text-white'
                                  : 'bg-slate-700 text-slate-200'
                          }`}
                        >
                          {row.rank}
                        </span>
                        <span
                          className="w-1 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="font-mono font-bold text-slate-300">#{row.startNumber}</span>
                        {isStarred && (
                          <Star
                            className="w-2.5 h-2.5 text-amber-400 shrink-0"
                            fill="currentColor"
                            strokeWidth={2}
                          />
                        )}
                        <span className="font-semibold max-w-[32px] sm:max-w-[60px] truncate">
                          {row.name}
                        </span>
                        <span className="font-mono text-[8px] sm:text-[9.5px] text-amber-300 tabular-nums">
                          {row.rank === 1 ? 'Ldr' : compactMargin}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ULTRA-COMPACT MEDIA-PLAYER ICON STRIP */}
            <div
              className="pointer-events-auto rounded-full border border-white/15 px-1.5 py-0.5 shadow-lg flex items-center gap-0.5 overflow-x-auto no-scrollbar max-w-full"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.80)' }}
            >
              <button
                onClick={() => {
                  if (status === 'finished' || status === 'idle') {
                    launchRace(status === 'finished');
                  } else {
                    setIsPaused((p) => !p);
                  }
                }}
                className="w-6 h-6 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shrink-0 transition"
                title={isPaused || status === 'finished' ? 'Oynat / Başlat' : 'Duraklat'}
                aria-label={isPaused ? 'Oynat' : 'Duraklat'}
              >
                {isPaused || status === 'finished' || status === 'idle' ? (
                  <Play className="w-3 h-3 ml-0.5" fill="currentColor" strokeWidth={2} />
                ) : (
                  <Pause className="w-3 h-3" fill="currentColor" strokeWidth={2} />
                )}
              </button>

              <button
                onClick={() => launchRace(true)}
                className="w-6 h-6 rounded-full hover:bg-white/10 text-slate-200 flex items-center justify-center shrink-0 transition"
                title="Yeniden Başlat"
                aria-label="Yeniden Başlat"
              >
                <RotateCcw className="w-3 h-3" strokeWidth={2.2} />
              </button>

              <button
                onClick={cycleSpeed}
                className="h-5 px-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 transition"
                title="Hızı Değiştir (0.5x / 1x / 2x)"
              >
                {speedMult}x
              </button>

              <span className="w-px h-3.5 bg-white/15 mx-0.5 shrink-0" />

              {(
                [
                  {
                    id: 'auto',
                    title: 'TV Otomatik Yönetmen',
                    icon: <Tv className="w-3 h-3" strokeWidth={2.1} />,
                  },
                  {
                    id: 'jockey4',
                    title: '4. Jokey Gözü',
                    icon: <User className="w-3 h-3" strokeWidth={2.1} />,
                  },
                  {
                    id: 'drone',
                    title: 'Drone Ekranı',
                    icon: <Plane className="w-3 h-3" strokeWidth={2.1} />,
                  },
                  {
                    id: 'helicopter',
                    title: 'Helikopter',
                    icon: <Compass className="w-3 h-3" strokeWidth={2.1} />,
                  },
                  {
                    id: 'rail',
                    title: 'Yakın Telefoto',
                    icon: <Video className="w-3 h-3" strokeWidth={2.1} />,
                  },
                  {
                    id: 'chase',
                    title: 'Lider Takip',
                    icon: <Navigation className="w-3 h-3" strokeWidth={2.1} />,
                  },
                  {
                    id: 'finish',
                    title: 'Foto Finiş',
                    icon: <Flag className="w-3 h-3" strokeWidth={2.1} />,
                  },
                  {
                    id: 'orbit',
                    title: 'Serbest 3D Orbit',
                    icon: <Globe className="w-3 h-3" strokeWidth={2.1} />,
                  },
                ] as Array<{ id: CameraMode; title: string; icon: React.ReactNode }>
              ).map((cam) => (
                <button
                  key={cam.id}
                  onClick={() => setCameraMode(cam.id)}
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition ${
                    cameraMode === cam.id
                      ? 'bg-white text-slate-950'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                  title={cam.title}
                  aria-label={cam.title}
                >
                  {cam.icon}
                </button>
              ))}

              <span className="w-px h-3.5 bg-white/15 mx-0.5 shrink-0" />

              {(
                [
                  {
                    id: 'day',
                    title: 'Gündüz',
                    icon: <Sun className="w-3 h-3" strokeWidth={2.1} />,
                  },
                  {
                    id: 'sunset',
                    title: 'Akşam',
                    icon: <Sunset className="w-3 h-3" strokeWidth={2.1} />,
                  },
                  {
                    id: 'night',
                    title: 'Gece',
                    icon: <Moon className="w-3 h-3" strokeWidth={2.1} />,
                  },
                ] as Array<{ id: LightingPreset; title: string; icon: React.ReactNode }>
              ).map((lt) => (
                <button
                  key={lt.id}
                  onClick={() => setLighting(lt.id)}
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition ${
                    lighting === lt.id
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                  title={lt.title}
                  aria-label={lt.title}
                >
                  {lt.icon}
                </button>
              ))}

              <span className="w-px h-3.5 bg-white/15 mx-0.5 shrink-0" />

              <button
                onClick={toggleMute}
                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition ${
                  muted ? 'text-slate-400 hover:bg-white/10' : 'text-emerald-400 hover:bg-white/10'
                }`}
                title={muted ? 'Sesi Aç' : 'Sesi Kapat'}
                aria-label={muted ? 'Sesi Aç' : 'Sesi Kapat'}
              >
                {muted ? (
                  <VolumeX className="w-3 h-3" strokeWidth={2.1} />
                ) : (
                  <Volume2 className="w-3 h-3" strokeWidth={2.1} />
                )}
              </button>

              <button
                onClick={toggleFullscreen}
                className="w-6 h-6 rounded-full text-slate-300 hover:bg-white/10 hover:text-white flex items-center justify-center shrink-0 transition"
                title={isFullscreen ? 'Tam Ekrandan Çık' : 'Tam Ekran'}
                aria-label="Tam Ekran"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3 h-3" strokeWidth={2.1} />
                ) : (
                  <Maximize2 className="w-3 h-3" strokeWidth={2.1} />
                )}
              </button>

              <button
                onClick={() => setHudHidden(true)}
                className="w-6 h-6 rounded-full text-slate-300 hover:bg-white/10 hover:text-white flex items-center justify-center shrink-0 transition"
                title="Şeridi Gizle (H)"
                aria-label="Şeridi Gizle"
              >
                <EyeOff className="w-3 h-3" strokeWidth={2.1} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Race3D;