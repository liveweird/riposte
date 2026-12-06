import { describe, expect, it } from "vitest";

import { KeyTracker } from "./keys";

const UP = new Set(["KeyW"]);
const DOWN = new Set(["KeyS"]);

describe("KeyTracker", () => {
  it("starts neutral and knows its own keys", () => {
    const tracker = new KeyTracker(UP, DOWN);
    expect(tracker.intent).toEqual({ up: false, down: false });
    expect(tracker.handles("KeyW")).toBe(true);
    expect(tracker.handles("KeyS")).toBe(true);
    expect(tracker.handles("Space")).toBe(false);
  });

  it("reports a change only when the intent actually changes", () => {
    const tracker = new KeyTracker(UP, DOWN);
    expect(tracker.track("KeyW", true)).toBe(true);
    // A repeat press is not a change.
    expect(tracker.track("KeyW", true)).toBe(false);
    expect(tracker.track("KeyS", true)).toBe(true);
    expect(tracker.intent).toEqual({ up: true, down: true });
    expect(tracker.track("KeyW", false)).toBe(true);
    expect(tracker.intent).toEqual({ up: false, down: true });
    expect(tracker.track("KeyW", false)).toBe(false);
  });

  it("ignores unrelated keys", () => {
    const tracker = new KeyTracker(UP, DOWN);
    expect(tracker.track("Space", true)).toBe(false);
    expect(tracker.intent).toEqual({ up: false, down: false });
  });
});
