import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BALL_RADIUS, COURT_HEIGHT, COURT_WIDTH, PADDLE_INSET } from "../constants";
import { Effects } from "./effects";
import type { GameEvent } from "./events";
import { matchState } from "./fixture";
import { GameScene, WALL_HEIGHT, WALL_THICKNESS } from "./scene";

const ASPECT = 960 / 540;
const point: GameEvent = { kind: "score", scorer: "right", at: { x: 0, y: 9 } };

describe("GameScene", () => {
  it("builds headlessly with a perspective camera", () => {
    const scene = new GameScene(ASPECT);
    expect(scene.camera).toBeInstanceOf(THREE.PerspectiveCamera);
    expect(scene.camera.fov).toBe(50);
    expect(scene.scene.children.length).toBeGreaterThan(0);
  });

  it("fits the whole court in frame", () => {
    // The fit envelope: the court corners and the wall tops, at floor and
    // object height. If this fails, the camera constants need retuning.
    const scene = new GameScene(ASPECT);
    scene.camera.updateMatrixWorld(); // headless: no render loop to do it
    const halfWidth = COURT_WIDTH / 2 + WALL_THICKNESS;
    const halfHeight = COURT_HEIGHT / 2 + WALL_THICKNESS;
    for (const x of [-halfWidth, 0, halfWidth]) {
      for (const y of [-halfHeight, 0, halfHeight]) {
        for (const z of [0, WALL_HEIGHT]) {
          const ndc = new THREE.Vector3(x, y, z).project(scene.camera);
          expect(Math.abs(ndc.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(ndc.y)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("places the paddles and ball from a snapshot", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        ball: { pos: { x: 20, y: 13 }, vel: { x: 16, y: 0 } },
        left_paddle: { y: 4 },
        right_paddle: { y: 14 },
      }),
      new Effects(),
    );
    expect(scene.ball.position.x).toBeCloseTo(20 - COURT_WIDTH / 2);
    expect(scene.ball.position.y).toBeCloseTo(13 - 9);
    expect(scene.ball.position.z).toBeCloseTo(BALL_RADIUS);
    expect(scene.leftPaddle.position.x).toBeCloseTo(PADDLE_INSET - COURT_WIDTH / 2);
    expect(scene.leftPaddle.position.y).toBeCloseTo(4 - 9);
    expect(scene.rightPaddle.position.y).toBeCloseTo(14 - 9);
  });

  it("keeps the camera at rest when there is no shake", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(matchState(), new Effects());
    expect(scene.camera.position.x).toBe(0);
    expect(scene.camera.position.y).toBe(-6);
    expect(scene.camera.position.z).toBe(26);
  });

  it("jitters the camera while shaking, within bounds", () => {
    const scene = new GameScene(ASPECT);
    const effects = new Effects();
    effects.fire(point); // shake = 1, amplitude 0.9
    scene.sync(matchState(), effects);
    expect(Math.abs(scene.camera.position.x)).toBeLessThanOrEqual(0.9);
    expect(Math.abs(scene.camera.position.y - -6)).toBeLessThanOrEqual(0.9);
    expect(scene.camera.position.z).toBe(26);
  });

  it("fills the trail and particle clouds from the effects", () => {
    const scene = new GameScene(ASPECT);
    const effects = new Effects();
    effects.trackBall(16, 9);
    effects.trackBall(17, 10);
    effects.fire(point);
    scene.sync(matchState(), effects);
    expect(scene.trail.geometry.drawRange.count).toBe(2);
    expect(scene.particles.geometry.drawRange.count).toBeGreaterThan(0);
  });
});
