import assert from "node:assert/strict";
import { test } from "node:test";
import { AdaptiveSceneQuality } from "../lib/adaptive-scene-quality.ts";

const mobile = { width: 390, height: 844, pixelRatio: 2 };
const desktop = { width: 1200, height: 900, pixelRatio: 2 };
const rejections = () => ({ desktop: false, crt: false, light: false });
function harness(hardware = mobile, fine = false, rejected = rejections()) {
  const quality = new AdaptiveSceneQuality(rejected);
  quality.resize(hardware, fine);
  let now = 1;
  const playback = { playing: true, lighting: false, modelReady: true, hardware };
  quality.frame(now, playback);
  const frames = (count, elapsed = 16, overrides = {}) => {
    let actions;
    for (let index = 0; index < count; index++) {
      now += elapsed;
      actions = quality.frame(now, { ...playback, ...overrides });
    }
    return actions;
  };
  return { quality, frames, rejected };
}

test("desktop detail begins before first render; data saver and tab rejection override it", () => {
  const { quality } = harness(desktop, true);
  assert.equal(quality.wantsDesktopDetail, true);
  quality.loadingDetail();
  assert.equal(quality.quality, "loading");
  quality.loadedDetail(true);
  assert.equal(quality.quality, "enhanced");
  assert.equal(harness({ ...desktop, saveData: true }, true).quality.wantsDesktopDetail, false);
  const rejected = rejections();
  rejected.desktop = true;
  assert.equal(harness(desktop, true, rejected).quality.wantsDesktopDetail, false);
});

test("mobile trials require 90 smooth frames, then 20 warmup and 90 trial frames", () => {
  const { quality, frames } = harness();
  assert.deepEqual(frames(89), {});
  assert.deepEqual(frames(1), { loadDetail: true });
  quality.loadingDetail();
  quality.loadedDetail(false);
  assert.equal(quality.quality, "trial");
  frames(109);
  assert.equal(quality.quality, "trial");
  frames(1);
  assert.equal(quality.quality, "enhanced");
  assert.deepEqual(frames(90, 22), { discardDetail: true });
  assert.equal(quality.quality, "rejected");
});

test("mobile eligibility, missing model and slow baseline reject without loading", () => {
  for (const [hardware, elapsed, overrides] of [
    [{ ...mobile, deviceMemory: 2 }, 16, {}],
    [{ ...mobile, hardwareConcurrency: 2 }, 16, {}],
    [mobile, 21, {}],
    [mobile, 16, { modelReady: false }],
  ]) {
    const { quality, frames } = harness(hardware);
    assert.deepEqual(frames(90, elapsed, overrides), {});
    assert.equal(quality.quality, "rejected");
  }
});

test("desktop slowdown persists across shuffles; leaving desktop permits a fresh mobile baseline", () => {
  const { quality, frames, rejected } = harness(desktop, true);
  quality.loadedDetail(true);
  assert.deepEqual(frames(110, 21), { discardDetail: true });
  assert.equal(rejected.desktop, true);
  const next = harness(desktop, true, rejected);
  next.frames(1);
  assert.equal(next.quality.quality, "rejected");
  assert.equal(quality.resize(mobile, false), null);
  assert.equal(quality.quality, "basic");
});

test("resize cancels stale loads, discards desktop atlas and resets trial windows", () => {
  const { quality, frames } = harness(desktop, true);
  quality.loadingDetail();
  assert.equal(quality.resize(mobile, false), "cancel");
  assert.equal(quality.quality, "basic");
  quality.loadedDetail(true);
  quality.resize(desktop, true);
  assert.equal(quality.resize(mobile, false), "discard");
  assert.equal(quality.quality, "basic");
  quality.loadedDetail(false);
  frames(50);
  quality.resize({ ...mobile, width: 400 }, false);
  frames(110); // resize resets timestamp as well as warmup
  assert.equal(quality.quality, "trial");
  frames(1);
  assert.equal(quality.quality, "enhanced");
  assert.equal(quality.resize({ ...mobile, saveData: true }, false), "discard");
  assert.equal(quality.crt, false);
  assert.equal(quality.canLight({ ...mobile, saveData: true }), false);
});

