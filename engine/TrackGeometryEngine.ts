import { HippodromeConfig } from '../types/game';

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

export class TrackGeometryEngine {
  public readonly config: HippodromeConfig;
  public readonly lapLength: number;
  public readonly straightLength: number;
  public readonly turnRadius: number;
  public readonly laneWidth: number;
  public readonly finishArcS: number; // centerline s where finish post sits
  public readonly startArcS: number; // starting gate s (can be negative, wraps via modulo)
  public readonly raceDistance: number;

  constructor(config: HippodromeConfig, raceDistanceMeters: number) {
    this.config = config;
    this.raceDistance = raceDistanceMeters;
    this.lapLength = config.trackLengthMeters;

    // Derive exact straightLength and turnRadius so 2*straight + 2*pi*R = lapLength
    const totalStraight = this.lapLength * config.straightRatio;
    this.straightLength = totalStraight * 0.5;
    this.turnRadius = (this.lapLength - totalStraight) / (2 * Math.PI);
    this.laneWidth = (config.trackWidth - 2.4) / Math.max(1, config.laneCount - 1);

    // Home straight is segment [0, straightLength] along +X at z = +turnRadius
    // Grandstand sits around x = straightLength * 0.55, z = +turnRadius + trackWidth/2 + margin
    // Finish line is near the end of home straight (85% along home straight)
    this.finishArcS = this.straightLength * 0.85;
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
   * Sample centerline point at arbitrary arc distance `s` (wraps around lap).
   * Counter-clockwise loop when viewed from +Y:
   * - Segment 1 [0, L]: Home straight, going +X from (-L/2, +R) to (+L/2, +R)
   * - Segment 2 [L, L + pi*R]: Right turn (East), curving from +Z to -Z around (+L/2, 0)
   * - Segment 3 [L + pi*R, 2L + pi*R]: Back straight, going -X from (+L/2, -R) to (-L/2, -R)
   * - Segment 4 [2L + pi*R, lapLength]: Left turn (West), curving from -Z to +Z around (-L/2, 0)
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
      // Home straight (+X)
      x = -halfL + s;
      z = R;
      tx = 1;
      tz = 0;
      curvature = 0;
      isHomeStraight = true;
    } else if (s < L + arcTurn) {
      // East turn: center at (+halfL, 0), angle from +PI/2 down to -PI/2
      const u = (s - L) / R; // 0 .. PI
      const theta = Math.PI * 0.5 - u;
      x = halfL + Math.cos(theta) * R;
      z = Math.sin(theta) * R;
      // Tangent = derivative w.r.t u: (sin(theta), -cos(theta))
      tx = Math.sin(theta);
      tz = -Math.cos(theta);
      curvature = 1 / R;
    } else if (s < 2 * L + arcTurn) {
      // Back straight (-X)
      const u = s - (L + arcTurn);
      x = halfL - u;
      z = -R;
      tx = -1;
      tz = 0;
      curvature = 0;
    } else {
      // West turn: center at (-halfL, 0), angle from -PI/2 down to -3*PI/2
      const u = (s - (2 * L + arcTurn)) / R; // 0 .. PI
      const theta = -Math.PI * 0.5 - u;
      x = -halfL + Math.cos(theta) * R;
      z = Math.sin(theta) * R;
      tx = Math.sin(theta);
      tz = -Math.cos(theta);
      curvature = 1 / R;
    }

    // Outward normal (pointing away from track center)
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
   * Smooth 0..1 banking factor across turn entries/exits (~26m transition) so track geometry has zero seam.
   */
  public getTurnBankFactor(rawS: number): number {
    const s = this.wrapS(rawS);
    const L = this.straightLength;
    const R = this.turnRadius;
    const arcTurn = Math.PI * R;
    const ramp = Math.min(28, L * 0.12);

    // Turn 1: [L, L + arcTurn], Turn 2: [2L + arcTurn, lapLength]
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
   * Convert lane index (0 .. laneCount-1) to lateral offset from centerline (meters).
   * Negative = inside rail, Positive = outside rail.
   */
  public laneToLateralOffset(lane: number): number {
    const centerLane = (this.config.laneCount - 1) * 0.5;
    return (lane - centerLane) * this.laneWidth;
  }

  /**
   * Sample world position for a horse at race distance & continuous lane.
   */
  public sampleHorsePosition(raceDistance: number, lane: number): TrackSample {
    const s = this.raceDistanceToArcS(raceDistance);
    const center = this.sampleCenterline(s);
    const lat = this.laneToLateralOffset(lane);

    // Smooth realistic turn banking on outer lanes
    const bankFactor = this.getTurnBankFactor(s);
    const acrossFrac = Math.max(0, Math.min(1, (lat + this.config.trackWidth * 0.5) / this.config.trackWidth));
    const bankY = bankFactor * acrossFrac * 0.28;

    return {
      ...center,
      x: center.x + center.normalX * lat,
      y: bankY,
      z: center.z + center.normalZ * lat,
    };
  }

  /**
   * Arc-length factor for inside vs outside lanes on curves:
   * returns ds_centerline / ds_actual.
   * When on inner rail in a turn, ratio > 1 (traveling shorter arc advances centerline faster!).
   */
  public getCurvatureProgressRatio(raceDistance: number, lane: number): number {
    const sample = this.sampleCenterline(this.raceDistanceToArcS(raceDistance));
    if (sample.curvature <= 0) return 1.0;
    const lat = this.laneToLateralOffset(lane);
    const effectiveRadius = Math.max(20, this.turnRadius + lat);
    return this.turnRadius / effectiveRadius;
  }

  /**
   * Precompute 2D outline points for HUD minimap.
   */
  public getMinimapOutline(steps = 96): { x: number; z: number }[] {
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i <= steps; i++) {
      const s = (i / steps) * this.lapLength;
      const p = this.sampleCenterline(s);
      pts.push({ x: p.x, z: p.z });
    }
    return pts;
  }
}
