import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, Mesh, MeshStandardMaterial, PlaneGeometry, Texture } from "three";
import { createModelResourceOwner } from "../lib/model-resources.ts";

function fixture() {
  const model = new Group();
  const geometry = new PlaneGeometry();
  const map = new Texture();
  const material = new MeshStandardMaterial({ map, normalMap: map });
  const screen = new Mesh(geometry, material);
  screen.name = "PlaybackScreen";
  model.add(screen, new Mesh(geometry, [material, material]));
  const counts = [0, 0, 0];
  [geometry, material, map].forEach((resource, index) => {
    resource.addEventListener("dispose", () => counts[index]++);
  });
  return { model, screen, counts };
}

function delayed() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test("accepted model retains replaced/shared resources and disposes each exactly once", () => {
  const { model, screen, counts } = fixture();
  const owner = createModelResourceOwner();
  assert.equal(owner.accept(model, true), true);
  assert.deepEqual(counts, [0, 0, 0]);
  const replacement = new MeshStandardMaterial({ map: new Texture() });
  let externalDisposals = 0;
  replacement.addEventListener("dispose", () => externalDisposals++);
  replacement.map.addEventListener("dispose", () => externalDisposals++);
  screen.material = replacement;
  owner.dispose();
  owner.dispose();
  assert.deepEqual(counts, [1, 1, 1]);
  assert.equal(externalDisposals, 0);
});

test("late GLTF after unmount releases even before its companion atlas completes", async () => {
  const load = delayed();
  const atlas = delayed();
  const { model, counts } = fixture();
  const owner = createModelResourceOwner();
  const accepted = load.promise.then((loaded) => owner.accept(loaded, true));
  const complete = Promise.all([accepted, atlas.promise]);
  owner.dispose();
  load.resolve(model);
  assert.equal(await accepted, false);
  assert.deepEqual(counts, [1, 1, 1]);
  atlas.resolve(null);
  await complete;
  owner.dispose();
  assert.deepEqual(counts, [1, 1, 1]);
});

test("missing PlaybackScreen rejects and releases a loaded model without transfer", async () => {
  const load = delayed();
  const { model, screen, counts } = fixture();
  screen.name = "Other";
  const owner = createModelResourceOwner();
  const accepted = load.promise.then((loaded) => owner.accept(
    loaded, loaded.getObjectByName("PlaybackScreen") instanceof Mesh,
  ));
  load.resolve(model);
  assert.equal(await accepted, false);
  assert.deepEqual(counts, [1, 1, 1]);
  owner.dispose();
  assert.deepEqual(counts, [1, 1, 1]);
});

test("delayed loader rejection has no resource transfer, and accepted pending results are owned", async () => {
  const owner = createModelResourceOwner();
  const load = delayed();
  const result = load.promise.then((model) => owner.accept(model, true));
  load.reject(new Error("GLTF failed"));
  await assert.rejects(result, /GLTF failed/);
  const { model, counts } = fixture();
  assert.equal(owner.accept(model, true), true);
  // Covers unmount while a successfully loaded model still awaits its atlas.
  owner.dispose();
  assert.deepEqual(counts, [1, 1, 1]);
});
