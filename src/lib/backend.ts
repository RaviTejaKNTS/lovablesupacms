import { getAppAccessToken, getAppClient } from './app-supabase';
import type { CmsProject, ProjectInvite, ProjectMember, ProjectRole } from '../types';

export interface OAuthProject {
  id?: string;
  ref?: string;
  name?: string;
  organization_id?: string;
  status?: string;
}

export interface OAuthSessionState {
  connected: boolean;
  projects?: OAuthProject[];
  error?: string;
}

export interface ProjectAuthState {
  connected: boolean;
  user?: {
    id: string | null;
    email: string | null;
  } | null;
}

export interface ProjectUsersState {
  currentUserRole: ProjectRole;
  members: ProjectMember[];
  invites: ProjectInvite[];
}

function resolveApiBase() {
  const configured = process.env.NEXT_PUBLIC_API_ORIGIN?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  return '';
}

function withApiBase(input: RequestInfo | URL) {
  if (typeof input === 'string' && input.startsWith('/api/')) {
    const base = resolveApiBase();
    return base ? `${base}${input}` : input;
  }
  return input;
}

async function json<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const token = await getAppAccessToken();
  const requestInput = withApiBase(input);
  const url =
    typeof requestInput === 'string'
      ? requestInput
      : requestInput instanceof URL
        ? requestInput.toString()
        : String(requestInput);
  const requiresAppAuth = url.includes('/api/app/') || url.includes('/api/content/') || url.includes('/internal-api/app/');
  if (requiresAppAuth && !token) {
    throw new Error('Sign in to TheSupaPress first, then retry.');
  }
  const response = await fetch(requestInput, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });

  const text = await response.text();
  let data: (T & { error?: string }) | null = null;
  try {
    data = text ? (JSON.parse(text) as T & { error?: string }) : ({} as T & { error?: string });
  } catch {
    throw new Error(text.startsWith('<!DOCTYPE') ? `Request failed: ${response.status}` : text || `Request failed: ${response.status}`);
  }
  if (!response.ok) {
    throw new Error(data?.error || `Request failed: ${response.status}`);
  }
  return data as T;
}

async function publicJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const requestInput = withApiBase(input);
  const response = await fetch(requestInput, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await response.text();
  let data: (T & { error?: string }) | null = null;
  try {
    data = text ? (JSON.parse(text) as T & { error?: string }) : ({} as T & { error?: string });
  } catch {
    throw new Error(text.startsWith('<!DOCTYPE') ? `Request failed: ${response.status}` : text || `Request failed: ${response.status}`);
  }
  if (!response.ok) {
    throw new Error(data?.error || `Request failed: ${response.status}`);
  }
  return data as T;
}

export function getOAuthStartUrl(returnTo = '/projects') {
  return `/api/supabase/oauth/start?return_to=${encodeURIComponent(returnTo)}`;
}

export function getOAuthSession() {
  return json<OAuthSessionState>('/api/supabase/oauth/session');
}

export function getOAuthProjects() {
  return json<OAuthProject[]>('/api/supabase/oauth/projects');
}

export function getProjectCredentials(ref: string) {
  return json<{ ref: string; supabaseUrl: string; anonKey: string }>(`/api/supabase/oauth/projects/${ref}/credentials`);
}

export function disconnectSupabase() {
  return json<{ ok: boolean }>('/api/supabase/oauth/disconnect', { method: 'POST' });
}

export function getProjectOAuthSession(projectId: string) {
  return json<OAuthSessionState>(`/api/app/projects/${projectId}/supabase-oauth/session`);
}

export function getManagedProjectCredentials(projectId: string, ref: string, preferBrowserSession = false) {
  const query = preferBrowserSession ? '?prefer_browser=1' : '';
  return json<{ ref: string; supabaseUrl: string; anonKey: string }>(`/api/app/projects/${projectId}/supabase-oauth/projects/${ref}/credentials${query}`);
}

