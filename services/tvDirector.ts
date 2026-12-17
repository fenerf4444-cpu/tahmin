import * as THREE from 'three';
import { getFinishZ, getTrackFrame, SimHorseState, TRACK_FINISH_S } from './racePhysics';

export type CameraMode =
  | 'auto'
  | 'jockey4'
  | 'drone'
  | 'helicopter'
  | 'rail'
  | 'chase'
  | 'finish'
  | 'orbit';

export interface TVCameraOutput {
  angleLabel: string;
  povHorseId?: string | null;
}

// Pre-allocated scratch vectors (zero GC in render loop)
const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _currentLook = new THREE.Vector3(0, 1.5, 0);
let _lastAutoShot = '';
let _needsInitialSnap = true;

export function resetTVDirector() {
  _lastAutoShot = '';
  _needsInitialSnap = true;
}

function getEffectivePortraitFov(baseFov: number, aspect: number): number {
  if (aspect >= 0.98) return baseFov;
  // Widen vertical FOV on narrow portrait viewports so full field & rails stay visible
  const boost = 1 + (1 - Math.max(0.42, aspect)) * 0.48;
  return THREE.MathUtils.clamp(baseFov * boost, baseFov, 70);
}

export function updateTVBroadcastCamera(
  camera: THREE.PerspectiveCamera,
  mode: CameraMode,
  states: SimHorseState[],
  targetHorseId: string | null,
  trackWidth: number,
  leaderProgress: number,
  raceStatus: 'idle' | 'countdown' | 'running' | 'photofreeze' | 'replay5s' | 'finished',
  dt: number,
  replayProgress = 0
): TVCameraOutput {
  if (states.length === 0 || mode === 'orbit') {
    return { angleLabel: 'Serbest Kamera' };
  }

  // Pick focus horse: user-selected horse OR current race leader
  const ranked = [...states].sort((a, b) => a.rank - b.rank);
  const leader = ranked[0];
  const focusHorse =
    (targetHorseId ? states.find((h) => h.horse.id === targetHorseId) : null) || leader;
  const fourthHorse = ranked[Math.min(3, ranked.length - 1)] || leader;

  const frame = getTrackFrame(focusHorse.s, focusHorse.lateral);
  const centerFrame = getTrackFrame(focusHorse.s, trackWidth * 0.5);
  const finishZ = getFinishZ();

  let shotId: string = mode;
  let angleLabel = 'TV Yayını';
  let desiredFov = 40;
  let hardCut = _needsInitialSnap;
  let dampSpeed = 4.8;

  if (raceStatus === 'photofreeze') {
    shotId = 'photofreeze-wire';
    angleLabel = 'AYNA · FOTOFİNİŞ ÇEKİMİ';
    desiredFov = 29;
    _desiredPos.set(-10.5, 2.75, finishZ + 1.8);
    _desiredLook.set(trackWidth * 0.48, 1.25, finishZ);
    hardCut = _lastAutoShot !== shotId;
    _lastAutoShot = shotId;
    dampSpeed = 10.0;
  } else if (raceStatus === 'replay5s') {
    shotId = 'replay-5s-stretch';
    angleLabel = 'SON ANLAR TEKRARI';
    desiredFov = 32;
    const sweepZ = finishZ + 10.5 - replayProgress * 6.5;
    _desiredPos.set(-11.8, 3.3, sweepZ);
    _desiredLook.set(trackWidth * 0.46, 1.32, Math.min(finishZ + 1, frame.z));
    hardCut = _lastAutoShot !== shotId;
    _lastAutoShot = shotId;
    dampSpeed = 7.2;
  } else if (raceStatus === 'idle' || raceStatus === 'countdown') {
    const gateCenter = getTrackFrame(0, trackWidth * 0.5);
    const t = performance.now() * 0.0004;
    _desiredPos.set(
      gateCenter.x + 15 + Math.sin(t) * 2.4,
      4.0,
      gateCenter.z - 14
    );
    _desiredLook.set(gateCenter.x, 1.35, gateCenter.z + 1);
    angleLabel = 'Start Çıkışı';
    desiredFov = 40;
    dampSpeed = 3.2;
  } else if (mode === 'auto') {
    if (leaderProgress < 0.20) {
      // Phase 1: Broadcast TV Camera from start gate exit
      shotId = 'auto-tv-start';
      angleLabel = 'TV Yayını · Start';
      desiredFov = 38;
      _desiredPos.set(
        centerFrame.x - centerFrame.nx * (trackWidth * 0.5 + 11.5) + centerFrame.tx * 16,
        4.1,
        centerFrame.z - centerFrame.nz * (trackWidth * 0.5 + 11.5) + centerFrame.tz * 16
      );
      _desiredLook.set(centerFrame.x, 1.35, centerFrame.z);
      dampSpeed = 4.6;
    } else if (leaderProgress < 0.44) {
      // Phase 2: 4th-place Jockey POV looking forward through the front pack
      shotId = 'auto-jockey4';
      angleLabel = `4. Jokey Gözü (#${fourthHorse.horse.startNumber})`;
      desiredFov = 48;
      const f4 = getTrackFrame(fourthHorse.s, fourthHorse.lateral);
      const bob = Math.sin(fourthHorse.gallopPhase) * 0.045;
      _desiredPos.set(
        f4.x - f4.tx * 0.15,
        2.12 + bob,
        f4.z - f4.tz * 0.15
      );
      _desiredLook.set(
        f4.x + f4.tx * 17.5,
        1.52 + bob * 0.5,
        f4.z + f4.tz * 17.5
      );
      dampSpeed = 10.5;
    } else if (leaderProgress < 0.68) {
      // Phase 3: Drone aerial sweeping camera around the far bend into straight
      shotId = 'auto-drone';
      angleLabel = 'Drone Kamerası';
      desiredFov = 37;
      _desiredPos.set(
        centerFrame.x - centerFrame.nx * (trackWidth * 0.5 + 16) - centerFrame.tx * 11,
        11.2,
        centerFrame.z - centerFrame.nz * (trackWidth * 0.5 + 16) - centerFrame.tz * 11
      );
      _desiredLook.set(centerFrame.x + centerFrame.tx * 6, 1.25, centerFrame.z + centerFrame.tz * 6);
      dampSpeed = 4.2;
    } else {
      // Phase 4: Last 400m best dramatic low-angle stretch & mirror finish camera
      shotId = 'auto-best400';
      angleLabel = leaderProgress >= 0.90 ? 'Son Metreler · Ağır Çekim' : 'Son 400m · Ana Yayın';
      desiredFov = 32;
      const leadPairMidZ = ranked[1]
        ? (frame.z + getTrackFrame(ranked[1].s, ranked[1].lateral).z) * 0.5
        : frame.z;
      _desiredPos.set(
        -12.2,
        3.2,
        Math.min(finishZ + 12.0, leadPairMidZ + 13.5)
      );
      _desiredLook.set(
        trackWidth * 0.46,
        1.28,
        Math.min(finishZ + 1.0, leadPairMidZ)
      );
      dampSpeed = 5.6;
    }

    if (_lastAutoShot !== '' && _lastAutoShot !== shotId) {
      hardCut = true;
    }
    _lastAutoShot = shotId;
  } else if (mode === 'jockey4') {
    angleLabel = `4. Jokey Gözü (#${fourthHorse.horse.startNumber})`;
    desiredFov = 48;
    const f4 = getTrackFrame(fourthHorse.s, fourthHorse.lateral);
    const bob = Math.sin(fourthHorse.gallopPhase) * 0.045;
    _desiredPos.set(f4.x - f4.tx * 0.15, 2.12 + bob, f4.z - f4.tz * 0.15);
    _desiredLook.set(f4.x + f4.tx * 17.5, 1.52 + bob * 0.5, f4.z + f4.tz * 17.5);
    dampSpeed = 10.5;
  } else if (mode === 'drone') {
    angleLabel = 'Drone Ekranı';
    desiredFov = 37;
    _desiredPos.set(
      centerFrame.x - centerFrame.nx * (trackWidth * 0.5 + 16) - centerFrame.tx * 11,
      11.2,
      centerFrame.z - centerFrame.nz * (trackWidth * 0.5 + 16) - centerFrame.tz * 11
    );
    _desiredLook.set(centerFrame.x + centerFrame.tx * 6, 1.25, centerFrame.z + centerFrame.tz * 6);
    dampSpeed = 4.2;
  } else if (mode === 'helicopter') {
    angleLabel = 'Helikopter Takip';
    desiredFov = 36;
    _desiredPos.set(
      centerFrame.x - centerFrame.nx * (trackWidth * 0.5 + 20) - centerFrame.tx * 13,
      7.6,
      centerFrame.z - centerFrame.nz * (trackWidth * 0.5 + 20) - centerFrame.tz * 13
    );
    _desiredLook.set(centerFrame.x + centerFrame.tx * 6, 1.2, centerFrame.z + centerFrame.tz * 6);
  } else if (mode === 'rail') {
    angleLabel = 'Bariyer Yakın Telefoto';
    desiredFov = 33;
    _desiredPos.set(
      centerFrame.x - centerFrame.nx * (trackWidth * 0.5 + 9.5) + centerFrame.tx * 11,
      2.9,
      centerFrame.z - centerFrame.nz * (trackWidth * 0.5 + 9.5) + centerFrame.tz * 11
    );
    _desiredLook.set(frame.x, 1.25, frame.z);
    dampSpeed = 6.0;
  } else if (mode === 'chase') {
    angleLabel = targetHorseId ? `Özel Takip: #${focusHorse.horse.startNumber}` : 'Lider Arkası Takip';
    desiredFov = 38;
    _desiredPos.set(
      centerFrame.x - centerFrame.tx * 15.0 - centerFrame.nx * 4.5,
      4.0,
      centerFrame.z - centerFrame.tz * 15.0 - centerFrame.nz * 4.5
    );
    _desiredLook.set(frame.x + frame.tx * 7, 1.3, frame.z + frame.tz * 7);
    dampSpeed = 5.6;
  } else if (mode === 'finish') {
    angleLabel = 'Sabit Foto Finiş Hattı';
    desiredFov = 31;
    _desiredPos.set(-13.0, 3.6, finishZ + 5.0);
    _desiredLook.set(trackWidth * 0.46, 1.3, finishZ - 1.0);
    dampSpeed = 8.0;
  }

  desiredFov = getEffectivePortraitFov(desiredFov, camera.aspect || 1.6);

  // Guard against invalid coordinates
  const validCoords =
    Number.isFinite(_desiredPos.x) &&
    Number.isFinite(_desiredPos.y) &&
    Number.isFinite(_desiredPos.z) &&
    Number.isFinite(_desiredLook.x) &&
    Number.isFinite(_desiredLook.y) &&
    Number.isFinite(_desiredLook.z);

  if (validCoords) {
    if (hardCut) {
      camera.position.copy(_desiredPos);
      _currentLook.copy(_desiredLook);
      camera.fov = desiredFov;
      camera.updateProjectionMatrix();
      _needsInitialSnap = false;
    } else {
      const safeDt = Math.max(0.001, Math.min(dt, 0.1));
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _desiredPos.x, dampSpeed, safeDt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _desiredPos.y, dampSpeed, safeDt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _desiredPos.z, dampSpeed, safeDt);

      _currentLook.x = THREE.MathUtils.damp(_currentLook.x, _desiredLook.x, dampSpeed + 1.5, safeDt);
      _currentLook.y = THREE.MathUtils.damp(_currentLook.y, _desiredLook.y, dampSpeed + 1.5, safeDt);
      _currentLook.z = THREE.MathUtils.damp(_currentLook.z, _desiredLook.z, dampSpeed + 1.5, safeDt);

      if (Math.abs(camera.fov - desiredFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, desiredFov, 4, safeDt);
        camera.updateProjectionMatrix();
      }
    }
    camera.lookAt(_currentLook);
  }

  void TRACK_FINISH_S;
  return { angleLabel };
}

