import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';

const appSupabaseUrl = process.env.APP_SUPABASE_URL || process.env.NEXT_PUBLIC_APP_SUPABASE_URL || '';
const appSupabaseServiceRoleKey = process.env.APP_SUPABASE_SERVICE_ROLE_KEY || '';
const projectRoles = new Set(['reviewer', 'author', 'editor', 'admin']);
const projectRoleRank: Record<string, number> = {
  reviewer: 1,
  author: 2,
  editor: 3,
  admin: 4,
};

function serviceClient() {
  if (!appSupabaseUrl || !appSupabaseServiceRoleKey) {
    throw new Error('App control-plane service role is not configured.');
  }
  return createClient(appSupabaseUrl, appSupabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getEncryptionKeyBuffer() {
  const raw = process.env.APP_SECRETS_ENCRYPTION_KEY || '';
  if (!raw) throw new Error('APP_SECRETS_ENCRYPTION_KEY is required.');
  const trimmed = raw.trim();
  const asHex = /^[0-9a-fA-F]{64}$/.test(trimmed) ? Buffer.from(trimmed, 'hex') : null;
  const asBase64 = !asHex
    ? (() => {
        try {
          return Buffer.from(trimmed, 'base64');
        } catch {
          return null;
        }
      })()
    : null;
  const key = asHex ?? (asBase64?.length === 32 ? asBase64 : Buffer.from(trimmed, 'utf8'));
  if (key.length !== 32) {
    throw new Error('APP_SECRETS_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  }
  return key;
}

function encryptSecret(value: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: tag.toString('base64'),
  };
}

function decryptSecret(secretRow: { ciphertext: string; iv: string; auth_tag: string }) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKeyBuffer(), Buffer.from(secretRow.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(secretRow.auth_tag, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(secretRow.ciphertext, 'base64')), decipher.final()]);
  return decrypted.toString('utf8');
}

function projectRowToApi(
  row: {
    id: string;
    name: string;
    supabase_url: string;
    anon_key: string;
    access_mode: string;
    setup_completed: boolean;
    mapping_confirmed?: boolean;
    mapping_confirmed_at?: string | null;
    mappings: unknown[];
    relation_mappings: unknown[];
    content_model: unknown;
    media_bucket: string;
    revisions_enabled: boolean;
    max_revisions: number;
    created_at: string;
    updated_at: string;
  } & { current_user_role?: string | null },
  postgresConfigured: boolean,
) {
  return {
    id: row.id,
    name: row.name,
    connection: {
      supabaseUrl: row.supabase_url,
      anonKey: row.anon_key,
    },
    accessMode: row.access_mode,
    currentUserRole: row.current_user_role ?? null,
    setupCompleted: row.setup_completed,
    mappingConfirmed: Boolean(row.mapping_confirmed),
    mappingConfirmedAt: row.mapping_confirmed_at ?? null,
    proxyServiceRoleKey: undefined,
    jwtAccessToken: undefined,
    postgresConfigured,
    mappings: Array.isArray(row.mappings) ? row.mappings : [],
    relationMappings: Array.isArray(row.relation_mappings) ? row.relation_mappings : [],
    contentModel: row.content_model && typeof row.content_model === 'object' ? row.content_model : undefined,
    mediaBucket: row.media_bucket,
    revisionsEnabled: row.revisions_enabled,
    maxRevisions: row.max_revisions,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function jsonError(error: unknown, fallback: string, status = 400) {
  const message =
    error instanceof Error && error.message
      ? error.message
      : typeof error === 'string' && error.trim()
        ? error
        : error && typeof error === 'object'
          ? [
              'message' in error && typeof error.message === 'string' ? error.message : '',
              'details' in error && typeof error.details === 'string' ? error.details : '',
              'hint' in error && typeof error.hint === 'string' ? error.hint : '',
              'code' in error && typeof error.code === 'string' ? `code: ${error.code}` : '',
            ]
              .filter(Boolean)
              .join(' | ') || fallback
          : fallback;
  return NextResponse.json({ error: message }, { status });
}

function isMissingContentModelColumnError(error: unknown) {
  return isMissingOptionalProjectColumnError(error, 'content_model');
}

function isMissingOptionalProjectColumnError(error: unknown, columnName: string) {
  if (!error || typeof error !== 'object') return false;
  const message = 'message' in error && typeof error.message === 'string' ? error.message.toLowerCase() : '';
  const details = 'details' in error && typeof error.details === 'string' ? error.details.toLowerCase() : '';
  const normalized = columnName.toLowerCase();
  return message.includes(normalized) || details.includes(normalized);
}

export async function requireAppUser(request: NextRequest) {
  const authorization = String(request.headers.get('authorization') || '');
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!token) throw new Error('Missing app auth bearer token.');
  const supabase = serviceClient();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) throw new Error('Invalid app auth token.');
  return data.user;
}

function normalizeProjectRole(role: unknown, fallback = 'reviewer') {
  const value = String(role || '').trim().toLowerCase();
  return projectRoles.has(value) ? value : fallback;
}

function strongestProjectRole(a: unknown, b: unknown) {
  const left = normalizeProjectRole(a, 'reviewer');
  const right = normalizeProjectRole(b, 'reviewer');
  return projectRoleRank[left] >= projectRoleRank[right] ? left : right;
}

async function getWorkspaceMembershipRole(userId: string, workspaceId: string) {
  const supabase = serviceClient();
  const membership = await supabase
    .from('app_workspace_members')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();
  if (membership.error && membership.error.code !== 'PGRST116') throw membership.error;
  return membership.data?.role ?? null;
}

async function ensureProjectAdminSafety(userId: string, projectRow: { id: string; workspace_id: string }, currentRole?: string | null) {
  const supabase = serviceClient();
  const admins = await supabase
    .from('app_project_members')
    .select('user_id', { count: 'exact', head: true })
    .eq('project_id', projectRow.id)
    .eq('role', 'admin');
  if (admins.error) throw admins.error;
  if ((admins.count ?? 0) > 0) {
    return currentRole ?? null;
  }

  const workspaceRole = await getWorkspaceMembershipRole(userId, projectRow.workspace_id);
  if (!workspaceRole || !['owner', 'admin'].includes(workspaceRole)) {
    return currentRole ?? null;
  }

  const result = await supabase.from('app_project_members').upsert({
    project_id: projectRow.id,
    user_id: userId,
    role: 'admin',
  });
  if (result.error) throw result.error;
  return 'admin';
}

async function bootstrapLegacyProjectMembership(userId: string, projectRow: { id: string; workspace_id: string }) {
  const supabase = serviceClient();
  const existingMembers = await supabase
    .from('app_project_members')
    .select('project_id')
    .eq('project_id', projectRow.id)
    .limit(1)
    .maybeSingle();
  if (existingMembers.error && existingMembers.error.code !== 'PGRST116') throw existingMembers.error;
  if (existingMembers.data) return null;

  const workspaceMembership = await supabase
    .from('app_workspace_members')
    .select('role')
    .eq('workspace_id', projectRow.workspace_id)
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();
  if (workspaceMembership.error && workspaceMembership.error.code !== 'PGRST116') throw workspaceMembership.error;
  if (!workspaceMembership.data || !['owner', 'admin'].includes(workspaceMembership.data.role)) return null;

  const upsert = await supabase.from('app_project_members').upsert({
    project_id: projectRow.id,
    user_id: userId,
    role: 'admin',
  });
  if (upsert.error) throw upsert.error;
  return { role: 'admin' };
}

async function loadProjectAccess(userId: string, projectId: string) {
  const supabase = serviceClient();
  const projectResult = await supabase.from('app_projects').select('*').eq('id', projectId).maybeSingle();
  if (projectResult.error) throw projectResult.error;
  if (!projectResult.data) throw new Error('Project not found or access denied.');

  const membership = await supabase
    .from('app_project_members')
    .select('project_id, user_id, role, created_at')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();
  if (membership.error && membership.error.code !== 'PGRST116') throw membership.error;
  const membershipData =
    membership.data ??
    (await (async () => {
      const bootstrapped = await bootstrapLegacyProjectMembership(userId, projectResult.data);
      if (!bootstrapped) return null;
      return {
        project_id: projectId,
        user_id: userId,
        role: bootstrapped.role,
        created_at: new Date().toISOString(),
      };
    })());
  if (!membershipData) throw new Error('Project not found or access denied.');
  const safeRole = await ensureProjectAdminSafety(userId, projectResult.data, membershipData.role);
  return {
    project: projectResult.data,
    membership: membershipData,
    effectiveRole: safeRole ?? membershipData.role,
  };
}

export async function listProjectsForUser(userId: string) {
  const supabase = serviceClient();
  const memberships = await supabase
    .from('app_project_members')
    .select('project_id, role')
    .eq('user_id', userId);
  if (memberships.error) throw memberships.error;

  const membershipByProjectId = new Map((memberships.data ?? []).map((row) => [row.project_id, row.role]));
  const projectIds = [...membershipByProjectId.keys()];
  if (projectIds.length === 0) return [];

  const result = await supabase
    .from('app_projects')
    .select('*')
    .in('id', projectIds)
    .order('updated_at', { ascending: false });
  if (result.error) throw result.error;

  const projects = result.data ?? [];
  const ids = projects.map((project) => project.id);
  const secretMap = new Set<string>();
  if (ids.length > 0) {
    const secretRows = await supabase
      .from('app_project_secrets')
      .select('project_id, secret_type')
      .in('project_id', ids)
      .eq('secret_type', 'postgres_session_pooler');
    if (secretRows.error) throw secretRows.error;
    for (const row of secretRows.data ?? []) {
      secretMap.add(row.project_id);
    }
  }

  return projects.map((row) =>
    projectRowToApi({ ...row, current_user_role: membershipByProjectId.get(row.id) ?? null }, secretMap.has(row.id)),
  );
}

async function getOrCreateWorkspaceForUser(userId: string, email: string) {
  const supabase = serviceClient();
  const membership = await supabase
    .from('app_workspace_members')
    .select('workspace_id')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();
  if (membership.error) throw membership.error;
  if (membership.data?.workspace_id) return membership.data.workspace_id;

  const workspaceInsert = await supabase
    .from('app_workspaces')
    .insert({ name: email ? `${email.split('@')[0]}'s workspace` : 'Personal workspace' })
    .select('id')
    .single();
  if (workspaceInsert.error) throw workspaceInsert.error;

  const memberInsert = await supabase.from('app_workspace_members').insert({
    workspace_id: workspaceInsert.data.id,
    user_id: userId,
    role: 'owner',
  });
  if (memberInsert.error) throw memberInsert.error;
  return workspaceInsert.data.id;
}

export async function saveProjectForUser(
  user: { id: string; email?: string | null },
  project: {
    id: string;
    name?: string;
    connection?: { supabaseUrl?: string; anonKey?: string };
    accessMode?: string;
    mappings?: unknown[];
    relationMappings?: unknown[];
    contentModel?: unknown;
    mediaBucket?: string;
    revisionsEnabled?: boolean;
    maxRevisions?: number;
    setupCompleted?: boolean;
    mappingConfirmed?: boolean;
    mappingConfirmedAt?: string | null;
  },
) {
  const supabase = serviceClient();
  const workspaceId = await getOrCreateWorkspaceForUser(user.id, user.email ?? '');
  if (!project?.id) throw new Error('Project id is required.');

  if (project.id) {
    try {
      const access = await requireProjectAdmin(user.id, project.id);
      if (access.project.workspace_id !== workspaceId) {
        throw new Error('Project workspace mismatch.');
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message ? error.message : typeof error === 'string' ? error : '';
      if (message && !message.includes('not found')) throw error;
    }
  }

  const payload = {
    id: project.id,
    workspace_id: workspaceId,
    name: String(project.name || '').trim(),
    supabase_url: String(project.connection?.supabaseUrl || '').trim(),
    anon_key: String(project.connection?.anonKey || '').trim(),
    access_mode: String(project.accessMode || 'direct'),
    mappings: Array.isArray(project.mappings) ? project.mappings : [],
    relation_mappings: Array.isArray(project.relationMappings) ? project.relationMappings : [],
    content_model: project.contentModel && typeof project.contentModel === 'object' ? project.contentModel : {},
    media_bucket: String(project.mediaBucket || 'media'),
    revisions_enabled: Boolean(project.revisionsEnabled ?? true),
    max_revisions: Number(project.maxRevisions || 20),
    setup_completed: Boolean(project.setupCompleted),
    mapping_confirmed: Boolean(project.mappingConfirmed),
    mapping_confirmed_at: project.mappingConfirmedAt ? String(project.mappingConfirmedAt) : null,
  };

  let result = await supabase.from('app_projects').upsert(payload).select('*').single();
  if (result.error && (isMissingContentModelColumnError(result.error) || isMissingOptionalProjectColumnError(result.error, 'mapping_confirmed'))) {
    const fallbackPayload = {
      id: payload.id,
      workspace_id: payload.workspace_id,
      name: payload.name,
      supabase_url: payload.supabase_url,
      anon_key: payload.anon_key,
      access_mode: payload.access_mode,
      mappings: payload.mappings,
      relation_mappings: payload.relation_mappings,
      media_bucket: payload.media_bucket,
      revisions_enabled: payload.revisions_enabled,
      max_revisions: payload.max_revisions,
      setup_completed: payload.setup_completed,
    };
    if (!isMissingContentModelColumnError(result.error)) {
      Object.assign(fallbackPayload, {
        content_model: payload.content_model,
      });
    }
    result = await supabase.from('app_projects').upsert(fallbackPayload).select('*').single();
  }
  if (result.error) throw result.error;

  const memberInsert = await supabase.from('app_project_members').upsert({
    project_id: result.data.id,
    user_id: user.id,
    role: 'admin',
  });
  if (memberInsert.error) throw memberInsert.error;

  const secretExists = await supabase
    .from('app_project_secrets')
    .select('project_id')
    .eq('project_id', result.data.id)
    .eq('secret_type', 'postgres_session_pooler')
    .maybeSingle();
  if (secretExists.error && secretExists.error.code !== 'PGRST116') throw secretExists.error;

  return projectRowToApi({ ...result.data, current_user_role: 'admin' }, Boolean(secretExists.data));
}

export async function requireProjectAdmin(userId: string, projectId: string) {
  const access = await loadProjectAccess(userId, projectId);
  if (access.effectiveRole !== 'admin') {
    throw new Error('Only project admins can manage this project.');
  }
  return access;
}

async function upsertProjectSecretRaw(projectId: string, secretType: string, value: string) {
  const supabase = serviceClient();
  const encrypted = encryptSecret(value);
  const result = await supabase.from('app_project_secrets').upsert({
    project_id: projectId,
    secret_type: secretType,
    ciphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    auth_tag: encrypted.authTag,
  });
  if (result.error) throw result.error;
}

async function deleteProjectSecretRaw(projectId: string, secretType: string) {
  const supabase = serviceClient();
  const result = await supabase.from('app_project_secrets').delete().eq('project_id', projectId).eq('secret_type', secretType);
  if (result.error) throw result.error;
}

async function getProjectSecret(projectId: string, secretType: string) {
  const supabase = serviceClient();
  const result = await supabase
    .from('app_project_secrets')
    .select('ciphertext, iv, auth_tag')
    .eq('project_id', projectId)
    .eq('secret_type', secretType)
    .maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) return '';
  return decryptSecret(result.data);
}

async function loadOAuthSession(sessionId: string) {
  const supabase = serviceClient();
  const result = await supabase
    .from('app_oauth_sessions')
    .select('ciphertext, iv, auth_tag, expires_at')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) return null;
  if (new Date(result.data.expires_at).getTime() <= Date.now()) {
    await supabase.from('app_oauth_sessions').delete().eq('session_id', sessionId);
    return null;
  }
  return JSON.parse(decryptSecret(result.data)) as {
    tokens?: {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number | null;
      acquired_at?: number | null;
    };
  };
}

