alter table public.app_projects
add column if not exists content_model jsonb not null default '{}'::jsonb;
