create extension if not exists pgcrypto;

create table if not exists public.app_workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.app_workspace_members (
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'editor')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.app_projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.app_workspaces(id) on delete cascade,
  name text not null,
  supabase_url text not null,
  anon_key text not null,
  access_mode text not null check (access_mode in ('direct', 'auth', 'postgres')),
  mappings jsonb not null default '[]'::jsonb,
  relation_mappings jsonb not null default '[]'::jsonb,
  content_model jsonb not null default '{}'::jsonb,
  media_bucket text not null default 'media',
  revisions_enabled boolean not null default true,
  max_revisions integer not null default 20 check (max_revisions > 0 and max_revisions <= 200),
  setup_completed boolean not null default false,
  mapping_confirmed boolean not null default false,
  mapping_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_project_members (
  project_id uuid not null references public.app_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('reviewer', 'author', 'editor', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table if not exists public.app_project_invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.app_projects(id) on delete cascade,
  email text,
  role text not null check (role in ('reviewer', 'author', 'editor', 'admin')),
  invite_token text not null unique,
  invited_by uuid not null references auth.users(id) on delete cascade,
  accepted_by uuid references auth.users(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_project_secrets (
  project_id uuid not null references public.app_projects(id) on delete cascade,
  secret_type text not null,
  ciphertext text not null,
  iv text not null,
  auth_tag text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (project_id, secret_type)
);

create table if not exists public.app_oauth_sessions (
  session_id text primary key,
  ciphertext text not null,
  iv text not null,
  auth_tag text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.app_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_app_projects_updated on public.app_projects;
create trigger trg_app_projects_updated
before update on public.app_projects
for each row execute procedure public.app_set_updated_at();

drop trigger if exists trg_app_project_members_updated on public.app_project_members;
create trigger trg_app_project_members_updated
before update on public.app_project_members
for each row execute procedure public.app_set_updated_at();

drop trigger if exists trg_app_project_invites_updated on public.app_project_invites;
create trigger trg_app_project_invites_updated
before update on public.app_project_invites
for each row execute procedure public.app_set_updated_at();

drop trigger if exists trg_app_project_secrets_updated on public.app_project_secrets;
create trigger trg_app_project_secrets_updated
before update on public.app_project_secrets
for each row execute procedure public.app_set_updated_at();

drop trigger if exists trg_app_oauth_sessions_updated on public.app_oauth_sessions;
create trigger trg_app_oauth_sessions_updated
before update on public.app_oauth_sessions
for each row execute procedure public.app_set_updated_at();

create index if not exists idx_app_projects_workspace on public.app_projects(workspace_id);
create index if not exists idx_app_project_members_user on public.app_project_members(user_id);
create index if not exists idx_app_project_invites_project on public.app_project_invites(project_id);
create index if not exists idx_app_project_invites_token on public.app_project_invites(invite_token);
create index if not exists idx_app_oauth_sessions_expires_at on public.app_oauth_sessions(expires_at);
create index if not exists idx_app_workspace_members_user on public.app_workspace_members(user_id);

alter table public.app_workspaces enable row level security;
alter table public.app_workspace_members enable row level security;
alter table public.app_projects enable row level security;
alter table public.app_project_members enable row level security;
alter table public.app_project_invites enable row level security;
alter table public.app_project_secrets enable row level security;
alter table public.app_oauth_sessions enable row level security;

drop policy if exists "workspace_members_can_read_workspaces" on public.app_workspaces;
create policy "workspace_members_can_read_workspaces" on public.app_workspaces
for select using (
  exists (
    select 1
    from public.app_workspace_members m
    where m.workspace_id = app_workspaces.id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "owners_can_update_workspaces" on public.app_workspaces;
create policy "owners_can_update_workspaces" on public.app_workspaces
for update using (
  exists (
    select 1
    from public.app_workspace_members m
    where m.workspace_id = app_workspaces.id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  )
)
with check (
  exists (
    select 1
    from public.app_workspace_members m
    where m.workspace_id = app_workspaces.id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  )
);

drop policy if exists "users_can_read_own_memberships" on public.app_workspace_members;
create policy "users_can_read_own_memberships" on public.app_workspace_members
for select using (user_id = auth.uid());

drop policy if exists "workspace_members_can_read_projects" on public.app_projects;
create policy "workspace_members_can_read_projects" on public.app_projects
for select using (
  exists (
    select 1
    from public.app_project_members m
    where m.project_id = app_projects.id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "workspace_admins_manage_projects" on public.app_projects;
create policy "workspace_admins_manage_projects" on public.app_projects
for all using (
  exists (
    select 1
    from public.app_project_members m
    where m.project_id = app_projects.id
      and m.user_id = auth.uid()
      and m.role = 'admin'
  )
)
with check (
  exists (
    select 1
    from public.app_project_members m
    where m.project_id = app_projects.id
      and m.user_id = auth.uid()
      and m.role = 'admin'
  )
);

drop policy if exists "project_members_can_read_memberships" on public.app_project_members;
create policy "project_members_can_read_memberships" on public.app_project_members
for select using (user_id = auth.uid());

drop policy if exists "no_client_project_member_writes" on public.app_project_members;
create policy "no_client_project_member_writes" on public.app_project_members
for all using (false)
with check (false);

drop policy if exists "no_client_project_invite_reads" on public.app_project_invites;
create policy "no_client_project_invite_reads" on public.app_project_invites
for select using (false);

drop policy if exists "no_client_project_invite_writes" on public.app_project_invites;
create policy "no_client_project_invite_writes" on public.app_project_invites
for all using (false)
with check (false);

drop policy if exists "no_client_secret_reads" on public.app_project_secrets;
create policy "no_client_secret_reads" on public.app_project_secrets
for select using (false);

drop policy if exists "no_client_secret_writes" on public.app_project_secrets;
create policy "no_client_secret_writes" on public.app_project_secrets
for all using (false)
with check (false);

drop policy if exists "no_client_oauth_session_reads" on public.app_oauth_sessions;
create policy "no_client_oauth_session_reads" on public.app_oauth_sessions
for select using (false);

drop policy if exists "no_client_oauth_session_writes" on public.app_oauth_sessions;
create policy "no_client_oauth_session_writes" on public.app_oauth_sessions
for all using (false)
with check (false);