function normalizeManagementOAuthTokens(tokens: {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number | null;
  acquired_at?: number | null;
}) {
  if (!tokens?.access_token || !tokens?.refresh_token) {
    throw new Error('Supabase OAuth session is incomplete.');
  }
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_in: typeof tokens.expires_in === 'number' ? tokens.expires_in : null,
    acquired_at: typeof tokens.acquired_at === 'number' ? tokens.acquired_at : Date.now(),
  };
}

function isManagementOAuthTokenStale(tokens: { access_token: string; expires_in: number | null; acquired_at: number }) {
  if (typeof tokens.expires_in !== 'number') return false;
  const refreshAt = tokens.acquired_at + Math.max(tokens.expires_in - 60, 0) * 1000;
  return Date.now() >= refreshAt;
}

async function refreshManagementOAuthTokens(tokens: { refresh_token: string; access_token: string; expires_in: number | null; acquired_at: number }) {
  const clientId = process.env.SUPABASE_OAUTH_CLIENT_ID || '';
  const clientSecret = process.env.SUPABASE_OAUTH_CLIENT_SECRET || '';
  if (!clientId || !clientSecret) {
    throw new Error('Supabase OAuth is not configured.');
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh_token,
  });

  const tokenResponse = await fetch('https://api.supabase.com/v1/oauth/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
    },
    body,
  });

  const tokenJson = await tokenResponse.json();
  if (!tokenResponse.ok) {
    throw new Error(tokenJson?.error_description || tokenJson?.error || 'OAuth token refresh failed');
  }

  return normalizeManagementOAuthTokens({
    access_token: tokenJson.access_token,
    refresh_token: tokenJson.refresh_token || tokens.refresh_token,
    expires_in: tokenJson.expires_in,
    acquired_at: Date.now(),
  });
}

