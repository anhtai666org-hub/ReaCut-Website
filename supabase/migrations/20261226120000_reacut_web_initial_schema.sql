-- ReaCut Web initial schema. Keep in sync with Supabase migration
-- reacut_web_initial_schema.

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Untitled project',
  schema_version integer not null default 1,
  project_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table if not exists public.project_assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  original_name text not null,
  mime_type text not null default 'application/octet-stream',
  byte_size bigint not null default 0 check (byte_size >= 0),
  checksum text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint project_assets_project_owner_fk
    foreign key (project_id, owner_id)
    references public.projects(id, owner_id) on delete cascade
);

create table if not exists public.project_snapshots (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  schema_version integer not null default 1,
  project_data jsonb not null,
  created_at timestamptz not null default now(),
  constraint project_snapshots_project_owner_fk
    foreign key (project_id, owner_id)
    references public.projects(id, owner_id) on delete cascade
);

create index if not exists projects_owner_updated_idx
  on public.projects(owner_id, updated_at desc);
create index if not exists project_assets_project_idx
  on public.project_assets(project_id, created_at);
create index if not exists project_snapshots_project_created_idx
  on public.project_snapshots(project_id, created_at desc);

alter table public.projects enable row level security;
alter table public.project_assets enable row level security;
alter table public.project_snapshots enable row level security;

drop policy if exists "Users manage their own projects" on public.projects;
create policy "Users manage their own projects"
  on public.projects for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "Users manage their own project assets" on public.project_assets;
create policy "Users manage their own project assets"
  on public.project_assets for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Users manage their own project snapshots" on public.project_snapshots;
create policy "Users manage their own project snapshots"
  on public.project_snapshots for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );

insert into storage.buckets (id, name, public)
values ('reacut-media', 'reacut-media', false)
on conflict (id) do update set public = false;

drop policy if exists "ReaCut users upload own media" on storage.objects;
create policy "ReaCut users upload own media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'reacut-media'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "ReaCut users read own media" on storage.objects;
create policy "ReaCut users read own media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'reacut-media'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "ReaCut users update own media" on storage.objects;
create policy "ReaCut users update own media"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'reacut-media'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'reacut-media'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "ReaCut users delete own media" on storage.objects;
create policy "ReaCut users delete own media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'reacut-media'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
