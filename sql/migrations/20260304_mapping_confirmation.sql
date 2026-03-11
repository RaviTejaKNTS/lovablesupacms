alter table public.app_projects
add column if not exists mapping_confirmed boolean not null default false;

alter table public.app_projects
add column if not exists mapping_confirmed_at timestamptz;
