import * as THREE from 'three';
import { CameraMode, HorseSimState } from '../types/game';
import { TrackGeometryEngine } from './TrackGeometryEngine';

// Module-scope reusable math helpers (Zero GC in render loop)
const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _viewDir = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);

export class CameraDirector {
  public mode: CameraMode = 'follow';
  public reducedMotion = false;

  // 360 Free Orbit state (never affects horse world orientation!)
  public orbitAzimuth = 0.42; // radians relative to behind-horse
  public orbitElevation = 0.22; // radians
  public orbitDistance = 4.2;
  public autoOrbitSpeed = 0; // gentle auto-sweep during post-finish showcase or replay
  public pauseAutoOrbit = false;

  private currentPos = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  private currentFov = 54;
  private currentRoll = 0;
  private initialized = false;
  private lastActiveMode: CameraMode | null = null;
  private tvAngleTimer = 0;
  private tvSubMode = 0;
  private lastTvShotKey = '';
  private tvManualOverrideTimer = 0;
  private tvStretchActive = false;
  private droneElapsed = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;

  public reset(pos: THREE.Vector3, headingRad: number) {
    _forward.set(Math.cos(headingRad), 0, Math.sin(headingRad));
    this.currentPos.copy(pos).addScaledVector(_forward, -8).add(new THREE.Vector3(0, 3.2, 0));
    this.currentLook.copy(pos).addScaledVector(_forward, 6).add(new THREE.Vector3(0, 1.4, 0));
    this.currentRoll = 0;
    this.droneElapsed = 0;
    this.lastActiveMode = null;
    this.lastTvShotKey = '';
    this.tvManualOverrideTimer = 0;
    this.tvStretchActive = false;
    this.tvAngleTimer = 5.4;
    this.tvSubMode = 0;
    this.initialized = true;
  }

  public cycleTvAngle(): number {
    this.mode = 'tv';
    this.tvSubMode = (this.tvSubMode + 1) % 4;
    this.tvAngleTimer = 6.8;
    this.tvManualOverrideTimer = 6.8;
    return this.tvSubMode;
  }

  public getTvAngleLabel(): string {
    if (this.tvStretchActive && this.tvManualOverrideTimer <= 0) {
      return 'Düzlük';
    }
    switch (this.tvSubMode) {
      case 0:
        return 'Dış Tele';
      case 1:
        return 'Ön 3/4';
      case 2:
        return 'Kule';
      default:
        return 'İç Ray';
    }
  }

