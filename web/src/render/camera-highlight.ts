import { COURT_HEIGHT, COURT_WIDTH, PADDLE_INSET } from "../constants";
import type { CourtPoint, GameEvent, Side } from "./events";

// The point highlight (rendering-only juice): when a point is decided the
// camera plays one short cinematic move — a swoop to where the ball left, a
// lean toward the scorer, a settle that visits both, or a wide orbit — then
// eases back to rest. The move is pure data advanced by an explicit `dt` (no
// three.js, no clock), so the whole lifecycle is unit-testable; the scene reads
// the pose each frame and applies it to the camera.
//
// The move is additive and self-retiring: every pose is an offset from the
// camera's resting base, and the last keyframe is always the base itself, so
// the camera always returns to rest and the 1:1 ball tracking the rally needs
// is never given up. The move is timed to play out over the serve hold, while
// the ball sits at rest, so the rally is never disturbed.

/** The whole move, in seconds: it fits inside the 45-tick serve hold (0.75s at
 * 60Hz) and eases back to rest before the next rally begins. Exported so a test
 * can pin the move against the hold it plays over. */
export const MOVE_SECONDS = 0.7;

/** The four choreographies, picked at random for each point. */
export type HighlightKind = "exit-swoop" | "scorer-lean" | "exit-settle" | "orbit";

const KINDS: readonly HighlightKind[] = ["exit-swoop", "scorer-lean", "exit-settle", "orbit"];

/** The camera's pose as offsets from its resting base: a position offset, an
 * FOV offset (negative zooms in), and a look-at offset from the court's centre
 * (which swivels the view). Pure data — the scene applies it to the camera. */
export interface CameraPose {
  dx: number;
  dy: number;
  dz: number;
  dFov: number;
  lx: number;
  ly: number;
  lz: number;
}

/** The resting pose: every offset zero, the camera at its base looking at the
 * court's centre. */
const BASE_POSE: CameraPose = { dx: 0, dy: 0, dz: 0, dFov: 0, lx: 0, ly: 0, lz: 0 };

/** What the move aims at: where the ball left, who scored, and which way the
 * orbit swings. */
interface HighlightContext {
  at: CourtPoint;
  scorer: Side;
  orbitDir: number;
}

/** One keyframe: a pose at a normalised time in [0, 1]. */
interface Keyframe {
  at: number;
  pose: CameraPose;
}

/** Pick a choreography at random from `source` — a [0, 1) random, so the pick
 * is testable with a fixed source. */
export function pickHighlightKind(source: () => number): HighlightKind {
  const index = Math.min(KINDS.length - 1, Math.floor(source() * KINDS.length));
  return KINDS[index] ?? "exit-swoop";
}

/** The pose for `kind` at normalised time `t` in [0, 1], aimed by `ctx`. */
export function highlightPose(kind: HighlightKind, ctx: HighlightContext, t: number): CameraPose {
  return poseAt(keyframesFor(kind, ctx), t);
}

/** The keyframes for one choreography: ease out to the peak, hold, ease back to
 * rest. The exit settle visits two peaks — the exit, then the scorer. */
function keyframesFor(kind: HighlightKind, ctx: HighlightContext): readonly Keyframe[] {
  const exit = exitPeak(ctx);
  const scorer = scorerPeak(ctx);
  switch (kind) {
    case "exit-swoop":
      return [
        { at: 0, pose: BASE_POSE },
        { at: 0.35, pose: exit },
        { at: 0.6, pose: exit },
        { at: 1, pose: BASE_POSE },
      ];
    case "scorer-lean":
      return [
        { at: 0, pose: BASE_POSE },
        { at: 0.35, pose: scorer },
        { at: 0.6, pose: scorer },
        { at: 1, pose: BASE_POSE },
      ];
    case "exit-settle":
      return [
        { at: 0, pose: BASE_POSE },
        { at: 0.3, pose: exit },
        { at: 0.45, pose: exit },
        { at: 0.65, pose: scorer },
        { at: 0.8, pose: scorer },
        { at: 1, pose: BASE_POSE },
      ];
    case "orbit":
      return [
        { at: 0, pose: BASE_POSE },
        { at: 0.35, pose: orbitPeak(ctx) },
        { at: 0.6, pose: orbitPeak(ctx) },
        { at: 1, pose: BASE_POSE },
      ];
  }
}

/** The swoop peak: the camera leans toward where the ball left and closes in. */
function exitPeak(ctx: HighlightContext): CameraPose {
  const ex = ctx.at.x - COURT_WIDTH / 2;
  const ey = ctx.at.y - COURT_HEIGHT / 2;
  return { dx: ex * 0.35, dy: ey * 0.2, dz: -6, dFov: -10, lx: ex * 0.55, ly: ey * 0.55, lz: 0 };
}

