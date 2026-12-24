-- Boldly OS — Meta Ad Approvals module (port of the standalone "Ad Review" tool).
--
-- A review is a set of ad variants for one client. Boldly edits the variants
-- (draft content lives in ad_review_variants) and publishes: publishing copies
-- the client-facing content into ad_reviews.published_snapshot. Client users
-- only ever read the snapshot, never the live draft rows, so unpublished edits
-- stay private. Clients approve / request changes per variant via
-- ad_review_decisions; a trigger mirrors the latest decision onto the variant.

create table ad_reviews (
  id                 uuid primary key default gen_random_uuid(),
  client_id          uuid not null references clients (id) on delete cascade,
  title              text not null,
  page_name          text not null,
  logo_key           text,
  intro              text,
  status             text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_snapshot jsonb,
  published_at       timestamptz,
  published_by       uuid references users (id) on delete set null,
  meta_export        jsonb not null default '{}'::jsonb,   -- Ads Manager bulk-import settings
  created_by         uuid references users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint published_has_snapshot check (status <> 'published' or published_snapshot is not null)
);
create index ad_reviews_client_idx on ad_reviews (client_id, status, updated_at desc);

create table ad_review_variants (
  id            uuid primary key default gen_random_uuid(),
  review_id     uuid not null references ad_reviews (id) on delete cascade,
  client_id     uuid not null references clients (id) on delete cascade,
  sort_order    int not null default 0,
  name          text not null,
  auto_name     boolean not null default true,
  primary_text  text not null default '',
  headline      text not null default '',
  description   text not null default '',
  cta           text not null default 'Learn More',
  display_url   text not null default '',
  dest_url      text not null default '',
  note          text not null default '',
  status        text not null default 'draft' check (status in ('draft', 'approved', 'changes')),
  ratio         text not null default '4x5' check (ratio in ('1x1', '4x5', '191x1')),
  media_key     text,
  media_type    text check (media_type in ('image', 'video')),
  media_name    text,
  media_w       int,
  media_h       int,
  media_dur     numeric(10, 3),
  media_size    bigint,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index ad_review_variants_review_idx on ad_review_variants (review_id, sort_order);

create table ad_review_decisions (
  id           uuid primary key default gen_random_uuid(),
  review_id    uuid not null references ad_reviews (id) on delete cascade,
  variant_id   uuid not null references ad_review_variants (id) on delete cascade,
  client_id    uuid not null references clients (id) on delete cascade,
  user_id      uuid references users (id) on delete set null,
  decision     text not null check (decision in ('approved', 'changes_requested')),
  note         text,
  on_behalf_of text,
  created_at   timestamptz not null default now()
);
create index ad_review_decisions_variant_idx on ad_review_decisions (variant_id, created_at desc);

create trigger ad_reviews_updated_at before update on ad_reviews
  for each row execute function app.set_updated_at();
create trigger ad_review_variants_updated_at before update on ad_review_variants
  for each row execute function app.set_updated_at();

-- Mirror each decision onto the variant's status. SECURITY DEFINER because
-- client users can't write variants; it only ever sets status.
create or replace function app.apply_ad_review_decision() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  update ad_review_variants
     set status = case new.decision when 'approved' then 'approved' else 'changes' end
   where id = new.variant_id and review_id = new.review_id;
  return new;
end;
$$;
create trigger ad_review_decisions_apply after insert on ad_review_decisions
  for each row execute function app.apply_ad_review_decision();

-- A client user may decide only on variants that are in the published snapshot.
create or replace function app.variant_is_published(rid uuid, vid uuid) returns boolean
language sql stable set search_path = pg_catalog, public as $$
  select exists (
    select 1 from ad_reviews r
    where r.id = rid and r.status = 'published'
      and r.published_snapshot -> 'variants' @> jsonb_build_array(jsonb_build_object('id', vid::text))
  )
$$;

grant execute on all functions in schema app to boldly_app;
grant select, insert, update, delete on ad_reviews, ad_review_variants to boldly_app;
grant select, insert on ad_review_decisions to boldly_app;

alter table ad_reviews enable row level security;
create policy ad_reviews_select on ad_reviews for select
  using (app.can_access_client(client_id) and (app.is_internal() or status = 'published'));
create policy ad_reviews_write on ad_reviews for all
  using (app.is_internal() and app.can_access_client(client_id))
  with check (app.is_internal() and app.can_access_client(client_id));

-- Draft rows are Boldly-only; clients read the published snapshot instead.
alter table ad_review_variants enable row level security;
create policy ad_review_variants_internal on ad_review_variants for all
  using (app.is_internal() and app.can_access_client(client_id))
  with check (app.is_internal() and app.can_access_client(client_id));

alter table ad_review_decisions enable row level security;
create policy ad_review_decisions_select on ad_review_decisions for select
  using (
    app.can_access_client(client_id)
    and exists (select 1 from ad_reviews r where r.id = review_id)  -- RLS on ad_reviews applies
  );
create policy ad_review_decisions_insert on ad_review_decisions for insert
  with check (
    user_id = app.current_user_id()
    and app.can_access_client(client_id)
    and app.variant_is_published(review_id, variant_id)
  );

-- Data API lockdown (see 0005): new tables get no anon/authenticated access.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on ad_reviews, ad_review_variants, ad_review_decisions from anon, authenticated';
  end if;
end
$$;
