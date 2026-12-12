/**
 * The court's generated textures (ADR 0032): pure pixel generators, no DOM
 * and no three.js — the scene wraps the bytes in a `THREE.DataTexture`. Every
 * generator is deterministic, so a test can pin the pixels without a renderer,
 * and the whole module runs in the plain-node test environment.
 */

/** A generated texture: RGBA bytes, row-major, one byte per channel. */
export interface PixelTexture {
  data: Uint8Array;
  width: number;
  height: number;
}

// The brick's panel and seams: a 64×64 plate, a dark seam framing it, and a
// faint deterministic grain across the plate — the brick reads as a machined
// panel, not a flat block.
const PANEL_SIZE = 64;
const PANEL_SEAM = 3;
const PANEL_BASE = 236;
const PANEL_SEAM_VALUE = 96;
const PANEL_BEVEL = 190;

/** A deterministic grain in `[0, 1)`: a hash of the pixel, never random, so
 * the same texture comes back every time. */
function grain(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

/** The brick's panel: a bright plate framed by a dark seam, with a lighter
 * bevel just inside the seam and a faint grain across the plate. The material
 * colour tints it, so the brick's own clay reads through the map. */
export function panelPixels(): PixelTexture {
  const width = PANEL_SIZE;
  const height = PANEL_SIZE;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y);
      let value: number;
      if (edge < PANEL_SEAM) {
        value = PANEL_SEAM_VALUE;
      } else if (edge === PANEL_SEAM) {
        value = PANEL_BEVEL;
      } else {
        value = PANEL_BASE + Math.round((grain(x, y) - 0.5) * 14);
      }
      data[at] = value;
      data[at + 1] = value;
      data[at + 2] = value;
      data[at + 3] = 255;
    }
  }
  return { data, width, height };
}

/** The brick's seams: black everywhere except the seam framing the plate,
 * which glows — the emissive map that lights the panel's rim amber. */
export function seamPixels(): PixelTexture {
  const width = PANEL_SIZE;
  const height = PANEL_SIZE;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y);
      const value = edge < PANEL_SEAM ? 255 : 0;
      data[at] = value;
      data[at + 1] = value;
      data[at + 2] = value;
      data[at + 3] = 255;
    }
  }
  return { data, width, height };
}

// The court floor's grid: 256×144 for the 32×18 court — eight pixels per
// unit — a dark deck with a faint minor grid every two units and a brighter
// major grid every eight.
const GRID_WIDTH = 256;
const GRID_HEIGHT = 144;
const GRID_MINOR = 16;
const GRID_MAJOR = 64;

/** The court floor's grid: a dark deck with faint minor lines and brighter
 * major lines, so the floor reads as a station deck and not a void. */
export function gridPixels(): PixelTexture {
  const width = GRID_WIDTH;
  const height = GRID_HEIGHT;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const major = x % GRID_MAJOR === 0 || y % GRID_MAJOR === 0;
      const minor = x % GRID_MINOR === 0 || y % GRID_MINOR === 0;
      data[at] = major ? 46 : minor ? 26 : 12;
      data[at + 1] = major ? 64 : minor ? 34 : 12;
      data[at + 2] = major ? 100 : minor ? 56 : 20;
      data[at + 3] = 255;
    }
  }
  return { data, width, height };
}

// One star: a 16×16 sprite, a soft bright dot at its centre falling to black
// at its edges, so a point sprite reads as a star and not a square.
const STAR_SIZE = 16;

/** One star: a soft bright dot at the sprite's centre, falling to black at
 * its edges. */
export function starPixels(): PixelTexture {
  const width = STAR_SIZE;
  const height = STAR_SIZE;
  const data = new Uint8Array(width * height * 4);
  const centre = (width - 1) / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const distance = Math.hypot(x - centre, y - centre);
      const falloff = Math.max(0, 1 - distance / 4.5);
      const brightness = Math.round(255 * falloff * falloff);
      data[at] = brightness;
      data[at + 1] = brightness;
      data[at + 2] = brightness;
      data[at + 3] = 255;
    }
  }
  return { data, width, height };
}
