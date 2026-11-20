import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  defaultFilters,
  queryVideos,
  filterSearch,
  readFilters,
} from "../lib/archive-query.ts";
import { validateCatalogue } from "../scripts/catalogue.mjs";
const catalogue = JSON.parse(
  await readFile(new URL("../data/catalogue.json", import.meta.url), "utf8"),
);

test("unknown dates remain filterable across DVD and online recordings", () => {
  const online = {
    ...catalogue.videos[0],
    id: "online",
    dvdSlug: null,
    year: null,
  };
  const records = queryVideos([...catalogue.videos, online], {
    ...defaultFilters,
    year: "unknown",
  });
  assert.ok(records.length > 0);
  assert.ok(records.every((v) => v.year === null));
  assert.ok(records.includes(online));
});
test("search finds source-disc labels and ignores accents and case", () => {
  const records = queryVideos(catalogue.videos, {
    ...defaultFilters,
    q: "GOLDEN nominations",
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].slug, "golden-tape-2008");
  const custom = [{ ...catalogue.videos[0], title: "Montréal on screen" }];
  assert.equal(
    queryVideos(custom, { ...defaultFilters, q: "montreal" }).length,
    1,
  );
});
test("chronological sorting places unknown dates after known dates in either direction", () => {
  for (const sort of ["oldest", "newest"]) {
    const records = queryVideos(catalogue.videos, { ...defaultFilters, sort });
    const firstUnknown = records.findIndex((v) => v.year === null);
    assert.ok(firstUnknown > 0);
    assert.ok(records.slice(firstUnknown).every((v) => v.year === null));
    const years = records.slice(0, firstUnknown).map((v) => v.year);
    assert.deepEqual(
      years,
      [...years].sort((a, b) => (sort === "oldest" ? a - b : b - a)),
    );
  }
});
test("shareable URL round-trips category combinations and disc selection", () => {
  const filters = {
    ...defaultFilters,
    q: "Golden Tape",
    categories: ["Events", "Campus life"],
    dvd: "golden-tape-2008",
    year: "2008",
    sort: "oldest",
  };
  assert.deepEqual(readFilters("?" + filterSearch(filters)), filters);
});
test("removed layout URLs and invalid control values fall back to supported defaults", () => {
  const filters = readFilters("?view=list&sort=invalid&source=other");
  assert.ok(!("view" in filters));
  assert.equal(filters.sort, "added");
  assert.ok(!("source" in filters));
});
test("removed source-type URLs cannot silently filter recordings", () => {
  const online = { ...catalogue.videos[0], id: "online", dvdSlug: null };
  const videos = [...catalogue.videos, online];
  for (const source of ["dvd", "online", "other"]) {
    const filters = readFilters(`?source=${source}`);
    assert.ok(!("source" in filters));
    assert.equal(queryVideos(videos, filters).length, videos.length);
    assert.equal(filterSearch({ ...filters, source }), "");
  }
});
test("DVD provenance links still select their disc without a source-type filter", () => {
  const dvd = catalogue.videos[0].dvdSlug;
  const filters = readFilters(`?dvd=${dvd}&source=online`);
  const records = queryVideos(catalogue.videos, filters);
  assert.ok(records.length > 0);
  assert.ok(records.every((v) => v.dvdSlug === dvd));
  assert.equal(filterSearch(filters), `dvd=${dvd}`);
});
test("public catalogue strips private staging fields and rejects unsafe playback URLs", () => {
  const input = structuredClone(catalogue);
  input.videos[0].playback_key = "private/staging";
  input.videos[0].internal_notes = "private";
  const result = validateCatalogue(input);
  assert.ok(!("playback_key" in result.videos[0]));
  assert.ok(!("internal_notes" in result.videos[0]));
  input.videos[0].source = { type: "mp4", url: "javascript:alert(1)" };
  assert.throws(() => validateCatalogue(input), /Invalid playback/);
});
test("missing source discs and duplicate stable URLs fail before static generation", () => {
  const input = structuredClone(catalogue);
  input.videos[0].dvdSlug = "missing";
  assert.throws(() => validateCatalogue(input), /Missing source DVD/);
  const other = structuredClone(catalogue);
  other.videos[1].slug = other.videos[0].slug;
  assert.throws(() => validateCatalogue(other), /duplicate video/);
});
