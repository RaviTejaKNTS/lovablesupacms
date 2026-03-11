-- Recommended RLS policies for CMS tables.
-- Assumes Supabase Auth users and a profile table mapping user roles.

alter table public.thesupapress_articles enable row level security;
alter table public.thesupapress_categories enable row level security;
alter table public.thesupapress_tags enable row level security;
alter table public.thesupapress_article_categories enable row level security;
alter table public.thesupapress_article_tags enable row level security;
alter table public.thesupapress_authors enable row level security;
alter table public.thesupapress_revisions enable row level security;
alter table public.thesupapress_audit_logs enable row level security;
alter table public.thesupapress_user_roles enable row level security;

-- Optional helper view/table expected by policies:
-- create table public.thesupapress_user_roles (user_id uuid primary key references auth.users(id), role text not null check (role in ('admin', 'editor')));

create or replace function public.current_role()
returns text
language sql
stable
as $$
  select coalesce((select role from public.thesupapress_user_roles where user_id = auth.uid()), 'editor');
$$;

grant execute on function public.cms_schema_columns() to authenticated;

-- Read permissions for logged-in editors/admins.
create policy "thesupapress_articles_select" on public.thesupapress_articles
for select using (auth.uid() is not null);

create policy "thesupapress_articles_insert" on public.thesupapress_articles
for insert with check (auth.uid() is not null and public.current_role() in ('admin', 'editor'));

create policy "thesupapress_articles_update" on public.thesupapress_articles
for update using (auth.uid() is not null and public.current_role() in ('admin', 'editor'))
with check (auth.uid() is not null and public.current_role() in ('admin', 'editor'));

create policy "thesupapress_articles_delete_admin" on public.thesupapress_articles
for delete using (auth.uid() is not null and public.current_role() = 'admin');

create policy "thesupapress_categories_all" on public.thesupapress_categories
for all using (auth.uid() is not null)
with check (auth.uid() is not null and public.current_role() in ('admin', 'editor'));

create policy "thesupapress_tags_all" on public.thesupapress_tags
for all using (auth.uid() is not null)
with check (auth.uid() is not null and public.current_role() in ('admin', 'editor'));

create policy "thesupapress_article_categories_all" on public.thesupapress_article_categories
for all using (auth.uid() is not null)
with check (auth.uid() is not null and public.current_role() in ('admin', 'editor'));

create policy "thesupapress_article_tags_all" on public.thesupapress_article_tags
for all using (auth.uid() is not null)
with check (auth.uid() is not null and public.current_role() in ('admin', 'editor'));

create policy "thesupapress_authors_all" on public.thesupapress_authors
for all using (auth.uid() is not null)
with check (auth.uid() is not null and public.current_role() = 'admin');

create policy "thesupapress_revisions_select" on public.thesupapress_revisions
for select using (auth.uid() is not null);

create policy "thesupapress_revisions_write" on public.thesupapress_revisions
for insert with check (auth.uid() is not null and public.current_role() in ('admin', 'editor'));

create policy "thesupapress_audit_logs_select_admin" on public.thesupapress_audit_logs
for select using (auth.uid() is not null and public.current_role() = 'admin');

create policy "thesupapress_audit_logs_insert" on public.thesupapress_audit_logs
for insert with check (auth.uid() is not null);

create policy "thesupapress_user_roles_select_own" on public.thesupapress_user_roles
for select using (auth.uid() = user_id);

create policy "thesupapress_user_roles_admin_write" on public.thesupapress_user_roles
for all using (public.current_role() = 'admin')
with check (public.current_role() = 'admin');

-- Storage policies (media bucket)
create policy "media_read_public" on storage.objects
for select using (bucket_id = 'media');

create policy "media_upload_editors" on storage.objects
for insert with check (bucket_id = 'media' and auth.uid() is not null and public.current_role() in ('admin', 'editor'));

create policy "media_update_editors" on storage.objects
for update using (bucket_id = 'media' and auth.uid() is not null and public.current_role() in ('admin', 'editor'))
with check (bucket_id = 'media' and auth.uid() is not null and public.current_role() in ('admin', 'editor'));

create policy "media_delete_admin" on storage.objects
for delete using (bucket_id = 'media' and auth.uid() is not null and public.current_role() = 'admin');