import { TrackGeometryEngine } from '../engine/TrackGeometryEngine';

export interface HippodromeCamRunner {
  id: string;
  startNumber: string;
  name: string;
  raceDistance: number;
  lane: number;
  stridePhase: number; // 0..1 cycles
  rank: number;
}

export function updateHippodromeTVBroadcastCamera(
  camera: THREE.PerspectiveCamera,
  track: TrackGeometryEngine,
  mode: CameraMode,
  runners: HippodromeCamRunner[],
  targetHorseId: string | null,
  leaderProgress: number,
  raceStatus: 'idle' | 'countdown' | 'running' | 'photofreeze' | 'replay5s' | 'finished',
  dt: number,
  replayProgress = 0
): TVCameraOutput {
  if (runners.length === 0 || mode === 'orbit') {
    return { angleLabel: 'Serbest Kamera' };
  }

  const ranked = [...runners].sort((a, b) => a.rank - b.rank);
  const leader = ranked[0];
  const focusHorse =
    (targetHorseId ? runners.find((h) => h.id === targetHorseId) : null) || leader;
  const fourthHorse =
    (targetHorseId ? runners.find((h) => h.id === targetHorseId) : null) ||
    ranked[Math.min(3, ranked.length - 1)] ||
    leader;

  const halfW = (track.effectiveTrackWidth ?? track.config.trackWidth) * 0.5;
  const focusSample = track.sampleHorsePosition(focusHorse.raceDistance, focusHorse.lane);
  const centerSample = track.sampleSurfaceCenterline(track.raceDistanceToArcS(focusHorse.raceDistance));
  const finishSample = track.sampleSurfaceCenterline(track.finishArcS);
  const startSample = track.sampleSurfaceCenterline(track.raceDistanceToArcS(0));

  let shotId: string = mode;
  let angleLabel = 'TV Yayını';
  let desiredFov = 38;
  let hardCut = _needsInitialSnap;
  let dampSpeed = 4.8;
  let povHorseId: string | null = null;

  if (raceStatus === 'photofreeze') {
    shotId = 'photofreeze-wire';
    angleLabel = 'AYNA · FOTOFİNİŞ ÇEKİMİ';
    desiredFov = 23;
    const leaderSample = track.sampleHorsePosition(leader.raceDistance, leader.lane);
    const dx = leaderSample.x - finishSample.x;
    const dz = leaderSample.z - finishSample.z;
    const leaderLat = dx * finishSample.normalX + dz * finishSample.normalZ;
    const camSideOffset = Math.min(-(halfW + 3.2), leaderLat - 12.5);
    _desiredPos.set(
      finishSample.x + finishSample.normalX * camSideOffset + finishSample.tangentX * 0.42,
      1.56,
      finishSample.z + finishSample.normalZ * camSideOffset + finishSample.tangentZ * 0.42
    );
    _desiredLook.set(
      finishSample.x + finishSample.normalX * (leaderLat * 0.92) + finishSample.tangentX * 0.14,
      1.28,
      finishSample.z + finishSample.normalZ * (leaderLat * 0.92) + finishSample.tangentZ * 0.14
    );
    hardCut = _lastAutoShot !== shotId;
    _lastAutoShot = shotId;
    dampSpeed = 12.0;
  } else if (raceStatus === 'replay5s') {
    shotId = 'replay-5s-stretch';
    angleLabel = 'SON ANLAR TEKRARI';
    desiredFov = 30;
    const stretchLead = track.sampleHorsePosition(leader.raceDistance, leader.lane);
    const camAdvance = 4.2 - replayProgress * 4.0;
    _desiredPos.set(
      finishSample.x - finishSample.normalX * (halfW + 9.4) + finishSample.tangentX * camAdvance,
      2.85,
      finishSample.z - finishSample.normalZ * (halfW + 9.4) + finishSample.tangentZ * camAdvance
    );
    _desiredLook.set(stretchLead.x, stretchLead.y + 1.28, stretchLead.z);
    hardCut = _lastAutoShot !== shotId;
    _lastAutoShot = shotId;
    dampSpeed = 7.5;
  } else if (raceStatus === 'idle' || raceStatus === 'countdown') {
    shotId = 'start-gate-cam';
    angleLabel = 'Start Çıkışı';
    desiredFov = 39;
    const t = performance.now() * 0.0005;
    _desiredPos.set(
      startSample.x + startSample.tangentX * 14.0 - startSample.normalX * (7.4 + Math.sin(t) * 1.4),
      3.15,
      startSample.z + startSample.tangentZ * 14.0 - startSample.normalZ * (7.4 + Math.sin(t) * 1.4)
    );
    _desiredLook.set(
      startSample.x + startSample.tangentX * 0.5,
      1.42,
      startSample.z + startSample.tangentZ * 0.5
    );
    dampSpeed = 3.8;
  } else if (mode === 'auto') {
    if (leaderProgress < 0.18) {
      // Phase 1: Broadcast TV Camera from start gate exit
      shotId = 'auto-tv-start';
      angleLabel = 'TV Yayını · Start';
      desiredFov = 38;
      _desiredPos.set(
        centerSample.x - centerSample.normalX * (halfW + 10.2) + centerSample.tangentX * 14.5,
        4.0,
        centerSample.z - centerSample.normalZ * (halfW + 10.2) + centerSample.tangentZ * 14.5
      );
      _desiredLook.set(
        focusSample.x + centerSample.tangentX * 2.2,
        focusSample.y + 1.32,
        focusSample.z + centerSample.tangentZ * 2.2
      );
      dampSpeed = 4.6;
    } else if (leaderProgress < 0.42) {
      // Phase 2: Visor-stabilized Jockey POV looking cleanly over horse ears & crest
      shotId = 'auto-jockey4';
      angleLabel = `4. Jokey Gözü (#${fourthHorse.startNumber})`;
      desiredFov = 58;
      povHorseId = fourthHorse.id;
      const f4 = track.sampleHorsePosition(fourthHorse.raceDistance, fourthHorse.lane);
      const strideRad = fourthHorse.stridePhase * Math.PI * 2;
      const bob = Math.sin(strideRad) * 0.028;
      const surge = Math.cos(strideRad) * 0.015;
      const apexAngle = Math.atan2(f4.tangentZ, f4.tangentX) - f4.curvature * 10.0;
      _desiredPos.set(
        f4.x + f4.tangentX * (0.34 + surge),
        f4.y + 2.08 + bob,
        f4.z + f4.tangentZ * (0.34 + surge)
      );
      _desiredLook.set(
        _desiredPos.x + Math.cos(apexAngle) * 18.0,
        f4.y + 1.36 + bob * 0.4,
        _desiredPos.z + Math.sin(apexAngle) * 18.0
      );
      dampSpeed = 24.0;
    } else if (leaderProgress < 0.68) {
      // Phase 3: Drone aerial sweeping camera around the far bend into straight
      shotId = 'auto-drone';
      angleLabel = 'Drone Kamerası';
      desiredFov = 36;
      _desiredPos.set(
        centerSample.x - centerSample.normalX * (halfW + 16.5) - centerSample.tangentX * 11.5,
        10.4,
        centerSample.z - centerSample.normalZ * (halfW + 16.5) - centerSample.tangentZ * 11.5
      );
      _desiredLook.set(
        centerSample.x + centerSample.tangentX * 7.5,
        1.25,
        centerSample.z + centerSample.tangentZ * 7.5
      );
      dampSpeed = 4.2;
    } else {
      // Phase 4: Last 400m dramatic home stretch & wire finish camera
      shotId = 'auto-best400';
      angleLabel = leaderProgress >= 0.90 ? 'Son Metreler · Ağır Çekim' : 'Son Düzlük · Ana Yayın';
      desiredFov = 31;
      const leadPair =
        ranked[1] && ranked[1].id !== leader.id
          ? track.sampleHorsePosition(ranked[1].raceDistance, ranked[1].lane)
          : focusSample;
      const midX = (focusSample.x + leadPair.x) * 0.5;
      const midZ = (focusSample.z + leadPair.z) * 0.5;
      const distBeforeFinish = Math.min(18, Math.max(2, track.raceDistance - focusHorse.raceDistance));
      const lookAdvance = Math.min(14, distBeforeFinish * 0.85);
      _desiredPos.set(
        centerSample.x - centerSample.normalX * (halfW + 11.2) + centerSample.tangentX * lookAdvance,
        3.45,
        centerSample.z - centerSample.normalZ * (halfW + 11.2) + centerSample.tangentZ * lookAdvance
      );
      _desiredLook.set(midX, 1.30, midZ);
      dampSpeed = 5.4;
    }

    if (_lastAutoShot !== '' && _lastAutoShot !== shotId) {
      hardCut = true;
    }
    _lastAutoShot = shotId;
  } else if (mode === 'jockey4') {
    angleLabel = `Jokey Gözü (#${fourthHorse.startNumber})`;
    desiredFov = 58;
    povHorseId = fourthHorse.id;
    const f4 = track.sampleHorsePosition(fourthHorse.raceDistance, fourthHorse.lane);
    const strideRad = fourthHorse.stridePhase * Math.PI * 2;
    const bob = Math.sin(strideRad) * 0.028;
    const surge = Math.cos(strideRad) * 0.015;
    const apexAngle = Math.atan2(f4.tangentZ, f4.tangentX) - f4.curvature * 10.0;
    _desiredPos.set(
      f4.x + f4.tangentX * (0.34 + surge),
      f4.y + 2.08 + bob,
      f4.z + f4.tangentZ * (0.34 + surge)
    );
    _desiredLook.set(
      _desiredPos.x + Math.cos(apexAngle) * 18.0,
      f4.y + 1.36 + bob * 0.4,
      _desiredPos.z + Math.sin(apexAngle) * 18.0
    );
    dampSpeed = 24.0;
  } else if (mode === 'drone') {
    angleLabel = 'Drone Ekranı';
    desiredFov = 36;
    _desiredPos.set(
      centerSample.x - centerSample.normalX * (halfW + 16.5) - centerSample.tangentX * 11.5,
      10.4,
      centerSample.z - centerSample.normalZ * (halfW + 16.5) - centerSample.tangentZ * 11.5
    );
    _desiredLook.set(centerSample.x + centerSample.tangentX * 7.5, 1.25, centerSample.z + centerSample.tangentZ * 7.5);
    dampSpeed = 4.2;
  } else if (mode === 'helicopter') {
    angleLabel = 'Helikopter Takip';
    desiredFov = 38;
    _desiredPos.set(
      centerSample.x - centerSample.normalX * (halfW + 26) - centerSample.tangentX * 16,
      18.5,
      centerSample.z - centerSample.normalZ * (halfW + 26) - centerSample.tangentZ * 16
    );
    _desiredLook.set(centerSample.x + centerSample.tangentX * 6, 1.2, centerSample.z + centerSample.tangentZ * 6);
    dampSpeed = 4.0;
  } else if (mode === 'rail') {
    angleLabel = 'Bariyer Yakın Telefoto';
    desiredFov = 30;
    _desiredPos.set(
      centerSample.x - centerSample.normalX * (halfW + 7.4) + centerSample.tangentX * 10.5,
      2.2,
      centerSample.z - centerSample.normalZ * (halfW + 7.4) + centerSample.tangentZ * 10.5
    );
    _desiredLook.set(focusSample.x, focusSample.y + 1.25, focusSample.z);
    dampSpeed = 6.2;
  } else if (mode === 'chase') {
    angleLabel = targetHorseId ? `Özel Takip: #${focusHorse.startNumber}` : 'Lider Arkası Takip';
    desiredFov = 46;
    _desiredPos.set(
      focusSample.x - focusSample.tangentX * 6.0 - focusSample.normalX * 2.0,
      focusSample.y + 2.35,
      focusSample.z - focusSample.tangentZ * 6.0 - focusSample.normalZ * 2.0
    );
    _desiredLook.set(
      focusSample.x + focusSample.tangentX * 8.5,
      focusSample.y + 1.32,
      focusSample.z + focusSample.tangentZ * 8.5
    );
    dampSpeed = 7.2;
  } else if (mode === 'finish') {
    angleLabel = 'Sabit Foto Finiş Hattı';
    desiredFov = 28;
    _desiredPos.set(
      finishSample.x - finishSample.normalX * (halfW + 8.5) + finishSample.tangentX * 1.5,
      2.4,
      finishSample.z - finishSample.normalZ * (halfW + 8.5) + finishSample.tangentZ * 1.5
    );
    _desiredLook.set(finishSample.x, 1.3, finishSample.z);
    dampSpeed = 8.0;
  }

  desiredFov = getEffectivePortraitFov(desiredFov, camera.aspect || 1.6);

  const validCoords =
    Number.isFinite(_desiredPos.x) &&
    Number.isFinite(_desiredPos.y) &&
    Number.isFinite(_desiredPos.z) &&
    Number.isFinite(_desiredLook.x) &&
    Number.isFinite(_desiredLook.y) &&
    Number.isFinite(_desiredLook.z);

  if (validCoords) {
    if (hardCut) {
      camera.position.copy(_desiredPos);
      _currentLook.copy(_desiredLook);
      camera.fov = desiredFov;
      camera.updateProjectionMatrix();
      _needsInitialSnap = false;
    } else {
      const safeDt = Math.max(0.001, Math.min(dt, 0.1));
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _desiredPos.x, dampSpeed, safeDt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _desiredPos.y, dampSpeed, safeDt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _desiredPos.z, dampSpeed, safeDt);

      _currentLook.x = THREE.MathUtils.damp(_currentLook.x, _desiredLook.x, dampSpeed + 1.5, safeDt);
      _currentLook.y = THREE.MathUtils.damp(_currentLook.y, _desiredLook.y, dampSpeed + 1.5, safeDt);
      _currentLook.z = THREE.MathUtils.damp(_currentLook.z, _desiredLook.z, dampSpeed + 1.5, safeDt);

      if (Math.abs(camera.fov - desiredFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, desiredFov, 4, safeDt);
        camera.updateProjectionMatrix();
      }
    }
    camera.lookAt(_currentLook);
  }

  return { angleLabel, povHorseId };
}