export function disconnectProjectSupabase(projectId: string) {
  return json<{ ok: boolean }>(`/api/app/projects/${projectId}/supabase-oauth/session`, { method: 'DELETE' });
}

export function savePostgresConnection(projectId: string, connectionString: string) {
  return json<{ ok: boolean; configured: boolean }>(`/api/app/projects/${projectId}/secrets/postgres`, {
    method: 'POST',
    body: JSON.stringify({ connectionString }),
  });
}

export function testServerConnection(project: { id: string; accessMode: string }) {
  return json<{ ok: boolean; reason?: string }>('/api/content/connection/test', {
    method: 'POST',
    body: JSON.stringify({ project }),
  });
}

export function getServerSchemaColumns(project: { id: string; accessMode: string }) {
  return json<
    Array<{
      schema: string;
      table: string;
      column: string;
      dataType: string;
      nullable: boolean;
    }>
  >('/api/content/schema/columns', {
    method: 'POST',
    body: JSON.stringify({ project }),
  });
}

export function getServerTableRows(payload: {
  projectId: string;
  table: string;
  columns: string[];
  limit?: number;
  inFilter?: { column: string; values: string[] };
}) {
  return json<Array<Record<string, unknown>>>('/api/content/entities/rows', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function listManagedProjects() {
  return json<CmsProject[]>('/internal-api/app/projects');
}

export function upsertManagedProject(project: CmsProject) {
  return json<CmsProject>('/internal-api/app/projects/upsert', {
    method: 'POST',
    body: JSON.stringify({ project }),
  });
}

export function deleteManagedProject(projectId: string) {
  return json<{ ok: boolean }>(`/api/app/projects/${projectId}/delete`, {
    method: 'POST',
  }).catch(async (error) => {
    if (!(error instanceof Error) || !error.message.includes('404')) {
      throw error;
    }
    const result = await getAppClient().from('app_projects').delete().eq('id', projectId);
    if (result.error) {
      throw new Error(result.error.message || 'Could not delete project');
    }
    return { ok: true };
  });
}

export function getProjectAuthSession(projectId: string) {
  return json<ProjectAuthState>(`/api/app/projects/${projectId}/auth-session`);
}

export function connectProjectAuthSession(projectId: string, email: string, password: string) {
  return json<ProjectAuthState>(`/api/app/projects/${projectId}/auth-session`, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function disconnectProjectAuthSession(projectId: string) {
  return json<{ ok: boolean }>(`/api/app/projects/${projectId}/auth-session`, {
    method: 'DELETE',
  });
}

export function getProjectUsers(projectId: string) {
  return json<ProjectUsersState>(`/internal-api/app/projects/${projectId}/users`);
}

export function createProjectInvite(projectId: string, payload: { email?: string; role: ProjectRole }) {
  return json<ProjectInvite>(`/internal-api/app/projects/${projectId}/invites`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateProjectMemberRole(projectId: string, userId: string, role: ProjectRole) {
  return json<{ ok: boolean }>(`/internal-api/app/projects/${projectId}/members/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export function removeProjectMember(projectId: string, userId: string) {
  return json<{ ok: boolean }>(`/internal-api/app/projects/${projectId}/members/${userId}`, {
    method: 'DELETE',
  });
}

export function revokeProjectInvite(projectId: string, inviteId: string) {
  return json<{ ok: boolean }>(`/internal-api/app/projects/${projectId}/invites/${inviteId}`, {
    method: 'DELETE',
  });
}

export function getProjectInvite(token: string) {
  return publicJson<{
    id: string;
    projectId: string;
    projectName: string;
    email: string | null;
    role: ProjectRole;
    status: 'pending' | 'accepted' | 'revoked' | 'expired';
    expiresAt: string;
  }>(`/internal-api/app/invites/${token}`);
}

export function acceptProjectInvite(token: string) {
  return json<{ projectId: string; projectName: string }>(`/internal-api/app/invites/${token}/accept`, {
    method: 'POST',
  });
}