async function mgmtFetch(pathname: string, accessToken: string) {
  const response = await fetch(`https://api.supabase.com${pathname}`, {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const text = await response.text();
  let data: { message?: string; error_description?: string; error?: string; raw?: string } | Record<string, unknown> | unknown[] | null = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    const objectData = data && !Array.isArray(data) && typeof data === 'object' ? data : null;
    const msg =
      ('message' in (objectData ?? {}) && typeof objectData?.message === 'string' ? objectData.message : '') ||
      ('error_description' in (objectData ?? {}) && typeof objectData?.error_description === 'string' ? objectData.error_description : '') ||
      ('error' in (objectData ?? {}) && typeof objectData?.error === 'string' ? objectData.error : '') ||
      response.statusText;
    throw new Error(`Management API ${pathname} failed (${response.status}): ${msg}`);
  }
  return data;
}

async function getProjectManagementOAuthSession(projectId: string) {
  const raw = await getProjectSecret(projectId, 'supabase_management_oauth');
  if (!raw) return null;
  return JSON.parse(raw) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number | null;
    acquired_at?: number | null;
  };
}

async function setProjectManagementOAuthSession(projectId: string, tokens: {
  access_token: string;
  refresh_token: string;
  expires_in: number | null;
  acquired_at: number;
}) {
  await upsertProjectSecretRaw(projectId, 'supabase_management_oauth', JSON.stringify(tokens));
}

