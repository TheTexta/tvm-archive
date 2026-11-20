import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TV_ZOOM_MAGNIFICATION,
  tvParallaxAmplitude,
  tvZoomBlend,
  tvZoomDistance,
} from "../lib/tv-camera.ts";

const television = { tvWidth: 1.6, tvHeight: 2.15, fov: 35 };

test("resting parallax keeps its existing desktop and narrow-view amplitudes", () => {
  assert.deepEqual(tvParallaxAmplitude(1440, false), [0.7, 0.35]);
  assert.deepEqual(tvParallaxAmplitude(390, false), [0.2, 0.35]);
});

test("zoomed parallax remains active at fifteen percent of normal travel", () => {
  for (const width of [390, 640, 1440]) {
    const resting = tvParallaxAmplitude(width, false);
    const zoomed = tvParallaxAmplitude(width, true);
    for (let axis = 0; axis < 2; axis++) {
      assert.ok(zoomed[axis] > 0 && zoomed[axis] < resting[axis]);
      assert.ok(Math.abs(zoomed[axis] / resting[axis] - 0.15) < 1e-12);
    }
  }
});

test("twofold zoom retains responsive base framing on desktop, portrait and landscape", () => {
  for (const [viewportWidth, viewportHeight] of [
    [1920, 1080],
    [1440, 900],
    [390, 844],
    [320, 568],
    [844, 390],
    [800, 200],
  ]) {
    const distance = tvZoomDistance({
      ...television,
      viewportWidth,
      viewportHeight,
    });
    const visibleHeight =
      2 * distance * TV_ZOOM_MAGNIFICATION * Math.tan((35 * Math.PI) / 360);
    const widthFraction =
      television.tvWidth / ((visibleHeight * viewportWidth) / viewportHeight);
    const heightFraction = television.tvHeight / visibleHeight;
    assert.ok(Number.isFinite(distance) && distance > 0);
    assert.ok(widthFraction <= 0.86 + 1e-12);
    assert.ok(heightFraction <= 0.7 + 1e-12);
    if (viewportHeight >= 390)
      assert.ok((viewportHeight * (1 - heightFraction)) / 2 >= 88 - 1e-12);
  }
});

test("zoom magnifies the previous view exactly twice at the screen plane", () => {
  const viewport = { viewportWidth: 1440, viewportHeight: 900 };
  const frontOffset = 0.3;
  const originalDistance =
    television.tvHeight / (0.7 * 2 * Math.tan((35 * Math.PI) / 360)) +
    frontOffset;
  const distance = tvZoomDistance({ ...television, ...viewport, frontOffset });
  assert.equal(TV_ZOOM_MAGNIFICATION, 2);
  assert.ok(Math.abs(originalDistance / distance - 2) < 1e-12);
});

test("zoom fitting scales with the transformed TV, not a fixed world distance", () => {
  const viewport = { viewportWidth: 1440, viewportHeight: 900 };
  const distance = tvZoomDistance({ ...television, ...viewport });
  const doubled = tvZoomDistance({
    ...television,
    ...viewport,
    tvWidth: television.tvWidth * 2,
    tvHeight: television.tvHeight * 2,
  });
  assert.equal(doubled, distance * 2);
});

test("zoom fitting rejects invalid dimensions before they can corrupt the camera", () => {
  const valid = { ...television, viewportWidth: 1440, viewportHeight: 900 };
  for (const key of Object.keys(valid))
    for (const value of [0, -1, NaN, Infinity])
      assert.throws(
        () => tvZoomDistance({ ...valid, [key]: value }),
        RangeError,
      );
  assert.throws(() => tvZoomDistance({ ...valid, fov: 180 }), RangeError);
  for (const frontOffset of [-1, NaN, Infinity])
    assert.throws(() => tvZoomDistance({ ...valid, frontOffset }), RangeError);
});

test("zoom easing is frame-rate independent and respects reduced motion", () => {
  const halfStep = tvZoomBlend(16, false);
  assert.ok(
    Math.abs((1 - halfStep) ** 2 - (1 - tvZoomBlend(32, false))) < 1e-12,
  );
  assert.equal(tvZoomBlend(0, false), 0);
  assert.equal(tvZoomBlend(-1, false), 0);
  assert.equal(tvZoomBlend(1000, false), tvZoomBlend(100, false));
  assert.equal(tvZoomBlend(16, true), 1);
  assert.equal(tvZoomBlend(0, true), 1);
});
