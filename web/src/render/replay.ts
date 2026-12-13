import { COURT_HEIGHT, COURT_WIDTH, MAX_BALL_SPEED, TICK_RATE } from "../constants";
import type { BuffKind, GameState, MatchStatus, PowerUpKind } from "../protocol";
import type { CourtPoint, GameEvent } from "./events";

// The point replay (ADR 0027, ADR 0031): when a point is decided the renderer
// replays the ~1.5 s of rally before it, instead of playing one of the old
// cinematic choreographies. ADR 0031 grew the replay from a ghost ball to the
// whole court: the paddles move back, the bricks stand and break, and the
// power-ups drift, so the highlight is the moment itself and not an echo of
// one entity in it. The playback plays over the extended serve hold (ADR 0027
// grew the hold to fit the replay), and the live court yields to the echoes
// while it plays.
//
// The replay is pure data like {@link Effects}: {@link Replay.record} feeds
// the history each rendered frame, {@link Replay.fire} starts the playback on
// the score event, {@link Replay.update} ages it by an explicit dt, and
// {@link Replay.ghost} / {@link Replay.pose} / {@link Replay.playback} report
// what to draw — or null when no replay is playing. No three.js, no clock, so
// the whole lifecycle is unit-testable.
//
// The history is the rendered frames themselves. In hotseat they are the
// authoritative sim; online they are the predicted state the player actually
// saw, which re-anchors to every snapshot. The replay shows the moment back as
// the player lived it, so it needs no new protocol message and no game-layer
// plumbing — the renderer already sees every frame.

/** The whole replay, in seconds: ~1.5 s of rally, played over the serve hold.
 * Exported so a test can pin the replay against the hold it plays over. */
export const REPLAY_SECONDS = 1.5;

/** How many ticks of rally the replay reaches back over: the window it can
 * replay, at the core's tick rate. */
export const REPLAY_TICKS = Math.round(REPLAY_SECONDS * TICK_RATE);

/** How many rendered frames the history keeps. Sized to span the replay window
 * even at a high frame rate, so the tick filter below always has enough to
 * reach back over. */
const HISTORY_MAX = REPLAY_TICKS * 4;

/** A ball as recorded: where it was, and whether it was cursed. */
export interface RecordedBall {
  x: number;
  y: number;
  toxic: boolean;
}

/** A paddle as recorded: its height and where it stood, and whether its wall
 * was raised. */
export interface RecordedPaddle {
  y: number;
  height: number;
  wall: boolean;
}

/** A brick as recorded: where it stood, its size, and whether it was still
 * ghosting. Bricks never move, so the recording is a standing field. */
export interface RecordedBrick {
  x: number;
  y: number;
  width: number;
  height: number;
  ghost: boolean;
}

/** A power-up as recorded: where it drifted to, and which it was. */
export interface RecordedPowerUp {
  x: number;
  y: number;
  kind: PowerUpKind;
}

/** An icicle as recorded: where it flew to, and the way it pointed. */
export interface RecordedIcicle {
  x: number;
  y: number;
  dir: number;
}

/** A spot as recorded: a fireball's position, nothing more. */
export interface RecordedSpot {
  x: number;
  y: number;
}

/** A magnet as recorded: where its field floated, and its polarity. */
export interface RecordedMagnet {
  x: number;
  y: number;
  attracting: boolean;
}

/** A buff pickup as recorded: where it waited, and which it was. */
export interface RecordedBuff {
  x: number;
  y: number;
  kind: BuffKind;
}

/** The whole court at one instant of playback: every ball (the ghost traces
 * one of them — {@link PlaybackFrame.ghostIndex} says which), both paddles,
 * the standing bricks, and everything afloat. The balls and the paddles are
 * interpolated between the recorded frames; the rest stands as recorded, slow
 * enough that a frame's step is imperceptible. */
export interface PlaybackFrame {
  /** The tick of the frame the cursor sits on: the court stands as this frame
   * recorded it, and the drift's tumble turns by it, so the echoes drift as
   * the rally's gems did. */
  tick: number;
  balls: RecordedBall[];
  /** The index in {@link PlaybackFrame.balls} of the ball the ghost ball
   * traces, or -1 when no ghost is playing. */
  ghostIndex: number;
  paddles: RecordedPaddle[];
  bricks: RecordedBrick[];
  powerUps: RecordedPowerUp[];
  icicles: RecordedIcicle[];
  fireballs: RecordedSpot[];
  magnets: RecordedMagnet[];
  buffPickups: RecordedBuff[];
}

