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

drop trigger if exists trg_app_project_members_updated on public.app_project_members;
create trigger trg_app_project_members_updated
before update on public.app_project_members
for each row execute procedure public.app_set_updated_at();

drop trigger if exists trg_app_project_invites_updated on public.app_project_invites;
create trigger trg_app_project_invites_updated
before update on public.app_project_invites
for each row execute procedure public.app_set_updated_at();

create index if not exists idx_app_project_members_user on public.app_project_members(user_id);
create index if not exists idx_app_project_invites_project on public.app_project_invites(project_id);
create index if not exists idx_app_project_invites_token on public.app_project_invites(invite_token);

alter table public.app_project_members enable row level security;
alter table public.app_project_invites enable row level security;

insert into public.app_project_members (project_id, user_id, role)
select
  p.id,
  wm.user_id,
  'admin'
from public.app_projects p
join public.app_workspace_members wm
  on wm.workspace_id = p.workspace_id
where wm.role in ('owner', 'admin')
on conflict (project_id, user_id) do nothing;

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