  public triggerShake(intensity = 0.16, duration = 0.28) {
    if (this.reducedMotion) return;
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  public adjustOrbit(deltaYaw: number, deltaPitch: number, deltaZoom = 0) {
    this.orbitAzimuth += deltaYaw;
    this.orbitElevation = THREE.MathUtils.clamp(this.orbitElevation + deltaPitch, 0.08, 1.15);
    this.orbitDistance = THREE.MathUtils.clamp(this.orbitDistance + deltaZoom, 2.6, 10.5);
  }

  /**
   * Computes authentic trackside Photo-Finish Wire framing perpendicular to the Finish Line
   * locked tightly onto the leader's lateral lane along the wire so noses fill the frame.
   */
  public computePhotoFinishPose(params: {
    leader: HorseSimState;
    track: TrackGeometryEngine;
    finishLinePos: THREE.Vector3;
    finishLineHeading: number;
  }) {
    const { leader, track, finishLinePos, finishLineHeading } = params;
    const finFwdX = Math.cos(finishLineHeading);
    const finFwdZ = Math.sin(finishLineHeading);
    const finRightX = -finFwdZ;
    const finRightZ = finFwdX;
    const halfW = (track.effectiveTrackWidth ?? track.config.trackWidth) * 0.5;

    // Project leader lateral lane offset onto finish cross-axis so camera tracks tight across lanes
    const dx = leader.worldX - finishLinePos.x;
    const dz = leader.worldZ - finishLinePos.z;
    const leaderLat = dx * finRightX + dz * finRightZ;

    // Position lens right inside inner rail (-finRight), ~10-16m from horse path, tight along wire
    const camSideOffset = Math.min(-(halfW + 1.8), leaderLat - 12.5);
    _desiredPos.set(
      finishLinePos.x + finRightX * camSideOffset + finFwdX * 0.32,
      1.54,
      finishLinePos.z + finRightZ * camSideOffset + finFwdZ * 0.32
    );
    const lookLat = leaderLat * 0.94;
    _desiredLook.set(
      finishLinePos.x + finRightX * lookLat + finFwdX * 0.16,
      1.26,
      finishLinePos.z + finRightZ * lookLat + finFwdZ * 0.16
    );
  }

  /**
   * Instantly places the Three.js camera on the official Photo-Finish wire without damping
   * so single-frame winner snapshots are razor-sharp and tightly framed.
   */
  public applyInstantPhotoFinishPose(
    camera: THREE.PerspectiveCamera,
    params: {
      leader: HorseSimState;
      track: TrackGeometryEngine;
      finishLinePos: THREE.Vector3;
      finishLineHeading: number;
    }
  ) {
    this.computePhotoFinishPose(params);
    camera.up.set(0, 1, 0);
    camera.position.copy(_desiredPos);
    camera.fov = 22;
    camera.updateProjectionMatrix();
    camera.lookAt(_desiredLook);
    camera.updateMatrixWorld(true);
  }

  /**
   * Instantly places the camera at a dramatic 3/4 front-side victory angle for Trophy Gallery snapshots.
   */
  public applyVictorySnapshotPose(camera: THREE.PerspectiveCamera, winner: HorseSimState) {
    const fwdX = Math.cos(winner.headingRad);
    const fwdZ = Math.sin(winner.headingRad);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    camera.up.set(0, 1, 0);
    camera.position.set(
      winner.worldX + fwdX * 3.15 + rightX * 2.45,
      winner.worldY + 1.82,
      winner.worldZ + fwdZ * 3.15 + rightZ * 2.45
    );
    camera.fov = 38;
    camera.updateProjectionMatrix();
    camera.lookAt(winner.worldX + fwdX * 0.25, winner.worldY + 1.38, winner.worldZ + fwdZ * 0.25);
    camera.updateMatrixWorld(true);
  }

  public update(params: {
    camera: THREE.PerspectiveCamera;
    dt: number;
    player: HorseSimState;
    leader: HorseSimState;
    runnerUp?: HorseSimState;
    track: TrackGeometryEngine;
    finishLinePos: THREE.Vector3;
    finishLineHeading: number;
    raceDistance: number;
    isReplay?: boolean;
    isPostFinish?: boolean;
  }) {
    const {
      camera,
      dt,
      player,
      leader,
      runnerUp,
      finishLinePos,
      finishLineHeading,
      raceDistance,
      isReplay,
      isPostFinish,
    } = params;

    if (!this.initialized) {
      this.reset(new THREE.Vector3(player.worldX, player.worldY, player.worldZ), player.headingRad);
    }

    const h = player.headingRad;
    _forward.set(Math.cos(h), 0, Math.sin(h));
    _right.set(-Math.sin(h), 0, Math.cos(h));

    const isSprinting = player.sprint.activeBoostRemaining > 0;
    const speedFrac = Math.max(0, Math.min(1, (player.speedKmh - 48) / 20));
    const remaining = raceDistance - player.distance;
    const camAspect = Math.max(0.42, camera.aspect || 1.6);
    const portraitFovBoost = camAspect < 0.85 ? Math.min(10, (0.85 - camAspect) * 24) : 0;
    let targetFov = 54 + portraitFovBoost;
    let posDamp = 7.5;
    let lookDamp = 9.5;
    let targetRoll = 0;

    // Respect the selected camera mode across the entire track, including last 100m 360° replay
    const activeMode: CameraMode = this.mode;
    let currentTvShotKey = '';

    if (activeMode === 'follow' || activeMode === 'sprint') {
      // Hero Takip + Dinamik Geniş Açı (at silüeti ve yanındaki rakipler net ve sinematik kadrajda)
      const sprintBlend = isSprinting || activeMode === 'sprint' ? 1 : 0;
      const portraitNarrow = camAspect < 0.85 ? 0.56 + 0.44 * (camAspect / 0.85) : 1.0;
      const distBack = (3.85 + (camAspect < 0.85 ? 0.55 : 0)) + speedFrac * 0.45 + sprintBlend * 0.35;
      const height = 1.76 + (1 - sprintBlend) * 0.16;
      const sideOffset = (1.42 + sprintBlend * 0.16) * portraitNarrow;
      const lookAhead = camAspect < 0.85 ? 4.1 : 6.2;

      _desiredPos
        .set(player.worldX, player.worldY, player.worldZ)
        .addScaledVector(_forward, -distBack)
        .addScaledVector(_right, sideOffset);
      _desiredPos.y += height;

      _desiredLook
        .set(player.worldX, player.worldY, player.worldZ)
        .addScaledVector(_forward, lookAhead);
      _desiredLook.y += 1.24;

      targetRoll = this.reducedMotion
        ? 0
        : THREE.MathUtils.clamp(-player.curvature * 7.5, -0.055, 0.055);
      targetFov = 51 + portraitFovBoost + speedFrac * 5.0 + sprintBlend * 4.5;
      posDamp = sprintBlend ? 10.5 : 8.4;
    } else if (activeMode === 'drone') {
      // Aerial Broadcast Drone: sweeping low-mid altitude gimbal tracking the pack & oval curves
      this.droneElapsed += dt;
      const partner = player.id !== leader.id ? leader : (runnerUp ?? leader);
      const focusX = player.worldX * 0.62 + partner.worldX * 0.38;
      const focusY = player.worldY * 0.62 + partner.worldY * 0.38;
      const focusZ = player.worldZ * 0.62 + partner.worldZ * 0.38;
      const sep = Math.hypot(partner.worldX - player.worldX, partner.worldZ - player.worldZ);

      let avgFwdX = Math.cos(player.headingRad) + Math.cos(partner.headingRad);
      let avgFwdZ = Math.sin(player.headingRad) + Math.sin(partner.headingRad);
      const fwdLen = Math.hypot(avgFwdX, avgFwdZ);
      if (fwdLen > 0.001) {
        avgFwdX /= fwdLen;
        avgFwdZ /= fwdLen;
      } else {
        avgFwdX = _forward.x;
        avgFwdZ = _forward.z;
      }
      const avgRightX = -avgFwdZ;
      const avgRightZ = avgFwdX;

      const sweepPhase = this.droneElapsed * (this.reducedMotion ? 0.14 : 0.32);
      const lateralArc = Math.sin(sweepPhase) * (6.2 + Math.min(8.5, sep * 0.20));
      const trailDist = 9.2 + Math.min(15.0, sep * 0.38) - Math.cos(sweepPhase * 0.75) * 2.2;
      const droneAltitude =
        6.2 +
        Math.min(7.5, sep * 0.18) -
        (isSprinting ? 0.9 : 0) +
        Math.sin(this.droneElapsed * 0.48) * (this.reducedMotion ? 0.20 : 0.55);

      _desiredPos.set(
        focusX - avgFwdX * trailDist + avgRightX * lateralArc,
        focusY + droneAltitude,
        focusZ - avgFwdZ * trailDist + avgRightZ * lateralArc
      );
      _desiredLook.set(
        focusX + avgFwdX * (4.0 + speedFrac * 2.0),
        focusY + 1.15,
        focusZ + avgFwdZ * (4.0 + speedFrac * 2.0)
      );

      targetFov = 52 + portraitFovBoost + speedFrac * 3.5 + (isSprinting ? 3.5 : 0);
      posDamp = 4.6;
      lookDamp = 5.8;
    } else if (activeMode === 'orbit360') {
      if (this.autoOrbitSpeed !== 0 && !this.pauseAutoOrbit && !this.reducedMotion) {
        this.orbitAzimuth += dt * this.autoOrbitSpeed;
      }
      // Free 360 orbit around target horse (world heading completely unaffected)
      const portraitDistMult = camAspect < 0.85 ? 1 + (0.85 - camAspect) * 0.42 : 1.0;
      const effDist = this.orbitDistance * portraitDistMult;
      const angle = h + Math.PI + this.orbitAzimuth;
      const horiz = Math.cos(this.orbitElevation) * effDist;
      const vert = Math.sin(this.orbitElevation) * effDist;
      _desiredPos.set(
        player.worldX + Math.cos(angle) * horiz,
        player.worldY + 1.18 + vert,
        player.worldZ + Math.sin(angle) * horiz
      );
      _desiredLook.set(player.worldX, player.worldY + 1.22, player.worldZ);
      targetFov = (isReplay ? 47 : 49) + portraitFovBoost;
      posDamp = 12;
      lookDamp = 14;
    } else if (activeMode === 'jockey') {
      // Pro Broadcast Helmet-Cam POV: visor-stabilized over the withers, showing neck crest,
      // tossing mane, pricked ears, dynamic curve banking, and high-speed sprint tuck.
      const fwdAnchor = player.isCheckingRein
        ? 0.24
        : isSprinting
          ? 0.42
          : 0.28 + player.jockeyLean * 0.12;
      const eyeHeight = player.isCheckingRein
        ? 2.26
        : isSprinting
          ? 2.05
          : 2.18 - player.jockeyLean * 0.12;

      const strideRad = player.stridePhase * Math.PI * 2;
      const motionScale = this.reducedMotion ? 0.22 : 1.0;
      const gallopBob = Math.sin(strideRad) * (isSprinting ? 0.026 : 0.034) * motionScale;
      const gallopSurge = Math.cos(strideRad) * (isSprinting ? 0.020 : 0.014) * motionScale;
      const lateralSway = Math.sin(strideRad * 0.5) * 0.012 * motionScale;

      _desiredPos
        .set(player.worldX, player.worldY, player.worldZ)
        .addScaledVector(_forward, fwdAnchor + gallopSurge)
        .addScaledVector(_right, lateralSway);
      _desiredPos.y += eyeHeight + gallopBob;

      // Subtle corner apex anticipation + jockey left/right glance
      const apexAnticipation = -player.curvature * 12.0;
      const lookAngle = h + player.jockeyLookYaw * 1.15 + apexAnticipation;
      const lookPitchDrop = isSprinting ? -1.05 : -0.88;
      _desiredLook
        .copy(_desiredPos)
        .add(new THREE.Vector3(Math.cos(lookAngle) * 18.5, lookPitchDrop, Math.sin(lookAngle) * 18.5));

      targetRoll = this.reducedMotion
        ? 0
        : THREE.MathUtils.clamp(-player.curvature * 16.0 - player.lateralVelocity * 0.032, -0.14, 0.14);
      targetFov = 62 + speedFrac * 5.0 + (isSprinting ? 6.0 : 0);
      posDamp = 34;
      lookDamp = 28;
    } else if (activeMode === 'tv') {
      // Telephoto Stadium TV Broadcast Director: crisp director cuts + smooth fluid-head telephoto duel tracking
      if (this.tvManualOverrideTimer > 0) {
        this.tvManualOverrideTimer = Math.max(0, this.tvManualOverrideTimer - dt);
      }
      this.tvAngleTimer -= dt;
      if (this.tvAngleTimer <= 0) {
        this.tvAngleTimer = isPostFinish ? 3.8 : remaining < 380 ? 4.8 : 6.4;
        this.tvSubMode = (this.tvSubMode + 1) % 4;
      }

      const partner = player.id !== leader.id ? leader : (runnerUp ?? leader);
      const sep = Math.hypot(partner.worldX - player.worldX, partner.worldZ - player.worldZ);
      // Weight slightly toward the leader/player duel center for balanced two-horse composition
      const midX = player.worldX * 0.54 + partner.worldX * 0.46;
      const midY = player.worldY * 0.54 + partner.worldY * 0.46;
      const midZ = player.worldZ * 0.54 + partner.worldZ * 0.46;

      // Average forward heading without ±PI wrap discontinuity
      let avgFwdX = Math.cos(player.headingRad) + Math.cos(partner.headingRad);
      let avgFwdZ = Math.sin(player.headingRad) + Math.sin(partner.headingRad);
      const fwdLen = Math.hypot(avgFwdX, avgFwdZ);
      if (fwdLen > 0.001) {
        avgFwdX /= fwdLen;
        avgFwdZ /= fwdLen;
      } else {
        avgFwdX = _forward.x;
        avgFwdZ = _forward.z;
      }
      const avgRightX = -avgFwdZ;
      const avgRightZ = avgFwdX;

      const aspect = Math.max(0.45, camera.aspect || 1.6);
      const isPortraitMobile = aspect < 0.85;
      const inTurn = Math.abs(leader.curvature) > 0.0012 || Math.abs(player.curvature) > 0.0012;
      const baseFov = (sep > 36 ? 41 : sep > 18 ? 35 : 30) + (isPortraitMobile ? 3.5 : 0);
      const halfVertRad = THREE.MathUtils.degToRad(baseFov * 0.5);
      const halfHorizTan = Math.tan(halfVertRad) * aspect;
      const desiredPullback = THREE.MathUtils.clamp(
        (sep * 0.72 + (isPortraitMobile ? 5.8 : 6.8)) / Math.max(0.24, halfHorizTan),
        isPostFinish ? 11.8 : isPortraitMobile ? 12.6 : 14.8,
        isPortraitMobile ? 45.0 : 52.0
      );
      const turnClearanceY = inTurn ? 1.15 : 0;

      const leadOffset = isPostFinish ? 0.8 : 2.85;
      _desiredLook.set(midX + avgFwdX * leadOffset, midY + 1.38, midZ + avgFwdZ * leadOffset);
      targetFov = baseFov;
      lookDamp = 7.6;

      const useStretchCrane =
        remaining < 260 &&
        !isPostFinish &&
        !isReplay &&
        sep < 34 &&
        this.tvManualOverrideTimer <= 0;
      this.tvStretchActive = useStretchCrane;
      currentTvShotKey = useStretchCrane ? 'stretch' : `sub_${this.tvSubMode}`;

      if (useStretchCrane) {
        // Telephoto Final Stretch Broadcast Crane near Finish Post
        const finFwdX = Math.cos(finishLineHeading);
        const finFwdZ = Math.sin(finishLineHeading);
        const finRightX = -finFwdZ;
        const finRightZ = finFwdX;
        const stretchPull = THREE.MathUtils.clamp(desiredPullback * 1.04, 18.0, 50.0);
        _desiredPos.set(
          finishLinePos.x + finFwdX * (stretchPull * 0.5) + finRightX * (stretchPull * 0.82),
          midY + THREE.MathUtils.clamp(5.2 + stretchPull * 0.21, 5.0, 16.5),
          finishLinePos.z + finFwdZ * (stretchPull * 0.5) + finRightZ * (stretchPull * 0.82)
        );
        targetFov = Math.max(29, baseFov - 1.5);
        posDamp = 4.8;
      } else if (this.tvSubMode === 0) {
        // Outer rail telephoto broadside tracking shot
        _desiredPos.set(
          midX + avgRightX * (desiredPullback * 0.98) + avgFwdX * (desiredPullback * 0.36),
          midY + turnClearanceY + THREE.MathUtils.clamp(4.9 + desiredPullback * 0.20, 4.8, 16.5),
          midZ + avgRightZ * (desiredPullback * 0.98) + avgFwdZ * (desiredPullback * 0.36)
        );
        posDamp = 5.4;
      } else if (this.tvSubMode === 1) {
        // Elevated front-three-quarter stadium telephoto shot
        _desiredPos.set(
          midX + avgFwdX * (desiredPullback * 0.78) + avgRightX * (desiredPullback * 0.78),
          midY + turnClearanceY + THREE.MathUtils.clamp(5.4 + desiredPullback * 0.22, 5.1, 17.0),
          midZ + avgFwdZ * (desiredPullback * 0.78) + avgRightZ * (desiredPullback * 0.78)
        );
        posDamp = 5.1;
      } else if (this.tvSubMode === 2) {
        // High stadium spider-cam / crane angle showing full lateral duel lanes
        _desiredPos.set(
          midX - avgFwdX * (desiredPullback * 0.42) + avgRightX * (desiredPullback * 0.92),
          midY + turnClearanceY + THREE.MathUtils.clamp(7.1 + desiredPullback * 0.26, 6.6, 18.0),
          midZ - avgFwdZ * (desiredPullback * 0.42) + avgRightZ * (desiredPullback * 0.92)
        );
        targetFov = Math.min(44, baseFov + 2.0);
        posDamp = 4.9;
      } else {
        // Inner-rail elevated broadcast sweep (keeps rail cleanly below line of sight)
        _desiredPos.set(
          midX - avgRightX * (desiredPullback * 0.96) + avgFwdX * (desiredPullback * 0.40),
          midY + turnClearanceY + THREE.MathUtils.clamp(5.1 + desiredPullback * 0.21, 5.0, 16.2),
          midZ - avgRightZ * (desiredPullback * 0.96) + avgFwdZ * (desiredPullback * 0.40)
        );
        posDamp = 5.3;
      }
    } else {
      // Photo-Finish Wire Camera: crisp tight telephoto frame perpendicular to the Finish Post
      this.computePhotoFinishPose({
        leader,
        track: params.track,
        finishLinePos,
        finishLineHeading,
      });
      targetFov = 28;
      posDamp = 42;
      lookDamp = 42;
    }

    const tvShotCut =
      activeMode === 'tv' &&
      this.lastActiveMode === 'tv' &&
      typeof currentTvShotKey === 'string' &&
      this.lastTvShotKey !== '' &&
      this.lastTvShotKey !== currentTvShotKey;
    if (activeMode === 'tv' && typeof currentTvShotKey === 'string') {
      this.lastTvShotKey = currentTvShotKey;
    } else {
      this.lastTvShotKey = '';
    }

    const modeSwitched =
      (this.lastActiveMode !== null &&
        this.lastActiveMode !== activeMode &&
        !(
          (this.lastActiveMode === 'follow' || this.lastActiveMode === 'sprint') &&
          (activeMode === 'follow' || activeMode === 'sprint')
        )) ||
      tvShotCut;
    this.lastActiveMode = activeMode;

    if (modeSwitched) {
      this.currentPos.copy(_desiredPos);
      this.currentLook.copy(_desiredLook);
      this.currentRoll = targetRoll;
      this.currentFov = targetFov;
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    } else {
      this.currentPos.x = THREE.MathUtils.damp(this.currentPos.x, _desiredPos.x, posDamp, dt);
      this.currentPos.y = THREE.MathUtils.damp(this.currentPos.y, _desiredPos.y, posDamp, dt);
      this.currentPos.z = THREE.MathUtils.damp(this.currentPos.z, _desiredPos.z, posDamp, dt);

      this.currentLook.x = THREE.MathUtils.damp(this.currentLook.x, _desiredLook.x, lookDamp, dt);
      this.currentLook.y = THREE.MathUtils.damp(this.currentLook.y, _desiredLook.y, lookDamp, dt);
      this.currentLook.z = THREE.MathUtils.damp(this.currentLook.z, _desiredLook.z, lookDamp, dt);

      this.currentRoll = THREE.MathUtils.damp(this.currentRoll, targetRoll, activeMode === 'jockey' ? 9.0 : 12.0, dt);

      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 6.0, dt);
      if (Math.abs(camera.fov - this.currentFov) > 0.05) {
        camera.fov = this.currentFov;
        camera.updateProjectionMatrix();
      }
    }

    camera.position.copy(this.currentPos);
    if (this.shakeTimer > 0) {
      this.shakeTimer -= dt;
      const amp = this.shakeIntensity * (this.shakeTimer / 0.28);
      camera.position.x += (Math.random() - 0.5) * amp;
      camera.position.y += (Math.random() - 0.5) * amp;
    } else if (
      !this.reducedMotion &&
      !isPostFinish &&
      !isReplay &&
      (activeMode === 'follow' || activeMode === 'sprint') &&
      player.speedKmh > 52
    ) {
      const speedShake = Math.min(1, (player.speedKmh - 52) / 14) * (isSprinting ? 0.022 : 0.011);
      const gallopWave = Math.sin(player.stridePhase * Math.PI * 2);
      camera.position.y += gallopWave * speedShake;
      camera.position.x += Math.cos(player.stridePhase * Math.PI * 4) * speedShake * 0.45;
    }

    if (Math.abs(this.currentRoll) > 0.0005) {
      _viewDir.subVectors(this.currentLook, camera.position).normalize();
      _upVec.set(0, 1, 0).applyAxisAngle(_viewDir, this.currentRoll).normalize();
      camera.up.copy(_upVec);
    } else {
      camera.up.set(0, 1, 0);
    }
    camera.lookAt(this.currentLook);
  }
}
