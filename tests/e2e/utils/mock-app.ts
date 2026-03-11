import type { Page, Route } from '@playwright/test';
import type { CmsProject, FieldMapping, SchemaColumn } from '@/src/types';

const APP_AUTH_URL = 'https://appauth.supabase.co';
const APP_AUTH_STORAGE_KEY = 'sb-appauth-auth-token';

interface MockOAuthProject {
  name: string;
  ref: string;
}

interface MockCustomerInstance {
  ref: string;
  schemaColumns: SchemaColumn[];
  buckets?: string[];
  rowsByTable?: Record<string, Array<Record<string, unknown>>>;
}

interface MockAppState {
  signedIn?: boolean;
  email?: string;
  projects?: CmsProject[];
  oauthProjects?: MockOAuthProject[];
  customerInstances?: MockCustomerInstance[];
}

interface StoredState {
  signedIn: boolean;
  user: { id: string; email: string };
  session: Record<string, unknown> | null;
  projects: CmsProject[];
  oauthProjects: MockOAuthProject[];
  customerInstances: MockCustomerInstance[];
}

function nowIso() {
  return new Date().toISOString();
}

function createSession(email: string) {
  const user = {
    id: 'user-1',
    email,
    aud: 'authenticated',
    role: 'authenticated',
  };
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user,
  };
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

function sampleMappings(table: string): FieldMapping[] {
  return [
    { cmsField: 'id', table, column: 'id', kind: 'uuid', required: true },
    { cmsField: 'title', table, column: 'title', kind: 'text', required: true },
    { cmsField: 'slug', table, column: 'slug', kind: 'text', required: true },
    { cmsField: 'content', table, column: 'content', kind: 'text', required: true },
    { cmsField: 'excerpt', table, column: 'excerpt', kind: 'text', required: false },
    { cmsField: 'status', table, column: 'status', kind: 'text', required: false },
    { cmsField: 'published_at', table, column: 'published_at', kind: 'timestamp', required: false },
    { cmsField: 'updated_at', table, column: 'updated_at', kind: 'timestamp', required: true },
  ];
}

export function makeProject(options: Partial<CmsProject> & { id: string; name: string }): CmsProject {
  return {
    id: options.id,
    name: options.name,
    connection: options.connection ?? { supabaseUrl: '', anonKey: '' },
    accessMode: options.accessMode ?? 'direct',
    currentUserRole: options.currentUserRole ?? 'admin',
    setupCompleted: options.setupCompleted ?? false,
    mappingConfirmed: options.mappingConfirmed ?? false,
    mappingConfirmedAt: options.mappingConfirmedAt ?? null,
    proxyServiceRoleKey: undefined,
    jwtAccessToken: undefined,
    postgresConfigured: options.postgresConfigured ?? false,
    mappings: options.mappings ?? [],
    relationMappings: options.relationMappings ?? [],
    contentModel: options.contentModel,
    mediaBucket: options.mediaBucket ?? 'media',
    revisionsEnabled: options.revisionsEnabled ?? true,
    maxRevisions: options.maxRevisions ?? 20,
    createdAt: options.createdAt ?? nowIso(),
    updatedAt: options.updatedAt ?? nowIso(),
  };
}

export function makeCustomerInstance(ref: string, rows: Array<Record<string, unknown>> = []): MockCustomerInstance {
  return {
    ref,
    schemaColumns: [
      { schema: 'public', table: 'posts', column: 'id', dataType: 'uuid', nullable: false },
      { schema: 'public', table: 'posts', column: 'title', dataType: 'text', nullable: false },
      { schema: 'public', table: 'posts', column: 'slug', dataType: 'text', nullable: false },
      { schema: 'public', table: 'posts', column: 'content', dataType: 'text', nullable: true },
      { schema: 'public', table: 'posts', column: 'excerpt', dataType: 'text', nullable: true },
      { schema: 'public', table: 'posts', column: 'status', dataType: 'text', nullable: true },
      { schema: 'public', table: 'posts', column: 'published_at', dataType: 'timestamp with time zone', nullable: true },
      { schema: 'public', table: 'posts', column: 'updated_at', dataType: 'timestamp with time zone', nullable: true },
      { schema: 'public', table: 'media', column: 'id', dataType: 'uuid', nullable: false },
      { schema: 'public', table: 'media', column: 'name', dataType: 'text', nullable: false },
    ],
    buckets: ['media'],
    rowsByTable: {
      posts: rows,
    },
  };
}

export function makeLiveProject(id: string, name: string, ref: string): CmsProject {
  const table = 'public.posts';
  return makeProject({
    id,
    name,
    connection: {
      supabaseUrl: `https://${ref}.supabase.co`,
      anonKey: `anon-${ref}`,
    },
    setupCompleted: true,
    mappingConfirmed: true,
    mappingConfirmedAt: nowIso(),
    mappings: sampleMappings(table),
    mediaBucket: 'media',
  });
}

function matchProjectCredentials(pathname: string) {
  const match = pathname.match(/^\/(?:internal-api|api)\/app\/projects\/([^/]+)\/supabase-oauth\/projects\/([^/]+)\/credentials$/);
  if (!match) return null;
  return { projectId: match[1], ref: match[2] };
}

