-- Recommended Supabase schema for best CMS experience
-- This schema is optional. The CMS can map to existing tables.

create extension if not exists pgcrypto;

create table if not exists public.thesupapress_user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'editor')),
  created_at timestamptz not null default now()
);

create table if not exists public.thesupapress_authors (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  display_name text not null,
  avatar_url text,
  role text not null default 'editor' check (role in ('admin', 'editor')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.thesupapress_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.thesupapress_tags (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.thesupapress_articles (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  content_md text not null default '',
  excerpt text,
  status text not null default 'draft' check (status in ('draft', 'published', 'scheduled')),
  is_published boolean not null default false,

  seo_title text,
  meta_description text,
  canonical_url text,
  og_image text,
  noindex boolean not null default false,

  cover_image text,
  reading_time integer,
  language text,
  series text,
  featured boolean not null default false,
  custom_json jsonb not null default '{}'::jsonb,

  author_id uuid references public.thesupapress_authors(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);

create table if not exists public.thesupapress_article_categories (
  article_id uuid not null references public.thesupapress_articles(id) on delete cascade,
  category_id uuid not null references public.thesupapress_categories(id) on delete cascade,
  primary key (article_id, category_id)
);

create table if not exists public.thesupapress_article_tags (
  article_id uuid not null references public.thesupapress_articles(id) on delete cascade,
  tag_id uuid not null references public.thesupapress_tags(id) on delete cascade,
  primary key (article_id, tag_id)
);

create table if not exists public.thesupapress_revisions (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null references public.thesupapress_articles(id) on delete cascade,
  snapshot jsonb not null,
  created_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.thesupapress_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_thesupapress_articles_status on public.thesupapress_articles(status);
create index if not exists idx_thesupapress_articles_updated_at on public.thesupapress_articles(updated_at desc);
create index if not exists idx_thesupapress_articles_published_at on public.thesupapress_articles(published_at desc);
create index if not exists idx_thesupapress_articles_title on public.thesupapress_articles using gin (to_tsvector('simple', coalesce(title, '')));
create index if not exists idx_thesupapress_articles_content on public.thesupapress_articles using gin (to_tsvector('simple', coalesce(content_md, '')));

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_thesupapress_articles_updated on public.thesupapress_articles;
create trigger trg_thesupapress_articles_updated
before update on public.thesupapress_articles
for each row execute procedure public.set_updated_at();

drop trigger if exists trg_thesupapress_authors_updated on public.thesupapress_authors;
create trigger trg_thesupapress_authors_updated
before update on public.thesupapress_authors
for each row execute procedure public.set_updated_at();

drop trigger if exists trg_thesupapress_categories_updated on public.thesupapress_categories;
create trigger trg_thesupapress_categories_updated
before update on public.thesupapress_categories
for each row execute procedure public.set_updated_at();

drop trigger if exists trg_thesupapress_tags_updated on public.thesupapress_tags;
create trigger trg_thesupapress_tags_updated
before update on public.thesupapress_tags
for each row execute procedure public.set_updated_at();

-- Supabase storage (recommended bucket)
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

-- Optional introspection helper for CMS onboarding/mapping UI.
create or replace function public.cms_schema_columns()
returns table (
  schema text,
  table text,
  column text,
  dataType text,
  nullable boolean
)
language sql
security definer
set search_path = public, information_schema
as $$
  select
    c.table_schema::text as schema,
    c.table_name::text as table,
    c.column_name::text as column,
    c.data_type::text as dataType,
    c.is_nullable = 'YES' as nullable
  from information_schema.columns c
  where c.table_schema in ('public')
  order by c.table_name, c.ordinal_position;
$$;