async function ensureProjectManagementOAuthTokens(projectId: string) {
  const stored = await getProjectManagementOAuthSession(projectId);
  if (!stored?.access_token) return null;

  let tokens = normalizeManagementOAuthTokens(stored);
  if (!isManagementOAuthTokenStale(tokens)) {
    return tokens;
  }

  try {
    tokens = await refreshManagementOAuthTokens(tokens);
    await setProjectManagementOAuthSession(projectId, tokens);
    return tokens;
  } catch (error) {
    await deleteProjectSecretRaw(projectId, 'supabase_management_oauth').catch(() => {});
    throw error;
  }
}

async function getBrowserOAuthTokens(sessionId: string | undefined) {
  if (!sessionId) return null;
  const session = await loadOAuthSession(sessionId);
  if (!session?.tokens?.access_token) return null;
  let tokens = normalizeManagementOAuthTokens(session.tokens);
  if (!isManagementOAuthTokenStale(tokens)) {
    return tokens;
  }
  tokens = await refreshManagementOAuthTokens(tokens);
  return tokens;
}

interface SupabaseManagementApiKey {
  name?: string;
  description?: string;
  api_key?: string;
}

function asSupabaseManagementApiKey(value: unknown): SupabaseManagementApiKey | null {
  return value && typeof value === 'object' ? (value as SupabaseManagementApiKey) : null;
}

