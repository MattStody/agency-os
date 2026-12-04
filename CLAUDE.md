# Boldly OS (agency-os)

Boldly OS is the home for Boldly's internal tools. Owner: Matt Stodolak (MattStody), founder of Boldly (legal name Boldly Media Inc.).

The first module is **monthly client reporting**. The spec is the source of truth:
[Boldly OS - Reporting Module Spec (v0.3)](https://docs.google.com/document/d/1vGbEUSNSM2oOL1DiibLsR4FK3fotRRwsXiCSEOuNSCY/edit).
Background on Boldly, clients and the current reporting setup:
[Claude Team Onboarding Brief](https://docs.google.com/document/d/1WxiES1mcNVfSVKWY-N1JQNlv9Wp-ColzQ-vIAr82uj8/edit).

## Working with Matt

- Keep explanations brief and to the point.
- Spec first for anything new or structural: propose, let Matt review, then build.
- Work in small phases. Each phase ends in something Matt can click through.
- Never commit secrets (`.env*`, keys, tokens). Never share files or data publicly.

## Writing rules (UI copy, emails, AI commentary, docs)

- Canadian spelling.
- No em dashes, ever.
- Never call Boldly an "agency" in anything client-facing. Say "partner" or "firm".
- Tone: professional, executive-level and human. Concise, fact-based, claims backed by data. Avoid an AI rhythm.
- Boldly documents are Google Docs made by copying the Boldly letterhead template:
  https://docs.google.com/document/d/1pKEBh8SAxuELm2eswqoHfV4Q253hanP3oheLdajbBIE/edit
- Report decks have a divider slide before each platform section (for example "Google Ads", "Meta Ads").

## Stack

- Next.js 14 App Router, TypeScript (strict)
- Supabase Auth (Google OAuth with Drive scopes) and Postgres via `@supabase/ssr`
- Tailwind CSS with shadcn/ui-style components in `components/ui/`
- Hosted on Vercel

Commands: `npm run dev`, `npm run build`, `npm run lint`, `npm run typecheck`.
Run `lint` and `typecheck` before every commit.

## Conventions

- All Google API calls live in `lib/google/`. Get tokens with `getValidAccessToken` in `lib/google/tokens.ts`.
- Supabase clients live in `lib/supabase/`. The service-role client is server-only (`import "server-only"`).
- Schema changes go in a new numbered file in `supabase/migrations/` (`0003_...sql`, `0004_...sql`). Never edit a migration that has already run.
- Every table has row-level security switched on, with policies written in the same migration.
- Prefer server components and server actions. Client components only where interaction needs them.
- Long jobs (syncs, deck builds) run as small steps from a queue table, so they stay clear of hosting time limits and each step can be retried.

## Reporting data rules

- Data flow: the Supermetrics Sheets add-on fills each client's Google Sheet, then the app syncs the sheet into Postgres. Supermetrics stays as the connector long term.
- Don't use the Supermetrics connector inside Claude. For spot checks use AgencyAnalytics or the Meta Ads connector.
- Metrics are stored long format and daily where the platform allows: client, date, platform, level, entity, metric, value, currency.
- Use one set of metric names on every platform (spend, impressions, clicks, conversions, leads).
- Store totals only. Work out rates (cost per click, cost per lead, CTR) from summed values at query time. Never average rates.
- Lead definitions are per client settings in the database, never hard-coded. Current rules:
  - Everlast: Google Ads phone calls + GA4 quote requests + GA4 contact forms. Meta lead is the custom conversion "Quote Request | Success".
  - Everglass: Google Ads phone calls + GA4 `contactusform`.
  - London Body Sculpting: GA4 `appointment_booked` only.
  - Audit Dashboard: GA4 `demo_request` only. LinkedIn conversions are ignored; leads are assigned to LinkedIn campaigns by hand.
- Manual adjustments are stored as dated rows with a note, never as hidden edits.
- Deck charts stay linked to Google Sheets charts.
- Clients carry tags (industry, sub-industry, region, business model) so the warehouse can answer cross-client questions.
- Benchmarks need at least 3 clients in a group, and anything shown to clients is anonymous.

## Users

Matt is the only user at launch. Roles (admin, media manager, client) exist in the data model from the start so a paid media manager (2027) and the client portal (2027) can be added without rework.
