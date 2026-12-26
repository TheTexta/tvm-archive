# TVM Archive

A static archive of TVM student television at McGill, with a Radiola television
in a white void inspired by the Construct in _The Matrix_ (1999).
This is TVM's archive, not an official Matrix project.

## Features

- Eight bundled DVD recordings, including five labelled demo excerpts, with
  source-disc provenance and stable watch/DVD pages.
- Random homepage playback, shuffle, sequential autoplay, persistent audio
  preferences, seeking, fullscreen, and optional captions.
- A responsive 3D TV with camera zoom, adaptive rendering, reduced-motion support,
  and native playback fallback when WebGL or the model fails.
- Local search, category/year/DVD filters, sorting, pagination, and shareable
  query state restored on browser Back.
- Recording contact forms backed by Supabase when configured, plus an email-draft
  alternative. `/admin/` redirects to `https://dextery.dev/admin`; the admin UI
  itself is outside this repository.

## Run locally

Requires **Node.js 22+ and npm** (the locked Supabase client requires Node 22).
Run from a fresh checkout:

```sh
npm ci
npm run dev
```

Open <http://localhost:3000>. The bundled demo needs no environment file,
database, R2 account, DVD backups, or Blender installation. Next's Google font
integration fetches Tinos during development/build, then self-hosts it.

For contact submissions or an authorized Supabase-backed build, copy
[`.env.example`](.env.example) to `.env.local` without overwriting existing
settings, then follow [backend setup](docs/admin-and-publishing.md).
Keep `TVM_CATALOGUE_SOURCE=local` for the bundled demo; never put service-role
or R2 credentials in `NEXT_PUBLIC_*` variables.

To preview the static export:

```sh
npm run build
npm start
```

This writes `out/` and serves it on port 3000 with video byte-range support.
The build's prebuild step regenerates both catalogue snapshots; selecting
`TVM_CATALOGUE_SOURCE=supabase` instead contacts the configured database.
Local checks: `npm test`, `npm run lint`, and `npm run format:check`.

GitHub Actions runs the `check` job on pull requests, pushes to `main`, and
manual runs. It uses Node.js 22.23.4 for a locked install, lint, tests, and a
static export with `TVM_CATALOGUE_SOURCE=local`. The job fails if the export
changes either tracked catalogue snapshot. It uses no production credentials and
does not seed a database, upload media, or deploy. It may download packages and
fonts from the public network. Browser and GPU acceptance, and making `check`
a required status check, are separate from this workflow.

## Architecture and design

Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Motion, and Three.js.
Routes and catalogue files are generated at build time; browsing/playback need
no Next.js server or runtime database query. Optional backend integrations use
Supabase for contact/admin operations and R2 for staged/published media.

`app/` defines pages, `components/` owns browser UI and the TV scene, `lib/`
contains playback/rendering/query helpers, and `data/catalogue.json` supplies the
default snapshot. The design uses Times with licensed Tinos fallback, restrained
editorial controls, negative space, and a seamless white environment.

## Documentation

- [Catalogue, DVD imports, and media uploads](docs/catalogue-and-media.md)
- [Supabase, R2, and static publishing](docs/admin-and-publishing.md)
- [Construct design, playback, rendering, and model pipeline](docs/design-and-rendering.md)
- [Original project plan](plan.md) — historical proposals, not current behavior