function matchProjectOAuthSession(pathname: string) {
  const match = pathname.match(/^\/(?:internal-api|api)\/app\/projects\/([^/]+)\/supabase-oauth\/session$/);
  if (!match) return null;
  return { projectId: match[1] };
}

function tableFromPath(pathname: string) {
  const match = pathname.match(/^\/rest\/v1\/([^/?]+)$/);
  return match?.[1] ?? null;
}

export async function installMockApp(page: Page, input: MockAppState = {}) {
  const email = input.email ?? 'owner@example.com';
  const session = createSession(email);
  const state: StoredState = {
    signedIn: Boolean(input.signedIn),
    user: session.user as { id: string; email: string },
    session: input.signedIn ? session : null,
    projects: [...(input.projects ?? [])],
    oauthProjects: input.oauthProjects ?? [{ name: 'test project', ref: 'qnoeqvdpuhoruhfugpad' }],
    customerInstances: input.customerInstances ?? [makeCustomerInstance('qnoeqvdpuhoruhfugpad')],
  };

  await page.addInitScript(
    ([storageKey, initialSession]) => {
      window.localStorage.clear();
      if (initialSession) {
        window.localStorage.setItem(storageKey, JSON.stringify(initialSession));
        window.localStorage.setItem(`${storageKey}-user`, JSON.stringify(initialSession.user));
      }
    },
    [APP_AUTH_STORAGE_KEY, state.session] as const,
  );

  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.origin === APP_AUTH_URL && url.pathname.startsWith('/auth/v1/')) {
      if (url.pathname === '/auth/v1/user') {
        return state.signedIn && state.session
          ? json(route, { user: state.user })
          : json(route, { error: 'Unauthorized' }, 401);
      }

      if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
        state.signedIn = true;
        state.session = createSession(email);
        return json(route, state.session);
      }

      if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
        return state.signedIn && state.session
          ? json(route, state.session)
          : json(route, { error: 'refresh_token_not_found' }, 400);
      }

      if (url.pathname === '/auth/v1/logout') {
        state.signedIn = false;
        state.session = null;
        return json(route, {});
      }
    }

    if (url.pathname === '/internal-api/app/projects' && request.method() === 'GET') {
      return json(route, state.projects);
    }

    if (url.pathname === '/internal-api/app/projects/upsert' && request.method() === 'POST') {
      const body = request.postDataJSON() as { project: CmsProject };
      const project = {
        ...body.project,
        currentUserRole: 'admin',
      } as CmsProject;
      const index = state.projects.findIndex((item) => item.id === project.id);
      if (index >= 0) {
        state.projects[index] = project;
      } else {
        state.projects.push(project);
      }
      return json(route, project);
    }

    if (request.method() === 'GET' && matchProjectOAuthSession(url.pathname)) {
      return json(route, { connected: true, projects: state.oauthProjects });
    }

    if (request.method() === 'DELETE' && matchProjectOAuthSession(url.pathname)) {
      return json(route, { ok: true });
    }

    if (request.method() === 'POST' && /^\/api\/app\/projects\/[^/]+\/secrets\/postgres$/.test(url.pathname)) {
      return json(route, { ok: true, configured: true });
    }

    const credentials = matchProjectCredentials(url.pathname);
    if (request.method() === 'GET' && credentials) {
      return json(route, {
        ref: credentials.ref,
        supabaseUrl: `https://${credentials.ref}.supabase.co`,
        anonKey: `anon-${credentials.ref}`,
      });
    }

    if (url.pathname === '/api/supabase/oauth/session') {
      return json(route, { connected: true, projects: state.oauthProjects });
    }

    if (url.pathname === '/api/supabase/oauth/projects') {
      return json(route, state.oauthProjects);
    }

    if (/\.supabase\.co$/.test(url.hostname)) {
      const instance = state.customerInstances.find((item) => `${item.ref}.supabase.co` === url.hostname);
      if (!instance) {
        return json(route, { error: 'Unknown test Supabase instance' }, 404);
      }

      if (url.pathname === '/rest/v1/rpc/cms_schema_columns') {
        return json(route, instance.schemaColumns);
      }

      if (url.pathname === '/rest/v1/' || url.pathname === '/rest/v1') {
        const properties = Object.fromEntries(
          instance.schemaColumns
            .filter((column) => column.table === 'posts')
            .map((column) => [
              column.column,
              {
                type:
                  column.dataType.includes('uuid') || column.dataType.includes('text')
                    ? 'string'
                    : column.dataType.includes('timestamp')
                      ? 'string'
                      : 'string',
                format: column.dataType.includes('uuid') ? 'uuid' : column.dataType.includes('timestamp') ? 'date-time' : undefined,
              },
            ]),
        );
        return json(route, {
          components: {
            schemas: {
              posts: {
                properties,
              },
            },
          },
        });
      }

      if (url.pathname === '/storage/v1/bucket') {
        return json(
          route,
          (instance.buckets ?? []).map((bucket) => ({
            id: bucket,
            name: bucket,
            public: true,
          })),
        );
      }

      const table = tableFromPath(url.pathname);
      if (table) {
        return json(route, instance.rowsByTable?.[table] ?? []);
      }
    }

    return route.continue();
  });

  return state;
}
