# Schema Adaptation Implementation Plan

## Purpose
This document turns the plug-and-play product direction into an implementation sequence for this codebase.

We will follow this step by step, one phase at a time.

## Goal
Make TheSupaPress work against a wide range of existing Supabase schemas without requiring users to restructure their database.

The implementation focus is:
- adaptive schema detection
- canonical app models
- capability-aware pages
- minimal user friction

## Guiding Rules
- articles remain the primary content surface
- mapping should be mostly detected, not manually built from scratch
- pages should degrade gracefully when a concept is not modeled in the customer DB
- no hardcoded fallback schema assumptions like `cms_articles`
- avoid overwhelming users with setup complexity

## Current State
Today the project still reflects an older field-mapping model:
- article field mappings exist
- relation mapping is partial
- pages like Authors/Categories/Tags are not yet truly adaptive
- schema assumptions are being removed, but the richer adaptation model is not implemented yet

## Target State
The app should:
- inspect a customer schema
- detect likely article structures
- detect author/category/tag strategies
- map them into canonical app entities
- mark unsupported or limited features honestly
- let the user confirm or lightly adjust the detected structure

## Execution Plan

### Phase 1: Canonical Model
Create canonical app-level entity types for:
- `Article`
- `Author`
- `Category`
- `Tag`
- `Media`

Also define canonical sub-models for:
- SEO data
- publish state
- taxonomy collections
- related display data

Outcome:
- app code stops treating raw database columns as the primary product model

### Phase 2: Mapping Strategy Model
Replace the simple field-only mapping approach with richer entity strategies.

Each entity should support strategies like:
- `table`
- `foreign_key`
- `join`
- `array`
- `json_array`
- `embedded`
- `none`

Outcome:
- the app can represent real schema variations cleanly

### Phase 3: Schema Graph and Introspection
Build a schema analysis layer that produces:
- tables
- columns
- likely foreign keys
- likely junction tables
- array fields
- JSON fields
- naming hints

Outcome:
- detection logic works from a structured schema graph, not just a flat list of columns

### Phase 4: Article Detection
Implement article-source detection first.

Detect likely:
- article table
- title field
- slug field
- content field
- status field
- published field
- updated field

Each detection should include confidence.

Outcome:
- onboarding can identify the main content source automatically

### Phase 5: Author / Category / Tag Detection
Implement detection for secondary entities and alternate representations.

Authors:
- dedicated table
- foreign key
- embedded fields
- derived distinct values

Categories / Tags:
- normalized tables
- join tables
- arrays
- JSON arrays
- embedded strings

Outcome:
- non-article pages can become adaptive instead of placeholder-driven

### Phase 6: Capability Model
Add capability states per feature:
- `supported`
- `derived`
- `limited`
- `not_available`

Use this to drive:
- page availability
- empty states
- editability
- UI messaging

Outcome:
- the app becomes honest and stable across varied schemas

### Phase 7: Onboarding Refactor
Refactor onboarding to present detected structure, not raw mapping complexity.

Example output:
- “We found likely articles”
- “Authors appear to be stored in article rows”
- “Tags appear to be stored as an array”
- “Categories were not found”

Allow user confirmation/override only where needed.

Outcome:
- setup remains simple and plug-and-play

### Phase 8: Articles Surface Refactor
Make Articles page fully powered by the canonical article model and new strategy config.

This is the most important production surface.

Outcome:
- article editing remains strong while the rest of the adaptation system grows around it

### Phase 9: Authors / Categories / Tags Refactor
Replace placeholder or fixed-structure behavior with adaptive entity rendering.

Examples:
- Authors page lists dedicated authors or derived author values
- Categories page supports table-backed or limited derived mode
- Tags page supports table-backed or array-derived mode

Outcome:
- supporting pages become useful without requiring a fixed schema

### Phase 10: Confidence, Overrides, and Testing
Add:
- confidence scoring
- override UI
- schema fixtures
- tests for common schema patterns

Test patterns should include:
- normalized blog schema
- author name stored in article row
- categories/tags as arrays
- categories/tags via join tables
- JSON-based metadata

Outcome:
- the adaptation layer becomes safe enough to evolve with confidence

## Recommended Work Order
Do not try to build the whole system at once.

Recommended order for this repo:
1. Add canonical entity and strategy types
2. Add schema graph model
3. Implement article detection
4. Refactor onboarding to use detected article strategy
5. Refactor Articles page to use canonical article data
6. Add author/category/tag detection
7. Add capability-aware supporting pages

## Immediate Next Step
The next step to begin with is:

### Step 1
Design and add the new mapping/config types:
- canonical entities
- entity source strategies
- capability state model

This is the foundation for the rest of the implementation.

## Notes
- This plan is intentionally incremental.
- We should complete one phase before moving to the next.
- Articles remain the priority throughout.
