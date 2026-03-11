# TheSupaPress

TheSupaPress is a Next.js SaaS admin for managing customer Supabase-backed content projects.

## Stack

- Next.js App Router
- React 19
- Tailwind CSS
- Express API server
- Supabase Auth for TheSupaPress accounts
- Supabase Postgres and encrypted secret storage for the control plane

## Product flow

1. Sign in to TheSupaPress
2. Open `Projects`
3. Create a project with no required name
4. Connect the customer's Supabase account with OAuth
5. Choose the customer's Supabase project
6. Choose access mode
7. Launch into the project articles area

Routes:

- `/login`
- `/projects`
- `/projects/[projectId]/setup`
- `/projects/[projectId]/articles`

## Environment

Create `.env` with:

```bash
NEXT_PUBLIC_APP_SUPABASE_URL=
NEXT_PUBLIC_APP_SUPABASE_ANON_KEY=
APP_SUPABASE_URL=
APP_SUPABASE_SERVICE_ROLE_KEY=
APP_SECRETS_ENCRYPTION_KEY=
SUPABASE_OAUTH_CLIENT_ID=
SUPABASE_OAUTH_CLIENT_SECRET=
SUPABASE_OAUTH_REDIRECT_URI=http://localhost:8787/api/supabase/oauth/callback
FRONTEND_ORIGIN=http://localhost:3000
API_PORT=8787
```

`APP_SECRETS_ENCRYPTION_KEY` should be a random 32-byte secret. It is used to encrypt stored project secrets, including:

- Postgres session pooler connection strings
- Project-scoped Supabase Auth access/refresh tokens
- Persistent Supabase OAuth session state

For example:

```bash
openssl rand -hex 32
```

## Database setup

For your TheSupaPress control-plane Supabase project, run:

- first-time setup: `sql/schema.sql`
- incremental updates after that: files in `sql/migrations/` in order

`sql/schema.sql` is the full current schema snapshot and should be kept up to date as a backup of the entire control-plane schema.

`sql/migrations/` contains incremental changes. Current ordered migrations:

- `sql/migrations/20260301_initial_control_plane.sql`
- `sql/migrations/20260302_initial_control_plane_rls.sql`
- `sql/migrations/20260303_project_users_and_invites.sql`

This creates the SaaS auth/workspace/project tables and RLS policies used by the app.

## Development

Install dependencies:

```bash
npm install
```

Run the web app and API together:

```bash
npm run dev
```

Open:

- [http://localhost:3000](http://localhost:3000)

## Security model

- Users authenticate with your TheSupaPress Supabase Auth project
- Workspace and project metadata live in your control-plane Supabase
- Customer Postgres session-pooler strings are stored server-side only and encrypted before storage
- The encrypted session-pooler string includes the database password because Supabase provides that password as part of the connection string
- Secrets are encrypted before storage
- Supabase OAuth session state is stored server-side in the control plane, not in process memory
- Supabase Auth project-user sessions are stored server-side per TSP project, not in browser storage
- Content APIs resolve project access on the server from authenticated `projectId`
- Browser clients never receive raw stored secrets

## Security smoke test

Run:

```bash
npm run security:test
```

Required env:

- `SECURITY_BEARER_TOKEN`

Optional env:

- `SECURITY_PROJECT_ID`
- `SECURITY_ARTICLE_ID`

The test fails if project/article/capability APIs expose secret-like fields or connection strings.
