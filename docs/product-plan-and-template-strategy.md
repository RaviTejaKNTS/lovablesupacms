# Product Direction: Plug-and-Play Supabase CMS

## Core Positioning
TheSupaPress should be a plug-and-play CMS layer for existing Supabase projects.

It should not require users to:
- install a full CMS schema into their database
- rebuild their content model around TheSupaPress
- adopt a Directus-style platform architecture
- move their editorial workflows into a new backend system

The product promise is:
- connect Supabase
- choose access mode
- detect existing content structures
- start managing content in a clean CMS UI

## Strategic Decision
We are not building another fully configurable open-source CMS platform.

We are building:
- a clean editorial app
- on top of existing Supabase schemas
- with project-scoped access and permissions managed by TheSupaPress
- while adapting to how customers already model their data

This means:
- customer databases remain the source of truth for content
- TheSupaPress remains the control plane for access, project settings, and app UX
- mapping is a product capability, not an implementation afterthought

## Product Goal
The hard problem to solve is not table CRUD.

The hard problem is:
- how to adapt articles, authors, categories, tags, media, status, and SEO concepts
- onto highly variable customer schemas
- without forcing schema migration

That is the core product moat.

## Canonical App Model
Internally, TheSupaPress should operate on a canonical content model.

For articles, that model should include fields like:
- `id`
- `title`
- `slug`
- `content`
- `excerpt`
- `status`
- `published_at`
- `author`
- `categories`
- `tags`
- `seo`
- `cover_image`
- `custom_fields`

The customer schema does not need to match this directly.
The app should map customer data into this model.

## Mapping Philosophy
Do not think only in terms of `table.column -> cmsField`.

That is too narrow.

The app needs richer mapping strategies:

### 1) Direct field mapping
Examples:
- `blog_posts.title -> article.title`
- `posts.slug -> article.slug`

### 2) Derived mapping
Examples:
- status inferred from `published_at`
- excerpt derived from content
- author display name derived from first and last name

### 3) Relation mapping
Examples:
- `articles.author_id -> authors.id`
- categories via join tables
- tags via relation tables

### 4) Embedded mapping
Examples:
- categories stored in `text[]`
- tags stored in `jsonb`
- author stored as `author_name`
- author bio stored directly in article row

## Capability Model
Not every project will support every page in the same way.

Each feature should have an explicit capability state:
- `supported`
- `derived`
- `limited`
- `not_available`

Examples:
- Authors page:
  - `supported` if there is a dedicated authors source
  - `derived` if author values come from article rows
  - `not_available` if there is no meaningful author structure

- Categories / Tags:
  - `supported` for normalized tables
  - `limited` for arrays, JSON arrays, or comma-separated strings
  - `not_available` if the concept does not exist in the schema

This lets the app stay honest instead of pretending every database looks the same.

## Page-Level Behavior

### Articles
Articles are the primary surface and should be the most robust.

The app should support:
- direct article table mapping
- field detection
- relation resolution
- derived status handling
- graceful empty states when mapping is incomplete

### Authors
The page should support multiple strategies:
- dedicated authors table
- foreign-key relation from articles
- derived author list from distinct embedded values
- disabled if authors are not represented meaningfully

### Categories and Tags
The page should support:
- dedicated taxonomy tables
- join-table structures
- array-based storage
- JSON-based storage
- limited read-only views where full CRUD is not realistic yet

### Settings / Onboarding
Settings and onboarding should explain what the app found, not force a rigid schema model.

The user experience should look like:
- “We found likely articles”
- “Authors appear to be embedded in article rows”
- “Tags appear to be stored as an array”
- “Categories were not detected”

## Detection Engine Requirements
The app needs a schema analysis layer that can:
- inspect tables and columns
- inspect foreign keys
- inspect join-table patterns
- inspect arrays and JSON columns
- score likely article tables
- score likely author/category/tag sources
- infer confidence levels for proposed mappings

This should produce draft mapping suggestions, not hard assumptions.

## Recommended Mapping Model
The mapping system should evolve from simple field mappings to entity-source strategies.

Examples of source strategy kinds:
- `table`
- `foreign_key`
- `join`
- `array`
- `json_array`
- `embedded`
- `none`

This allows the app to represent real-world schema differences cleanly.

## UX Principles
The product should feel:
- fast to connect
- clear about what was detected
- forgiving when schema is unusual
- adaptive instead of rigid

Rules:
- do not overwhelm the user with mapping complexity upfront
- auto-detect and suggest first
- let users refine only when needed
- keep empty states informative, not scary
- do not surface errors for features intentionally not configured yet

## Business Implication
This direction is intentionally different from Directus-like platforms.

We are not selling:
- a database schema standard
- a full CMS backend framework
- a replacement for how users structure their content

We are selling:
- a plug-and-play editorial layer
- for existing Supabase-backed products
- with minimal adoption cost

That is a sharper product position.

## Current Architecture Alignment
The current project is already closer to this direction than to a customer-DB-owned CMS platform.

That is good.

We should keep:
- TheSupaPress as the control plane
- project-scoped access modes
- project-scoped users and roles inside the app
- customer DB as content source of truth

We should avoid:
- turning customer DB into a TheSupaPress platform installation
- requiring new CMS tables for normal usage
- rebuilding auth/roles/sessions inside the customer schema

## Implementation Priorities

### Phase 1: Articles First, Graceful Taxonomy Support
- strengthen article detection
- remove hardcoded schema assumptions
- support article pages even when taxonomy/author structure is incomplete
- make empty states capability-aware

### Phase 2: Richer Entity Source Mapping
- add entity strategy model for authors, categories, and tags
- support direct, relation, array, JSON, and embedded patterns
- expose detected strategy in onboarding/settings

### Phase 3: Capability-Aware Pages
- Authors page supports dedicated or derived sources
- Categories and Tags pages support normalized and limited derived modes
- unsupported concepts are hidden or shown as unavailable, not broken

### Phase 4: Confidence and Override UX
- show detected structures with confidence
- allow users to confirm or override strategy
- keep overrides lightweight, not overwhelming

## Non-Goals
These are not the current direction:
- building a Directus competitor
- requiring a TheSupaPress schema install for normal operation
- moving all CMS internals into the customer database
- forcing users into a standard backend model

## Summary
TheSupaPress should be:
- a plug-and-play CMS
- for existing Supabase projects
- powered by a sophisticated mapping and adaptation engine

The core challenge is not CRUD.
The core challenge is schema adaptation with a clean editorial UX.
