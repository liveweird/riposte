import { describe, expect, it } from "vitest";
import type { GameEvent } from "../render/events";
import { voiceFor } from "./voices";

const events: GameEvent[] = [
  { kind: "serve" },
  { kind: "paddle-hit", side: "left", at: { x: 1.4, y: 9 } },
  { kind: "paddle-hit", side: "right", at: { x: 30.6, y: 9 } },
  { kind: "wall-bounce", at: { x: 16, y: 0.4 } },
  { kind: "score", scorer: "left", at: { x: 32, y: 3 } },
  { kind: "collected", at: { x: 12, y: 6 } },
  { kind: "icicle-fired", at: { x: 1, y: 9 } },
  { kind: "freeze-landed", side: "right", at: { x: 31, y: 9 } },
  { kind: "brick-broken", at: { x: 16, y: 6.25 } },
];

describe("voiceFor", () => {
  it("gives every event kind a soundable voice", () => {
    for (const event of events) {
      const voice = voiceFor(event);
      expect(voice.freq).toBeGreaterThan(0);
      expect(voice.duration).toBeGreaterThan(0);
      expect(voice.gain).toBeGreaterThan(0);
      expect(voice.gain).toBeLessThanOrEqual(1);
      if (voice.glide !== undefined) {
        expect(voice.glide).toBeGreaterThan(0);
      }
    }
  });

  it("keeps the event kinds audibly distinct", () => {
    // A degenerate mapping (every event the same voice) would pass the sanity
    // pass above, so pin that the kinds differ by frequency.
    const freqs = new Map(events.map((event) => [event.kind, voiceFor(event).freq]));
    expect(freqs.size).toBe(8);
    expect(new Set(freqs.values()).size).toBe(8);
  });
});
