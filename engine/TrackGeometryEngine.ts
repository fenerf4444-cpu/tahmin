import { HippodromeConfig, SurfaceType } from '../types/game';

export interface TrackSample {
  x: number;
  y: number;
  z: number;
  headingRad: number; // angle in XZ plane, direction of travel (dx = cos(h), dz = sin(h))
  tangentX: number;
  tangentZ: number;
  normalX: number; // points outward from track center (toward outer rail)
  normalZ: number;
  curvature: number; // 0 on straights, +1/R on turns (positive = left turn)
  isHomeStraight: boolean;
}

// Exact metric constants from hipodrom_manifest.json / hippo.py (R0=143m, HL=225m, XF=30m)
export const GLB_TURN_RADIUS = 143.0;
export const GLB_HALF_STRAIGHT = 225.0;
export const GLB_STRAIGHT_LENGTH = GLB_HALF_STRAIGHT * 2;
export const GLB_FINISH_ARC_S = GLB_HALF_STRAIGHT + 30.0; // x = +30m on home straight
export const GLB_LAP_LENGTH = GLB_STRAIGHT_LENGTH * 2 + 2 * Math.PI * GLB_TURN_RADIUS;
export const GLB_TURF_LATERAL_OFFSET = -27.5;
export const GLB_DIRT_TRACK_WIDTH = 27.0;
export const GLB_TURF_TRACK_WIDTH = 26.0;

export class TrackGeometryEngine {
  public readonly config: HippodromeConfig;
  public readonly surface: SurfaceType;
  public readonly useGlbStadium: boolean;
  public readonly surfaceLateralOffset: number;
  public readonly effectiveTrackWidth: number;
  public readonly lapLength: number;
  public readonly straightLength: number;
  public readonly turnRadius: number;
  public readonly laneWidth: number;
  public readonly finishArcS: number; // centerline s where finish post sits
  public readonly startArcS: number; // starting gate s (can be negative, wraps via modulo)
  public readonly raceDistance: number;

  constructor(
    config: HippodromeConfig,
    raceDistanceMeters: number,
    surface: SurfaceType = 'dirt',
    useGlbStadium = true
  ) {
    this.config = config;
    this.surface = surface;
    this.useGlbStadium = useGlbStadium;
    this.raceDistance = raceDistanceMeters;

    if (useGlbStadium) {
      this.straightLength = GLB_STRAIGHT_LENGTH;
      this.turnRadius = GLB_TURN_RADIUS;
      this.lapLength = GLB_LAP_LENGTH;
      this.surfaceLateralOffset = surface === 'turf' ? GLB_TURF_LATERAL_OFFSET : 0;
      this.effectiveTrackWidth =
        surface === 'turf' ? GLB_TURF_TRACK_WIDTH : GLB_DIRT_TRACK_WIDTH;
      // Keep running corridor safely inside hipodrom.glb inner/outer rails
      const safeRunWidth = surface === 'turf' ? 19.6 : 20.6;
      this.laneWidth = safeRunWidth / Math.max(1, config.laneCount - 1);
      this.finishArcS = GLB_FINISH_ARC_S;
    } else {
      this.lapLength = config.trackLengthMeters;
      const totalStraight = this.lapLength * config.straightRatio;
      this.straightLength = totalStraight * 0.5;
      this.turnRadius = (this.lapLength - totalStraight) / (2 * Math.PI);
      this.surfaceLateralOffset = 0;
      this.effectiveTrackWidth = config.trackWidth;
      this.laneWidth = (config.trackWidth - 2.4) / Math.max(1, config.laneCount - 1);
      this.finishArcS = this.straightLength * 0.85;
    }

    this.startArcS = this.finishArcS - raceDistanceMeters;
  }

  public wrapS(s: number): number {
    const m = s % this.lapLength;
    return m < 0 ? m + this.lapLength : m;
  }

  /**
   * Convert race progress `distance` (0 at start gate, raceDistance at finish line)
   * into track arc coordinate `s`.
   */
  public raceDistanceToArcS(raceDist: number): number {
    return this.startArcS + raceDist;
  }

  /**
   * Sample reference centerline point at arbitrary arc distance `s` (wraps around lap).
   * Matches hipodrom.glb:
   * - Segment 1 [0, L]: Home straight, going +X from (-L/2, +R) to (+L/2, +R)
   * - Segment 2 [L, L + pi*R]: East turn around (+L/2, 0)
   * - Segment 3 [L + pi*R, 2L + pi*R]: Back straight, going -X
   * - Segment 4 [2L + pi*R, lapLength]: West turn around (-L/2, 0)
   */
  public sampleCenterline(rawS: number): TrackSample {
    const s = this.wrapS(rawS);
    const L = this.straightLength;
    const R = this.turnRadius;
    const halfL = L * 0.5;
    const arcTurn = Math.PI * R;

    let x = 0;
    let z = 0;
    let tx = 1;
    let tz = 0;
    let curvature = 0;
    let isHomeStraight = false;

    if (s < L) {
      x = -halfL + s;
      z = R;
      tx = 1;
      tz = 0;
      curvature = 0;
      isHomeStraight = true;
    } else if (s < L + arcTurn) {
      const u = (s - L) / R;
      const theta = Math.PI * 0.5 - u;
      x = halfL + Math.cos(theta) * R;
      z = Math.sin(theta) * R;
      tx = Math.sin(theta);
      tz = -Math.cos(theta);
      curvature = 1 / R;
    } else if (s < 2 * L + arcTurn) {
      const u = s - (L + arcTurn);
      x = halfL - u;
      z = -R;
      tx = -1;
      tz = 0;
      curvature = 0;
    } else {
      const u = (s - (2 * L + arcTurn)) / R;
      const theta = -Math.PI * 0.5 - u;
      x = -halfL + Math.cos(theta) * R;
      z = Math.sin(theta) * R;
      tx = Math.sin(theta);
      tz = -Math.cos(theta);
      curvature = 1 / R;
    }

    const nx = -tz;
    const nz = tx;
    const headingRad = Math.atan2(tz, tx);

    return {
      x,
      y: 0,
      z,
      headingRad,
      tangentX: tx,
      tangentZ: tz,
      normalX: nx,
      normalZ: nz,
      curvature,
      isHomeStraight,
    };
  }

