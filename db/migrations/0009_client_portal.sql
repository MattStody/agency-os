-- Boldly OS — client portal: passwordless email sign-in and client invitations.

-- One-time sign-in tokens (sign-in links and invitations). Only a SHA-256 hash
-- is stored. Server-only: written and read through the owner connection during
-- sign-in, before any RLS scope exists; boldly_app gets no grant.
create table login_tokens (
  id          uuid primary key default gen_random_uuid(),
  token_hash  text not null unique,
  email       text not null check (email = lower(email)),
  user_id     uuid references users (id) on delete cascade,   -- null = staff-domain email not yet provisioned
  purpose     text not null check (purpose in ('login', 'invite')),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index login_tokens_email_created_idx on login_tokens (email, created_at desc);
alter table login_tokens enable row level security;

-- Who invited a portal user, and when.
alter table users add column invited_at timestamptz;
alter table users add column invited_by uuid references users (id) on delete set null;

-- Boldly staff (admin or team) may create user rows and grant / remove
-- *client_user* access to clients they can see. Granting staff roles stays
-- admin-only (memberships_admin_write).
create policy users_internal_insert on users for insert
  with check (app.is_internal());

create policy memberships_portal_insert on memberships for insert
  with check (app.is_internal() and role = 'client_user' and app.can_access_client(client_id));
create policy memberships_portal_delete on memberships for delete
  using (app.is_internal() and role = 'client_user' and app.can_access_client(client_id));

-- Data API lockdown (see 0005).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on login_tokens from anon, authenticated';
  end if;
end
$$;
