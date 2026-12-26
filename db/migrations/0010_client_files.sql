-- Boldly OS — Client files: each client links one folder in the Boldly Shared Drive.
-- The app reads and writes Drive as a service account; who may see what is decided
-- here (RLS) and in modules/files, never by Drive sharing.

-- One linked Drive folder per client, plus the three standard subfolders.
create table client_drive_folders (
  client_id          uuid primary key references clients (id) on delete cascade,
  root_folder_id     text not null,
  root_name          text not null,
  shared_folder_id   text not null,   -- "Shared with client": clients can see and download
  inbox_folder_id    text not null,   -- "From client": client uploads land here
  approved_folder_id text not null,   -- "Approved": finals copied here on approval
  linked_by          uuid references users (id) on delete set null,
  linked_at          timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create trigger client_drive_folders_updated_at before update on client_drive_folders
  for each row execute function app.set_updated_at();

-- Outbox for copying approved finals into the client's Approved folder. Rows are
-- queued inside the approval transaction (by whoever approved, client or staff) and
-- processed by a system job (owner connection), like notification emails.
create table drive_deliveries (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references clients (id) on delete cascade,
  -- What to deliver: 'approval_version:<versionId>' or 'ad_variant:<reviewId>:<variantId>:<mediaKey>'.
  source_key   text not null unique,
  label        text not null,
  status       text not null default 'pending' check (status in ('pending', 'sending', 'done', 'failed', 'skipped')),
  attempts     int not null default 0,
  last_error   text,
  drive_file_ids text[] not null default '{}',
  created_by   uuid references users (id) on delete set null,
  created_at   timestamptz not null default now(),
  delivered_at timestamptz
);
create index drive_deliveries_pending_idx on drive_deliveries (created_at) where status in ('pending', 'failed');

grant select, insert, update, delete on client_drive_folders to boldly_app;
grant select, insert on drive_deliveries to boldly_app;

alter table client_drive_folders enable row level security;
-- Clients may read their own link (the app needs the folder IDs to list their files;
-- the IDs themselves are never shown to them).
create policy client_drive_folders_select on client_drive_folders for select
  using (app.can_access_client(client_id));
create policy client_drive_folders_write on client_drive_folders for all
  using (app.is_internal() and app.can_access_client(client_id))
  with check (app.is_internal() and app.can_access_client(client_id));

alter table drive_deliveries enable row level security;
-- Staff see their clients' queue. Anyone sees rows they queued themselves: INSERT ... ON
-- CONFLICT DO NOTHING needs the new row to pass a SELECT policy.
create policy drive_deliveries_select on drive_deliveries for select
  using (app.can_access_client(client_id) and (app.is_internal() or created_by = app.current_user_id()));
create policy drive_deliveries_insert on drive_deliveries for insert
  with check (app.can_access_client(client_id) and created_by = app.current_user_id() and status = 'pending');

-- Data API lockdown (see 0005).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on client_drive_folders, drive_deliveries from anon, authenticated';
  end if;
end
$$;
