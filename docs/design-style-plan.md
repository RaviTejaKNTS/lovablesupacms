# Design System Plan (Project-Aligned)

## Scope (Current Project)
This plan is for the **current MVP scope only**:
- Supabase onboarding and mapping
- Articles list and article editor
- Media library
- Settings and mapping maintenance

Out of scope for now:
- Multi-template product architecture
- Template marketplace/system
- Template-specific design variants

## Goal
Create a clean, consistent visual language inspired by Next.js and Payload websites, while matching this codebase's real feature scope.

## Visual Direction
- Minimal, technical, premium.
- Monochrome-first UI with Supabase accent.
- Sharp edges with restrained rounding.
- High typography quality and consistent spacing rhythm.

## Brand Accent
Primary brand/action color:
- `#3ECF8E` (Supabase green)

Usage rules:
- Use as the only primary accent across onboarding, articles, media, and settings.
- Use neutral tones for most UI surfaces.
- Accent appears in CTA, focus ring, active state, and key status highlights.
- Do not introduce additional unrelated greens.

## Core Design Principles
1. Consistency over novelty.
2. Typography and spacing carry hierarchy.
3. Minimal radius and minimal visual noise.
4. Shared primitives only (no one-off styles).
5. Accessibility and readability first.

## Design Tokens (Single Source of Truth)

### Color Tokens
- `--bg-canvas`
- `--bg-surface`
- `--bg-elevated`
- `--text-primary`
- `--text-secondary`
- `--text-muted`
- `--border-default`
- `--border-strong`
- `--accent: #3ECF8E`
- `--accent-contrast`
- `--accent-hover`
- `--accent-active`
- `--accent-soft`
- `--success`, `--warning`, `--danger`, `--info`

### Typography Tokens
Use max two families:
- UI sans (primary)
- Mono (technical metadata only)

Scale:
- H1: 48/56
- H2: 36/44
- H3: 28/36
- Body: 16/26
- Body-S: 14/22
- Caption: 12/18

### Spacing Tokens
8px rhythm:
- `4, 8, 12, 16, 24, 32, 40, 48, 64, 80, 96`

### Radius Tokens
- `--radius-none: 0`
- `--radius-sm: 4px`
- `--radius-md: 8px`

Rule:
- No large rounded corners in cards, buttons, dialogs, or inputs.

### Shadow Tokens
- `--shadow-none` (default)
- `--shadow-sm` (hover/elevation only)

### Motion Tokens
- 120ms / 180ms / 260ms
- `cubic-bezier(0.2, 0.8, 0.2, 1)`

## Layout Rules

### Container
- Max width: 1200-1280px
- Side padding: 16 (mobile), 24 (tablet), 32 (desktop)

### Grid
- 12-column desktop
- 8-column tablet
- 4-column mobile

### Vertical Rhythm
- Section spacing from token scale only.
- No arbitrary one-off spacing values.

## Component Standards

### Buttons
Variants:
- Primary (accent fill)
- Secondary (neutral with border)
- Ghost

Constraints:
- Heights: 36/40/48
- Radius: 4 or 8 only
- Visible focus ring

### Inputs / Select / Textarea
- Uniform heights and border treatment
- Standardized labels, help text, and error state
- Same interaction states across onboarding, editor, and settings

### Cards / Panels / Dialogs
- Surface + 1px border + radius 8 max
- No heavy shadows
- Consistent panel headers and body spacing

### Table
- Used in articles list and media list
- Consistent row height and filter/header treatment
- Clear selected/bulk action states

### Status Badges
- Shared status styles for draft/published/scheduled
- Same semantic mapping in list and editor

## Feature-Specific UI Consistency

### Onboarding
- Single linear flow
- Clear step hierarchy
- Mapping UI uses same field row pattern used later in settings

### Articles List
- Search, filter, bulk actions in one consistent control bar
- Table interactions predictable and keyboard accessible

### Article Editor
- Visual hierarchy:
  - Main editor area
  - Metadata side panel (SEO/publishing/options)
- Autosave, publish controls, and preview states must be visually consistent

### Media
- Upload and asset list follow same table/card primitives
- URL copy actions use standard feedback pattern

### Settings
- Mapping maintenance screens reuse onboarding mapping patterns
- Avoid introducing alternate form styles

## Accessibility
- WCAG AA contrast minimum
- Visible focus on every interactive element
- Keyboard navigation support for primary flows
- Respect reduced-motion preferences

## Implementation Guardrails
- No hardcoded hex/radius/shadow values in feature files.
- Build and enforce shared primitives in `src/components/ui/*`.
- Feature screens in `src/features/*` compose primitives; they do not restyle base components ad hoc.
- Optional sections should collapse cleanly without layout breaks.

## Design QA Checklist
- Are all colors tokenized?
- Is `#3ECF8E` used consistently as primary accent?
- Are radius values limited to 0/4/8?
- Are spacing values from the token scale?
- Do onboarding/settings mapping UIs match each other?
- Are article list/editor states visually and behaviorally consistent?
- Are focus and contrast accessibility checks passing?

## Definition of Done
The design system is ready when:
- Core primitives are visually unified across onboarding, articles, media, settings.
- Rounded-corner inconsistency is removed.
- Accent and typography are consistent across all screens.
- No feature introduces one-off styling outside the token system.