  /**
   * Sample centerline shifted to the active racing surface (Dirt d=0 or inner Turf d=-27.5).
   */
  public sampleSurfaceCenterline(rawS: number): TrackSample {
    const center = this.sampleCenterline(rawS);
    const baseLat = this.surfaceLateralOffset;
    const effectiveR = Math.max(20, this.turnRadius + baseLat);
    return {
      ...center,
      x: center.x + center.normalX * baseLat,
      y: this.useGlbStadium ? 0.006 : 0,
      z: center.z + center.normalZ * baseLat,
      curvature: center.curvature > 0 ? 1 / effectiveR : 0,
    };
  }

  /**
   * Smooth 0..1 banking factor across turn entries/exits (~26m transition) so track geometry has zero seam.
   */
  public getTurnBankFactor(rawS: number): number {
    if (this.useGlbStadium) return 0;
    const s = this.wrapS(rawS);
    const L = this.straightLength;
    const R = this.turnRadius;
    const arcTurn = Math.PI * R;
    const ramp = Math.min(28, L * 0.12);

    const smoothInOut = (u: number, len: number) => {
      if (u <= 0 || u >= len) return 0;
      if (u < ramp) return 0.5 - 0.5 * Math.cos((u / ramp) * Math.PI);
      if (u > len - ramp) return 0.5 - 0.5 * Math.cos(((len - u) / ramp) * Math.PI);
      return 1;
    };

    if (s >= L && s <= L + arcTurn) {
      return smoothInOut(s - L, arcTurn);
    }
    if (s >= 2 * L + arcTurn) {
      return smoothInOut(s - (2 * L + arcTurn), arcTurn);
    }
    return 0;
  }

  /**
   * Lateral offset relative to the ACTIVE surface centerline (0 = middle stall of turf or dirt).
   */
  public laneToLocalLateralOffset(lane: number): number {
    const centerLane = (this.config.laneCount - 1) * 0.5;
    return (lane - centerLane) * this.laneWidth;
  }

  /**
   * Convert lane index (0 .. laneCount-1) to total lateral offset from reference oval (meters).
   */
  public laneToLateralOffset(lane: number): number {
    return this.surfaceLateralOffset + this.laneToLocalLateralOffset(lane);
  }

  /**
   * Sample world position for a horse at race distance & continuous lane.
   */
  public sampleHorsePosition(raceDistance: number, lane: number): TrackSample {
    const s = this.raceDistanceToArcS(raceDistance);
    const center = this.sampleCenterline(s);
    const lat = this.laneToLateralOffset(lane);
    const localLat = this.laneToLocalLateralOffset(lane);

    const bankFactor = this.getTurnBankFactor(s);
    const acrossFrac = Math.max(
      0,
      Math.min(1, (localLat + this.effectiveTrackWidth * 0.5) / this.effectiveTrackWidth)
    );
    const bankY = this.useGlbStadium ? 0.006 : bankFactor * acrossFrac * 0.28;
    const effectiveR = Math.max(20, this.turnRadius + lat);

    return {
      ...center,
      x: center.x + center.normalX * lat,
      y: bankY,
      z: center.z + center.normalZ * lat,
      curvature: center.curvature > 0 ? 1 / effectiveR : 0,
    };
  }

  /**
   * Arc-length factor for inside vs outside lanes on curves:
   * returns ds_surface_centerline / ds_actual.
   */
  public getCurvatureProgressRatio(raceDistance: number, lane: number): number {
    const sample = this.sampleCenterline(this.raceDistanceToArcS(raceDistance));
    if (sample.curvature <= 0) return 1.0;
    const baseRadius = Math.max(20, this.turnRadius + this.surfaceLateralOffset);
    const lat = this.laneToLateralOffset(lane);
    const effectiveRadius = Math.max(20, this.turnRadius + lat);
    return baseRadius / effectiveRadius;
  }

  /**
   * Precompute 2D outline points for HUD minimap (follows active turf or dirt oval).
   */
  public getMinimapOutline(steps = 96): { x: number; z: number }[] {
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i <= steps; i++) {
      const s = (i / steps) * this.lapLength;
      const p = this.sampleSurfaceCenterline(s);
      pts.push({ x: p.x, z: p.z });
    }
    return pts;
  }
}
