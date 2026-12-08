import { describe, expect, it } from "vitest";
import { SERVE_DELAY_TICKS, TICK_RATE } from "../constants";
import {
  CameraHighlight,
  highlightPose,
  MOVE_SECONDS,
  pickHighlightKind,
} from "./camera-highlight";
import type { GameEvent } from "./events";

const scoreEvent: Extract<GameEvent, { kind: "score" }> = {
  kind: "score",
  scorer: "right",
  at: { x: 0, y: 9 },
};

// The four choreographies, in the order the random source maps onto them.
const kinds = ["exit-swoop", "scorer-lean", "exit-settle", "orbit"] as const;

// A context aimed at the left edge (where a right scorer's ball left), with
// the orbit swinging right.
const ctx = { at: { x: 0, y: 9 }, scorer: "right" as const, orbitDir: 1 };

const rest = { dx: 0, dy: 0, dz: 0, dFov: 0, lx: 0, ly: 0, lz: 0 };

describe("pickHighlightKind", () => {
  it("maps the random source onto each choreography", () => {
    expect(pickHighlightKind(() => 0)).toBe("exit-swoop");
    expect(pickHighlightKind(() => 0.3)).toBe("scorer-lean");
    expect(pickHighlightKind(() => 0.6)).toBe("exit-settle");
    expect(pickHighlightKind(() => 0.95)).toBe("orbit");
  });

  it("clamps a source at the top of the range", () => {
    // A source that returns 1 (out of contract) must not overflow the list.
    expect(pickHighlightKind(() => 1)).toBe("orbit");
  });

  it("falls back to the first choreography for a source below the range", () => {
    // A negative source indexes out of the list; the fallback keeps it safe.
    expect(pickHighlightKind(() => -0.1)).toBe("exit-swoop");
  });
});

describe("highlightPose", () => {
  it("starts and ends at rest for every choreography", () => {
    for (const kind of kinds) {
      expect(highlightPose(kind, ctx, 0)).toEqual(rest);
      expect(highlightPose(kind, ctx, 1)).toEqual(rest);
    }
  });

  it("moves the camera off rest at the peak", () => {
    for (const kind of kinds) {
      const pose = highlightPose(kind, ctx, 0.45);
      const moved =
        pose.dx !== 0 || pose.dy !== 0 || pose.dz !== 0 || pose.dFov !== 0 || pose.lx !== 0;
      expect(moved, `${kind} should move at the peak`).toBe(true);
    }
  });

  it("closes in and leans toward the exit for the swoop", () => {
    const pose = highlightPose("exit-swoop", ctx, 0.45);
    // The ball left at x=0, left of centre: the camera leans that way and the
    // FOV narrows to zoom in.
    expect(pose.lx).toBeLessThan(0);
    expect(pose.dFov).toBeLessThan(0);
    expect(pose.dz).toBeLessThan(0);
  });

  it("leans toward the scoring paddle for the lean", () => {
    const right = highlightPose("scorer-lean", { ...ctx, scorer: "right" }, 0.45);
    const left = highlightPose("scorer-lean", { ...ctx, scorer: "left" }, 0.45);
    // The right paddle's plane is right of centre; the left's is left.
    expect(right.lx).toBeGreaterThan(0);
    expect(left.lx).toBeLessThan(0);
  });

  it("visits the exit then the scorer for the settle", () => {
    // At the first hold the camera is at the exit; later it swings to the
    // scorer (right), so the look-at crosses from the exit side to the scorer.
    const atExit = highlightPose("exit-settle", ctx, 0.38);
    const atScorer = highlightPose("exit-settle", ctx, 0.72);
    expect(atExit.lx).toBeLessThan(0); // the exit is at x=0, left of centre
    expect(atScorer.lx).toBeGreaterThan(0); // the right scorer is right of centre
  });

  it("pulls back and widens for the orbit", () => {
    const pose = highlightPose("orbit", ctx, 0.45);
    expect(pose.dz).toBeGreaterThan(0);
    expect(pose.dFov).toBeGreaterThan(0);
    // The orbit keeps looking at the court's centre.
    expect(pose.lx).toBe(0);
    expect(pose.ly).toBe(0);
    // It swings the way orbitDir points.
    expect(pose.dx).toBeGreaterThan(0);
  });

  it("eases smoothly between rest and the peak", () => {
    // Partway in, the camera is off rest but not yet at the peak's extremes.
    const pose = highlightPose("exit-swoop", ctx, 0.15);
    const peak = highlightPose("exit-swoop", ctx, 0.45);
    expect(Math.abs(pose.dz)).toBeLessThan(Math.abs(peak.dz));
    expect(Math.abs(pose.dz)).toBeGreaterThan(0);
  });
});

describe("CameraHighlight", () => {
  it("is idle until fired", () => {
    const highlight = new CameraHighlight();
    expect(highlight.active).toBe(false);
    expect(highlight.kind).toBeNull();
    expect(highlight.pose()).toBeNull();
  });

  it("plays a move when fired and retires it once it has played out", () => {
    const highlight = new CameraHighlight();
    highlight.fire(scoreEvent);
    expect(highlight.active).toBe(true);
    expect(highlight.pose()).not.toBeNull();
    // Age it past the move's duration and it rests.
    highlight.update(10);
    expect(highlight.active).toBe(false);
    expect(highlight.pose()).toBeNull();
  });

  it("always plays one of the four choreographies", () => {
    const highlight = new CameraHighlight();
    for (let i = 0; i < 50; i += 1) {
      highlight.fire(scoreEvent);
      expect(kinds).toContain(highlight.kind);
    }
  });

  it("restarts from rest when fired again mid-move", () => {
    const highlight = new CameraHighlight();
    highlight.fire(scoreEvent);
    highlight.update(0.3);
    highlight.fire(scoreEvent);
    // The clock reset, so the pose is back at rest.
    expect(highlight.pose()).toEqual(rest);
  });

  it("ages without a fuss while idle", () => {
    const highlight = new CameraHighlight();
    highlight.update(5);
    expect(highlight.active).toBe(false);
    expect(highlight.pose()).toBeNull();
  });
});

describe("move timing", () => {
  it("plays the whole move inside the serve hold", () => {
    // The move must ease back to rest before the next rally: its length in
    // ticks has to stay under the serve hold it plays over.
    expect(MOVE_SECONDS * TICK_RATE).toBeLessThan(SERVE_DELAY_TICKS);
  });
});
