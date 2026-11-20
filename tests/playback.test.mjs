import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attemptAutoplay,
  bindPlaybackPreferences,
  readAudioPreference,
  saveAudioPreference,
  AUDIO_PREFERENCE_KEY,
} from "../lib/playback.ts";

const denied = () =>
  Object.assign(new Error("User interaction required"), {
    name: "NotAllowedError",
  });

test("sound is tried first; browser-required muting does not replace the viewer's preference", async () => {
  saveAudioPreference({ muted: false, volume: 0.6 });
  const attempts = [];
  let fallback = 0;
  const media = {
    muted: false,
    async play() {
      attempts.push(this.muted);
      if (!this.muted) throw denied();
    },
  };
  const started = await attemptAutoplay(media, () => {
    fallback++;
  });
  assert.equal(started, true);
  assert.deepEqual(attempts, [false, true]);
  assert.equal(fallback, 1);
  assert.deepEqual(readAudioPreference(), { muted: false, volume: 0.6 });
});

class FakeMedia extends EventTarget {
  muted = false;
  volume = 1;
  calls = [];
  async play() { this.calls.push(this.muted); }
  volumeChange() { this.dispatchEvent(new Event("volumechange")); }
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

test("shared binding restores audio, remembers native volume changes and removes its listener", () => {
  saveAudioPreference({ muted: true, volume: 0.4 });
  const media = new FakeMedia();
  const dispose = bindPlaybackPreferences(media, { autoPlay: false });
  assert.equal(media.muted, true);
  assert.equal(media.volume, 0.4);
  assert.deepEqual(media.calls, []);
  media.volume = 0.25;
  media.volumeChange();
  assert.deepEqual(readAudioPreference(), { muted: true, volume: 0.25 });
  dispose();
  dispose();
  media.volume = 0.8;
  media.volumeChange();
  assert.deepEqual(readAudioPreference(), { muted: true, volume: 0.25 });
  const next = new FakeMedia();
  const release = bindPlaybackPreferences(next, { autoPlay: false });
  assert.equal(next.volume, 0.25);
  release();
});

test("binding ignores automatic mute events but persists explicit audio and notifies unmute", async () => {
  saveAudioPreference({ muted: false, volume: 0.6 });
  const media = new FakeMedia();
  media.play = async function () {
    this.calls.push(this.muted);
    if (!this.muted) throw denied();
  };
  const notifications = [];
  const dispose = bindPlaybackPreferences(media, {
    autoPlay: true,
    onAutomaticMute: (value) => notifications.push(value),
    onAutoplayBlocked: () => assert.fail("Muted autoplay should work"),
    rememberOnDispose: true,
  });
  await settle();
  assert.deepEqual(media.calls, [false, true]);
  media.volumeChange();
  assert.deepEqual(readAudioPreference(), { muted: false, volume: 0.6 });
  assert.deepEqual(notifications, [true]);
  media.muted = false;
  media.volume = 0.3;
  media.volumeChange();
  assert.deepEqual(readAudioPreference(), { muted: false, volume: 0.3 });
  assert.deepEqual(notifications, [true, false]);
  dispose();
});

test("automatic mute remains temporary on disposal and storage denial keeps explicit volume in memory", async () => {
  globalThis.localStorage = {
    getItem() { throw new Error("Storage denied"); },
    setItem() { throw new Error("Storage denied"); },
  };
  try {
    saveAudioPreference({ muted: false, volume: 0.7 });
    const media = new FakeMedia();
    media.play = async function () { if (!this.muted) throw denied(); };
    const dispose = bindPlaybackPreferences(media, { autoPlay: true, rememberOnDispose: true });
    await settle();
    media.volumeChange();
    dispose();
    assert.deepEqual(readAudioPreference(), { muted: false, volume: 0.7 });
    const next = new FakeMedia();
    const release = bindPlaybackPreferences(next, { autoPlay: false, rememberOnDispose: true });
    assert.equal(next.muted, false);
    assert.equal(next.volume, 0.7);
    next.volume = 0; // teardown captures a native change whose event has not arrived
    release();
    assert.deepEqual(readAudioPreference(), { muted: false, volume: 0 });
  } finally {
    delete globalThis.localStorage;
  }
});

test("binding teardown cancels delayed autoplay mute and suppresses stale notifications", async () => {
  saveAudioPreference({ muted: false, volume: 1 });
  const media = new FakeMedia();
  let reject;
  media.play = () => new Promise((_, fail) => { reject = fail; });
  const dispose = bindPlaybackPreferences(media, {
    autoPlay: true,
    onAutomaticMute: () => assert.fail("Disposed player muted"),
    onAutoplayBlocked: () => assert.fail("Disposed player notified"),
  });
  dispose();
  reject(denied());
  await settle();
  assert.equal(media.muted, false);
});

test("binding reports both blocked autoplay attempts and leaves native controls to its caller", async () => {
  saveAudioPreference({ muted: false, volume: 1 });
  const media = new FakeMedia();
  media.play = async () => { throw denied(); };
  let blocked = 0;
  const dispose = bindPlaybackPreferences(media, {
    autoPlay: true,
    onAutoplayBlocked: () => blocked++,
  });
  await settle();
  assert.equal(blocked, 1);
  dispose();
});

test("a viewer's mute choice stays muted and is not retried indefinitely when playback is blocked", async () => {
  let calls = 0;
  const media = {
    muted: true,
    async play() {
      calls++;
      throw denied();
    },
  };
  const started = await attemptAutoplay(media, () =>
    assert.fail("Already muted"),
  );
  assert.equal(started, false);
  assert.equal(calls, 1);
  assert.equal(media.muted, true);
});

test("media errors and cancelled videos do not cause policy fallback", async () => {
  for (const [name, active] of [
    ["NotSupportedError", true],
    ["AbortError", true],
    ["NotAllowedError", false],
  ]) {
    const media = {
      muted: false,
      async play() {
        throw Object.assign(new Error("Playback failed"), { name });
      },
    };
    const started = await attemptAutoplay(
      media,
      () => assert.fail("Unexpected mute"),
      () => active,
    );
    assert.equal(started, false);
    assert.equal(media.muted, false);
  }
});

test("mute and volume survive a new player, including when browser storage is restricted", () => {
  const entries = new Map();
  globalThis.localStorage = {
    getItem: (key) => entries.get(key) || null,
    setItem: (key, value) => entries.set(key, value),
  };
  try {
    saveAudioPreference({ muted: true, volume: 0.4 });
    assert.deepEqual(readAudioPreference(), { muted: true, volume: 0.4 });
    assert.deepEqual(JSON.parse(entries.get(AUDIO_PREFERENCE_KEY)), {
      muted: true,
      volume: 0.4,
    });
    entries.set(AUDIO_PREFERENCE_KEY, '{"muted":false,"volume":9}');
    assert.deepEqual(readAudioPreference(), { muted: true, volume: 0.4 });
    globalThis.localStorage = {
      getItem() {
        throw new Error("Storage disabled");
      },
      setItem() {
        throw new Error("Storage disabled");
      },
    };
    saveAudioPreference({ muted: false, volume: 0.8 });
    assert.deepEqual(readAudioPreference(), { muted: false, volume: 0.8 });
  } finally {
    delete globalThis.localStorage;
  }
});
