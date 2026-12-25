# Boldly OS

Boldly Media's internal operating system: one login-gated shell (auth, roles,
client switcher, activity log) with each tool plugged in as a **module**.
Client-facing portal comes later on the same foundation.

**Stack:** Next.js 14 (App Router, TypeScript) · Postgres + Drizzle ORM · Supabase Auth (Google) ·
Tailwind / shadcn-style UI · Vitest + PGlite.

## Quick start (local, demo data)

```bash
npm install
cp .env.example .env.local          # then set AUTH_SECRET (openssl rand -base64 32)
docker compose up -d                # local Postgres on :5432 (or point DATABASE_URL elsewhere)
npm run db:reset                    # migrate + seed 3 demo clients, 6 clips and 2 Meta ad reviews
npm run dev                         # http://localhost:3000
```

With `DEMO_LOGIN=true` the sign-in page lists the demo accounts:

| Demo user | Role | Sees |
|---|---|---|
| Alex Morgan | Admin | Everything; creates clients, manages team |
| Jordan Lee | Team member | All clients; edits details, contacts, accounts |
| Priya Shah | Client user | Harbourline Dental only: reviews and approves its ads and clips |

Demo sign-in is always disabled on Vercel production (`VERCEL_ENV=production`).

## Scripts

| | |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | Vitest: permissions, client scoping and approvals workflow (real Postgres via PGlite), storage signing, registry |
| `npm run check` | typecheck + lint + tests (what CI runs) |
| `npm run db:migrate` | apply `db/migrations/*.sql` |
| `npm run db:seed` | insert demo data (idempotent) |
| `npm run db:reset` | drop + migrate + seed (**local databases only**) |
| `npm run new:module -- <id> --name "Name" [--scope client\|global]` | scaffold a module — see [docs/MODULES.md](docs/MODULES.md) |

## Hosted setup (Supabase + Vercel)

The Supabase project `agency-os` is already migrated and seeded with the demo data (private bucket
`boldly-os` created). To redeploy schema changes, apply new files in `db/migrations/` in order
(`npm run db:migrate` with `DATABASE_URL` pointing at Supabase).

**Minimum Vercel env vars to view the demo on a Preview deployment:** `DATABASE_URL`,
`AUTH_SECRET`, `DEMO_LOGIN=true` (Preview only). Demo sign-in never works on Production.

## Production setup (from scratch)

1. **Database.** Create a Supabase project. Set `DATABASE_URL` to the *transaction pooler* URI
   (port 6543) and run `npm run db:migrate`. TLS is handled in `lib/db/client.ts`. Run `db:seed`
   only if you want the demo clients (their media is served from `public/demo-media`).
2. **Google sign-in.** Google Cloud → OAuth client (Web). Redirect URI
   `https://<project-ref>.supabase.co/auth/v1/callback`. Add it as the Google provider in Supabase Auth.
   Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
3. **File storage.** In Supabase → Storage, create a **private** bucket named `boldly-os` (or set
   `STORAGE_BUCKET`). Set `SUPABASE_SERVICE_ROLE_KEY` (server-only). Raise the project's upload size
   limit (Storage → Settings) if you'll review long videos — the free plan caps files at 50 MB.
4. **Email.** Create a Resend API key, verify the sending domain, and set `RESEND_API_KEY`,
   `EMAIL_FROM` and `APP_URL`. Set `CRON_SECRET` so the daily retry job (`vercel.json`) can run.
5. **Access.** `ALLOWED_EMAIL_DOMAINS=boldlymedia.com` (anyone on it becomes a team member on first
   sign-in) and `BOOTSTRAP_ADMIN_EMAILS=<your email>` (becomes admin on first sign-in).
6. **Google Drive (Client files).** Create a service account, add it to the Boldly Shared Drive and
   set `GOOGLE_SERVICE_ACCOUNT_KEY`. Step by step: `docs/GOOGLE_DRIVE.md`.
7. **Vercel.** Add the same env vars. Leave `DEMO_LOGIN` unset in production.

All secrets live in env vars; nothing is committed. `.env*.local` is git-ignored.

## How it fits together