test("emission is removed before the CRT receives a fresh slowdown window", () => {
  const { quality, frames, rejected } = harness();
  assert.deepEqual(frames(110, 30, { lighting: true }), { stopLight: true });
  assert.equal(rejected.light, true);
  assert.equal(quality.crt, true);
  frames(108, 30);
  assert.equal(quality.crt, true);
  frames(1, 30);
  assert.equal(quality.crt, false);
  assert.equal(rejected.crt, true);
  const shuffled = harness(mobile, false, rejected).quality;
  assert.equal(shuffled.crt, false);
  assert.equal(shuffled.canLight(mobile), false);
});

test("ray emission halves samples down to 16 before rejection", () => {
  const { quality, frames, rejected } = harness();
  assert.deepEqual(frames(110, 30, { lighting: true, raySamples: 64 }), { reduceLight: true });
  assert.deepEqual(frames(110, 30, { lighting: true, raySamples: 32 }), { reduceLight: true });
  assert.equal(rejected.light, false);
  assert.deepEqual(frames(110, 30, { lighting: true, raySamples: 16 }), { stopLight: true });
  assert.equal(quality.crt, true);
});

test("pause ignores its gap; hidden/fullscreen retain trial samples, offscreen clears them", () => {
  for (const reason of ["hidden", "offscreen"]) {
    const { quality, frames } = harness();
    quality.loadedDetail(false);
    frames(60);
    frames(1, 10000, { playing: false });
    frames(1); // no elapsed sample after pause
    quality.reset(reason); // hidden is also the native/fullscreen policy
    frames(50);
    assert.equal(quality.quality, "trial");
    frames(1);
    assert.equal(quality.quality, reason === "hidden" ? "enhanced" : "trial");
    if (reason === "offscreen") {
      frames(60);
      assert.equal(quality.quality, "enhanced");
    }
  }
});

test("frame cutoffs and strict CRT slowdown threshold are preserved", () => {
  const { quality, frames } = harness();
  frames(200, 4);
  assert.equal(quality.quality, "basic");
  frames(200, 1000);
  assert.equal(quality.crt, true);
  frames(110, 24);
  assert.equal(quality.crt, true);
  frames(90, 25);
  assert.equal(quality.crt, false);
});

test("initial atlas failure rejects the desktop tab, while a stale successful load returns to basic", () => {
  const failed = harness(desktop, true);
  assert.equal(failed.quality.initialDetail(), true);
  assert.equal(failed.quality.quality, "loading");
  failed.quality.initialDetailUnavailable(false);
  assert.equal(failed.quality.quality, "rejected");
  assert.equal(failed.rejected.desktop, true);
  const shuffled = harness(desktop, true, failed.rejected).quality;
  assert.equal(shuffled.initialDetail(), false);
  assert.equal(shuffled.quality, "rejected");
  const stale = harness(desktop, true);
  stale.quality.initialDetail();
  stale.quality.initialDetailUnavailable(true);
  assert.equal(stale.quality.quality, "basic");
  assert.equal(stale.rejected.desktop, false);
});

test("data saver changes are observed at the mobile trial decision and pending light acceptance", () => {
  const { quality, frames } = harness();
  frames(89);
  const saved = { ...mobile, saveData: true };
  assert.deepEqual(frames(1, 16, { hardware: saved }), {});
  assert.equal(quality.quality, "rejected");
  assert.equal(quality.canLight(saved), false);
});

test("hidden/fullscreen interrupts emission measurement and grants a fresh warmup", () => {
  const { quality, frames, rejected } = harness();
  frames(109, 30, { lighting: true });
  quality.reset("hidden");
  assert.deepEqual(frames(110, 30, { lighting: true }), {});
  assert.equal(rejected.light, false);
  assert.deepEqual(frames(1, 30, { lighting: true }), { stopLight: true });
});
