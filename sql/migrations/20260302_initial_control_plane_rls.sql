alter table public.app_workspaces enable row level security;
alter table public.app_workspace_members enable row level security;
alter table public.app_projects enable row level security;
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
    from public.app_workspace_members m
    where m.workspace_id = app_projects.workspace_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists "workspace_admins_manage_projects" on public.app_projects;
create policy "workspace_admins_manage_projects" on public.app_projects
for all using (
  exists (
    select 1
    from public.app_workspace_members m
    where m.workspace_id = app_projects.workspace_id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  )
)
with check (
  exists (
    select 1
    from public.app_workspace_members m
    where m.workspace_id = app_projects.workspace_id
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  )
);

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