/** One recorded frame: the tick, the match status, and the whole court as the
 * player saw it. The status is kept so a match change — a rematch or the lobby
 * handing over to play — can be seen and the history dropped. */
interface Frame {
  tick: number;
  status: MatchStatus;
  balls: RecordedBall[];
  paddles: RecordedPaddle[];
  bricks: RecordedBrick[];
  powerUps: RecordedPowerUp[];
  icicles: RecordedIcicle[];
  fireballs: RecordedSpot[];
  magnets: RecordedMagnet[];
  buffPickups: RecordedBuff[];
}

/** The last stretch of the replay over which the camera eases back to rest, as
 * a fraction of {@link REPLAY_SECONDS}: the replay follows the ball, then glides
 * home before it retires, so the camera never snaps. The ghosts fade over the
 * same stretch, so the court never snaps back to live either. */
const EASE_BACK = 0.25;

/** How far two balls a frame apart can be and still be the same ball: the
 * fastest travel over one tick, with room to spare. */
const BALL_MATCH_REACH = (2 * MAX_BALL_SPEED) / TICK_RATE;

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

/** Linear blend of two numbers by `amount` in [0, 1]. */
function lerp(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}

/** The index of the ball nearest `at` in a frame, or -1 when the frame holds
 * no ball. The ball that decided a point sits nearest where the ball exited. */
