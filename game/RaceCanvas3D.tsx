import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { HIPPODROMES, HORSES, JOCKEYS } from '../data/roster';
import {
  AiCommentaryPack,
  SpatialAudioEngine,
  unlockSharedAudioContext,
} from '../engine/AudioEngine';
import { getInMemoryGeminiApiKey } from '../services/sessionSecrets';
import { CameraDirector } from '../engine/CameraDirector';
import {
  cloneDerbiHorseModel,
  loadDerbiHorseTemplate,
  LoadedDerbiHorseTemplate,
} from '../engine/DerbiAssetLoader';
import { DerbiHorseController, HorseControlState } from '../engine/DerbiHorseController';
import { GlbRecolorController, setupRecolor } from '../engine/GlbHorseRecolor';
import { RaceController } from '../engine/RaceController';
import { buildHippodromeScene, HippodromeSceneBundle } from '../engine/HippodromeSceneBuilder';
import {
  buildHorseRig,
  HorseRig,
  updateHorseRigAnimation,
} from '../engine/HorseMeshBuilder';
import {
  FIXED_DT,
  RaceConfig,
  RaceSimulationEngine,
} from '../engine/RaceSimulationEngine';
import { TrackGeometryEngine } from '../engine/TrackGeometryEngine';
import { detectWebGLCapabilities } from '../engine/WebGLCaps';
import {
  CameraMode,
  CommentaryEvent,
  DynamicWeatherEventType,
  GameSettings,
  HorseSimState,
  PhotoFinishEntry,
  PlayerInputState,
  RaceResultSummary,
  SavedRaceReplay,
  StartGateState,
} from '../types/game';

export interface HudSnapshot {
  phase: 'countdown' | 'racing' | 'cooldown' | 'finished' | 'replay';
  countdownSec: number;
  cooldownRemainingSec: number;
  raceTimeSec: number;
  rank: number;
  totalRunners: number;
  speedKmh: number;
  remainingMeters: number;
  distanceMeters: number;
  gapToLeaderSec: number;
  stamina: number;
  harmony: number;
  rhythmProgress: number;
  rhythmLastQuality: HorseSimState['rhythm']['lastQuality'];
  rhythmStreak: number;
  rhythmAttempts: number;
  sprintCharges: number;
  sprintRegenFrac: number;
  isSprinting: boolean;
  isPushing?: boolean;
  balanceLevel: number;
  balanceGreenMin: number;
  balanceGreenMax: number;
  inBalanceGreen: boolean;
  cornerPoise: number;
  postCornerRushReady: boolean;
  postCornerRushActive: boolean;
  whipSide: 'left' | 'right';
  sameSideWhipWarn: boolean;
  tiredDriftDir: number;
  specialFinalAvailable: boolean;
  draftingActive: boolean;
  blockedAhead: boolean;
  curvature: number;
  laneAdvice?: 'inside_open' | 'outside_open' | null;
  cameraMode: CameraMode;
  tvAngleLabel?: string;
  minimapOutline: { x: number; z: number }[];
  runners: {
    id: string;
    name: string;
    rank: number;
    x: number;
    z: number;
    isPlayer: boolean;
    silkColor: string;
  }[];
  replayProgressFrac: number;
  isSlowMoReplay: boolean;
  replayPaused: boolean;
  replaySpeed: number;
  replayScope: 'last200m' | 'full';
  replayFocus: 'player' | 'leader';
  weatherEventType?: DynamicWeatherEventType | null;
  weatherEventLabel?: string | null;
  voiceError?: string | null;
  startGate: StartGateState;
  postFinishReady: boolean;
  contactSide: 'left' | 'right' | 'both' | null;
  contactFlash: number;
  isSavedReplay?: boolean;
  scenarioCue?: { label: string; tone: 'gold' | 'emerald' | 'sky' | 'rose' } | null;
}

export interface RaceControllerHandle {
  setCameraMode: (m: CameraMode) => void;
  cycleCamera: () => void;
  cycleTvAngle: () => void;
  setJoystickSteer: (steer: number) => void;
  triggerRhythm: () => void;
  triggerRein: () => void;
  triggerStartGate: () => void;
  triggerSprint: (side?: 'left' | 'right') => void;
  setEasePace: (held: boolean) => void;
  setPushHeld: (held: boolean) => void;
  setBalanceHeld: (held: boolean) => void;
  setLookYaw: (yaw: number) => void;
  setPaused: (paused: boolean) => void;
  skipPostFinishCooldown: () => void;
  startReplay: (scope?: 'last200m' | 'full') => void;
  stopReplay: () => void;
  toggleReplayPause: () => boolean;
  setReplaySpeed: (speed: number) => void;
  seekReplayFrac: (frac: number) => void;
  setReplayScope: (scope: 'last200m' | 'full') => void;
  setReplayFocus: (focus: 'player' | 'leader') => void;
  restartReplay: () => void;
  stepReplayFrame: (delta: -1 | 1) => void;
  toggleMute: () => boolean;
  silenceCommentaryAndSfx: () => void;
  buildLast10SecReplay: () => SavedRaceReplay | null;
}

interface RaceCanvas3DProps {
  raceConfig?: RaceConfig;
  savedReplay?: SavedRaceReplay;
  settings: GameSettings;
  controllerRef: React.MutableRefObject<RaceControllerHandle | null>;
  onHudUpdate: (snap: HudSnapshot) => void;
  onCommentary: (ev: CommentaryEvent) => void;
  onRaceFinished: (
    summary: RaceResultSummary,
    photoEntry: PhotoFinishEntry,
    victorySnapshotUrl?: string
  ) => void;
  onPauseToggle: () => void;
  tutorialHook?: (snap: HudSnapshot) => void;
  customCoatHex?: string | null;
  customSilkHex?: string | null;
}

const CAMERA_CYCLE: CameraMode[] = ['follow', 'drone', 'jockey', 'tv', 'orbit360'];
const _focusVec = new THREE.Vector3();

interface HorseNameplateHandle {
  sprite: THREE.Sprite;
  dispose: () => void;
}

function createHorseNameplateSprite(
  saddleNumber: number,
  horseName: string,
  silkHex: string,
  isPlayer: boolean,
  maxAniso: number
): HorseNameplateHandle {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    const cleanName = horseName.trim().toUpperCase().slice(0, 14);
    const label = `#${saddleNumber} ${cleanName}`;

    // Rounded dark translucent stadium broadcast tag above horse (keeps horse unobstructed)
    const rx = 10;
    const ry = 12;
    const rw = 236;
    const rh = 40;
    const rad = 14;
    ctx.beginPath();
    ctx.moveTo(rx + rad, ry);
    ctx.lineTo(rx + rw - rad, ry);
    ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad);
    ctx.lineTo(rx + rw, ry + rh - rad);
    ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh);
    ctx.lineTo(rx + rad, ry + rh);
    ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad);
    ctx.lineTo(rx, ry + rad);
    ctx.quadraticCurveTo(rx, ry, rx + rad, ry);
    ctx.closePath();

    ctx.fillStyle = isPlayer ? 'rgba(15, 23, 42, 0.86)' : 'rgba(15, 23, 42, 0.72)';
    ctx.fill();
    ctx.lineWidth = isPlayer ? 3.5 : 2.0;
    ctx.strokeStyle = isPlayer ? '#fbbf24' : 'rgba(226, 232, 240, 0.55)';
    ctx.stroke();

    // Silk color dot inside left edge of tag
    ctx.beginPath();
    ctx.arc(30, 32, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = silkHex || (isPlayer ? '#fbbf24' : '#38bdf8');
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();

    ctx.font = '800 20px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isPlayer ? '#fde68a' : '#f8fafc';
    ctx.fillText(label, 46, 33, 188);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(4, maxAniso));
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    opacity: isPlayer ? 0.96 : 0.84,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.65, 0.42, 1);
  sprite.renderOrder = 10;

  return {
    sprite,
    dispose: () => {
      sprite.parent?.remove(sprite);
      mat.dispose();
      tex.dispose();
    },
  };
}

function updateHorseNameplateSprite(
  sprite: THREE.Sprite,
  worldX: number,
  worldY: number,
  worldZ: number,
  camera: THREE.PerspectiveCamera,
  visible: boolean
) {
  sprite.visible = visible;
  if (!visible) return;
  sprite.position.set(worldX, worldY + 2.82, worldZ);
  const dx = worldX - camera.position.x;
  const dy = worldY + 2.82 - camera.position.y;
  const dz = worldZ - camera.position.z;
  const dist = Math.hypot(dx, dy, dz);
  const k = Math.max(0.86, Math.min(1.6, dist / 24));
  sprite.scale.set(1.62 * k, 0.41 * k, 1);
}

interface GlbRaceRunner {
  model: THREE.Group;
  controller: DerbiHorseController;
  recolor: GlbRecolorController;
  shadowMeshes: THREE.Mesh[];
  shadowEnabled: boolean;
  footfallState: { x: number; z: number; heading: number; v: number; wet: boolean };
  unsubscribeFootfall: () => void;
  dispose: () => void;
}

function createGlbRaceRunner(params: {
  template: LoadedDerbiHorseTemplate;
  sceneBundle: HippodromeSceneBundle;
  coatHex: string | null;
  silkHex: string | null;
  surface: string;
  initialX: number;
  initialY: number;
  initialZ: number;
  initialHeading: number;
  initialWet: boolean;
}): GlbRaceRunner {
  const model = cloneDerbiHorseModel(params.template);
  const controller = new DerbiHorseController(model, params.template.animations, params.template.meta);
  const recolor = setupRecolor(
    model,
    '/models/color_mask.png',
    params.coatHex,
    params.silkHex
  );
  const shadowMeshes: THREE.Mesh[] = [];
  model.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj.castShadow) {
      shadowMeshes.push(obj as THREE.Mesh);
    }
  });
  model.position.set(params.initialX, params.initialY, params.initialZ);
  model.rotation.y = -params.initialHeading + Math.PI / 2;
  const footfallState = {
    x: params.initialX,
    z: params.initialZ,
    heading: params.initialHeading,
    v: 0,
    wet: params.initialWet,
  };
  const unsubscribeFootfall = controller.onFootfall(() => {
    if (footfallState.v < 0.8) return;
    params.sceneBundle.emitHoofDust(
      footfallState.x,
      footfallState.z,
      footfallState.heading,
      footfallState.v,
      params.surface,
      footfallState.wet,
      footfallState.v > 16.2 ? 2 : 1
    );
  });
  params.sceneBundle.scene.add(model);
  return {
    model,
    controller,
    recolor,
    shadowMeshes,
    shadowEnabled: true,
    footfallState,
    unsubscribeFootfall,
    dispose: () => {
      unsubscribeFootfall();
      controller.dispose();
      recolor.dispose();
      model.parent?.remove(model);
    },
  };
}

