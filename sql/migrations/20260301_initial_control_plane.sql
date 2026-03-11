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
  media_bucket text not null default 'media',
  revisions_enabled boolean not null default true,
  max_revisions integer not null default 20 check (max_revisions > 0 and max_revisions <= 200),
  setup_completed boolean not null default false,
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

drop trigger if exists trg_app_project_secrets_updated on public.app_project_secrets;
create trigger trg_app_project_secrets_updated
before update on public.app_project_secrets
for each row execute procedure public.app_set_updated_at();

drop trigger if exists trg_app_oauth_sessions_updated on public.app_oauth_sessions;
create trigger trg_app_oauth_sessions_updated
before update on public.app_oauth_sessions
for each row execute procedure public.app_set_updated_at();

create index if not exists idx_app_projects_workspace on public.app_projects(workspace_id);
create index if not exists idx_app_oauth_sessions_expires_at on public.app_oauth_sessions(expires_at);
create index if not exists idx_app_workspace_members_user on public.app_workspace_members(user_id);
