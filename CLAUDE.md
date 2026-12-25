# Boldly OS — working notes

Internal OS for Boldly Media. Read README.md and docs/MODULES.md first.

## Non-negotiables
- **Client isolation.** All user-facing DB access goes through `withAccess(db, access, fn)`
  (lib/db/scoped.ts). Never query with `getDb()` directly from a page/action, except auth bootstrap.
- Every table holding client data: `client_id` column, grant to `boldly_app`, RLS policies using
  `app.can_access_client(client_id)`. Migrations in `db/migrations/` are the source of truth; mirror in
  `lib/db/schema.ts` (core) or `modules/<id>/schema.ts` (module tables, e.g. approvals).
- Business logic lives in `modules/<id>/service.ts` (permission check → withAccess → logActivity).
  Pages and server actions stay thin.
- Secrets only via env vars. No real client data or personal emails in seeds/tests.
- Files: `getStorage()` (lib/storage) — private bucket, signed URLs only, keys under `clients/<clientId>/…`.
- Google Drive: `getDrive()` (lib/drive), service account only. Never trust a Drive file ID from the
  browser: check it with `isWithin(drive, id, allowedFolderIds)` against the client's linked folders.
- Notify users with `notify(tx, access, …)` inside the transaction; actions then call `flushEmailsSoon()`.
- New tools are modules: `npm run new:module -- <id> --name "…" [--scope client]`.

## UI
Visual system: docs/DESIGN.md. Instrument Sans only (no serif, no monospace; IDs use `tabular-nums`).
Colours only via the tokens in app/globals.css / tailwind.config.ts (`ink`, `ink-2`, `muted-foreground`,
`surface`, `border`, `divider`, `control`, `brand`, `brand-tint`, `warn`, `danger`, `violet`…), never raw hex.
Cards/tables/panels `rounded-xl` with a 1px border and no shadow; buttons, inputs, nav `rounded-lg`; pills
`rounded-full`. One primary button per page at most. Reuse components in components/ui, components/shell
(PageHeader, SectionTitle, EmptyState) and components/forms.

## Verify
`npm run check` (typecheck, lint, Vitest incl. RLS tests on PGlite). Local DB: `npm run db:reset`.