export const RaceCanvas3D: React.FC<RaceCanvas3DProps> = ({
  raceConfig,
  savedReplay,
  settings,
  controllerRef,
  onHudUpdate,
  onCommentary,
  onRaceFinished,
  onPauseToggle,
  tutorialHook,
  customCoatHex,
  customSilkHex,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacksRef = useRef({
    onHudUpdate,
    onCommentary,
    onRaceFinished,
    onPauseToggle,
    tutorialHook,
  });
  callbacksRef.current = {
    onHudUpdate,
    onCommentary,
    onRaceFinished,
    onPauseToggle,
    tutorialHook,
  };

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const playerRigRef = useRef<HorseRig | null>(null);
  const playerGlbRef = useRef<GlbRaceRunner | null>(null);
  const customColorsRef = useRef({
    coat: customCoatHex ?? raceConfig?.playerCustomCoatHex ?? null,
    silk: customSilkHex ?? raceConfig?.playerCustomSilkHex ?? null,
  });
  customColorsRef.current = {
    coat: customCoatHex ?? raceConfig?.playerCustomCoatHex ?? null,
    silk: customSilkHex ?? raceConfig?.playerCustomSilkHex ?? null,
  };

  useEffect(() => {
    const coatHex = customCoatHex ?? raceConfig?.playerCustomCoatHex ?? null;
    const silkHex = customSilkHex ?? raceConfig?.playerCustomSilkHex ?? null;
    playerRigRef.current?.setHorseColor(coatHex);
    playerRigRef.current?.setSilkColor(silkHex);
    playerGlbRef.current?.recolor.setHorseColor(coatHex);
    playerGlbRef.current?.recolor.setSilkColor(silkHex);
  }, [customCoatHex, customSilkHex, raceConfig?.playerCustomCoatHex, raceConfig?.playerCustomSilkHex]);

  // Mutable input & state refs (no React re-render during loop)
  const pausedRef = useRef(false);
  const mutedRef = useRef(false);
  const replayModeRef = useRef(false);
  const replayStartIdxRef = useRef(0);
  const replayCursorRef = useRef(0);
  const replayPausedRef = useRef(false);
  const replaySpeedRef = useRef(0.65);
  const replayScopeRef = useRef<'last200m' | 'full'>('last200m');
  const replayFocusRef = useRef<'player' | 'leader'>('player');
  const simPhaseRef = useRef<'countdown' | 'racing' | 'cooldown' | 'finished'>('countdown');
  const pendingRhythmRef = useRef(false);
  const pendingReinRef = useRef(false);
  const pendingSprintRef = useRef(false);
  const pendingSprintSideRef = useRef<'left' | 'right' | undefined>(undefined);
  const joystickSteerRef = useRef(0);
  const touchSlideSteerRef = useRef(0);
  const touchAnchorXRef = useRef(0);
  const isLandscapeRef = useRef(
    typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : false
  );
  const easePaceTouchRef = useRef(false);
  const pushHeldRef = useRef(false);
  const balanceHeldRef = useRef(false);
  const lookYawTouchRef = useRef(0);

  // Orbit drag, pinch state & double-tap camera switch tracking
  const pointerDraggingRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const pinchDistRef = useRef<number | null>(null);
  const tapStateRef = useRef({
    downAt: 0,
    downX: 0,
    downY: 0,
    maxMove: 0,
    lastTapAt: 0,
    lastTapX: 0,
    lastTapY: 0,
    multiTouch: false,
  });
  const lastCamCycleTapAtRef = useRef(0);
  const cameraDirectorRef = useRef<CameraDirector | null>(null);
  const audioEngineRef = useRef<SpatialAudioEngine | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || (!raceConfig && !savedReplay)) return;

    const webglCaps = detectWebGLCapabilities();
    const isSoftwareGl = webglCaps.isSoftwareGl;
    const isConstrainedCaps = webglCaps.isConstrainedCaps;
    const effectiveQuality =
      isConstrainedCaps && settingsRef.current.graphicsQuality === 'ultra'
        ? 'high'
        : settingsRef.current.graphicsQuality;
    const isCompactGpu =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 640);
    const maxDprCap = isCompactGpu || isConstrainedCaps ? 1.5 : 2;
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && !(isCompactGpu && (effectiveQuality === 'low' || isConstrainedCaps)),
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setPixelRatio(
      isSoftwareGl
        ? 1
        : settingsRef.current.adaptiveResolution
          ? Math.min(window.devicePixelRatio, effectiveQuality === 'low' ? 1 : maxDprCap)
          : Math.min(window.devicePixelRatio, maxDprCap)
    );
    renderer.shadowMap.enabled = !isSoftwareGl && effectiveQuality !== 'low';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h);
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    let isContextLost = renderer.getContext().isContextLost();

    // -------------------- STANDALONE SAVED 10s REPLAY MODE --------------------
    if (savedReplay && savedReplay.frames.length > 0) {
      const baseHippo = HIPPODROMES.find((hp) => hp.id === savedReplay.hippodromeId) ?? HIPPODROMES[0];
      const runnerCount = savedReplay.horsesMeta.length;
      const hippo =
        runnerCount > baseHippo.laneCount
          ? {
              ...baseHippo,
              laneCount: runnerCount,
              trackWidth: baseHippo.trackWidth + (runnerCount - baseHippo.laneCount) * 2.15,
            }
          : baseHippo;
      const track = new TrackGeometryEngine(hippo, savedReplay.distanceMeters, savedReplay.surface);
      const sceneBundle = buildHippodromeScene({
        renderer,
        track,
        surface: savedReplay.surface,
        weather: savedReplay.weather,
        isSoftwareGl,
        quality: effectiveQuality,
      });

      const camera = new THREE.PerspectiveCamera(54, w / h, 0.15, 1100);
      const camDirector = new CameraDirector();
      camDirector.reducedMotion = settingsRef.current.reducedCameraMotion;
      camDirector.mode = 'orbit360';
      camDirector.orbitAzimuth = 0.68;
      camDirector.orbitElevation = 0.22;
      camDirector.orbitDistance = 5.0;
      camDirector.autoOrbitSpeed = 0.24;
      camDirector.pauseAutoOrbit = false;
      cameraDirectorRef.current = camDirector;

      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      const rigMap = new Map<string, HorseRig>();
      const glbMap = new Map<string, GlbRaceRunner>();
      const nameplateMap = new Map<string, HorseNameplateHandle>();
      const metaMap = new Map<
        string,
        {
          profile: (typeof HORSES)[number];
          jockey: (typeof JOCKEYS)[number];
          isPlayer: boolean;
          gateNumber: number;
        }
      >();
      for (const meta of savedReplay.horsesMeta) {
        const profile = HORSES.find((hs) => hs.id === meta.id) ?? HORSES[0];
        const jockey = JOCKEYS.find((jk) => jk.id === meta.jockeyId) ?? JOCKEYS[0];
        const saddleNo = meta.saddleNumber ?? meta.gateNumber + 1;
        const rig = buildHorseRig(
          profile,
          jockey,
          saddleNo,
          maxAniso,
          meta.isPlayer ? meta.equippedGear : undefined
        );
        sceneBundle.scene.add(rig.root);
        rigMap.set(meta.id, rig);
        const nameplate = createHorseNameplateSprite(
          saddleNo,
          profile.name,
          jockey.silkPrimary,
          meta.isPlayer,
          maxAniso
        );
        sceneBundle.scene.add(nameplate.sprite);
        nameplateMap.set(meta.id, nameplate);
        metaMap.set(meta.id, { profile, jockey, isPlayer: meta.isPlayer, gateNumber: meta.gateNumber });
      }

      const firstPlayerSnap =
        savedReplay.frames[0].horses.find((hs) => hs.id === savedReplay.playerHorseId) ??
        savedReplay.frames[0].horses[0];
      if (firstPlayerSnap) {
        camDirector.reset(
          new THREE.Vector3(firstPlayerSnap.worldX, firstPlayerSnap.worldY, firstPlayerSnap.worldZ),
          firstPlayerSnap.headingRad
        );
      }

      const minimapOutline = track.getMinimapOutline(88);
      const isWet = savedReplay.weather === 'light_rain' || savedReplay.weather === 'heavy_rain';
      replayModeRef.current = true;
      replayScopeRef.current = 'full';
      replayStartIdxRef.current = 0;
      replayCursorRef.current = 0;
      replayPausedRef.current = false;
      replaySpeedRef.current = 1.0;
      replayFocusRef.current = 'player';
      pausedRef.current = false;

      controllerRef.current = {
        setCameraMode: (m) => {
          camDirector.mode = m;
          if (m !== 'orbit360') camDirector.autoOrbitSpeed = 0;
        },
        cycleCamera: () => {
          const idx = CAMERA_CYCLE.indexOf(camDirector.mode);
          camDirector.mode = CAMERA_CYCLE[(idx + 1) % CAMERA_CYCLE.length];
          if (camDirector.mode !== 'orbit360') camDirector.autoOrbitSpeed = 0;
        },
        cycleTvAngle: () => {
          camDirector.cycleTvAngle();
          camDirector.autoOrbitSpeed = 0;
        },
        setJoystickSteer: () => {},
        triggerRhythm: () => {},
        triggerRein: () => {},
        triggerStartGate: () => {},
        triggerSprint: () => {},
        setEasePace: () => {},
        setPushHeld: () => {},
        setBalanceHeld: () => {},
        setLookYaw: () => {},
        setPaused: (p) => {
          pausedRef.current = p;
        },
        skipPostFinishCooldown: () => {},
        startReplay: () => {},
        stopReplay: () => {
          replayModeRef.current = false;
          camDirector.autoOrbitSpeed = 0;
        },
        toggleReplayPause: () => {
          replayPausedRef.current = !replayPausedRef.current;
          return replayPausedRef.current;
        },
        setReplaySpeed: (speed) => {
          replaySpeedRef.current = Math.max(0.2, Math.min(1.5, speed));
        },
        seekReplayFrac: (frac) => {
          const clamped = Math.max(0, Math.min(0.999, frac));
          replayCursorRef.current = clamped * Math.max(1, savedReplay.frames.length - 1);
        },
        setReplayScope: () => {},
        setReplayFocus: (focus) => {
          replayFocusRef.current = focus;
        },
        restartReplay: () => {
          replayCursorRef.current = 0;
          replayPausedRef.current = false;
          camDirector.pauseAutoOrbit = false;
          camDirector.autoOrbitSpeed = 0.24;
        },
        stepReplayFrame: (delta) => {
          replayPausedRef.current = true;
          const total = Math.max(1, savedReplay.frames.length);
          const next = Math.floor(replayCursorRef.current) + delta;
          replayCursorRef.current = Math.max(0, Math.min(total - 1, next));
        },
        toggleMute: () => {
          mutedRef.current = !mutedRef.current;
          return mutedRef.current;
        },
        silenceCommentaryAndSfx: () => {},
        buildLast10SecReplay: () => savedReplay,
      };

      let frameId = 0;
      let disposed = false;
      let lastTime = performance.now();
      let elapsedTotal = 0;
      let lastHudEmit = 0;

      loadDerbiHorseTemplate()
        .then((template) => {
          if (disposed || isContextLost) return;
          for (const hsMeta of savedReplay.horsesMeta) {
            const meta = metaMap.get(hsMeta.id);
            const rig = rigMap.get(hsMeta.id);
            if (!meta) continue;
            const snap0 =
              savedReplay.frames[0]?.horses.find((x) => x.id === hsMeta.id) ??
              savedReplay.frames[0]?.horses[0];
            const glb = createGlbRaceRunner({
              template,
              sceneBundle,
              coatHex:
                meta.isPlayer && customColorsRef.current.coat
                  ? customColorsRef.current.coat
                  : meta.profile.visuals.coatHex,
              silkHex:
                meta.isPlayer && customColorsRef.current.silk
                  ? customColorsRef.current.silk
                  : meta.jockey.silkPrimary,
              surface: savedReplay.surface,
              initialX: snap0?.worldX ?? 0,
              initialY: snap0?.worldY ?? 0,
              initialZ: snap0?.worldZ ?? 0,
              initialHeading: snap0?.headingRad ?? 0,
              initialWet: isWet,
            });
            glbMap.set(hsMeta.id, glb);
            if (rig) rig.root.visible = false;
          }
        })
        .catch(() => {
          // Keep procedural HorseRig fallback
        });

      const onSavedContextLost = (e: Event) => {
        e.preventDefault();
        isContextLost = true;
        cancelAnimationFrame(frameId);
      };
      const onSavedContextRestored = () => {
        isContextLost = false;
        if (!disposed) {
          lastTime = performance.now();
          frameId = requestAnimationFrame(tickSaved);
        }
      };
      renderer.domElement.addEventListener('webglcontextlost', onSavedContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', onSavedContextRestored);

      const tickSaved = () => {
        if (disposed || isContextLost) return;
        if (renderer.getContext().isContextLost()) {
          isContextLost = true;
          return;
        }
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        camDirector.reducedMotion = settingsRef.current.reducedCameraMotion;

        if (!pausedRef.current) {
          elapsedTotal += dt;
          const totalFrames = savedReplay.frames.length;
          const speedScale = replayPausedRef.current ? 0 : replaySpeedRef.current;
          if (!replayPausedRef.current) {
            // Saved replays are stored at compact 30 Hz
            replayCursorRef.current += dt * 30 * speedScale;
            if (replayCursorRef.current >= totalFrames) {
              replayCursorRef.current = 0;
            }
          }
          const frameIdx = Math.min(totalFrames - 1, Math.max(0, Math.floor(replayCursorRef.current)));
          const frame = savedReplay.frames[frameIdx];

          const proxyHorses: HorseSimState[] = [];
          for (const hs of frame.horses) {
            const rig = rigMap.get(hs.id);
            const glb = glbMap.get(hs.id);
            const meta = metaMap.get(hs.id);
            if (!meta || (!rig && !glb)) continue;

            if (glb) {
              const vMps = hs.speedKmh / 3.6;
              glb.model.position.set(hs.worldX, hs.worldY, hs.worldZ);
              glb.model.rotation.y = -hs.headingRad + Math.PI / 2;
              glb.footfallState.x = hs.worldX;
              glb.footfallState.z = hs.worldZ;
              glb.footfallState.heading = hs.headingRad;
              glb.footfallState.v = vMps;
              glb.footfallState.wet = isWet;
              glb.controller.update(dt * speedScale, vMps, {
                rein: hs.isCheckingRein,
                push: Boolean(hs.isPushing),
                sprint: hs.isSprinting,
                tired: hs.stamina < 14,
              });
            } else if (rig) {
              rig.root.position.set(hs.worldX, hs.worldY, hs.worldZ);
              rig.root.rotation.y = -hs.headingRad;
              updateHorseRigAnimation(rig, {
                animState: hs.animState,
                stridePhase: hs.stridePhase,
                speedKmh: hs.speedKmh,
                curvature: hs.curvature,
                jockeyLean: hs.jockeyLean,
                jockeyLookYaw: 0,
                jockeyCelebrate: hs.rank === 1 && frame.leaderRemainingMeters <= 1 ? 0.9 : 0,
                isWet,
                legLength: meta.profile.morphology.legLength,
                elapsedSec: elapsedTotal,
                stamina: hs.stamina,
                isCheckingRein: hs.isCheckingRein,
                accelerationMs2: hs.accelerationMs2,
                wetnessLevel: isWet ? 0.85 : 0,
                bodyLength: meta.profile.morphology.bodyLength,
                sprintRemaining: hs.isSprinting ? 1.15 : 0,
                whipSide: hs.whipSide ?? 'right',
              });
            }
            proxyHorses.push({
              id: hs.id,
              index: meta.gateNumber,
              isPlayer: meta.isPlayer,
              profile: meta.profile,
              jockey: meta.jockey,
              effectiveStats: meta.profile.stats,
              gateNumber: meta.gateNumber,
              distance: undefined as unknown as number,
              lane: undefined as unknown as number,
              targetLane: 0,
              lateralVelocity: 0,
              worldX: hs.worldX,
              worldY: hs.worldY,
              worldZ: hs.worldZ,
              headingRad: hs.headingRad,
              curvature: hs.curvature,
              speedMs: hs.speedKmh / 3.6,
              speedKmh: hs.speedKmh,
              targetSpeedKmh: hs.speedKmh,
              accelerationMs2: hs.accelerationMs2,
              maxSpeedReachedKmh: hs.speedKmh,
              stamina: hs.stamina,
              harmony: 80,
              harmonySum: 80,
              harmonySamples: 1,
              rhythm: {
                progress: 0,
                lastQuality: 'none',
                lastTriggerTime: 0,
                bonusRemaining: 0,
                bonusStrength: 0,
                streak: 0,
                totalAttempts: 0,
                perfectCount: 0,
                goodCount: 0,
              },
              balance: {
                level: 54,
                greenMin: 42,
                greenMax: 68,
                inGreen: true,
                greenTimeSec: 0,
                cornerPoise: 0.5,
                postCornerRushReady: false,
                postCornerRushActive: false,
              },
              sprint: {
                charges: 0,
                maxCharges: 5,
                regenTimer: 0,
                activeBoostRemaining: hs.isSprinting ? 0.5 : 0,
                chainCount: 0,
                totalUsed: 0,
                specialFinalAvailable: false,
                specialFinalActive: false,
                specialFinalUsed: false,
              },
              rank: hs.rank,
              finished: frame.leaderRemainingMeters <= 0.5,
              finishTimeSec: null,
              noseCrossTimeSec: null,
              contactCount: 0,
              contactPenaltyTimer: 0,
              draftingActive: false,
              blockedAhead: false,
              animState: hs.animState,
              stridePhase: hs.stridePhase,
              jockeyLean: hs.jockeyLean,
              jockeyLookYaw: 0,
              jockeyCelebrate: hs.rank === 1 && frame.leaderRemainingMeters <= 1 ? 0.9 : 0,
              isCheckingRein: hs.isCheckingRein,
              lastFootStepQuarter: 0,
              aiPlan: {
                archetype: 'stalker',
                nextDecisionTime: 0,
                preferredLane: 1,
                targetPaceOffset: 0,
                aggression: 0.5,
                skillLevel: 0.5,
              },
            });
          }

          const sortedProxies = [...proxyHorses].sort((a, b) => a.rank - b.rank);
          const leaderProxy = sortedProxies[0] ?? proxyHorses[0];
          const runnerUpProxy = sortedProxies[1] ?? leaderProxy;
          const playerProxy =
            proxyHorses.find((x) => x.isPlayer) ??
            proxyHorses.find((x) => x.id === savedReplay.playerHorseId) ??
            leaderProxy;
          const focusProxy = replayFocusRef.current === 'leader' ? leaderProxy : playerProxy;
          const hideHeadId = camDirector.mode === 'jockey' && focusProxy ? focusProxy.id : null;
          rigMap.forEach((rig, id) => {
            rig.jockeyHead.visible = id !== hideHeadId;
          });
          for (const hp of proxyHorses) {
            const np = nameplateMap.get(hp.id);
            if (np) {
              updateHorseNameplateSprite(
                np.sprite,
                hp.worldX,
                hp.worldY,
                hp.worldZ,
                camera,
                hp.id !== hideHeadId
              );
            }
          }

          if (focusProxy) {
            _focusVec.set(focusProxy.worldX, focusProxy.worldY, focusProxy.worldZ);
            sceneBundle.updateWeatherAndEffects(
              dt * (replayPausedRef.current ? 0.15 : speedScale),
              proxyHorses,
              _focusVec,
              true,
              undefined,
              true,
              container.clientHeight || window.innerHeight
            );
            camDirector.update({
              camera,
              dt,
              player: focusProxy,
              leader: leaderProxy,
              runnerUp: runnerUpProxy,
              track,
              finishLinePos: sceneBundle.finishLinePos,
              finishLineHeading: sceneBundle.finishLineHeading,
              raceDistance: savedReplay.distanceMeters,
              isReplay: true,
            });
          }

          if (disposed || isContextLost || renderer.getContext().isContextLost()) {
            isContextLost = true;
            return;
          }
          rigMap.forEach((rig) => {
            if (rig.root.visible) rig.updateLod?.(camera);
          });
          renderer.render(sceneBundle.scene, camera);

          if (now - lastHudEmit > 45 && playerProxy) {
            lastHudEmit = now;
            const playerSample = frame.horses.find((x) => x.id === playerProxy.id);
            callbacksRef.current.onHudUpdate({
              phase: 'replay',
              countdownSec: 0,
              cooldownRemainingSec: 0,
              raceTimeSec: frame.raceTimeSec,
              rank: playerProxy.rank,
              totalRunners: proxyHorses.length,
              speedKmh: Math.round(playerProxy.speedKmh * 10) / 10,
              remainingMeters: Math.round(frame.leaderRemainingMeters),
              distanceMeters: savedReplay.distanceMeters,
              gapToLeaderSec: 0,
              stamina: Math.round(playerProxy.stamina),
              harmony: 80,
              rhythmProgress: 0,
              rhythmLastQuality: 'none',
              rhythmStreak: 0,
              rhythmAttempts: 0,
              sprintCharges: 0,
              sprintRegenFrac: 0,
              isSprinting: playerProxy.sprint.activeBoostRemaining > 0,
              isPushing: Boolean(playerSample?.isPushing),
              balanceLevel: 54,
              balanceGreenMin: 42,
              balanceGreenMax: 68,
              inBalanceGreen: true,
              cornerPoise: 0.5,
              postCornerRushReady: false,
              postCornerRushActive: false,
              whipSide: 'right',
              sameSideWhipWarn: false,
              tiredDriftDir: 0,
              specialFinalAvailable: false,
              draftingActive: false,
              blockedAhead: false,
              curvature: playerProxy.curvature,
              laneAdvice: null,
              cameraMode: camDirector.mode,
              tvAngleLabel: camDirector.mode === 'tv' ? camDirector.getTvAngleLabel() : undefined,
              minimapOutline,
              runners: proxyHorses.map((p) => ({
                id: p.id,
                name: p.profile.name,
                rank: p.rank,
                x: p.worldX,
                z: p.worldZ,
                isPlayer: p.isPlayer,
                silkColor: p.jockey.silkPrimary,
              })),
              replayProgressFrac: Math.max(0, Math.min(1, replayCursorRef.current / Math.max(1, totalFrames - 1))),
              isSlowMoReplay: replaySpeedRef.current <= 0.45,
              replayPaused: replayPausedRef.current,
              replaySpeed: replaySpeedRef.current,
              replayScope: 'full',
              replayFocus: replayFocusRef.current,
              weatherEventType: null,
              weatherEventLabel: null,
              voiceError: null,
              startGate: {
                cursor: 0,
                locked: true,
                quality: 'none',
                lockedCursor: 0,
                feedbackTimer: 0,
              },
              postFinishReady: true,
              contactSide: null,
              contactFlash: 0,
              isSavedReplay: true,
            });
          }
        } else {
          if (disposed || isContextLost || renderer.getContext().isContextLost()) {
            isContextLost = true;
            return;
          }
          renderer.render(sceneBundle.scene, camera);
        }

        frameId = requestAnimationFrame(tickSaved);
      };

      tickSaved();

      const onResizeSaved = () => {
        if (!container) return;
        const nw = container.clientWidth || window.innerWidth;
        const nh = container.clientHeight || window.innerHeight;
        isLandscapeRef.current = nw > nh;
        camera.aspect = nw / Math.max(1, nh);
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
      };
      window.addEventListener('resize', onResizeSaved);
      window.addEventListener('orientationchange', onResizeSaved);

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        renderer.domElement.removeEventListener('webglcontextlost', onSavedContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onSavedContextRestored);
        window.removeEventListener('resize', onResizeSaved);
        window.removeEventListener('orientationchange', onResizeSaved);
        rigMap.forEach((r) => r.dispose());
        glbMap.forEach((g) => g.dispose());
        nameplateMap.forEach((np) => np.dispose());
        sceneBundle.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }

    if (!raceConfig) {
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      return;
    }

    // Initialize Simulation, Scene, Camera, Audio, Commentary (with live visual post-finish cooldown!)
    const sim = new RaceSimulationEngine({
      ...raceConfig,
      waitForVisualCooldown: true,
    });
    simPhaseRef.current = sim.phase;
    const sceneBundle = buildHippodromeScene({
      renderer,
      track: sim.track,
      surface: raceConfig.surface,
      weather: raceConfig.weather,
      isSoftwareGl,
      quality: effectiveQuality,
    });

    const camera = new THREE.PerspectiveCamera(54, w / h, 0.15, 1100);
    const camDirector = new CameraDirector();
    camDirector.reducedMotion = settingsRef.current.reducedCameraMotion;
    cameraDirectorRef.current = camDirector;

    const audio = new SpatialAudioEngine();
    audioEngineRef.current = audio;

    let latestVoiceError: string | null = null;
    const raceController = new RaceController({
      sim,
      audio,
      settings: settingsRef.current,
      onCommentary: (ev) => callbacksRef.current.onCommentary(ev),
      onVoiceError: (msg) => {
        latestVoiceError = msg;
      },
    });
    raceController.syncSettings(settingsRef.current, mutedRef.current);

    const commentaryAbort = new AbortController();
    void (async () => {
      try {
        const userKey = getInMemoryGeminiApiKey();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (userKey) headers['X-Gemini-Api-Key'] = userKey;
        const surfMap: Record<string, string> = { dirt: 'Kum', turf: 'Çim', synthetic: 'Sentetik' };
        const wMap: Record<string, string> = {
          clear: 'Açık',
          sunny: 'Güneşli',
          overcast: 'Bulutlu',
          light_rain: 'Hafif Yağmur',
          heavy_rain: 'Sağanak',
          night: 'Gece',
        };
        const res = await fetch('/api/race/ai-commentary', {
          method: 'POST',
          headers,
          signal: commentaryAbort.signal,
          body: JSON.stringify({
            raceName: raceConfig.raceName,
            hippodromeName: raceConfig.hippodrome.name,
            surfaceLabel: surfMap[raceConfig.surface] ?? raceConfig.surface,
            distanceMeters: raceConfig.distanceMeters,
            weatherLabel: wMap[raceConfig.weather] ?? raceConfig.weather,
            runners: sim.horses.map((hSim) => ({
              number: hSim.saddleNumber ?? hSim.gateNumber + 1,
              name: hSim.profile.name,
              jockey: hSim.jockey.name,
              style: hSim.aiPlan.archetype,
              role: hSim.isPlayer ? 'OYUNCU' : 'RAKİP',
              isPlayer: hSim.isPlayer,
            })),
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { success?: boolean; script?: AiCommentaryPack };
        if (data?.success && data?.script) {
          raceController.setAiCommentaryPack(data.script);
        }
      } catch {
        // Fallback templates already contain real horse & jockey names
      }
    })();

    // Build 3D Horse & Jockey Rigs (instant synchronous fallback) + upgrade to Derbi Arena GLB models
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const rigMap = new Map<string, HorseRig>();
    const rigShadowMeshesMap = new Map<string, THREE.Mesh[]>();
    const rigShadowEnabledMap = new Map<string, boolean>();
    const glbMap = new Map<string, GlbRaceRunner>();
    const nameplateMap = new Map<string, HorseNameplateHandle>();
    const prevSprintRemainMap = new Map<string, number>();

    for (const hSim of sim.horses) {
      const saddleNo = hSim.saddleNumber ?? hSim.gateNumber + 1;
      const rig = buildHorseRig(
        hSim.profile,
        hSim.jockey,
        saddleNo,
        maxAniso,
        hSim.equippedGear ?? (hSim.isPlayer ? raceConfig.playerEquippedGear : undefined)
      );
      if (hSim.isPlayer) {
        rig.setHorseColor(customColorsRef.current.coat);
        rig.setSilkColor(customColorsRef.current.silk);
        playerRigRef.current = rig;
      }
      rig.root.position.set(hSim.worldX, hSim.worldY, hSim.worldZ);
      rig.root.rotation.y = -hSim.headingRad;
      const castMeshes: THREE.Mesh[] = [];
      rig.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && obj.castShadow) {
          castMeshes.push(obj as THREE.Mesh);
        }
      });
      rigShadowMeshesMap.set(hSim.id, castMeshes);
      rigShadowEnabledMap.set(hSim.id, true);
      sceneBundle.scene.add(rig.root);
      rigMap.set(hSim.id, rig);

      const np = createHorseNameplateSprite(
        saddleNo,
        hSim.profile.name,
        hSim.jockey.silkPrimary,
        hSim.isPlayer,
        maxAniso
      );
      sceneBundle.scene.add(np.sprite);
      nameplateMap.set(hSim.id, np);
      prevSprintRemainMap.set(hSim.id, hSim.sprint.activeBoostRemaining);
    }

    const playerInit = sim.getPlayerHorse();
    camDirector.reset(
      new THREE.Vector3(playerInit.worldX, playerInit.worldY, playerInit.worldZ),
      playerInit.headingRad
    );

    const minimapOutline = sim.track.getMinimapOutline(88);
    const isWet = raceConfig.weather === 'light_rain' || raceConfig.weather === 'heavy_rain';

    loadDerbiHorseTemplate()
      .then((template) => {
        if (disposed || isContextLost) return;
        for (const hSim of sim.horses) {
          const glb = createGlbRaceRunner({
            template,
            sceneBundle,
            coatHex:
              hSim.isPlayer && customColorsRef.current.coat
                ? customColorsRef.current.coat
                : hSim.profile.visuals.coatHex,
            silkHex:
              hSim.isPlayer && customColorsRef.current.silk
                ? customColorsRef.current.silk
                : hSim.jockey.silkPrimary,
            surface: raceConfig.surface,
            initialX: hSim.worldX,
            initialY: hSim.worldY,
            initialZ: hSim.worldZ,
            initialHeading: hSim.headingRad,
            initialWet: isWet,
          });
          if (hSim.isPlayer) {
            playerGlbRef.current = glb;
          }
          glbMap.set(hSim.id, glb);
          const rig = rigMap.get(hSim.id);
          if (rig) rig.root.visible = false;
        }
      })
      .catch(() => {
        // Keep procedural HorseRig fallback
      });

    // Keyboard state (supports custom user-remappable keyBindings + ergonomic arrow fallbacks)
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      audio.ensureStarted();
      if (e.code === 'Escape') {
        callbacksRef.current.onPauseToggle();
        return;
      }
      const kb = settingsRef.current.keyBindings;
      const rhythmCode = kb?.rhythm ?? 'Space';
      const reinCode = kb?.rein ?? 'KeyE';
      const sprintCode = kb?.sprint ?? 'ShiftLeft';
      const camCode = kb?.camera ?? 'KeyC';
      const easeCode = kb?.ease ?? 'KeyS';

      if (!e.repeat) {
        if (e.code === rhythmCode || e.code === 'Space' || e.code === 'KeyR') {
          e.preventDefault();
          pendingRhythmRef.current = true;
        }
        if (e.code === reinCode || e.code === 'KeyF' || e.code === easeCode || e.code === 'ArrowDown') {
          pendingReinRef.current = true;
        }
        if (e.code === sprintCode || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
          pendingSprintSideRef.current = undefined;
          pendingSprintRef.current = true;
        }
        if (e.code === 'KeyZ') {
          pendingSprintSideRef.current = 'left';
          pendingSprintRef.current = true;
        }
        if (e.code === 'KeyX') {
          pendingSprintSideRef.current = 'right';
          pendingSprintRef.current = true;
        }
        if (e.code === camCode || e.code === 'KeyC') {
          const idx = CAMERA_CYCLE.indexOf(camDirector.mode);
          camDirector.mode = CAMERA_CYCLE[(idx + 1) % CAMERA_CYCLE.length];
        }
      }
      keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onBlur = () => {
      keys.clear();
      touchSlideSteerRef.current = 0;
      pushHeldRef.current = false;
      easePaceTouchRef.current = false;
      balanceHeldRef.current = false;
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        keys.clear();
        touchSlideSteerRef.current = 0;
        pushHeldRef.current = false;
        easePaceTouchRef.current = false;
        balanceHeldRef.current = false;
        audio.stopAll();
      } else if (!pausedRef.current && !mutedRef.current) {
        audio.ensureStarted();
      }
    };

    const unlockAudio = () => {
      unlockSharedAudioContext();
      audio.ensureStarted();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
    window.addEventListener('touchstart', unlockAudio, { capture: true, passive: true });
    window.addEventListener('touchend', unlockAudio, { capture: true, passive: true });
    window.addEventListener('click', unlockAudio, { capture: true, passive: true });

    const computeReplayStartIndex = (scope: 'last200m' | 'full') => {
      const frames = sim.replayFrames;
      if (frames.length === 0 || scope === 'full') return 0;
      const idx200 = frames.findIndex((f) => f.leaderRemainingMeters <= 206);
      if (idx200 >= 0) return idx200;
      return Math.max(0, frames.length - 640);
    };

    // Expose controller handle to HUD
    controllerRef.current = {
      setCameraMode: (m) => {
        audio.ensureStarted();
        camDirector.mode = m;
        if (sim.phase === 'cooldown') {
          postFinishOrbitSwitched = true;
        }
        if (m !== 'orbit360') {
          camDirector.autoOrbitSpeed = 0;
        }
      },
      cycleCamera: () => {
        audio.ensureStarted();
        const idx = CAMERA_CYCLE.indexOf(camDirector.mode);
        camDirector.mode = CAMERA_CYCLE[(idx + 1) % CAMERA_CYCLE.length];
        if (sim.phase === 'cooldown') {
          postFinishOrbitSwitched = true;
        }
        if (camDirector.mode !== 'orbit360') {
          camDirector.autoOrbitSpeed = 0;
        }
      },
      cycleTvAngle: () => {
        audio.ensureStarted();
        camDirector.cycleTvAngle();
        if (sim.phase === 'cooldown') {
          postFinishOrbitSwitched = true;
        }
        camDirector.autoOrbitSpeed = 0;
      },
      setJoystickSteer: (s) => {
        if (Math.abs(s) > 0.01) audio.ensureStarted();
        joystickSteerRef.current = s;
      },
      triggerRhythm: () => {
        audio.ensureStarted();
        pendingRhythmRef.current = true;
      },
      triggerRein: () => {
        audio.ensureStarted();
        pendingReinRef.current = true;
      },
      triggerStartGate: () => {
        audio.ensureStarted();
        if (sim.phase === 'countdown' && !sim.startGate.locked) {
          const q = sim.lockStartGateTiming();
          if (q === 'perfect' || q === 'good' || q === 'early') {
            audio.playRhythmCue(q);
          }
        }
      },
      triggerSprint: (side) => {
        audio.ensureStarted();
        pendingSprintSideRef.current = side;
        pendingSprintRef.current = true;
      },
      setEasePace: (held) => {
        easePaceTouchRef.current = held;
      },
      setPushHeld: (held) => {
        if (held) audio.ensureStarted();
        pushHeldRef.current = held;
      },
      setBalanceHeld: (held) => {
        if (held) audio.ensureStarted();
        balanceHeldRef.current = held;
      },
      setLookYaw: (yaw) => {
        lookYawTouchRef.current = yaw;
      },
      setPaused: (p) => {
        pausedRef.current = p;
        if (p) audio.stopAll();
        else audio.ensureStarted();
      },
      skipPostFinishCooldown: () => {
        sim.completeCooldownNow();
      },
      startReplay: (scope = 'last200m') => {
        if (sim.replayFrames.length > 0) {
          replayScopeRef.current = scope;
          replayStartIdxRef.current = computeReplayStartIndex(scope);
          replayCursorRef.current = replayStartIdxRef.current;
          replayModeRef.current = true;
          replayPausedRef.current = false;
          replaySpeedRef.current = scope === 'last200m' ? 0.62 : 0.78;
          replayFocusRef.current = 'player';
          pausedRef.current = false;
          camDirector.mode = 'orbit360';
          camDirector.orbitAzimuth = 0.68;
          camDirector.orbitElevation = 0.22;
          camDirector.orbitDistance = 4.3;
          camDirector.autoOrbitSpeed = 0.28;
          camDirector.pauseAutoOrbit = false;
        }
      },
      stopReplay: () => {
        replayModeRef.current = false;
        camDirector.autoOrbitSpeed = 0;
        camDirector.pauseAutoOrbit = false;
      },
      toggleReplayPause: () => {
        replayPausedRef.current = !replayPausedRef.current;
        return replayPausedRef.current;
      },
      setReplaySpeed: (speed) => {
        replaySpeedRef.current = Math.max(0.2, Math.min(1.5, speed));
      },
      seekReplayFrac: (frac) => {
        const clamped = Math.max(0, Math.min(0.999, frac));
        const startIdx = replayStartIdxRef.current;
        const span = Math.max(1, sim.replayFrames.length - startIdx);
        replayCursorRef.current = startIdx + clamped * span;
      },
      setReplayScope: (scope) => {
        replayScopeRef.current = scope;
        replayStartIdxRef.current = computeReplayStartIndex(scope);
        replayCursorRef.current = replayStartIdxRef.current;
      },
      setReplayFocus: (focus) => {
        replayFocusRef.current = focus;
      },
      restartReplay: () => {
        replayCursorRef.current = replayStartIdxRef.current;
        replayPausedRef.current = false;
        camDirector.pauseAutoOrbit = false;
        camDirector.autoOrbitSpeed = 0.28;
      },
      stepReplayFrame: (delta) => {
        if (sim.replayFrames.length === 0) return;
        replayPausedRef.current = true;
        const startIdx = Math.min(sim.replayFrames.length - 1, Math.max(0, replayStartIdxRef.current));
        const next = Math.floor(replayCursorRef.current) + delta;
        replayCursorRef.current = Math.max(startIdx, Math.min(sim.replayFrames.length - 1, next));
      },
      toggleMute: () => {
        mutedRef.current = !mutedRef.current;
        audio.setVolumes(settingsRef.current.masterVolume, settingsRef.current.crowdVolume, mutedRef.current);
        return mutedRef.current;
      },
      silenceCommentaryAndSfx: () => {
        raceController.silenceCommentaryAndSfx();
      },
      buildLast10SecReplay: () => {
        return sim.getLast10SecReplayData(raceConfig.playerEquippedGear);
      },
    };

    let frameId = 0;
    let frameTick = 0;
    let frameTimeEmaMs = 16.6;
    let currentDprScale = renderer.getPixelRatio();
    let disposed = false;
    let lastTime = performance.now();
    let accumulator = 0;
    let elapsedTotal = 0;
    let lastHudEmit = 0;
    let resultDispatched = false;
    let winnerWireSnapshotUrl: string | undefined = undefined;
    let victorySnapshotUrl: string | undefined = undefined;
    let postFinishCamStarted = false;
    let postFinishOrbitSwitched = false;
    let prevGpRhythm = false;
    let prevGpSprint = false;
    let prevGpRein = false;
    let prevGateLocked = false;
    const savedCamPos = new THREE.Vector3();
    const savedCamQuat = new THREE.Quaternion();

    const readGamepad = (input: PlayerInputState) => {
      if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
      const pads = navigator.getGamepads();
      const gp = pads?.[0];
      if (!gp) return;
      const rawAxis = gp.axes[0] ?? 0;
      const deadzone = 0.1;
      if (Math.abs(rawAxis) > deadzone) {
        const rescaled = (rawAxis - Math.sign(rawAxis) * deadzone) / (1 - deadzone);
        input.steer = Math.max(-1, Math.min(1, rescaled));
      }
      const aPressed = Boolean(gp.buttons[0]?.pressed);
      const bPressed = Boolean(gp.buttons[1]?.pressed || gp.buttons[7]?.pressed);
      const xPressed = Boolean(gp.buttons[2]?.pressed || gp.buttons[3]?.pressed);
      const l2Held = Boolean(gp.buttons[6]?.pressed);
      if (aPressed && !prevGpRhythm) pendingRhythmRef.current = true;
      if (bPressed && !prevGpSprint) pendingSprintRef.current = true;
      if (xPressed && !prevGpRein) pendingReinRef.current = true;
      if (xPressed || l2Held) input.easePaceHeld = true;
      prevGpRhythm = aPressed;
      prevGpSprint = bPressed;
      prevGpRein = xPressed;
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
    };
    const onContextRestored = () => {
      isContextLost = false;
      if (!disposed) {
        lastTime = performance.now();
        frameId = requestAnimationFrame(tick);
      }
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    function afterDraw(cb: () => void) {
      if (disposed || isContextLost) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl.isContextLost()) {
        isContextLost = true;
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed || isContextLost || gl.isContextLost()) {
          if (sync && gl.isSync(sync)) gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (gl.isSync(sync)) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed || isContextLost) return;
      if (renderer.getContext().isContextLost()) {
        isContextLost = true;
        return;
      }
      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(isSoftwareGl ? 0.25 : 0.05, Math.max(0.001, rawDt));

      raceController.syncSettings(settingsRef.current, mutedRef.current);
      camDirector.reducedMotion = settingsRef.current.reducedCameraMotion;

      if (!pausedRef.current) {
        elapsedTotal += dt;

        if (replayModeRef.current && sim.replayFrames.length > 0) {
          // Last-100m or full finish replay with interactive 360° orbit + playback speed control
          const totalFrames = sim.replayFrames.length;
          const startIdx = Math.min(totalFrames - 1, Math.max(0, replayStartIdxRef.current));
          const speedScale = replayPausedRef.current ? 0 : replaySpeedRef.current;

          if (!replayPausedRef.current) {
            replayCursorRef.current += dt * 60 * speedScale;
            if (replayCursorRef.current >= totalFrames) {
              replayCursorRef.current = startIdx; // loop smoothly back to start of selected range
            }
          }

          const frameIdx = Math.min(
            totalFrames - 1,
            Math.max(startIdx, Math.floor(replayCursorRef.current))
          );
          const frame = sim.replayFrames[frameIdx];
          for (const hs of frame.horses) {
            const rig = rigMap.get(hs.id);
            const glb = glbMap.get(hs.id);
            const simH = sim.horses.find((x) => x.id === hs.id);
            if (!simH || (!rig && !glb)) continue;

            if (glb) {
              if (!glb.shadowEnabled) {
                for (let m = 0; m < glb.shadowMeshes.length; m++) {
                  glb.shadowMeshes[m]!.castShadow = true;
                }
                glb.shadowEnabled = true;
              }
              const vMps = hs.speedKmh / 3.6;
              glb.model.position.set(hs.worldX, hs.worldY, hs.worldZ);
              glb.model.rotation.y = -hs.headingRad + Math.PI / 2;
              glb.footfallState.x = hs.worldX;
              glb.footfallState.z = hs.worldZ;
              glb.footfallState.heading = hs.headingRad;
              glb.footfallState.v = vMps;
              glb.footfallState.wet = isWet || sim.dynamicWeather.trackWetness > 0.25;
              glb.controller.update(dt * speedScale, vMps, {
                rein: hs.isCheckingRein,
                push: Boolean(hs.isPushing),
                sprint: hs.isSprinting,
                tired: hs.stamina < 14,
              });
            } else if (rig) {
              if (rigShadowEnabledMap.get(hs.id) === false) {
                const meshes = rigShadowMeshesMap.get(hs.id);
                if (meshes) {
                  for (let m = 0; m < meshes.length; m++) meshes[m].castShadow = true;
                }
                rigShadowEnabledMap.set(hs.id, true);
              }
              rig.root.position.set(hs.worldX, hs.worldY, hs.worldZ);
              rig.root.rotation.y = -hs.headingRad;
              updateHorseRigAnimation(rig, {
                animState: hs.animState,
                stridePhase: hs.stridePhase,
                speedKmh: hs.speedKmh,
                curvature: hs.curvature,
                jockeyLean: hs.jockeyLean,
                jockeyLookYaw: 0,
                jockeyCelebrate: hs.rank === 1 && frame.leaderRemainingMeters <= 1 ? 0.9 : 0,
                isWet,
                legLength: simH.profile.morphology.legLength,
                elapsedSec: elapsedTotal,
                stamina: hs.stamina,
                isCheckingRein: hs.isCheckingRein,
                accelerationMs2: hs.accelerationMs2,
                wetnessLevel: sim.dynamicWeather.trackWetness,
                bodyLength: simH.profile.morphology.bodyLength,
                sprintRemaining: hs.isSprinting ? 1.15 : 0,
                whipSide: hs.whipSide ?? 'right',
              });
            }
          }

          const playerSnap = frame.horses.find((x) => x.id === sim.getPlayerHorse().id) ?? frame.horses[0];
          const sortedFrame = [...frame.horses].sort((a, b) => a.rank - b.rank);
          const leaderSnap = sortedFrame[0] ?? frame.horses[0];
          const runnerUpSnap = sortedFrame[1] ?? leaderSnap;
          const focusSnap = replayFocusRef.current === 'leader' ? leaderSnap : playerSnap;
          const hideReplayHeadId = camDirector.mode === 'jockey' ? focusSnap.id : null;
          rigMap.forEach((rig, id) => {
            rig.jockeyHead.visible = id !== hideReplayHeadId;
          });
          const pProxy = { ...sim.getPlayerHorse(), ...focusSnap };
          const lProxy = { ...sim.getLeader(), ...leaderSnap };
          const rProxy = { ...sim.getRunnerUp(), ...runnerUpSnap };
          _focusVec.set(focusSnap.worldX, focusSnap.worldY, focusSnap.worldZ);

          sceneBundle.updateWeatherAndEffects(
            dt * (replayPausedRef.current ? 0.15 : speedScale),
            sim.horses,
            _focusVec,
            true,
            sim.dynamicWeather,
            true,
            container.clientHeight || window.innerHeight
          );
          camDirector.update({
            camera,
            dt,
            player: pProxy,
            leader: lProxy,
            runnerUp: rProxy,
            track: sim.track,
            finishLinePos: sceneBundle.finishLinePos,
            finishLineHeading: sceneBundle.finishLineHeading,
            raceDistance: raceConfig.distanceMeters,
            isReplay: true,
          });
          for (const hs of frame.horses) {
            const np = nameplateMap.get(hs.id);
            if (np) {
              updateHorseNameplateSprite(
                np.sprite,
                hs.worldX,
                hs.worldY,
                hs.worldZ,
                camera,
                hs.id !== hideReplayHeadId
              );
            }
          }
        } else {
          // Live Race Fixed-Timestep Simulation
          accumulator += dt;
          while (accumulator >= FIXED_DT) {
            accumulator -= FIXED_DT;

            const kb = settingsRef.current.keyBindings;
            const leftCode = kb?.steerLeft ?? 'KeyA';
            const rightCode = kb?.steerRight ?? 'KeyD';
            const easeCode = kb?.ease ?? 'KeyS';
            const rhythmCode = kb?.rhythm ?? 'Space';

            let steer = joystickSteerRef.current + touchSlideSteerRef.current;
            if (keys.has(leftCode) || keys.has('KeyA') || keys.has('ArrowLeft')) steer -= 1;
            if (keys.has(rightCode) || keys.has('KeyD') || keys.has('ArrowRight')) steer += 1;
            steer = Math.max(-1, Math.min(1, steer));

            let lookYaw = lookYawTouchRef.current;
            if (keys.has('KeyQ')) lookYaw = -1;
            if (keys.has('KeyE')) lookYaw = 1;

            const input: PlayerInputState = {
              steer,
              rhythmJustPressed: pendingRhythmRef.current,
              reinJustPressed: pendingReinRef.current,
              sprintJustPressed: pendingSprintRef.current,
              sprintSide: pendingSprintSideRef.current,
              easePaceHeld:
                easePaceTouchRef.current ||
                keys.has(easeCode) ||
                keys.has('KeyS') ||
                keys.has('ArrowDown') ||
                keys.has('KeyF'),
              pushHeld: pushHeldRef.current || keys.has('KeyW') || keys.has('ArrowUp'),
              balanceHeld: balanceHeldRef.current || keys.has(rhythmCode) || keys.has('Space'),
              lookYaw,
            };
            readGamepad(input);
            pendingRhythmRef.current = false;
            pendingReinRef.current = false;
            pendingSprintRef.current = false;
            pendingSprintSideRef.current = undefined;

            raceController.stepFixed(
              FIXED_DT,
              input,
              camDirector,
              settingsRef.current.vibrationEnabled
            );

            if (!prevGateLocked && sim.startGate.locked && sim.phase === 'countdown') {
              prevGateLocked = true;
              const q = sim.startGate.quality;
              if (q === 'perfect' || q === 'good' || q === 'early') {
                audio.playRhythmCue(q);
              }
            }
          }

          // Update 3D Rigs / Derbi GLB Models with distance-based LOD
          frameTick++;
          const camX = camera.position.x;
          const camZ = camera.position.z;
          const isCooldownOrGate = sim.phase === 'cooldown' || sim.phase === 'countdown';
          const isJockeyPov = camDirector.mode === 'jockey';
          const wantNear = isJockeyPov ? 0.12 : 0.25;
          if (Math.abs(camera.near - wantNear) > 0.01) {
            camera.near = wantNear;
            camera.updateProjectionMatrix();
          }
          const isTrackWetNow = isWet || sim.dynamicWeather.trackWetness > 0.25;
          for (const hSim of sim.horses) {
            const rig = rigMap.get(hSim.id);
            const glb = glbMap.get(hSim.id);
            const dx = hSim.worldX - camX;
            const dz = hSim.worldZ - camZ;
            const distSq = dx * dx + dz * dz;
            const wantShadow = isCooldownOrGate || hSim.isPlayer || distSq <= 46 * 46;

            const prevSprintRem = prevSprintRemainMap.get(hSim.id) ?? 0;
            const justWhipped = hSim.sprint.activeBoostRemaining > 0.9 && prevSprintRem <= 0.1;
            prevSprintRemainMap.set(hSim.id, hSim.sprint.activeBoostRemaining);

            if (glb) {
              glb.model.position.set(hSim.worldX, hSim.worldY, hSim.worldZ);
              glb.model.rotation.y = -hSim.headingRad + Math.PI / 2;
              if (glb.shadowEnabled !== wantShadow) {
                for (let m = 0; m < glb.shadowMeshes.length; m++) {
                  glb.shadowMeshes[m]!.castShadow = wantShadow;
                }
                glb.shadowEnabled = wantShadow;
              }
              const vMps = sim.phase === 'countdown' ? 0 : hSim.speedMs;
              glb.footfallState.x = hSim.worldX;
              glb.footfallState.z = hSim.worldZ;
              glb.footfallState.heading = hSim.headingRad;
              glb.footfallState.v = vMps;
              glb.footfallState.wet = isTrackWetNow;
              if (justWhipped) {
                glb.controller.whip();
              }
              const ctrlState: HorseControlState = {
                rein: hSim.isCheckingRein,
                push: Boolean(hSim.isPushing),
                sprint: hSim.sprint.activeBoostRemaining > 0,
                tired: sim.phase === 'cooldown' || hSim.stamina < 14,
              };
              glb.controller.update(dt, vMps, ctrlState);
            } else if (rig) {
              rig.jockeyHead.visible = !(isJockeyPov && hSim.isPlayer);
              rig.root.position.set(hSim.worldX, hSim.worldY, hSim.worldZ);
              rig.root.rotation.y = -hSim.headingRad;

              if (rigShadowEnabledMap.get(hSim.id) !== wantShadow) {
                const meshes = rigShadowMeshesMap.get(hSim.id);
                if (meshes) {
                  for (let m = 0; m < meshes.length; m++) meshes[m].castShadow = wantShadow;
                }
                rigShadowEnabledMap.set(hSim.id, wantShadow);
              }

              const isFarLod = !isCooldownOrGate && !hSim.isPlayer && distSq > 78 * 78;
              if (isFarLod && (frameTick + hSim.gateNumber) % 2 !== 0) {
                continue;
              }

              updateHorseRigAnimation(rig, {
                animState: hSim.animState,
                stridePhase: hSim.stridePhase,
                speedKmh: hSim.speedKmh,
                curvature: hSim.curvature,
                jockeyLean: hSim.jockeyLean,
                jockeyLookYaw: hSim.jockeyLookYaw,
                jockeyCelebrate: hSim.jockeyCelebrate,
                isWet,
                legLength: hSim.profile.morphology.legLength,
                elapsedSec: elapsedTotal,
                stamina: hSim.stamina,
                isCheckingRein: hSim.isCheckingRein,
                accelerationMs2: hSim.accelerationMs2,
                wetnessLevel: sim.dynamicWeather.trackWetness,
                bodyLength: hSim.profile.morphology.bodyLength,
                sprintRemaining: hSim.sprint.activeBoostRemaining,
                whipSide: hSim.whipSide ?? 'right',
              });
            }
          }

          const player = sim.getPlayerHorse();
          const leader = sim.getLeader();
          _focusVec.set(player.worldX, player.worldY, player.worldZ);

          sceneBundle.updateWeatherAndEffects(
            dt,
            sim.horses,
            _focusVec,
            sim.events.gateOpened,
            sim.dynamicWeather,
            false,
            container.clientHeight || window.innerHeight
          );

          const captureCanvasResized = (maxW = 900, maxH = 506, quality = 0.86): string | undefined => {
            try {
              const src = renderer.domElement;
              const sw = src.width || 1;
              const sh = src.height || 1;
              const scale = Math.min(1, maxW / sw, maxH / sh);
              const tw = Math.max(320, Math.round(sw * scale));
              const th = Math.max(180, Math.round(sh * scale));
              const tmp = document.createElement('canvas');
              tmp.width = tw;
              tmp.height = th;
              const ctx = tmp.getContext('2d');
              if (!ctx) return src.toDataURL('image/jpeg', quality);
              ctx.drawImage(src, 0, 0, tw, th);
              return tmp.toDataURL('image/jpeg', quality);
            } catch {
              return undefined;
            }
          };

          const capturePhotoFinishFrame = () => {
            if (disposed || isContextLost || renderer.getContext().isContextLost()) return undefined;
            savedCamPos.copy(camera.position);
            savedCamQuat.copy(camera.quaternion);
            const savedFov = camera.fov;
            const prevPixelRatio = renderer.getPixelRatio();
            if (!isSoftwareGl) {
              renderer.setPixelRatio(Math.max(prevPixelRatio, Math.min(maxDprCap, window.devicePixelRatio || 1.5)));
            }
            camDirector.applyInstantPhotoFinishPose(camera, {
              leader,
              track: sim.track,
              finishLinePos: sceneBundle.finishLinePos,
              finishLineHeading: sceneBundle.finishLineHeading,
            });
            rigMap.forEach((rig) => rig.updateLod?.(camera));
            renderer.render(sceneBundle.scene, camera);
            const url = captureCanvasResized(920, 518, 0.88);
            renderer.setPixelRatio(prevPixelRatio);
            camera.position.copy(savedCamPos);
            camera.quaternion.copy(savedCamQuat);
            camera.fov = savedFov;
            camera.updateProjectionMatrix();
            return url;
          };

          const captureVictoryHeroFrame = (winnerHorse: HorseSimState) => {
            if (disposed || isContextLost || renderer.getContext().isContextLost()) return undefined;
            savedCamPos.copy(camera.position);
            savedCamQuat.copy(camera.quaternion);
            const savedFov = camera.fov;
            const prevPixelRatio = renderer.getPixelRatio();
            if (!isSoftwareGl) {
              renderer.setPixelRatio(Math.max(prevPixelRatio, Math.min(maxDprCap, window.devicePixelRatio || 1.5)));
            }
            camDirector.applyVictorySnapshotPose(camera, winnerHorse);
            rigMap.forEach((rig) => rig.updateLod?.(camera));
            renderer.render(sceneBundle.scene, camera);
            const url = captureCanvasResized(854, 480, 0.86);
            renderer.setPixelRatio(prevPixelRatio);
            camera.position.copy(savedCamPos);
            camera.quaternion.copy(savedCamQuat);
            camera.fov = savedFov;
            camera.updateProjectionMatrix();
            return url;
          };

          // Capture the REAL Photo-Finish at the exact instant Rank 1 crosses the finish wire!
          if (!winnerWireSnapshotUrl && sim.horses.some((h) => h.finished)) {
            winnerWireSnapshotUrl = capturePhotoFinishFrame();
            raceController.notifyFinish();
          }

          // Capture 3/4 Hero Victory Snapshot when player wins a Career Trophy
          const winnerHorse = sim.horses.find((h) => h.rank === 1) ?? leader;
          if (
            !victorySnapshotUrl &&
            raceConfig.mode === 'career' &&
            raceConfig.stage?.trophyName &&
            winnerHorse.finished &&
            winnerHorse.isPlayer &&
            winnerHorse.jockeyCelebrate >= 0.72
          ) {
            victorySnapshotUrl = captureVictoryHeroFrame(winnerHorse);
          }

          // Live post-finish flow: automatically transition into TV Broadcast -> 360° Victory Showcase while horses decelerate smoothly
          simPhaseRef.current = sim.phase;
          if (sim.phase === 'cooldown') {
            if (!postFinishCamStarted) {
              postFinishCamStarted = true;
              raceController.notifyFinish();
              camDirector.mode = 'tv';
            } else if (!postFinishOrbitSwitched && sim.cooldownTimer <= 2.6) {
              postFinishOrbitSwitched = true;
              if (camDirector.mode === 'tv' || camDirector.mode === 'follow' || camDirector.mode === 'sprint') {
                camDirector.mode = 'orbit360';
                camDirector.orbitAzimuth = 0.85;
                camDirector.orbitElevation = 0.22;
                camDirector.orbitDistance = 4.3;
                camDirector.autoOrbitSpeed = 0.36;
                camDirector.pauseAutoOrbit = false;
              }
            }
          }

          const runnerUp = sim.getRunnerUp();
          camDirector.update({
            camera,
            dt,
            player,
            leader,
            runnerUp,
            track: sim.track,
            finishLinePos: sceneBundle.finishLinePos,
            finishLineHeading: sceneBundle.finishLineHeading,
            raceDistance: raceConfig.distanceMeters,
            isPostFinish: sim.phase === 'cooldown',
          });

          const showLiveNames = sim.phase !== 'countdown';
          for (const hSim of sim.horses) {
            const np = nameplateMap.get(hSim.id);
            if (np) {
              updateHorseNameplateSprite(
                np.sprite,
                hSim.worldX,
                hSim.worldY,
                hSim.worldZ,
                camera,
                showLiveNames && !(isJockeyPov && hSim.isPlayer)
              );
            }
          }

          raceController.updateFrameAtmosphereAndCommentary(camDirector, camera.position);

          // Record and finalize standings seamlessly once cooldown finishes, WITHOUT cutting away from live 3D track!
          if ((sim.postFinishReady || sim.phase === 'finished') && !resultDispatched) {
            resultDispatched = true;
            raceController.notifyFinish();

            if (
              !victorySnapshotUrl &&
              raceConfig.mode === 'career' &&
              raceConfig.stage?.trophyName &&
              player.rank === 1
            ) {
              victorySnapshotUrl = captureVictoryHeroFrame(player);
            }

            const snapUrl = winnerWireSnapshotUrl ?? capturePhotoFinishFrame();
            const { summary, photoEntry } = sim.buildResultSummary(snapUrl);
            raceController.notifyPostRaceSummary(summary);
            callbacksRef.current.onRaceFinished(summary, photoEntry, victorySnapshotUrl);
          }
        }
      }

      if (disposed || isContextLost || renderer.getContext().isContextLost()) {
        isContextLost = true;
        return;
      }
      rigMap.forEach((rig) => {
        if (rig.root.visible) rig.updateLod?.(camera);
      });
      renderer.render(sceneBundle.scene, camera);

      // Emit HUD snapshot at ~22 Hz
      if (now - lastHudEmit > 45) {
        lastHudEmit = now;
        const player = sim.getPlayerHorse();
        const leader = sim.getLeader();
        const gapSec = Math.max(0, leader.distance - player.distance) / Math.max(12, player.speedMs);
        const totalReplayFrames = Math.max(1, sim.replayFrames.length);
        const startIdx = Math.min(totalReplayFrames - 1, Math.max(0, replayStartIdxRef.current));
        const replaySpan = Math.max(1, totalReplayFrames - startIdx);

        let laneAdvice: 'inside_open' | 'outside_open' | null = null;
        if (player.blockedAhead && sim.phase === 'racing') {
          const canGoIn = player.lane >= 0.85;
          const canGoOut = player.lane <= sim.track.config.laneCount - 1.85;
          const laneBlocked = (targetLane: number) =>
            sim.horses.some(
              (other) =>
                !other.isPlayer &&
                !other.finished &&
                Math.abs(other.lane - targetLane) < 0.88 &&
                other.distance - player.distance > -1.2 &&
                other.distance - player.distance < 4.8
            );
          const inFree = canGoIn && !laneBlocked(player.lane - 1.05);
          const outFree = canGoOut && !laneBlocked(player.lane + 1.05);
          if (inFree) laneAdvice = 'inside_open';
          else if (outFree) laneAdvice = 'outside_open';
        }

        const contactEdge =
          sim.phase === 'racing' && !replayModeRef.current
            ? sim.getPlayerContactEdge()
            : { side: null, intensity: 0 };

        let scenarioCue: HudSnapshot['scenarioCue'] = null;
        if (sim.phase === 'racing' && !replayModeRef.current) {
          const remM = raceConfig.distanceMeters - player.distance;
          const progressFrac = player.distance / Math.max(1, raceConfig.distanceMeters);
          const slingshotRem = sim.getPlayerSlingshotRemaining();
          const scen = raceConfig.scenarioSummary;
          const closeDuel =
            player.distance > 180 &&
            player.rank <= 3 &&
            sim.horses.some(
              (h) => !h.isPlayer && !h.finished && Math.abs(h.distance - player.distance) <= 1.85
            );
          if (slingshotRem > 0.15) {
            scenarioCue = { label: 'HAVA KORİDORU · +HIZ PATLAMASI', tone: 'sky' };
          } else if (player.sprint.specialFinalAvailable && player.sprint.activeBoostRemaining <= 0) {
            scenarioCue = { label: 'SON DÜZLÜK · FİNAL KAMÇI HAZIR', tone: 'rose' };
          } else if (closeDuel) {
            scenarioCue = { label: 'OMUZ OMUZA ZİRVE DÜELLOSU', tone: 'gold' };
          } else if (player.draftingActive && progressFrac < 0.72) {
            scenarioCue = { label: 'HAVA KORİDORUNDA · ENERJİ KORUNUYOR', tone: 'sky' };
          } else if (remM <= 350 && remM > 75 && player.rank >= 2 && player.rank <= 4 && gapSec < 0.78) {
            scenarioCue = {
              label:
                scen && (scen.playerRole === 'SÜRPRİZ' || scen.playerRole === 'BOMBA')
                  ? 'SÜRPRİZ ATAĞI · KUPA FIRSATI!'
                  : 'ATAK MESAFESİ · ZİRVE YAKIN',
              tone: 'emerald',
            };
          } else if (player.stamina < 24 && remM > 220) {
            scenarioCue = { label: 'DÜŞÜK STAMİNA · DİZGİNLE TOPARLA', tone: 'gold' };
          } else if (scen && progressFrac >= 0.12 && progressFrac <= 0.36) {
            if (scen.expectedTempo === 'Hızlı' && scen.frontRunnerCount >= 2) {
              scenarioCue = {
                label: `${scen.frontRunnerCount} KAÇAK ÖNDE · TEMPO YÜKSEK`,
                tone: 'gold',
              };
            } else if (scen.expectedTempo === 'Taktik') {
              scenarioCue = {
                label: 'TAKTİK TEMPO · VİRAJI İÇTEN AL',
                tone: 'sky',
              };
            }
          } else if (scen && remM <= 500 && remM > 260 && (scen.playerRole === 'BANKO' || scen.playerRole === 'FAVORİ') && player.rank > 3) {
            scenarioCue = { label: `${scen.playerRole} HAMLE ZAMANI · DIŞA AÇIL`, tone: 'emerald' };
          }
        }

        const drivingStatus = sim.getPlayerDrivingStatus();
        const snap: HudSnapshot = {
          phase: replayModeRef.current ? 'replay' : sim.phase,
          countdownSec: Math.max(0, sim.countdownTimer),
          cooldownRemainingSec:
            sim.phase === 'cooldown' ? Math.max(0, Math.round(sim.cooldownTimer * 10) / 10) : 0,
          raceTimeSec: sim.raceTimeSec,
          rank: player.rank,
          totalRunners: sim.horses.length,
          speedKmh: Math.round(player.speedKmh * 10) / 10,
          remainingMeters: Math.max(0, Math.round(raceConfig.distanceMeters - player.distance)),
          distanceMeters: raceConfig.distanceMeters,
          gapToLeaderSec: Math.round(gapSec * 100) / 100,
          stamina: Math.round(player.stamina),
          harmony: Math.round(player.harmony),
          rhythmProgress: player.rhythm.progress,
          rhythmLastQuality: player.rhythm.lastQuality,
          rhythmStreak: player.rhythm.streak,
          rhythmAttempts: player.rhythm.totalAttempts,
          sprintCharges: player.sprint.charges,
          sprintRegenFrac: player.sprint.regenTimer / 5.0,
          isSprinting: player.sprint.activeBoostRemaining > 0,
          isPushing: Boolean(player.isPushing),
          balanceLevel: Math.round(player.balance.level),
          balanceGreenMin: player.balance.greenMin,
          balanceGreenMax: player.balance.greenMax,
          inBalanceGreen: player.balance.inGreen,
          cornerPoise: Math.round(player.balance.cornerPoise * 100) / 100,
          postCornerRushReady: player.balance.postCornerRushReady,
          postCornerRushActive: player.balance.postCornerRushActive,
          whipSide: drivingStatus.whipSide,
          sameSideWhipWarn: drivingStatus.sameSideWhipWarn,
          tiredDriftDir: drivingStatus.tiredDriftDir,
          specialFinalAvailable: player.sprint.specialFinalAvailable,
          draftingActive: player.draftingActive,
          blockedAhead: player.blockedAhead,
          curvature: player.curvature,
          laneAdvice,
          cameraMode: camDirector.mode,
          tvAngleLabel: camDirector.mode === 'tv' ? camDirector.getTvAngleLabel() : undefined,
          minimapOutline,
          runners: sim.horses.map((h) => ({
            id: h.id,
            name: h.profile.name,
            rank: h.rank,
            x: h.worldX,
            z: h.worldZ,
            isPlayer: h.isPlayer,
            silkColor: h.jockey.silkPrimary,
          })),
          replayProgressFrac: Math.max(0, Math.min(1, (replayCursorRef.current - startIdx) / replaySpan)),
          isSlowMoReplay: replayModeRef.current && replaySpeedRef.current <= 0.45,
          replayPaused: replayPausedRef.current,
          replaySpeed: replaySpeedRef.current,
          replayScope: replayScopeRef.current,
          replayFocus: replayFocusRef.current,
          weatherEventType: sim.dynamicWeather.activeEvent,
          weatherEventLabel: sim.dynamicWeather.eventLabel,
          voiceError: latestVoiceError,
          startGate: { ...sim.startGate },
          postFinishReady: sim.postFinishReady,
          contactSide: contactEdge.side,
          contactFlash: contactEdge.intensity,
          isSavedReplay: false,
          scenarioCue,
        };
        callbacksRef.current.onHudUpdate(snap);
        callbacksRef.current.tutorialHook?.(snap);
      }

      // Dynamic adaptive resolution scaling: keeps frame budget steady on heavy mobile GPUs
      if (!isSoftwareGl && settingsRef.current.adaptiveResolution && rawDt > 0 && rawDt < 0.25) {
        frameTimeEmaMs = frameTimeEmaMs * 0.92 + rawDt * 1000 * 0.08;
        if (frameTick % 90 === 0 && frameTick > 0) {
          const maxTargetDpr = Math.min(
            window.devicePixelRatio || 1,
            settingsRef.current.graphicsQuality === 'low' ? 1 : maxDprCap
          );
          const downscaleThresholdMs = isCompactGpu ? 19.5 : 22.5;
          if (frameTimeEmaMs > downscaleThresholdMs && currentDprScale > 0.78) {
            currentDprScale = Math.max(0.75, Math.round((currentDprScale - 0.15) * 100) / 100);
            renderer.setPixelRatio(currentDprScale);
          } else if (frameTimeEmaMs < 13.0 && currentDprScale < maxTargetDpr) {
            currentDprScale = Math.min(maxTargetDpr, Math.round((currentDprScale + 0.1) * 100) / 100);
            renderer.setPixelRatio(currentDprScale);
          }
          if (isCompactGpu) {
            if (frameTimeEmaMs > 28 && renderer.shadowMap.enabled) {
              renderer.shadowMap.enabled = false;
            } else if (frameTimeEmaMs < 14 && !renderer.shadowMap.enabled && effectiveQuality !== 'low') {
              renderer.shadowMap.enabled = true;
            }
          }
        }
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    let orientationTimerA = 0;
    let orientationTimerB = 0;
    const onResize = () => {
      if (!container) return;
      const nw = container.clientWidth || window.innerWidth;
      const nh = container.clientHeight || window.innerHeight;
      isLandscapeRef.current = nw > nh;
      camera.aspect = nw / Math.max(1, nh);
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    const onOrientationChange = () => {
      onResize();
      window.clearTimeout(orientationTimerA);
      window.clearTimeout(orientationTimerB);
      orientationTimerA = window.setTimeout(onResize, 120);
      orientationTimerB = window.setTimeout(onResize, 300);
    };
    const screenOrient = typeof screen !== 'undefined' ? screen.orientation : undefined;
    const landscapeMql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(orientation: landscape)')
        : null;
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onOrientationChange);
    screenOrient?.addEventListener?.('change', onOrientationChange);
    window.visualViewport?.addEventListener('resize', onOrientationChange);
    landscapeMql?.addEventListener?.('change', onOrientationChange);

    return () => {
      disposed = true;
      commentaryAbort.abort();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.clearTimeout(orientationTimerA);
      window.clearTimeout(orientationTimerB);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onOrientationChange);
      screenOrient?.removeEventListener?.('change', onOrientationChange);
      window.visualViewport?.removeEventListener('resize', onOrientationChange);
      landscapeMql?.removeEventListener?.('change', onOrientationChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pointerdown', unlockAudio, { capture: true });
      window.removeEventListener('touchstart', unlockAudio, { capture: true });
      window.removeEventListener('touchend', unlockAudio, { capture: true });
      window.removeEventListener('click', unlockAudio, { capture: true });
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      raceController.dispose();
      playerRigRef.current = null;
      playerGlbRef.current = null;
      rigMap.forEach((r) => r.dispose());
      glbMap.forEach((g) => g.dispose());
      nameplateMap.forEach((np) => np.dispose());
      sceneBundle.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [raceConfig, savedReplay, controllerRef]);

  const triggerDoubleTapCameraCycle = (nowMs: number) => {
    if (nowMs - lastCamCycleTapAtRef.current < 350) return;
    lastCamCycleTapAtRef.current = nowMs;
    controllerRef.current?.cycleCamera();
  };

  // 360 Orbit Drag, Portrait Touch-Slide Lane Steering & Pinch Zoom handlers
  const onPointerDown = (e: React.PointerEvent) => {
    unlockSharedAudioContext();
    audioEngineRef.current?.ensureStarted();
    const tap = tapStateRef.current;
    if (!e.isPrimary) {
      tap.multiTouch = true;
      return;
    }
    tap.multiTouch = false;
    tap.downAt = performance.now();
    tap.downX = e.clientX;
    tap.downY = e.clientY;
    tap.maxMove = 0;

    pointerDraggingRef.current = true;
    touchAnchorXRef.current = e.clientX;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    if (
      cameraDirectorRef.current &&
      (replayModeRef.current || simPhaseRef.current === 'cooldown')
    ) {
      cameraDirectorRef.current.pauseAutoOrbit = true;
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.isPrimary) {
      const tap = tapStateRef.current;
      const moveDist = Math.hypot(e.clientX - tap.downX, e.clientY - tap.downY);
      if (moveDist > tap.maxMove) tap.maxMove = moveDist;
    }
    if (!pointerDraggingRef.current || !cameraDirectorRef.current) return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };

    if (
      (replayModeRef.current || simPhaseRef.current === 'cooldown') &&
      cameraDirectorRef.current.mode !== 'orbit360' &&
      Math.hypot(dx, dy) > 1.5
    ) {
      cameraDirectorRef.current.mode = 'orbit360';
      cameraDirectorRef.current.pauseAutoOrbit = true;
    }

    if (cameraDirectorRef.current.mode === 'orbit360') {
      touchSlideSteerRef.current = 0;
      cameraDirectorRef.current.adjustOrbit(-dx * 0.0085, dy * 0.006, 0);
    } else if (
      simPhaseRef.current === 'racing' &&
      !replayModeRef.current
    ) {
      const span = Math.max(58, Math.min(132, window.innerWidth * 0.18));
      let offset = e.clientX - touchAnchorXRef.current;
      // Trailing anchor clamp so reversing direction mid-swipe responds immediately
      if (offset > span) {
        touchAnchorXRef.current = e.clientX - span;
        offset = span;
      } else if (offset < -span) {
        touchAnchorXRef.current = e.clientX + span;
        offset = -span;
      }
      const deadzone = 7;
      const effective =
        Math.abs(offset) <= deadzone
          ? 0
          : (offset - Math.sign(offset) * deadzone) / (span - deadzone);
      touchSlideSteerRef.current = Math.max(
        -1,
        Math.min(1, effective * settingsRef.current.joystickSensitivity)
      );
    } else if (cameraDirectorRef.current.mode === 'jockey') {
      lookYawTouchRef.current = Math.max(-1, Math.min(1, lookYawTouchRef.current + dx * 0.008));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointerDraggingRef.current = false;
    touchSlideSteerRef.current = 0;
    if (cameraDirectorRef.current?.mode === 'jockey') {
      lookYawTouchRef.current = 0;
    }
    const tap = tapStateRef.current;
    if (e.type === 'pointerup' && e.isPrimary && !tap.multiTouch && e.pointerType !== 'mouse') {
      const nowMs = performance.now();
      const heldMs = nowMs - tap.downAt;
      if (heldMs <= 380 && tap.maxMove < 18) {
        const sincePrev = nowMs - tap.lastTapAt;
        const tapGapDist = Math.hypot(e.clientX - tap.lastTapX, e.clientY - tap.lastTapY);
        if (sincePrev <= 440 && tapGapDist <= 42) {
          tap.lastTapAt = 0;
          triggerDoubleTapCameraCycle(nowMs);
        } else {
          tap.lastTapAt = nowMs;
          tap.lastTapX = e.clientX;
          tap.lastTapY = e.clientY;
        }
      } else {
        tap.lastTapAt = 0;
      }
    }
  };
  const onPointerCancelOrLeave = () => {
    pointerDraggingRef.current = false;
    touchSlideSteerRef.current = 0;
    tapStateRef.current.lastTapAt = 0;
    if (cameraDirectorRef.current?.mode === 'jockey') {
      lookYawTouchRef.current = 0;
    }
  };
  const onDoubleClick = () => {
    triggerDoubleTapCameraCycle(performance.now());
  };
  const onWheel = (e: React.WheelEvent) => {
    if (!cameraDirectorRef.current) return;
    if (
      (replayModeRef.current || simPhaseRef.current === 'cooldown') &&
      cameraDirectorRef.current.mode !== 'orbit360'
    ) {
      cameraDirectorRef.current.mode = 'orbit360';
      cameraDirectorRef.current.pauseAutoOrbit = true;
    }
    if (cameraDirectorRef.current.mode === 'orbit360') {
      cameraDirectorRef.current.adjustOrbit(0, 0, e.deltaY * 0.005);
    }
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length >= 2) {
      tapStateRef.current.multiTouch = true;
      tapStateRef.current.lastTapAt = 0;
    }
    if (e.touches.length === 2 && cameraDirectorRef.current) {
      if (
        (replayModeRef.current || simPhaseRef.current === 'cooldown') &&
        cameraDirectorRef.current.mode !== 'orbit360'
      ) {
        cameraDirectorRef.current.mode = 'orbit360';
        cameraDirectorRef.current.pauseAutoOrbit = true;
      }
      if (cameraDirectorRef.current.mode === 'orbit360') {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        if (pinchDistRef.current !== null) {
          const diff = pinchDistRef.current - dist;
          cameraDirectorRef.current.adjustOrbit(0, 0, diff * 0.025);
        }
        pinchDistRef.current = dist;
      }
    }
  };
  const onTouchEnd = () => {
    pinchDistRef.current = null;
    touchSlideSteerRef.current = 0;
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancelOrLeave}
      onPointerLeave={onPointerCancelOrLeave}
      onDoubleClick={onDoubleClick}
      onWheel={onWheel}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      className="w-full h-full touch-none"
    />
  );
};