```
app/
  login/                    sign-in (Google + demo)
  api/auth/callback/        OAuth callback → provision user, store Google tokens
  (shell)/layout.tsx        sidebar, client switcher, nav built from the module registry
  (shell)/page.tsx          home: clients + recent activity
  (shell)/c/[client]/       client workspace (overview, settings, client-scoped modules)
  (shell)/tools/…           internal tools (global modules)
  (shell)/admin/…           clients, team, activity
modules/
  registry.ts               every module the shell knows about
  types.ts                  ModuleManifest
  core/                     manifests, service (business logic), actions, validation
  approvals/                schema, service, actions, validation, manifests
  meta-ads/                 Meta ad approvals: schema, service, actions, meta.ts (pure preview/export logic)
  reporting/ portal/ tasks/ invoicing/   planned (nav stubs)
lib/
  db/                       schema, connection, withAccess (scoping), migration runner
  permissions/              roles → permissions, Access, assert helpers (pure)
  auth/                     session, demo sign-in, provisioning
  activity/                 logActivity / listActivity
  notifications/            notify() + email delivery job
  storage/                  private file storage (Supabase / local / memory) + signed URLs
  drive/                    Google Drive as a service account (+ in-memory demo Drive)
  email/                    Resend transport + branded template
db/migrations/              SQL source of truth (tables, RLS policies, grants)
db/seed/                    demo data
tests/                      Vitest
```

### Client isolation (two layers)

1. **App layer** — every service function checks the caller's permissions and client scope
   (`assertCan`, `assertClientAccess`) before touching data.
2. **Database layer** — every user-facing query runs inside `withAccess()`, which switches the
   transaction to the `boldly_app` role and sets `app.user_id`, `app.role`, `app.all_clients`,
   `app.client_ids`. Row-level security on every client-owned table filters by those settings, so a
   query that forgets its `WHERE client_id = …` still returns nothing from other clients.
   `google_tokens` isn't granted to `boldly_app` at all.

Tests in `tests/scoping.db.test.ts` run raw unfiltered SQL as each role against real Postgres to prove it.

Pages resolve clients with `requireClient(slug)`, which 404s for clients outside your scope
(no "exists but forbidden" leak).

### Clip approvals

One queue for client sign-off on **video clips and reels** (Meta ads have their own module below).

```
draft ──send──▶ pending ──client decides──▶ approved | changes_requested
  ▲                                                   │
  └──────────────── new version ◀─────────────────────┘        any ──▶ archived
```

- **Boldly** creates an item, uploads files straight to storage (signed upload URL, so large videos
  never pass through the app server), sends it, and can record a decision on a client contact's
  behalf ("approved by email").
- **Clients** see only their own non-draft items. They approve or request changes (a note is
  required) and comment. On videos, a comment can be pinned to a timecode, and clicking the time
  jumps the player there.
- **Internal notes** are Boldly-only comments, hidden from clients by RLS.
- **History**: every version is kept with its files, copy, notes, decisions and comments.
- **Notifications**: in-app (bell + `/notifications`) and email (Resend). Clients are told when
  something is sent; the Boldly people on an item are told about decisions and client comments.
- Pages: `/c/<client>/approvals` (per client) and `/tools/approvals` (all clients, Boldly only).

Files are private. The app hands out short-lived signed URLs only after its own access checks.
Locally they're stored in `./.storage` and served by `app/api/files` with HMAC-signed URLs.

### Meta ad approvals

A port of Boldly's standalone "Ad Review" tool, now native to Boldly OS (`/c/<client>/meta-ads`,
and every client's reviews at `/tools/meta-ads`).

- **Editor (Boldly):** a review has a title, Page name, logo, client message and any number of
  **variants**. Each variant has a creative (image/video, dimensions auto-detected), primary text,
  headline, description, CTA, display link, destination URL, a note and a status. Edits autosave.
- **Live previews:** Facebook feed, Instagram feed and Stories/Reels (with safe-zone overlay),
  chosen from the creative's aspect ratio, with "See more" truncation.
- **Checks:** character counts and warnings for length, ALL-CAPS, "!!", personal-attribute copy,
  resolution, aspect ratio and Stories length.
- **Publish for client:** freezes a snapshot. Clients only ever read the snapshot, so later edits
  stay private until you publish again. Client users are notified.
