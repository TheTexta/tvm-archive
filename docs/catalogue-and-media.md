# Catalogue and media

[Project overview](../README.md) · [Backend and publishing](admin-and-publishing.md)

## Catalogue snapshots

[`data/catalogue.json`](../data/catalogue.json) is the bundled demo's source of
truth. `npm run catalogue` validates it, strips non-public fields, and writes both
that file and `public/catalogue.json`. The same script runs before `npm run build`.
It is a local file-writing command, not a read-only check.

With `TVM_CATALOGUE_SOURCE=supabase`, it instead calls `tvm_export_catalogue`
using the configured Supabase URL and service-role key, then replaces both local
snapshots with the result. One database snapshot supplies routes and catalogue
data consistently; fetch or validation failure stops the build rather than
publishing an empty archive. Only published, ready records are exported.

The validator in [`scripts/catalogue.mjs`](../scripts/catalogue.mjs) requires:

- A revision string, DVD array, and video array; unique DVD/video slugs and video IDs.
- Lowercase hyphenated slugs; DVD labels; video titles, descriptions, categories,
  string tags, posters, source URLs, and parseable `addedAt` dates.
- Years from 1900–2100 or `null`; positive integer durations in seconds or `null`.
- A valid DVD reference for every non-null `dvdSlug`.
- HTTPS or root-relative media URLs, or an 11-character YouTube ID.

Playback sources are `{ "type": "mp4", "url": "/media/recording.mp4" }` (with an
optional `captions` URL), or `{ "type": "youtube", "id": "VIDEO_ID_11" }`.
Private upload keys, publication status, and contributor messages must not enter
the public snapshot.

Browsing uses a single grid with text/category/year/DVD filters, sorting, and
client-side pagination. Legacy `source` and `view` query parameters are ignored.
Cards omit archive IDs, but stable IDs and DVD provenance remain in the data.
Fine-pointer hover previews fetch MP4 video only when hovered; touch and
reduced-motion visitors see still images.

## Bundled DVD pilot

The eight recordings originate from the owner's `/Volumes/A044/DVD Backups`.
[`data/demo-import.json`](../data/demo-import.json) records source filenames,
excerpt flags, and output SHA-256 hashes. Three entries are marked non-excerpts;
five are labelled demo excerpts. The MP4s in `public/media/` total about 53.3 MB.
Original backups are not modified.

Normal local development uses these committed derivatives. To deliberately
recreate the pilot, supply the source backups and install Python 3, FFmpeg
(including libx264/AAC), and FFprobe:

```sh
python3 scripts/import-demo.py '/Volumes/A044/DVD Backups'
```

**This changes local assets and catalogue data.** The importer selects the first
non-menu VOB over 1 MB in each of eight hardcoded disc folders; it does not
concatenate title chunks or inventory a complete disc. Five conversions are
limited to 75 seconds. Existing MP4s are reused, while posters, the catalogue's
video/DVD arrays, and the import manifest are rewritten.

Outputs use H.264/AAC, fast-start metadata, conditional deinterlacing, and square
pixels preserving display proportions. Remaining titles and chapters still need
cataloguing; do not treat each VOB chunk as an independent film or assume an
untrimmed source file contains a complete title.

[`data/asset-sources.json`](../data/asset-sources.json) preserves historical TVM
logo provenance; the header and icon use a black text wordmark instead.
[`data/online-reference.json`](../data/online-reference.json) retains initial public
TVM online records for optional future use, not the active demo catalogue.

## Upload existing derivatives to R2

This is optional infrastructure work, not a local-install step. Obtain approval
for the exact target bucket before running it. Configure the local importer
variables from [`.env.example`](../.env.example) in ignored `.env.local`:
`CLOUDFLARE_S3_API_ENDPOINT`, `CLOUDFLARE_ACCESS_ID`, `CLOUDFLARE_SECRET_KEY`,
`TVM_R2_BUCKET`, and an HTTPS `TVM_MEDIA_BASE_URL`.
Use a dedicated published TVM bucket; keep originals and draft uploads private.

```sh
npm run media:upload
```

The script includes `--apply`: it uploads `/media/` MP4s and their local JPEG
posters, uses content-hash versioned keys with immutable cache headers, and
rewrites local playback/source/poster/DVD-cover URLs. It is not a diagnostic
command or general transcoder.

Review the resulting catalogue before rebuilding. If Supabase is the catalogue
source, explicitly import the updated catalogue first using the approved
[database-seeding procedure](admin-and-publishing.md#supabase-setup); otherwise
the next database-backed build replaces those local changes.