export async function getManagedSupabaseOAuthSessionForUser(
  userId: string,
  projectId: string,
  opts?: { browserSessionId?: string },
) {
  await requireProjectAdmin(userId, projectId);
  const storedTokens = await ensureProjectManagementOAuthTokens(projectId).catch(() => null);
  const browserTokens = await getBrowserOAuthTokens(opts?.browserSessionId).catch(() => null);
  const tokens = storedTokens ?? browserTokens;
  if (!tokens?.access_token) {
    return { connected: false, projects: [] };
  }
  if (!storedTokens?.access_token && browserTokens?.access_token) {
    await setProjectManagementOAuthSession(projectId, browserTokens).catch(() => {});
  }
  const projects = await mgmtFetch('/v1/projects', tokens.access_token);
  return { connected: true, projects };
}

export async function getManagedSupabaseProjectCredentialsForUser(
  userId: string,
  projectId: string,
  ref: string,
  opts?: { preferBrowserSession?: boolean; browserSessionId?: string },
) {
  await requireProjectAdmin(userId, projectId);
  const browserTokens = opts?.preferBrowserSession ? await getBrowserOAuthTokens(opts.browserSessionId).catch(() => null) : null;
  const storedTokens = await ensureProjectManagementOAuthTokens(projectId).catch(() => null);
  const fallbackBrowserTokens = browserTokens ?? (await getBrowserOAuthTokens(opts?.browserSessionId).catch(() => null));
  const tokens = opts?.preferBrowserSession ? browserTokens ?? storedTokens : storedTokens ?? fallbackBrowserTokens;
  if (!tokens?.access_token) {
    throw new Error('No Supabase account is connected for this project.');
  }

  const tokensToPersist = browserTokens ?? fallbackBrowserTokens;
  if (tokensToPersist?.access_token && ((!storedTokens?.access_token && fallbackBrowserTokens?.access_token) || (opts?.preferBrowserSession && browserTokens?.access_token))) {
    await setProjectManagementOAuthSession(projectId, tokensToPersist);
  }

  const keys = await mgmtFetch(`/v1/projects/${ref}/api-keys?reveal=true`, tokens.access_token);
  const apiKeys = Array.isArray(keys) ? keys.map(asSupabaseManagementApiKey).filter((key): key is SupabaseManagementApiKey => Boolean(key)) : [];
  const anon =
    apiKeys.find((k) => k.name === 'anon')?.api_key ||
    apiKeys.find(
      (k) =>
        String(k.name || '')
          .toLowerCase()
          .includes('publishable'),
    )?.api_key ||
    apiKeys.find(
      (k) =>
        String(k.description || '')
          .toLowerCase()
          .includes('public'),
    )?.api_key;
  if (!anon) {
    throw new Error('Could not find a publishable/anon API key for this project. Check OAuth scopes and project key configuration.');
  }

  return {
    ref,
    supabaseUrl: `https://${ref}.supabase.co`,
    anonKey: anon,
  };
}