/** The lean peak: the camera leans toward the scoring paddle and closes in. */
function scorerPeak(ctx: HighlightContext): CameraPose {
  const sx = scorerX(ctx.scorer);
  return { dx: sx * 0.3, dy: 0, dz: -4, dFov: -6, lx: sx * 0.55, ly: 0, lz: 0 };
}

/** The orbit peak: the camera swings wide and pulls back, still looking at the
 * court's centre. */
function orbitPeak(ctx: HighlightContext): CameraPose {
  return { dx: 8 * ctx.orbitDir, dy: 2, dz: 8, dFov: 8, lx: 0, ly: 0, lz: 0 };
}

/** The scoring paddle's world x: the left paddle's plane or the right's. */
function scorerX(scorer: Side): number {
  return scorer === "left"
    ? PADDLE_INSET - COURT_WIDTH / 2
    : COURT_WIDTH - PADDLE_INSET - COURT_WIDTH / 2;
}

/** Smoothstep ease over [0, 1]: zero slope at both ends, so the camera starts
 * and ends at rest. */
function smoothstep(s: number): number {
  const clamped = Math.max(0, Math.min(1, s));
  return clamped * clamped * (3 - 2 * clamped);
}

/** Blend two poses by `amount` in [0, 1]. */
function lerpPose(a: CameraPose, b: CameraPose, amount: number): CameraPose {
  return {
    dx: a.dx + (b.dx - a.dx) * amount,
    dy: a.dy + (b.dy - a.dy) * amount,
    dz: a.dz + (b.dz - a.dz) * amount,
    dFov: a.dFov + (b.dFov - a.dFov) * amount,
    lx: a.lx + (b.lx - a.lx) * amount,
    ly: a.ly + (b.ly - a.ly) * amount,
    lz: a.lz + (b.lz - a.lz) * amount,
  };
}

/** The pose at normalised time `t`, interpolated across the keyframes with a
 * smoothstep ease between each pair. */
function poseAt(keyframes: readonly Keyframe[], t: number): CameraPose {
  const time = Math.max(0, Math.min(1, t));
  let i = 0;
  while (i < keyframes.length - 1 && keyframes[i + 1].at <= time) {
    i += 1;
  }
  const a = keyframes[i];
  const b = i + 1 < keyframes.length ? keyframes[i + 1] : a;
  if (b.at === a.at) {
    return a.pose;
  }
  const local = (time - a.at) / (b.at - a.at);
  return lerpPose(a.pose, b.pose, smoothstep(local));
}

/**
 * The point highlight: one cinematic camera move per scored point, played over
 * the serve hold and retired when it has played out.
 *
 * Pure data like {@link Effects}: `fire` starts a move (picking a choreography
 * at random), `update` ages it by an explicit `dt`, and `pose` reports the
 * camera's current offset from its base — or `null` when no move is playing.
 */
export class CameraHighlight {
  #kind: HighlightKind | null = null;
  #elapsed = 0;
  #at: CourtPoint = { x: COURT_WIDTH / 2, y: COURT_HEIGHT / 2 };
  #scorer: Side = "left";
  #orbitDir = 1;

  /** Start a move for a scored point: pick a choreography at random and aim it
   * at where the ball left and who scored. */
  fire(event: Extract<GameEvent, { kind: "score" }>): void {
    this.#kind = pickHighlightKind(Math.random);
    this.#elapsed = 0;
    this.#at = event.at;
    this.#scorer = event.scorer;
    this.#orbitDir = Math.random() < 0.5 ? -1 : 1;
  }

  /** Age the move by `dt` seconds; retire it once it has played out. */
  update(dt: number): void {
    if (this.#kind === null) {
      return;
    }
    this.#elapsed += dt;
    if (this.#elapsed >= MOVE_SECONDS) {
      this.#kind = null;
      this.#elapsed = 0;
    }
  }

  /** Whether a move is playing. */
  get active(): boolean {
    return this.#kind !== null;
  }

  /** The choreography playing, for tests. */
  get kind(): HighlightKind | null {
    return this.#kind;
  }

  /** The camera pose for this instant, or `null` when no move is playing. */
  pose(): CameraPose | null {
    if (this.#kind === null) {
      return null;
    }
    const t = Math.min(1, this.#elapsed / MOVE_SECONDS);
    return highlightPose(
      this.#kind,
      { at: this.#at, scorer: this.#scorer, orbitDir: this.#orbitDir },
      t,
    );
  }
}
