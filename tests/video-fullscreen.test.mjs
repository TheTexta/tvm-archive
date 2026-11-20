import assert from "node:assert/strict";
import { test } from "node:test";
import { createVideoFullscreen } from "../lib/video-fullscreen.ts";

class Video extends EventTarget {
  ownerDocument = Object.assign(new EventTarget(), {
    fullscreenEnabled: true,
    fullscreenElement: null,
    activeElement: null,
  });
  controls = false;
  currentTime = 42;
  muted = true;
  volume = 0.4;
  textTracks = [{ mode: "showing" }];
  attributes = new Map([
    ["aria-hidden", "true"],
    ["tabindex", "-1"],
  ]);
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, value);
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  blur() {
    this.ownerDocument.activeElement = null;
  }
  async requestFullscreen() {
    assert.equal(this.controls, true);
    assert.equal(this.getAttribute("aria-hidden"), null);
    this.ownerDocument.fullscreenElement = this;
    this.ownerDocument.dispatchEvent(new Event("fullscreenchange"));
  }
  exit() {
    this.ownerDocument.fullscreenElement = null;
    this.ownerDocument.dispatchEvent(new Event("fullscreenchange"));
  }
}

function assertRestored(video) {
  assert.equal(video.controls, false);
  assert.equal(video.getAttribute("aria-hidden"), "true");
  assert.equal(video.getAttribute("tabindex"), "-1");
}

test("fullscreen reuses the current video, exposes native controls and restores on exit", async () => {
  const video = new Video();
  const fullscreen = createVideoFullscreen(video);
  const captions = video.textTracks;
  try {
    assert.equal(await fullscreen.enter(), true);
    assert.equal(video.ownerDocument.fullscreenElement, video);
    assert.equal(video.controls, true);
    assert.equal(video.getAttribute("tabindex"), "0");
    assert.equal(video.currentTime, 42);
    assert.equal(video.muted, true);
    assert.equal(video.volume, 0.4);
    assert.equal(video.textTracks, captions);
    video.exit();
    assertRestored(video);
    assert.equal(await fullscreen.enter(), true);
    video.exit();
    assertRestored(video);
  } finally {
    fullscreen.dispose();
  }
});

test("iPhone native fullscreen is supported without the standard element API", async () => {
  const video = new Video();
  video.requestFullscreen = undefined;
  video.webkitEnterFullscreen = function () {
    assert.equal(this.controls, true);
    this.dispatchEvent(new Event("webkitbeginfullscreen"));
  };
  const fullscreen = createVideoFullscreen(video);
  try {
    assert.equal(await fullscreen.enter(), true);
    video.dispatchEvent(new Event("webkitendfullscreen"));
    assertRestored(video);
  } finally {
    fullscreen.dispose();
  }
});

test("unavailable and rejected fullscreen restore the hidden player without touching playback", async () => {
  for (const request of [
    undefined,
    async () => {
      throw new Error("Fullscreen denied");
    },
  ]) {
    const video = new Video();
    video.requestFullscreen = request;
    const fullscreen = createVideoFullscreen(video);
    try {
      assert.equal(await fullscreen.enter(), false);
      assertRestored(video);
      assert.equal(video.currentTime, 42);
      assert.equal(video.muted, true);
    } finally {
      fullscreen.dispose();
    }
  }
});

test("repeated clicks do not issue concurrent fullscreen requests", async () => {
  const video = new Video();
  let complete;
  let requests = 0;
  video.requestFullscreen = () => {
    requests++;
    return new Promise((resolve) => {
      complete = resolve;
    });
  };
  const fullscreen = createVideoFullscreen(video);
  const pending = fullscreen.enter();
  assert.equal(await fullscreen.enter(), true);
  assert.equal(requests, 1);
  complete();
  assert.equal(await pending, true);
  fullscreen.dispose();
  assertRestored(video);
  assert.equal(await fullscreen.enter(), false);
});

test("cleanup restores original attributes and removes standard and native listeners", async () => {
  const video = new Video();
  video.controls = true;
  video.removeAttribute("aria-hidden");
  video.removeAttribute("tabindex");
  const fullscreen = createVideoFullscreen(video);
  await fullscreen.enter();
  fullscreen.dispose();
  assert.equal(video.controls, true);
  assert.equal(video.getAttribute("aria-hidden"), null);
  assert.equal(video.getAttribute("tabindex"), null);
  video.controls = false;
  video.dispatchEvent(new Event("webkitbeginfullscreen"));
  video.dispatchEvent(new Event("webkitendfullscreen"));
  video.exit();
  assert.equal(video.controls, false);
});

test("native-control focus leaves the video before it becomes aria-hidden on exit", async () => {
  const video = new Video();
  let restoredFocus = false;
  const fullscreen = createVideoFullscreen(video, () => {
    assert.equal(video.getAttribute("aria-hidden"), null);
    assert.equal(video.ownerDocument.activeElement, null);
    restoredFocus = true;
  });
  try {
    await fullscreen.enter();
    video.ownerDocument.activeElement = video;
    video.exit();
    assert.equal(restoredFocus, true);
    assertRestored(video);
  } finally {
    fullscreen.dispose();
  }
});