export async function disconnectManagedSupabaseOAuthSessionForUser(userId: string, projectId: string) {
  await requireProjectAdmin(userId, projectId);
  await deleteProjectSecretRaw(projectId, 'supabase_management_oauth').catch(() => {});
  return { ok: true };
}

async function getUserEmail(userId: string) {
  const supabase = serviceClient();
  const result = await supabase.auth.admin.getUserById(userId);
  if (result.error || !result.data.user) return '';
  return result.data.user.email ?? '';
}

export async function listProjectUsersForUser(userId: string, projectId: string, appOrigin: string) {
  const { membership, effectiveRole } = await loadProjectAccess(userId, projectId);
  const supabase = serviceClient();
  const members = await supabase
    .from('app_project_members')
    .select('user_id, role, created_at')
    .eq('project_id', projectId)
    .order('created_at', { ascending: true });
  if (members.error) throw members.error;

  const invites = await supabase
    .from('app_project_invites')
    .select('id, email, role, invite_token, status, created_at, expires_at')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });
  if (invites.error) throw invites.error;

  const emails = new Map<string, string>();
  await Promise.all(
    (members.data ?? []).map(async (row) => {
      emails.set(row.user_id, await getUserEmail(row.user_id));
    }),
  );

  return {
    currentUserRole: effectiveRole ?? membership.role,
    members: (members.data ?? []).map((row) => ({
      userId: row.user_id,
      email: emails.get(row.user_id) ?? '',
      role: row.role,
      createdAt: row.created_at,
      isCurrentUser: row.user_id === userId,
    })),
    invites: (invites.data ?? []).map((row) => ({
      id: row.id,
      email: row.email ?? null,
      role: row.role,
      status: row.status,
      inviteLink: `${appOrigin}/invites/${row.invite_token}`,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    })),
  };
}

