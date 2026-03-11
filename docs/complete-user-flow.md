# Complete User Flow (Landing to Onboarding to Settings)

This guide explains the full TheSupaPress user journey in simple English.

It covers:
- first visit on the landing page
- account sign up and sign in
- project creation
- complete 4-step onboarding
- launch into the CMS
- adjusting settings later
- inviting team members and their flow

---

## 1. First Visit: Landing Page

### What the user sees
- A landing page with product overview.
- Main button:
  - `Get Started` (if not signed in)
  - `Open Projects` (if already signed in)

### What the user does
- If new user: clicks `Get Started`.
- If returning signed-in user: clicks `Open Projects`.

### What happens next
- New user goes to `/login`.
- Signed-in user goes to `/projects`.

---

## 2. App Account Authentication (TheSupaPress Account)

This is app-level authentication, not the customer database auth yet.

### What the user sees
- `Sign in` form (email + password)
- Toggle link to `Sign up`
- Social buttons:
  - `Continue with Google`
  - `Continue with GitHub`

### User options
- `Sign in` if account exists
- `Create account` if new
- Continue with Google
- Continue with GitHub

### What happens on sign up
- Account is created.
- User may need email confirmation (depends on auth settings).

### What happens on sign in
- User is redirected to `Projects`.

### What happens with Google/GitHub login
- User is redirected to provider consent.
- After successful auth, user is redirected back to TheSupaPress.
- User lands in `Projects`.

### Common issues
- If sign-in details are incorrect, user sees a clear retry message.
- If sign-in is temporarily unavailable, user sees a simple service-unavailable message.

---

## 3. Projects Page (Workspace Level)

A TheSupaPress account can manage multiple projects.

### What the user sees
- List of projects, each marked as:
  - `Draft` (setup not finished)
  - `Live` (setup completed)
- `Create Project` button

### What the user can do
- Create a new project.
- Continue setup for a draft.
- Open project if live.
- Open settings for live projects.
- Delete draft projects.

### Create project behavior
- A blank project is created with default values.
- User is sent to `/projects/{projectId}/setup`.

---

## 4. Setup Wizard Overview

Onboarding has 4 steps:
1. Connect
2. Access
3. Mapping
4. Review

Users can move back and forth between allowed previous steps.

---

## 5. Step 1: Connect Supabase Project

### Goal
Connect a customer Supabase account and choose one Supabase project.

### What the user sees
- `Connect Supabase` button (OAuth start)
- If connected, a project dropdown appears
- `Continue` button after selecting a Supabase project

### User actions
1. Click `Connect Supabase`.
2. Finish OAuth.
3. Return and pick one Supabase project from dropdown.
4. Click `Continue`.

### What system does after continue
- Fetches project credentials (Supabase URL and anon key).
- Stores connection details in the current TheSupaPress project.
- Runs schema + bucket inspection.
- Infers initial mappings and detection model.
- Moves user to Step 2.

### User options
- Disconnect connected Supabase account.
- Reconnect and pick a different project.

### Common blocking errors
- No project selected -> cannot continue.
- OAuth not connected -> no project list.
- Credential fetch fails -> error toast/message.

---

## 6. Step 2: Choose Access Mode

### Goal
Decide how TheSupaPress should access data.

### Available access modes
1. `Direct`
- Uses anon key + existing public policies.
- Best if needed content is publicly readable.

2. `Supabase Auth`
- Uses one selected Supabase user session.
- The CMS can only access what that user can access.

3. `Postgres` (recommended)
- Uses session pooler connection string.
- Server-side database access.

### Required inputs by mode
- Direct: no extra input.
- Supabase Auth: user email + password must be connected.
- Postgres: session pooler connection string is required.

### What user does
- Select mode card.
- Fill required credentials if needed.
- Click `Next`.

### What system validates
- Auth mode without connected user -> blocked.
- Postgres mode without saved or entered connection string -> blocked.
- If valid, settings are saved and user moves to mapping.

---

## 7. Step 3: Mapping (Core Onboarding Step)

### Goal
Confirm where articles, related entities, and media live.

### What the user sees
- Articles section
- Supporting entity sections (Authors, Categories, Tags, Media)
- Optional advanced mapping panel
- Save actions

### Articles configuration
- Choose article table.
- Confirm required fields (id, title, slug, content, excerpt, status, published_at, updated_at).

### Supporting entities configuration
For each entity user can choose source strategy:
- Authors: `table`, `foreign_key`, `embedded`, `none`
- Categories: `table`, `join`, `array`, `json_array`, `embedded`, `none`
- Tags: `table`, `join`, `array`, `json_array`, `embedded`, `none`
- Media: `bucket`, `none`