function nearestIndex(balls: readonly CourtPoint[], at: CourtPoint): number {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < balls.length; i += 1) {
    const ball = balls[i];
    const distance = (ball.x - at.x) ** 2 + (ball.y - at.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** Smoothstep ease over [0, 1]: zero slope at both ends. */
function smoothstep(s: number): number {
  const clamped = Math.max(0, Math.min(1, s));
  return clamped * clamped * (3 - 2 * clamped);
}

/** The camera's pose as offsets from its resting base: a position offset, an
 * FOV offset (negative zooms in), and a look-at point from the court's centre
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
 * court's centre. The replay eases back to this before it retires, so the
 * camera always returns to rest. */
const BASE_POSE: CameraPose = { dx: 0, dy: 0, dz: 0, dFov: 0, lx: 0, ly: 0, lz: 0 };

/**
 * The point replay: one playback of the whole court's rally before a scored
 * point, played over the serve hold and retired when it has played out.
 *
 * {@link record} feeds the history each rendered frame; {@link fire} captures
 * the window and starts the playback; {@link update} ages it; {@link ghost} /
 * {@link pose} / {@link playback} report what to draw — all null when no
 * replay is playing, so the camera always returns to rest and the 1:1 ball
 * tracking the rally needs is never given up.
 */
export class Replay {
  #history: Frame[] = [];
  #frames: Frame[] = [];
  #path: CourtPoint[] = [];
  #active = false;
  #elapsed = 0;
  #breaks: CourtPoint[] = [];
  #lastFrame = -1;

  /** Record one rendered frame into the history ring buffer. The history is
   * scoped to one match: a rematch restarts the tick, and the online lobby
   * broadcasts frames before play begins, so either signal — the tick running
   * backwards, or the status changing — means a previous match's frames are
   * still in the buffer. They are dropped, so a replay never reaches back
   * over a match that is not the one being played. */
  record(state: GameState): void {
    const last = this.#history[this.#history.length - 1];
    if (last !== undefined && (state.tick < last.tick || state.status !== last.status)) {
      this.#history = [];
    }
    this.#history.push({
      tick: state.tick,
      status: state.status,
      balls: state.balls.map((ball) => ({
        x: ball.pos.x,
        y: ball.pos.y,
        toxic: ball.toxic_ticks > 0,
      })),
      paddles: [state.left_paddle, state.right_paddle].map((paddle) => ({
        y: paddle.y,
        height: paddle.height,
        wall: paddle.effects.some((effect) => effect.kind === "wall"),
      })),
      bricks: state.bricks.map((brick) => ({
        x: brick.pos.x,
        y: brick.pos.y,
        width: brick.width,
        height: brick.height,
        ghost: brick.ghost_ticks > 0,
      })),
      powerUps: state.power_ups.map((powerUp) => ({
        x: powerUp.pos.x,
        y: powerUp.pos.y,
        kind: powerUp.kind,
      })),
      icicles: state.icicles.map((icicle) => ({
        x: icicle.pos.x,
        y: icicle.pos.y,
        dir: icicle.vel.x >= 0 ? 1 : -1,
      })),
      fireballs: state.fireballs.map((fireball) => ({
        x: fireball.pos.x,
        y: fireball.pos.y,
      })),
      magnets: state.magnets.map((magnet) => ({
        x: magnet.pos.x,
        y: magnet.pos.y,
        attracting: magnet.attracting,
      })),
      buffPickups: state.buff_pickups.map((buff) => ({
        x: buff.pos.x,
        y: buff.pos.y,
        kind: buff.kind,
      })),
    });
    if (this.#history.length > HISTORY_MAX) {
      this.#history.splice(0, this.#history.length - HISTORY_MAX);
    }
  }

  /** Start a replay of the rally before the just-decided point: capture the
   * window of frames and the path of the ball that left — the one nearest
   * where the ball exited, chosen once at the last frame, where the scorer is
   * essentially always the nearest, and followed by index across the window so
   * the ghost never switches balls mid-playback — and begin playing it back.
   * The renderer fires before it records the scoring frame, so the window is
   * the rally itself, ending at the last frame before the ball left the court. */
  fire(event: Extract<GameEvent, { kind: "score" }>): void {
    const last = this.#history[this.#history.length - 1];
    if (last === undefined) {
      return;
    }
    const scorer = nearestIndex(last.balls, event.at);
    if (scorer < 0) {
      return;
    }
    const floor = last.tick - REPLAY_TICKS;
    this.#frames = this.#history.filter((frame) => frame.tick > floor);
    this.#path = this.#frames
      .map((frame) => frame.balls[scorer])
      .filter((ball): ball is RecordedBall => ball !== undefined)
      .map((ball) => ({ x: ball.x, y: ball.y }));
    this.#active = this.#path.length > 1;
    this.#elapsed = 0;
    this.#breaks = [];
    // The first frame is the baseline the breaks are diffed from: without it,
    // the first age would establish the baseline and miss the breaks it crossed.
    this.#lastFrame = 0;
  }

  /** Age the replay by `dt` seconds; retire it once it has played out. The
   * bricks the cursor has played past, broken, are noted for
   * {@link drainBreaks}. */
  update(dt: number): void {
    if (!this.#active) {
      return;
    }
    this.#elapsed += dt;
    this.#noteBreaks();
    if (this.#elapsed >= REPLAY_SECONDS) {
      this.#active = false;
      this.#elapsed = 0;
      this.#frames = [];
      this.#path = [];
      this.#lastFrame = -1;
    }
  }

  /** Whether a replay is playing. */
  get active(): boolean {
    return this.#active;
  }

  /** The ghost ball's court-space position at this instant, interpolated along
   * the recorded path at the pace it was played, or `null` when no replay is
   * playing. The pace is linear — the ball is traced back as it really moved. */
  ghost(): CourtPoint | null {
    if (!this.#active || this.#path.length === 0) {
      return null;
    }
    const t = Math.max(0, Math.min(1, this.#elapsed / REPLAY_SECONDS));
    const cursor = t * (this.#path.length - 1);
    const i = Math.floor(cursor);
    const a = this.#path[i];
    const b = this.#path[Math.min(i + 1, this.#path.length - 1)];
    const blend = cursor - i;
    return {
      x: a.x + (b.x - a.x) * blend,
      y: a.y + (b.y - a.y) * blend,
    };
  }

  /** The camera pose for this instant — leaning toward the ghost ball, closed
   * in, and looking at it — or `null` when no replay is playing. Over the last
   * stretch of the replay the pose eases back to rest, so the camera glides
   * home before it retires and never snaps. */
  pose(): CameraPose | null {
    const ghost = this.ghost();
    if (ghost === null) {
      return null;
    }
    const gx = ghost.x - COURT_WIDTH / 2;
    const gy = ghost.y - COURT_HEIGHT / 2;
    const follow: CameraPose = {
      dx: gx * 0.25,
      dy: gy * 0.15,
      dz: -4,
      dFov: -7,
      lx: gx,
      ly: gy,
      lz: 0,
    };
    const t = Math.max(0, Math.min(1, this.#elapsed / REPLAY_SECONDS));
    const glide = smoothstep((t - (1 - EASE_BACK)) / EASE_BACK);
    return lerpPose(follow, BASE_POSE, glide);
  }

  /** The ghosts' opacity multiplier: full through the playback, eased to zero
   * over the final stretch — the same stretch the camera glides home over, so
   * the court never snaps back to live. */
  ghostFade(): number {
    if (!this.#active) {
      return 0;
    }
    const t = Math.max(0, Math.min(1, this.#elapsed / REPLAY_SECONDS));
    return 1 - smoothstep((t - (1 - EASE_BACK)) / EASE_BACK);
  }

  /** The ghost's traced path up to this instant — the ribbon the scene draws
   * behind the ghost ball — or empty when no replay is playing. */
  ghostPath(): CourtPoint[] {
    if (!this.#active || this.#path.length === 0) {
      return [];
    }
    const t = Math.max(0, Math.min(1, this.#elapsed / REPLAY_SECONDS));
    const cursor = t * (this.#path.length - 1);
    const path = this.#path.slice(0, Math.floor(cursor) + 1);
    const ghost = this.ghost();
    if (ghost !== null) {
      path.push(ghost);
    }
    return path;
  }

  /** The bricks the playback has broken since the last drain — the renderer
   * bursts and sounds them as they shatter, so the replay's destruction is the
   * moment's, not a silent disappearance. */
  drainBreaks(): CourtPoint[] {
    const breaks = this.#breaks;
    this.#breaks = [];
    return breaks;
  }

  /** The whole court at this instant of playback, or `null` when no replay is
   * playing. The balls and the paddles are interpolated between the recorded
   * frames they belong to; the rest stands as the frame the cursor sits on
   * recorded — drift and projectiles slow or short-lived enough that a
   * frame's step reads as motion. */
  playback(): PlaybackFrame | null {
    if (!this.#active || this.#frames.length === 0) {
      return null;
    }
    const t = Math.max(0, Math.min(1, this.#elapsed / REPLAY_SECONDS));
    const cursor = t * (this.#frames.length - 1);
    const i = Math.floor(cursor);
    const j = Math.min(i + 1, this.#frames.length - 1);
    const blend = cursor - i;
    const from = this.#frames[i];
    const to = this.#frames[j];

    // Every ball interpolated between the two frames it belongs to: each is
    // matched to the nearest unclaimed ball of the earlier frame within reach;
    // one with no predecessor spawned this frame and stands where it stands.
    const balls: RecordedBall[] = [];
    const claimed = new Set<number>();
    for (const ball of to.balls) {
      let best = -1;
      let bestDistance = Infinity;
      from.balls.forEach((other, k) => {
        if (claimed.has(k)) {
          return;
        }
        const distance = (other.x - ball.x) ** 2 + (other.y - ball.y) ** 2;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = k;
        }
      });
      if (best >= 0 && bestDistance <= BALL_MATCH_REACH ** 2) {
        claimed.add(best);
        balls.push({
          x: lerp(from.balls[best].x, ball.x, blend),
          y: lerp(from.balls[best].y, ball.y, blend),
          toxic: ball.toxic,
        });
      } else {
        balls.push({ x: ball.x, y: ball.y, toxic: ball.toxic });
      }
    }

    // The ghost traces one ball: the one nearest the ghost's own position —
    // the scene draws that one as the ghost ball and skips it here.
    const ghost = this.ghost();
    let ghostIndex = -1;
    if (ghost !== null) {
      let bestDistance = Infinity;
      balls.forEach((ball, k) => {
        const distance = (ball.x - ghost.x) ** 2 + (ball.y - ghost.y) ** 2;
        if (distance < bestDistance) {
          bestDistance = distance;
          ghostIndex = k;
        }
      });
    }

    // The paddles are stable slots, interpolated; the wall flag belongs to
    // whichever frame the cursor leans toward.
    const paddles = from.paddles.map((paddle, k) => {
      const next = to.paddles[k];
      return {
        y: lerp(paddle.y, next.y, blend),
        height: lerp(paddle.height, next.height, blend),
        wall: blend < 0.5 ? paddle.wall : next.wall,
      };
    });

    return {
      tick: from.tick,
      balls,
      ghostIndex,
      paddles,
      bricks: from.bricks,
      powerUps: from.powerUps,
      icicles: from.icicles,
      fireballs: from.fireballs,
      magnets: from.magnets,
      buffPickups: from.buffPickups,
    };
  }

  /** Note the bricks broken since the cursor last moved: the frames it played
   * past are diffed, so a break is reported once, however many frames the
   * cursor crossed in one age. */
  #noteBreaks(): void {
    const t = Math.max(0, Math.min(1, this.#elapsed / REPLAY_SECONDS));
    const index = Math.min(Math.floor(t * (this.#frames.length - 1)), this.#frames.length - 1);
    if (index === this.#lastFrame) {
      return;
    }
    if (this.#lastFrame >= 0) {
      const before = this.#frames[this.#lastFrame];
      const after = this.#frames[index];
      for (const brick of before.bricks) {
        const standing = after.bricks.some(
          (other) => Math.abs(other.x - brick.x) < 1e-6 && Math.abs(other.y - brick.y) < 1e-6,
        );
        if (!standing) {
          this.#breaks.push({ x: brick.x, y: brick.y });
        }
      }
    }
    this.#lastFrame = index;
  }
}