export async function createProjectInviteForUser(
  user: { id: string },
  projectId: string,
  payload: { email?: string; role?: string },
  appOrigin: string,
) {
  await requireProjectAdmin(user.id, projectId);
  const supabase = serviceClient();
  const email = String(payload?.email || '').trim().toLowerCase() || null;
  const role = normalizeProjectRole(payload?.role, 'reviewer');
  const inviteToken = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const result = await supabase
    .from('app_project_invites')
    .insert({
      project_id: projectId,
      email,
      role,
      invite_token: inviteToken,
      invited_by: user.id,
      expires_at: expiresAt,
      status: 'pending',
    })
    .select('id, email, role, status, created_at, expires_at, invite_token')
    .single();
  if (result.error) throw result.error;

  return {
    id: result.data.id,
    email: result.data.email ?? null,
    role: result.data.role,
    status: result.data.status,
    inviteLink: `${appOrigin}/invites/${result.data.invite_token}`,
    createdAt: result.data.created_at,
    expiresAt: result.data.expires_at,
  };
}

async function ensureNotLastAdmin(projectId: string, userId: string, nextRole: string) {
  const supabase = serviceClient();
  const current = await supabase
    .from('app_project_members')
    .select('role')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();
  if (current.error && current.error.code !== 'PGRST116') throw current.error;
  if (!current.data || current.data.role !== 'admin' || nextRole === 'admin') return;

  const admins = await supabase
    .from('app_project_members')
    .select('user_id', { count: 'exact', head: true })
    .eq('project_id', projectId)
    .eq('role', 'admin');
  if (admins.error) throw admins.error;
  if ((admins.count ?? 0) <= 1) {
    throw new Error('This project needs at least one admin.');
  }
}