### Strategy-specific options users can set
- source table
- join table (for join strategy)
- relation field (for foreign key / embedded)
- key/label/value columns
- join columns (article join + target join)
- media bucket

### Advanced mapping options
- Map secondary fields manually
- Set field type
- Mark fields as required

### Actions user can take
- `Reset To Detected`
- `Save Mapping`
- `Save And Continue To Review`

### What happens on save
- Mapping is validated.
- If valid, project mapping is marked confirmed.
- User continues to Review step.

---

## 8. Step 4: Review and Launch

### Goal
Final confirmation before entering the CMS.

### What the user sees
- Connected project summary
- Access mode summary
- Auth user summary (if auth mode)
- Detected project state:
  - new vs existing project
  - number of public tables
  - number of storage buckets
  - article table + confidence
  - author/category/tag detection + confidence

### What user does
- Reviews setup summary.
- Clicks `Launch TheSupaPress`.

### What system does
- Marks setup as completed.
- Redirects to `/projects/{projectId}/articles`.

---

## 9. First Use After Launch (Main CMS Surfaces)

### Articles
- View list, search, filter by status.
- Bulk actions: publish, unpublish, delete.
- Create new article.
- Open editor for existing article.

### Article Editor
- Edit title, slug, content.
- Choose visual editor or markdown editor.
- Save manually or rely on autosave.
- If mapped, manage publish fields, SEO fields, tags, categories.
- Upload and insert images.

### Media
- Upload image files.
- Search media.
- Copy asset path or public URL.
- Delete assets.

### Authors / Categories / Tags
- Read based on confirmed strategy.
- If not configured, page shows action to open mapping.
- If partially supported, shows limited/read-only style behavior.

---

## 10. Settings Adjustments After Onboarding

Settings are mainly for project admins.

### 10.1 Content Mapping
- `Open Mapping` from settings to review/adjust mapping later.

### 10.2 Connection and Access Mode
User can:
- rename project
- view connected Supabase URL and masked key
- switch access mode (`Direct`, `Supabase Auth`, `Postgres`)
- connect/reconnect/disconnect auth user (when in auth mode)
- add/replace session pooler connection (when in postgres mode)
- run `Test connection`

### Validation rules
- Auth mode requires connected project auth user.
- Postgres mode requires session pooler connection (saved or entered).

### 10.3 Delete Project
- Admin can delete TheSupaPress project.
- This does not delete the actual Supabase project.

---

## 11. Team User Flow (Invite, Sign Up, Join)

This is for additional project members.

### Admin side (Users page)
Admin can:
- view members
- change roles (`reviewer`, `author`, `editor`, `admin`)
- remove members
- invite by email
- generate invite link
- revoke pending invites

Invite links expire in 7 days.

### Invited user flow
1. User opens invite link.
2. If not signed in, they see app auth screen (sign in/sign up).
3. After login, invite details are shown.
4. User clicks `Accept Invite`.
5. User is redirected to the project.

### Role behavior notes
- Access is project-scoped.
- Only admins can manage users and settings.
- Non-admins can be redirected away from admin-only settings views.

---

## 12. Redirect and Guard Rules (Important UX Behavior)

- Not signed in at app level -> redirected to `/login`.
- Opening project routes without completed setup -> redirected to project setup.
- If project does not exist -> redirected to `/projects`.
- If project uses `Supabase Auth` mode and no project auth session exists:
  - user sees project auth sign-in gate before using the CMS pages.

---

## 13. Typical End-to-End Paths

### Path A: New Admin User (Most Common)
1. Landing page -> `Get Started`
2. Sign up / sign in
3. Projects page -> `Create Project`
4. Setup Step 1 -> connect Supabase + select project
5. Setup Step 2 -> choose access mode + credentials
6. Setup Step 3 -> confirm mapping
7. Setup Step 4 -> review detection summary
8. Launch -> Articles page
9. Later -> Settings to adjust access/mapping

### Path B: Invited Team Member
1. Open invite link
2. Sign in/sign up if needed
3. Accept invite
4. Enter project with assigned role permissions

---

## 14. What Users Can Change Later vs During Onboarding

### Can change later
- project name
- access mode
- auth user connection
- postgres pooler connection
- mapping choices
- media bucket mapping
- team roles/invites (admin only)

### Decided during onboarding first time
- initial Supabase project connection
- initial access mode
- initial mapping confirmation
- initial project launch

---

## 15. Plain-English Summary

TheSupaPress flow is:
1. User logs into TheSupaPress app.
2. Creates a project.
3. Connects one customer Supabase project.
4. Chooses how data should be accessed.
5. Confirms detected mapping.
6. Reviews and launches.
7. Manages content.
8. Returns to settings anytime to adjust access or mapping.
9. Invites team members with project-level roles.
