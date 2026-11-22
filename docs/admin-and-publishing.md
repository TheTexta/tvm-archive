# Backend setup and static publishing

[Project overview](../README.md) · [Catalogue and media](catalogue-and-media.md)

These are optional operational procedures, not prerequisites for the bundled
local demo. They describe repository code, **not verified live infrastructure**.
Migrations, seeding, uploads, function deployment, and rebuild hooks make writes;
review the scripts, target, access, and cross-project impact and obtain approval
before using them against shared or production services.

## Admin boundary

[`app/admin/page.tsx`](../app/admin/page.tsx) forwards `/admin/` to
`https://dextery.dev/admin`. The canonical admin UI is not in this repository;
running this archive locally does not provide a local administration interface.
Its live configuration and UI behavior need separate verification.

This repo owns the `tvm_` migrations, browser Supabase client, contact form,
catalogue export, and [`tvm-admin` Edge Function](../supabase/functions/tvm-admin/index.ts).
The function validates the user's token and `tvm_admin_users` allowlist for every
operation. It supports private preview, multipart upload, publish/unpublish,
and Vercel rebuild requests. A Supabase login alone is not administrator access.
Metadata access is separately controlled by database RLS.

## Supabase setup

1. Confirm the intended project and applied migrations. Apply
   [`202610010001_tvm_archive.sql`](../supabase/migrations/202610010001_tvm_archive.sql),
   then [`202610010002_tvm_contact_inbox.sql`](../supabase/migrations/202610010002_tvm_contact_inbox.sql).
   If the archive migration is already applied, apply only the missing inbox
   migration. These are explicit schema changes; do not blindly reapply them or
   assume a shared project contains only TVM data.
2. Invite an administrator in Supabase Auth and add their UUID to
   `public.tvm_admin_users`. Keep public signup disabled for invite-only access.
3. Copy [`.env.example`](../.env.example) to ignored `.env.local` without replacing
   existing settings. Set `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the client also accepts
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). These public values enable the archive's
   contact client. The external admin needs its own matching configuration.
4. Deploy `supabase/functions/tvm-admin/` with JWT verification enabled. Configure
   `TVM_SITE_ORIGIN` as the exact caller origin: `https://dextery.dev` for the
   canonical admin, or an explicitly approved local test origin. The handler
   permits one configured origin, not a wildcard or list.
5. Set function secrets: `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY`, `R2_STAGING_BUCKET`, `R2_PUBLIC_BUCKET`,
   `TVM_MEDIA_BASE_URL`, `TVM_SITE_ORIGIN`, and `VERCEL_DEPLOY_HOOK`.
   Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to functions.
6. If intentionally populating TVM with the local snapshot, configure the local
   `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, then explicitly run
   `npm run seed:database`. It upserts `tvm_dvds` and `tvm_videos`, marking imported
   videos published and ready; it never runs during builds. Apply both migrations
   first so the contact RPC recognizes those IDs. Keep demo media in the static
   output until its replacement delivery is verified.
7. For database-backed builds, set `TVM_CATALOGUE_SOURCE=supabase`,
   `NEXT_PUBLIC_SUPABASE_URL`, and server-only `SUPABASE_SERVICE_ROLE_KEY` in the
   build environment. The export RPC returns only public, ready records.

Never commit `.env.local` or expose service-role keys, R2 credentials, or deploy
hooks through `NEXT_PUBLIC_*` variables.

## Contact inbox

Watch pages prefill recording/DVD context. “Send to archive” calls the validated
`tvm_submit_contact` RPC; “Email TVM” opens a draft instead. Failed submissions
retain entered text and never report success.

Anonymous visitors can submit only for published, ready records, not read inbox
rows or insert directly. The RPC resolves recording context from the database
and preserves it even after a recording changes or is deleted. Administrators
can read messages and update `reviewed_at` through RLS; messages and contributor
email addresses never enter catalogue exports. No email delivery service or extra
Edge Function is required. Inbox data is live, independent of static rebuilds.
Verify the canonical admin's Inbox integration separately, including
new/all/reviewed views, new-message counts, contributor/recording context,
refresh, and older-message pagination; that UI is external to this clone.

## R2 configuration

Use separate TVM buckets: published media behind a production custom domain,
and **private staging** for drafts. Public playback goes directly to the media
domain. Never publish the staging bucket or source DVD rips.

Configure bucket CORS for exact authorized app origins and approved localhost
development origins: allow `GET`, `HEAD`, and `PUT`; allow `Content-Type` and
`Range` headers; expose `ETag`, `Content-Length`, and `Content-Range`.
Multipart completion needs the exposed `ETag`. Add a lifecycle rule to abort
incomplete multipart uploads. Verify range seeking and cross-origin video
sampling with the chosen media domain.

The function supports MP4/JPEG/PNG/WebP uploads and checks completed/promoted
objects are 1 byte–1 GiB. Conversion and title/chapter extraction remain local.
Signed part URLs expire after 10 minutes; private preview URLs after one hour.
For existing demo uploads, use the separate
[local importer procedure](catalogue-and-media.md#upload-existing-derivatives-to-r2).

## Publishing and removal

Save metadata → upload converted media → preview → publish → rebuild the site.
Promotion copies staged objects into immutable versioned public URLs. Database
publication alone does not update the static archive: a successful deployment
must regenerate its catalogue and watch/DVD routes.

The exported catalogue includes a revision for comparison with the canonical
admin. Reload after deployment; a successful hook response means “requested,”
not “live.” There is no deployment-status monitor in this repository.

Unpublishing requires another rebuild and **does not revoke public media URLs**.
Urgent removal also requires authorized deletion/restriction of the public object
and cache purging; old static deployments may still contain metadata.

## Static hosting

For Vercel, use build command `npm run build` and output directory `out`.
`next.config.ts` enables static export, trailing slashes, and unoptimized images.
No Next.js server functions or SSR are needed for browsing/playback; contact and
administrative operations run separately through Supabase.

For a local export preview, run `npm run build` then `npm start`; the latter serves
`out/` on port 3000 with byte-range support. Neither command deploys the app.
This guide makes no claim that migrations, buckets, functions, or a hosted archive
have been configured or deployed.
