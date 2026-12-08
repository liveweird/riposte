import { describe, expect, it } from "vitest";

import { KeyTracker } from "./keys";

const UP = new Set(["KeyW"]);
const DOWN = new Set(["KeyS"]);
const ACTION = new Set(["Space"]);

describe("KeyTracker", () => {
  it("starts neutral and knows its own keys", () => {
    const tracker = new KeyTracker(UP, DOWN, ACTION);
    expect(tracker.intent).toEqual({ up: false, down: false, action: false });
    expect(tracker.handles("KeyW")).toBe(true);
    expect(tracker.handles("KeyS")).toBe(true);
    expect(tracker.handles("Space")).toBe(true);
    expect(tracker.handles("KeyQ")).toBe(false);
  });

  it("reports a change only when the intent actually changes", () => {
    const tracker = new KeyTracker(UP, DOWN, ACTION);
    expect(tracker.track("KeyW", true)).toBe(true);
    // A repeat press is not a change.
    expect(tracker.track("KeyW", true)).toBe(false);
    expect(tracker.track("KeyS", true)).toBe(true);
    expect(tracker.intent).toEqual({ up: true, down: true, action: false });
    expect(tracker.track("KeyW", false)).toBe(true);
    expect(tracker.intent).toEqual({ up: false, down: true, action: false });
    expect(tracker.track("KeyW", false)).toBe(false);
  });

  it("tracks the action button as held state", () => {
    const tracker = new KeyTracker(UP, DOWN, ACTION);
    // The sim acts on the press edge; the tracker only reports the held state.
    expect(tracker.track("Space", true)).toBe(true);
    expect(tracker.intent).toEqual({ up: false, down: false, action: true });
    // A repeat press while held is not a change.
    expect(tracker.track("Space", true)).toBe(false);
    expect(tracker.track("Space", false)).toBe(true);
    expect(tracker.intent).toEqual({ up: false, down: false, action: false });
  });

  it("ignores unrelated keys", () => {
    const tracker = new KeyTracker(UP, DOWN, ACTION);
    expect(tracker.track("KeyQ", true)).toBe(false);
    expect(tracker.intent).toEqual({ up: false, down: false, action: false });
  });
});
