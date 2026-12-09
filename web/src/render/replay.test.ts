import { describe, expect, it } from "vitest";
import { SERVE_DELAY_TICKS, TICK_RATE } from "../constants";
import type { GameEvent } from "./events";
import { matchState } from "./fixture";
import { REPLAY_SECONDS, REPLAY_TICKS, Replay } from "./replay";

/** The score event a point replay fires on: the ball left the left edge. */
const score: Extract<GameEvent, { kind: "score" }> = {
  kind: "score",
  scorer: "right",
  at: { x: 0, y: 9 },
};

/** Record a rally of `frames` frames, one ball crossing from `x0` toward the
 * edge it leaves. */
function recordRally(replay: Replay, frames: number, x0 = 28): void {
  for (let i = 0; i < frames; i += 1) {
    replay.record(
      matchState({
        tick: i,
        balls: [{ pos: { x: x0 - i * 0.3, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
    );
  }
}

describe("Replay", () => {
  it("starts inactive with no ghost or pose", () => {
    const replay = new Replay();
    expect(replay.active).toBe(false);
    expect(replay.ghost()).toBeNull();
    expect(replay.pose()).toBeNull();
  });

  it("does not fire on an empty history", () => {
    const replay = new Replay();
    replay.fire(score);
    expect(replay.active).toBe(false);
    expect(replay.ghost()).toBeNull();
  });

  it("fires a replay of the recorded rally", () => {
    const replay = new Replay();
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    expect(replay.active).toBe(true);
    // At the very start the ghost sits at the first recorded frame.
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    expect(ghost?.x).toBeCloseTo(28, 1);
  });

  it("traces the ball nearest the exit when several are on court", () => {
    const replay = new Replay();
    // Two balls: one crossing toward the exit, one parked near it. The replay
    // traces the ball nearest where the ball exited — chosen once at the last
    // frame, where the exit at x=0 makes the parked ball the nearest.
    for (let i = 0; i < 30; i += 1) {
      replay.record(
        matchState({
          tick: i,
          balls: [
            { pos: { x: 26 - i * 0.3, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
            { pos: { x: 4, y: 3 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 },
          ],
        }),
      );
    }
    replay.fire(score);
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    // The parked ball (y=3) is nearest the exit, so the ghost follows it —
    // and keeps following it by index, never switching to the crossing ball.
    expect(ghost?.y).toBeCloseTo(3, 1);
  });

  it("keeps tracing the ball that left when another wanders near the exit", () => {
    const replay = new Replay();
    // Two balls: one crosses the court to the exit; the other wanders near the
    // exit mid-window, then away. At the last frame the crossing ball is the
    // nearest the exit, so it is the one that left — and the ghost traces it
    // from the start of the window, not the wanderer.
    for (let i = 0; i < REPLAY_TICKS; i += 1) {
      replay.record(
        matchState({
          tick: i,
          balls: [
            { pos: { x: 28 - i * 0.31, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
            {
              pos: i < REPLAY_TICKS / 2 ? { x: 2, y: 9 } : { x: 20, y: 3 },
              vel: { x: 0, y: 0 },
              toxic_ticks: 0,
              spin: 0,
            },
          ],
        }),
      );
    }
    replay.fire(score);
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    // The ghost starts at the crossing ball's first frame (x=28): a per-frame
    // re-pick would have started at the wanderer (x=2) instead.
    expect(ghost?.x).toBeCloseTo(28, 1);
  });

  it("scopes the history to one match: a rematch drops the old frames", () => {
    const replay = new Replay();
    // The tail of a finished match: the ball still crossing, high ticks.
    for (let i = 0; i < 20; i += 1) {
      replay.record(
        matchState({
          tick: 580 + i,
          balls: [{ pos: { x: 5, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 }],
        }),
      );
    }
    // A rematch: the tick restarts at 0 and a new rally is recorded.
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    // The ghost starts at the new match's first recorded frame (x=28), not at
    // the previous match's frames — the history is scoped to one match.
    expect(ghost?.x).toBeCloseTo(28, 1);
  });

  it("drops the lobby's frames when play begins", () => {
    const replay = new Replay();
    // The online lobby: frames broadcast before the match starts, the ball at
    // rest at centre.
    for (let i = 0; i < 20; i += 1) {
      replay.record(
        matchState({
          tick: 0,
          status: "Waiting",
          balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
        }),
      );
    }
    // Play begins: the match's own frames, the tick starting again at 0.
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    // The lobby's frames are gone: the ghost starts at the match's first
    // recorded frame, not parked at the lobby's ball.
    expect(ghost?.x).toBeCloseTo(28, 1);
  });

  it("plays out and retires after REPLAY_SECONDS", () => {
    const replay = new Replay();
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    replay.update(REPLAY_SECONDS - 0.1);
    expect(replay.active).toBe(true);
    replay.update(0.2); // past the end
    expect(replay.active).toBe(false);
    expect(replay.ghost()).toBeNull();
    expect(replay.pose()).toBeNull();
  });

  it("follows the ghost, then eases the camera back to rest", () => {
    const replay = new Replay();
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    // Mid-replay: the camera is closed in, following the ghost.
    replay.update(0.5);
    const mid = replay.pose();
    expect(mid).not.toBeNull();
    expect(mid?.dz).toBeLessThan(0);
    // Near the end: the pose has eased most of the way back toward rest.
    replay.update(0.9);
    const late = replay.pose();
    expect(late).not.toBeNull();
    expect(late?.dz).toBeGreaterThan(mid?.dz ?? 0);
    // Played out: the pose retires to null.
    replay.update(0.2);
    expect(replay.pose()).toBeNull();
  });

  it("fits the replay inside the serve hold", () => {
    // The whole replay plays over the post-point hold without spilling into the
    // next rally (ADR 0027 grew the hold to fit it).
    expect(REPLAY_SECONDS * TICK_RATE).toBeLessThan(SERVE_DELAY_TICKS);
  });
});
