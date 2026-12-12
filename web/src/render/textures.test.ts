import { describe, expect, it } from "vitest";
import { gridPixels, panelPixels, seamPixels, starPixels } from "./textures";

/** The red channel of one pixel, row-major. */
function red(texture: { data: Uint8Array; width: number }, x: number, y: number): number {
  return texture.data[(y * texture.width + x) * 4];
}

describe("panelPixels", () => {
  it("is a 64×64 plate of opaque RGBA bytes", () => {
    const panel = panelPixels();
    expect(panel.width).toBe(64);
    expect(panel.height).toBe(64);
    expect(panel.data).toHaveLength(64 * 64 * 4);
    for (let i = 3; i < panel.data.length; i += 4) {
      expect(panel.data[i]).toBe(255);
    }
  });

  it("frames the plate with a dark seam and a lighter bevel", () => {
    const panel = panelPixels();
    // The seam frames the plate; the bevel just inside it catches the light;
    // the plate itself is bright, so the material's clay reads through.
    expect(red(panel, 0, 0)).toBe(96);
    expect(red(panel, 31, 0)).toBe(96);
    expect(red(panel, 3, 3)).toBe(190);
    expect(red(panel, 32, 32)).toBeGreaterThan(220);
    expect(red(panel, 32, 32)).toBeLessThan(250);
  });

  it("is deterministic: the same pixels come back every time", () => {
    expect(panelPixels().data).toEqual(panelPixels().data);
  });
});

describe("seamPixels", () => {
  it("glows only at the seam framing the plate", () => {
    const seam = seamPixels();
    expect(seam.width).toBe(64);
    expect(seam.height).toBe(64);
    expect(seam.data).toHaveLength(64 * 64 * 4);
    // The seam is bright; the plate's centre is black, so only the rim glows.
    expect(red(seam, 0, 0)).toBe(255);
    expect(red(seam, 63, 32)).toBe(255);
    expect(red(seam, 32, 32)).toBe(0);
  });
});

describe("gridPixels", () => {
  it("is a 256×144 deck of opaque RGBA bytes", () => {
    const grid = gridPixels();
    expect(grid.width).toBe(256);
    expect(grid.height).toBe(144);
    expect(grid.data).toHaveLength(256 * 144 * 4);
    for (let i = 3; i < grid.data.length; i += 4) {
      expect(grid.data[i]).toBe(255);
    }
  });

  it("lays a faint minor grid under a brighter major grid", () => {
    const grid = gridPixels();
    // The deck is darkest; a minor line is brighter; a major line brightest.
    const deck = red(grid, 8, 4);
    const minor = red(grid, 16, 8);
    const major = red(grid, 0, 0);
    expect(minor).toBeGreaterThan(deck);
    expect(major).toBeGreaterThan(minor);
  });

  it("is deterministic", () => {
    expect(gridPixels().data).toEqual(gridPixels().data);
  });
});

describe("starPixels", () => {
  it("is a 16×16 sprite, bright at the centre and black at the edges", () => {
    const star = starPixels();
    expect(star.width).toBe(16);
    expect(star.height).toBe(16);
    expect(star.data).toHaveLength(16 * 16 * 4);
    // The centre is bright; the corner is black, so the sprite fades to
    // nothing and a point reads as a star, not a square.
    expect(red(star, 7, 7)).toBeGreaterThan(150);
    expect(red(star, 8, 8)).toBe(red(star, 7, 7));
    expect(red(star, 0, 0)).toBe(0);
    expect(red(star, 15, 15)).toBe(0);
  });

  it("is deterministic", () => {
    expect(starPixels().data).toEqual(starPixels().data);
  });
});