export async function updateProjectMemberRoleForUser(userId: string, projectId: string, targetUserId: string, role: string) {
  await requireProjectAdmin(userId, projectId);
  const nextRole = normalizeProjectRole(role, 'reviewer');
  await ensureNotLastAdmin(projectId, targetUserId, nextRole);
  const supabase = serviceClient();
  const result = await supabase
    .from('app_project_members')
    .update({ role: nextRole })
    .eq('project_id', projectId)
    .eq('user_id', targetUserId);
  if (result.error) throw result.error;
}

export async function removeProjectMemberForUser(userId: string, projectId: string, targetUserId: string) {
  await requireProjectAdmin(userId, projectId);
  await ensureNotLastAdmin(projectId, targetUserId, '');
  const supabase = serviceClient();
  const result = await supabase
    .from('app_project_members')
    .delete()
    .eq('project_id', projectId)
    .eq('user_id', targetUserId);
  if (result.error) throw result.error;
}

export async function revokeProjectInviteForUser(userId: string, projectId: string, inviteId: string) {
  await requireProjectAdmin(userId, projectId);
  const supabase = serviceClient();
  const result = await supabase
    .from('app_project_invites')
    .update({ status: 'revoked' })
    .eq('project_id', projectId)
    .eq('id', inviteId);
  if (result.error) throw result.error;
}

export async function getProjectInvitePreview(inviteToken: string) {
  const supabase = serviceClient();
  const invite = await supabase
    .from('app_project_invites')
    .select('id, project_id, email, role, status, expires_at')
    .eq('invite_token', inviteToken)
    .limit(1)
    .maybeSingle();
  if (invite.error && invite.error.code !== 'PGRST116') throw invite.error;
  if (!invite.data) throw new Error('Invite not found.');
  const project = await supabase.from('app_projects').select('id, name').eq('id', invite.data.project_id).limit(1).maybeSingle();
  if (project.error) throw project.error;
  return {
    id: invite.data.id,
    projectId: invite.data.project_id,
    projectName: project.data?.name ?? 'Project',
    email: invite.data.email ?? null,
    role: invite.data.role,
    status: invite.data.status,
    expiresAt: invite.data.expires_at,
  };
}

export async function acceptProjectInviteForUser(user: { id: string; email?: string | null }, inviteToken: string) {
  const invite = await getProjectInvitePreview(inviteToken);
  if (invite.status !== 'pending') throw new Error('This invite is no longer active.');
  if (new Date(invite.expiresAt).getTime() < Date.now()) {
    const supabase = serviceClient();
    await supabase.from('app_project_invites').update({ status: 'expired' }).eq('id', invite.id);
    throw new Error('This invite has expired.');
  }
  if (invite.email && invite.email.toLowerCase() !== String(user.email || '').trim().toLowerCase()) {
    throw new Error(`This invite is for ${invite.email}. Sign in with that email to join.`);
  }
  const supabase = serviceClient();
  const existingMembership = await supabase
    .from('app_project_members')
    .select('role')
    .eq('project_id', invite.projectId)
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();
  if (existingMembership.error && existingMembership.error.code !== 'PGRST116') throw existingMembership.error;
  const nextRole = strongestProjectRole(existingMembership.data?.role ?? null, invite.role);
  const memberUpsert = await supabase.from('app_project_members').upsert({
    project_id: invite.projectId,
    user_id: user.id,
    role: nextRole,
  });
  if (memberUpsert.error) throw memberUpsert.error;
  const inviteUpdate = await supabase
    .from('app_project_invites')
    .update({
      accepted_by: user.id,
      accepted_at: new Date().toISOString(),
      status: 'accepted',
    })
    .eq('id', invite.id);
  if (inviteUpdate.error) throw inviteUpdate.error;
  return {
    projectId: invite.projectId,
    projectName: invite.projectName,
  };
}