- **Client sign-off:** clients approve or request changes per variant (note required for changes);
  Boldly can record decisions on a contact's behalf from "Published version". Boldly is notified.
- **Export to Meta:** a .zip of creatives plus an Ads Manager bulk-import CSV (campaign / ad set /
  Page ID, UTM tags, per-variant destinations, optionally approved-only), built in the browser.

**Clip approvals** (the Approvals module) handles video clips and reels. New Meta ads are always made in
Meta ad approvals; any older Meta-ad items in Clip approvals stay viewable.

### Sign-in & client portal

- **Email links for everyone.** Enter an email on `/login` and get a one-time link (30 minutes).
  Links open a confirm page that needs one click, so email scanners can't use them up. Only token
  hashes are stored; requests are rate-limited and the response never reveals who has an account.
  Staff-domain emails (`ALLOWED_EMAIL_DOMAINS`) are added as team members on first sign-in.
- **Google sign-in** is optional (`GOOGLE_SIGN_IN=true` once the Supabase Google provider is set up).
- **Inviting clients:** Admin → **Client portal**, or **Invite to client portal** on a contact in client
  settings. They get a 7-day invite link; after that they sign in with their email. Removing access
  takes effect on their next click.
- **What clients see:** a home screen of what's waiting for their review, plus Meta ad approvals and
  Clip approvals for their own company only. No internal notes, drafts, settings or admin.

### Client files (Google Drive)

Each client links one folder in the **Boldly Shared Drive**. The app reads and writes it as a
service account, so clients never need a Google account and never get Drive links. Who sees what is
decided by the app's permissions and RLS, not by Drive sharing.

| Subfolder | Staff | Client |
|---|---|---|
| Shared with client | read, upload in Drive | sees and downloads ("Shared with you") |
| From client | read | uploads here from the portal ("Your uploads") |
| Approved | read | sees and downloads; finals are copied in on approval |
| everything else in the client folder | read (and "Add from Drive") | never shown |

- **Linking:** client settings → Google Drive → paste the folder link. Missing subfolders are created.
- **Downloads** are copied once into private storage and served by short-lived signed URL. Every
  file ID from the browser is checked to sit inside a folder the user may see.
- **Client uploads** go browser → private storage → Drive "From client", and notify whoever linked the folder.
- **Add from Drive** in Clip approvals and the Meta ad editor copies a file into the approval, so
  nobody downloads and re-uploads.
- **Approved finals** are queued in the approval's transaction (`drive_deliveries`) and copied to
  "Approved" right after, by a system job; the daily cron retries failures.
- Locally, `DRIVE_DRIVER=memory` gives a demo Drive tree (Harbourline and Escarpment linked, Northvale not).

Setup: `docs/GOOGLE_DRIVE.md`.

### Roles

| Permission | Admin | Team | Client user |
|---|:-:|:-:|:-:|
| View clients | ✓ | ✓ | own only |
| Edit client details / accounts / contacts | ✓ | ✓ | |
| Create clients, change status | ✓ | | |
| View activity log, team | ✓ | ✓ | |
| Manage team | ✓ | | |
| Internal tools | ✓ | ✓ | |
| Approvals: view, comment, approve | ✓ (on behalf of a contact) | ✓ (on behalf of a contact) | ✓ own client |
| Approvals: create, upload, send, archive | ✓ | ✓ | |
| Files: see shared + approved, upload to From client | ✓ | ✓ | ✓ own client |
| Files: link folders, whole client folder, Add from Drive | ✓ | ✓ | |

Defined in `lib/permissions/index.ts`.

## Status

- **Phase 1 — Core shell:** done.
- **Phase 2 — Approvals:** done.
- **Meta ad approvals** (ported from the standalone Ad Review tool): done.
- **Phase 3 — Client portal:** done (email sign-in links, client invitations, client home).
- **Client files (Google Drive):** done.
- Reporting, Tasks, Invoicing: nav stubs only.

The visual system (Instrument Sans, colour tokens, type scale, shapes) is in `docs/DESIGN.md`. The wordmark in
`components/brand/logo.tsx` is a placeholder until the official logo file is added.
