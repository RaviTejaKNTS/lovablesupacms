import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const pgPools = new Map();
const projectRoles = new Set(['reviewer', 'author', 'editor', 'admin']);
const projectRoleRank = {
  reviewer: 1,
  author: 2,
  editor: 3,
  admin: 4,
};

function loadDotEnv() {
  const envPath = path.join(root, '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!(key in process.env)) process.env[key] = value;
  }
}

function getErrorMessage(error, fallback) {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object') {
    const maybe = error;
    const parts = [maybe.message, maybe.details, maybe.hint].filter(Boolean);
    if (parts.length > 0) return parts.join(' | ');
  }
  if (typeof error === 'string' && error.trim()) return error;
  return fallback;
}

function base64Url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sha256base64url(value) {
  return base64Url(crypto.createHash('sha256').update(value).digest());
}

function parseTableRef(tableRef) {
  const trimmed = String(tableRef || '').trim();
  if (!trimmed) return { table: '' };
  const parts = trimmed.split('.');
  if (parts.length >= 2) return { schema: parts[0], table: parts.slice(1).join('.') };
  return { table: trimmed };
}

function quoteIdent(identifier) {
  return `"${String(identifier || '').replace(/"/g, '""')}"`;
}

function qualifyTable(tableRef) {
  const { schema, table } = parseTableRef(tableRef);
  if (!table) throw new Error('Table name is required.');
  return schema ? `${quoteIdent(schema)}.${quoteIdent(table)}` : quoteIdent(table);
}

function resolveArticlesTable(mappings) {
  const usable = (mappings ?? []).filter((mapping) => mapping?.table && mapping?.column);
  if (usable.length === 0 || usable.every((mapping) => String(mapping.table).trim() === 'cms_articles')) {
    throw new Error('Article mappings are not configured yet.');
  }
  const title = mappings.find((m) => m.cmsField === 'title' && m.table && m.column);
  if (!title) throw new Error('Could not resolve mapped articles table.');
  return title.table;
}

function mappedColumn(mappings, cmsField, fallback) {
  return mappings.find((m) => m.cmsField === cmsField && m.column)?.column ?? fallback;
}

function mapRowToArticle(row, mappings) {
  const result = {};
  for (const mapping of mappings.filter((m) => m.table && m.column)) {
    result[mapping.cmsField] = row[mapping.column];
  }
  return result;
}

function mapArticleToRow(article, mappings) {
  const row = {};
  for (const mapping of mappings.filter((m) => m.table && m.column)) {
    if (article[mapping.cmsField] !== undefined) {
      row[mapping.column] = article[mapping.cmsField];
    }
  }
  return row;
}

function normalizePgValue(value) {
  if (value === undefined) return null;
  return value;
}

function normalizeProjectRole(role, fallback = 'reviewer') {
  const value = String(role || '').trim().toLowerCase();
  return projectRoles.has(value) ? value : fallback;
}

function strongestProjectRole(a, b) {
  const left = normalizeProjectRole(a, 'reviewer');
  const right = normalizeProjectRole(b, 'reviewer');
  return projectRoleRank[left] >= projectRoleRank[right] ? left : right;
}

async function getContentClient(project) {
  if (project.accessMode === 'proxy') {
    if (!project.proxyServiceRoleKey) throw new Error('Service Role key required for proxy mode.');
    return createClient(project.connection.supabaseUrl, project.proxyServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  if (project.accessMode === 'jwt') {
    if (!project.jwtAccessToken) throw new Error('JWT access token required for JWT mode.');
    return createClient(project.connection.supabaseUrl, project.connection.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: {
          Authorization: `Bearer ${project.jwtAccessToken}`,
          apikey: project.connection.anonKey,
        },
      },
    });
  }

  if (project.accessMode === 'auth') {
    const session = await ensureProjectAuthSession(project);
    return createClient(project.connection.supabaseUrl, project.connection.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          apikey: project.connection.anonKey,
        },
      },
    });
  }

  throw new Error(`Content proxy does not support access mode '${project.accessMode}'.`);
}

async function getStorageClient(project) {
  if (project.accessMode === 'auth') {
    return getContentClient(project);
  }
  return createProjectAnonClient(project);
}

function fromMappedTable(client, tableRef) {
  const { schema, table } = parseTableRef(tableRef);
  if (schema) return client.schema(schema).from(table);
  return client.from(table);
}

async function listSchemaColumnsFromPostgres(project) {
  const pool = getPostgresPool(project);
  const result = await pool.query(`
    select
      c.table_schema,
      c.table_name,
      c.column_name,
      c.data_type,
      c.udt_name,
      c.is_nullable
    from information_schema.columns c
    where c.table_schema not in ('pg_catalog', 'information_schema')
    order by c.table_schema, c.table_name, c.ordinal_position
  `);

  return result.rows.map((row) => {
    const schema = row.table_schema;
    const tableName = row.table_name;
    const isPublic = schema === 'public';
    return {
      schema,
      table: isPublic ? tableName : `${schema}.${tableName}`,
      column: row.column_name,
      dataType: row.data_type === 'ARRAY' ? row.udt_name : row.data_type,
      nullable: row.is_nullable === 'YES',
    };
  });
}

async function testContentConnection(project) {
  if (!Array.isArray(project.mappings) || project.mappings.length === 0 || project.mappings.every((mapping) => String(mapping?.table || '').trim() === 'cms_articles')) {
    return;
  }
  if (project.accessMode === 'postgres') {
    const pool = getPostgresPool(project);
    await pool.query('select 1');
    return;
  }

  const client = await getContentClient(project);
  const table = resolveArticlesTable(project.mappings ?? []);
  const { error } = await fromMappedTable(client, table).select('*').limit(1);
  if (error) throw error;
}

async function listArticlesViaPostgres(project, search) {
  const pool = getPostgresPool(project);
  const table = resolveArticlesTable(project.mappings);
  const title = mappedColumn(project.mappings, 'title', 'title');
  const slug = mappedColumn(project.mappings, 'slug', 'slug');
  const updatedAt = mappedColumn(project.mappings, 'updated_at', '');
  const params = [];
  const where = [];
  const searchValue = String(search || '').trim();

  if (searchValue) {
    params.push(`%${searchValue}%`);
    where.push(`(${quoteIdent(title)}::text ilike $${params.length} or ${quoteIdent(slug)}::text ilike $${params.length})`);
  }

  const sql = [
    `select * from ${qualifyTable(table)}`,
    where.length > 0 ? `where ${where.join(' and ')}` : '',
    updatedAt ? `order by ${quoteIdent(updatedAt)} desc nulls last` : '',
    'limit 50',
  ]
    .filter(Boolean)
    .join(' ');

  const result = await pool.query(sql, params);
  return result.rows.map((row) => mapRowToArticle(row, project.mappings));
}

async function listRowsViaPostgres(project, tableRef, columns, limit = 100, inFilter) {
  const pool = getPostgresPool(project);
  const selected = Array.from(new Set((columns ?? []).map((column) => String(column || '').trim()).filter(Boolean)));
  if (selected.length === 0) return [];

  const params = [];
  const where = [];
  if (inFilter?.column && Array.isArray(inFilter.values) && inFilter.values.length > 0) {
    params.push(inFilter.values);
    where.push(`${quoteIdent(inFilter.column)} = any($${params.length})`);
  }

  params.push(Math.max(1, Math.min(Number(limit || 100), 500)));
  const sql = [
    `select ${selected.map((column) => quoteIdent(column)).join(', ')} from ${qualifyTable(tableRef)}`,
    where.length > 0 ? `where ${where.join(' and ')}` : '',
    `limit $${params.length}`,
  ]
    .filter(Boolean)
    .join(' ');

  const result = await pool.query(sql, params);
  return result.rows;
}

async function listRowsViaContentClient(project, tableRef, columns, limit = 100, inFilter) {
  const client = await getContentClient(project);
  const selected = Array.from(new Set((columns ?? []).map((column) => String(column || '').trim()).filter(Boolean)));
  if (selected.length === 0) return [];

  let query = fromMappedTable(client, tableRef).select(selected.join(',')).limit(Math.max(1, Math.min(Number(limit || 100), 500)));
  if (inFilter?.column && Array.isArray(inFilter.values) && inFilter.values.length > 0) {
    query = query.in(String(inFilter.column || '').trim(), inFilter.values.map((value) => String(value)));
  }
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

async function getArticleViaPostgres(project, id) {
  const pool = getPostgresPool(project);
  const table = resolveArticlesTable(project.mappings);
  const idColumn = mappedColumn(project.mappings, 'id', 'id');
  const result = await pool.query(
    `select * from ${qualifyTable(table)} where ${quoteIdent(idColumn)} = $1 limit 1`,
    [id],
  );
  if (result.rows.length === 0) throw new Error('Article not found.');
  return mapRowToArticle(result.rows[0], project.mappings);
}

async function upsertArticleViaPostgres(project, article) {
  const pool = getPostgresPool(project);
  const table = resolveArticlesTable(project.mappings);
  const idColumn = mappedColumn(project.mappings, 'id', 'id');
  const row = mapArticleToRow(article, project.mappings);
  const hasId = row[idColumn] !== undefined && row[idColumn] !== null && String(row[idColumn]).trim() !== '';
  const entries = Object.entries(row);

  if (entries.length === 0) {
    throw new Error('No mapped article fields were provided.');
  }

  if (!hasId) {
    const columns = entries.map(([column]) => quoteIdent(column));
    const params = entries.map(([, value]) => normalizePgValue(value));
    const placeholders = entries.map((_, idx) => `$${idx + 1}`);
    const result = await pool.query(
      `insert into ${qualifyTable(table)} (${columns.join(', ')}) values (${placeholders.join(', ')}) returning *`,
      params,
    );
    return mapRowToArticle(result.rows[0], project.mappings);
  }

  const columns = entries.map(([column]) => quoteIdent(column));
  const params = entries.map(([, value]) => normalizePgValue(value));
  const placeholders = entries.map((_, idx) => `$${idx + 1}`);
  const updateEntries = entries.filter(([column]) => column !== idColumn);
  const updateSql =
    updateEntries.length > 0
      ? updateEntries.map(([column]) => `${quoteIdent(column)} = excluded.${quoteIdent(column)}`).join(', ')
      : `${quoteIdent(idColumn)} = excluded.${quoteIdent(idColumn)}`;

  const result = await pool.query(
    [
      `insert into ${qualifyTable(table)} (${columns.join(', ')})`,
      `values (${placeholders.join(', ')})`,
      `on conflict (${quoteIdent(idColumn)}) do update set ${updateSql}`,
      'returning *',
    ].join(' '),
    params,
  );
  return mapRowToArticle(result.rows[0], project.mappings);
}

async function patchArticleViaPostgres(project, id, patch) {
  const pool = getPostgresPool(project);
  const table = resolveArticlesTable(project.mappings);
  const idColumn = mappedColumn(project.mappings, 'id', 'id');
  const row = mapArticleToRow(patch, project.mappings);
  const entries = Object.entries(row);

  if (entries.length === 0) {
    throw new Error('No mapped patch fields were provided.');
  }

  const params = entries.map(([, value]) => normalizePgValue(value));
  params.push(id);
  const setSql = entries.map(([column], idx) => `${quoteIdent(column)} = $${idx + 1}`).join(', ');
  const result = await pool.query(
    `update ${qualifyTable(table)} set ${setSql} where ${quoteIdent(idColumn)} = $${params.length} returning *`,
    params,
  );
  if (result.rows.length === 0) throw new Error('Article not found.');
  return mapRowToArticle(result.rows[0], project.mappings);
}

async function deleteArticleViaPostgres(project, id) {
  const pool = getPostgresPool(project);
  const table = resolveArticlesTable(project.mappings);
  const idColumn = mappedColumn(project.mappings, 'id', 'id');
  await pool.query(`delete from ${qualifyTable(table)} where ${quoteIdent(idColumn)} = $1`, [id]);
}

async function checkSlugViaPostgres(project, slugValue, currentId) {
  const pool = getPostgresPool(project);
  const table = resolveArticlesTable(project.mappings);
  const slugColumn = mappedColumn(project.mappings, 'slug', 'slug');
  const idColumn = mappedColumn(project.mappings, 'id', 'id');
  const params = [slugValue];
  const where = [`${quoteIdent(slugColumn)} = $1`];
  if (currentId) {
    params.push(currentId);
    where.push(`${quoteIdent(idColumn)} <> $2`);
  }
  const result = await pool.query(
    `select 1 from ${qualifyTable(table)} where ${where.join(' and ')} limit 1`,
    params,
  );
  return result.rows.length === 0;
}

loadDotEnv();

const app = express();
const port = Number(process.env.API_PORT || 8787);
const frontendOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:3000';
const appSupabaseUrl = process.env.APP_SUPABASE_URL || '';
const appSupabaseServiceRoleKey = process.env.APP_SUPABASE_SERVICE_ROLE_KEY || '';
const appSupabase = appSupabaseUrl && appSupabaseServiceRoleKey
  ? createClient(appSupabaseUrl, appSupabaseServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

const clientId = process.env.SUPABASE_OAUTH_CLIENT_ID || '';
const clientSecret = process.env.SUPABASE_OAUTH_CLIENT_SECRET || '';
const redirectUri =
  process.env.SUPABASE_OAUTH_REDIRECT_URI || `http://localhost:${port}/api/supabase/oauth/callback`;
const oauthSessionMaxAgeMs = 1000 * 60 * 60 * 24 * 30;
const cookieSecure = frontendOrigin.startsWith('https://') || process.env.NODE_ENV === 'production';
const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: cookieSecure,
  path: '/',
  maxAge: oauthSessionMaxAgeMs,
};

app.use(cors({ origin: frontendOrigin, credentials: true }));
app.use(cookieParser());
app.use(express.json());

function requireAppSupabase() {
  if (!appSupabase) {
    throw new Error('App Supabase is not configured. Set APP_SUPABASE_URL and APP_SUPABASE_SERVICE_ROLE_KEY.');
  }
  return appSupabase;
}

function getEncryptionKeyBuffer() {
  const raw = process.env.APP_SECRETS_ENCRYPTION_KEY || '';
  if (!raw) throw new Error('APP_SECRETS_ENCRYPTION_KEY is required.');
  const trimmed = raw.trim();
  const asHex = /^[0-9a-fA-F]{64}$/.test(trimmed) ? Buffer.from(trimmed, 'hex') : null;
  const asBase64 = !asHex ? (() => {
    try {
      return Buffer.from(trimmed, 'base64');
    } catch {
      return null;
    }
  })() : null;
  const key = asHex ?? (asBase64?.length === 32 ? asBase64 : Buffer.from(trimmed, 'utf8'));
  if (key.length !== 32) {
    throw new Error('APP_SECRETS_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  }
  return key;
}

function encryptSecret(value) {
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

function decryptSecret(secretRow) {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKeyBuffer(),
    Buffer.from(secretRow.iv, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(secretRow.auth_tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(secretRow.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

async function saveOAuthSession(sessionId, payload, expiresAt = new Date(Date.now() + oauthSessionMaxAgeMs).toISOString()) {
  const supabase = requireAppSupabase();
  const encrypted = encryptSecret(JSON.stringify(payload));
  const result = await supabase.from('app_oauth_sessions').upsert({
    session_id: sessionId,
    ciphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    auth_tag: encrypted.authTag,
    expires_at: expiresAt,
  });
  if (result.error) throw result.error;
}

async function loadOAuthSession(sessionId) {
  const supabase = requireAppSupabase();
  const result = await supabase
    .from('app_oauth_sessions')
    .select('ciphertext, iv, auth_tag, expires_at')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) return null;
  if (new Date(result.data.expires_at).getTime() <= Date.now()) {
    await deleteOAuthSession(sessionId);
    return null;
  }
  return JSON.parse(decryptSecret(result.data));
}

async function deleteOAuthSession(sessionId) {
  const supabase = requireAppSupabase();
  const result = await supabase.from('app_oauth_sessions').delete().eq('session_id', sessionId);
  if (result.error) throw result.error;
}

function normalizeManagementOAuthTokens(tokens) {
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

function isManagementOAuthTokenStale(tokens) {
  if (!tokens?.access_token) return true;
  if (typeof tokens.expires_in !== 'number' || !tokens.acquired_at) return false;
  const refreshAt = tokens.acquired_at + Math.max(tokens.expires_in - 60, 0) * 1000;
  return Date.now() >= refreshAt;
}

async function refreshManagementOAuthTokens(tokens) {
  if (!tokens?.refresh_token) {
    throw new Error('Supabase OAuth refresh token is missing.');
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

async function ensureOAuthSessionTokens(sessionId, session) {
  if (!session?.tokens?.access_token) return null;

  let tokens = normalizeManagementOAuthTokens(session.tokens);
  if (!isManagementOAuthTokenStale(tokens)) {
    return tokens;
  }

  tokens = await refreshManagementOAuthTokens(tokens);
  await saveOAuthSession(sessionId, {
    ...session,
    tokens,
  });
  return tokens;
}

async function requireAppUser(req) {
  const authorization = String(req.headers.authorization || '');
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!token) throw new Error('Missing app auth bearer token.');
  const supabase = requireAppSupabase();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) throw new Error('Invalid app auth token.');
  return data.user;
}

async function getOrCreateWorkspaceForUser(userId, email) {
  const supabase = requireAppSupabase();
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
  const workspaceId = workspaceInsert.data.id;

  const memberInsert = await supabase.from('app_workspace_members').insert({
    workspace_id: workspaceId,
    user_id: userId,
    role: 'owner',
  });
  if (memberInsert.error) throw memberInsert.error;
  return workspaceId;
}

function projectRowToApi(row, postgresConfigured) {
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
    proxyServiceRoleKey: undefined,
    jwtAccessToken: undefined,
    postgresConfigured,
    mappings: Array.isArray(row.mappings) ? row.mappings : [],
    relationMappings: Array.isArray(row.relation_mappings) ? row.relation_mappings : [],
    mediaBucket: row.media_bucket,
    revisionsEnabled: row.revisions_enabled,
    maxRevisions: row.max_revisions,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function bootstrapLegacyProjectMembership(userId, projectRow) {
  const supabase = requireAppSupabase();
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
  if (!workspaceMembership.data || !['owner', 'admin'].includes(workspaceMembership.data.role)) {
    return null;
  }

  const upsert = await supabase.from('app_project_members').upsert({
    project_id: projectRow.id,
    user_id: userId,
    role: 'admin',
  });
  if (upsert.error) throw upsert.error;
  return {
    project_id: projectRow.id,
    user_id: userId,
    role: 'admin',
    created_at: new Date().toISOString(),
  };
}

async function getWorkspaceMembershipRole(userId, workspaceId) {
  const supabase = requireAppSupabase();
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

async function ensureProjectAdminSafety(userId, projectRow, currentRole) {
  const supabase = requireAppSupabase();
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

  const upsert = await supabase.from('app_project_members').upsert({
    project_id: projectRow.id,
    user_id: userId,
    role: 'admin',
  });
  if (upsert.error) throw upsert.error;
  return 'admin';
}

async function loadProjectAccess(userId, projectId) {
  const supabase = requireAppSupabase();
  const projectResult = await supabase.from('app_projects').select('*').eq('id', projectId).maybeSingle();
  if (projectResult.error) throw projectResult.error;
  if (!projectResult.data) throw new Error('Project not found or access denied.');
  let membership = await supabase
    .from('app_project_members')
    .select('project_id, user_id, role, created_at')
    .eq('project_id', projectResult.data.id)
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();
  if (membership.error && membership.error.code !== 'PGRST116') throw membership.error;
  if (!membership.data) {
    const bootstrapped = await bootstrapLegacyProjectMembership(userId, projectResult.data);
    if (bootstrapped) {
      membership = { data: bootstrapped, error: null };
    }
  }
  if (!membership.data) throw new Error('Project not found or access denied.');
  const effectiveRole = await ensureProjectAdminSafety(userId, projectResult.data, membership.data.role);
  return {
    project: {
      ...projectResult.data,
      current_user_role: effectiveRole ?? membership.data.role,
    },
    membership: membership.data,
    effectiveRole: effectiveRole ?? membership.data.role,
  };
}

async function assertProjectAccess(userId, projectId) {
  const access = await loadProjectAccess(userId, projectId);
  return access.project;
}

async function requireProjectAdmin(userId, projectId) {
  const access = await loadProjectAccess(userId, projectId);
  if (access.effectiveRole !== 'admin') {
    throw new Error('Only project admins can manage this project.');
  }
  return access;
}

async function bootstrapLegacyProjectsForUser(userId) {
  const supabase = requireAppSupabase();
  const workspaceMemberships = await supabase
    .from('app_workspace_members')
    .select('workspace_id, role')
    .eq('user_id', userId)
    .in('role', ['owner', 'admin']);
  if (workspaceMemberships.error) throw workspaceMemberships.error;
  const workspaceIds = (workspaceMemberships.data ?? []).map((row) => row.workspace_id);
  if (workspaceIds.length === 0) return;
  const projects = await supabase.from('app_projects').select('id, workspace_id').in('workspace_id', workspaceIds);
  if (projects.error) throw projects.error;
  if (!projects.data?.length) return;
  const projectIds = projects.data.map((row) => row.id);
  const memberRows = await supabase.from('app_project_members').select('project_id').in('project_id', projectIds);
  if (memberRows.error) throw memberRows.error;
  const memberProjectIds = new Set((memberRows.data ?? []).map((row) => row.project_id));
  const missingProjects = projects.data.filter((row) => !memberProjectIds.has(row.id));
  if (missingProjects.length === 0) return;
  const inserts = missingProjects.map((row) => ({
    project_id: row.id,
    user_id: userId,
    role: 'admin',
  }));
  const insert = await supabase.from('app_project_members').upsert(inserts);
  if (insert.error) throw insert.error;
}

async function listProjectsForUser(userId) {
  const supabase = requireAppSupabase();
  await bootstrapLegacyProjectsForUser(userId);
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
  const secretMap = new Set();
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

async function saveProjectForUser(user, project) {
  const supabase = requireAppSupabase();
  const workspaceId = await getOrCreateWorkspaceForUser(user.id, user.email ?? '');
  if (!project?.id) throw new Error('Project id is required.');

  if (project.id) {
    try {
      const access = await requireProjectAdmin(user.id, project.id);
      if (access.project.workspace_id !== workspaceId) {
        throw new Error('Project workspace mismatch.');
      }
    } catch (error) {
      const message = getErrorMessage(error, '');
      if (message && !message.includes('not found')) throw error;
    }
  }

  const payload = {
    id: project.id,
    workspace_id: workspaceId,
    name: String(project.name || '').trim(),
    supabase_url: String(project.connection?.supabaseUrl || '').trim(),
    anon_key: String(project.connection?.anonKey || '').trim(),
    access_mode: project.accessMode,
    mappings: Array.isArray(project.mappings) ? project.mappings : [],
    relation_mappings: Array.isArray(project.relationMappings) ? project.relationMappings : [],
    media_bucket: String(project.mediaBucket || 'media'),
    revisions_enabled: Boolean(project.revisionsEnabled),
    max_revisions: Number(project.maxRevisions || 20),
    setup_completed: Boolean(project.setupCompleted),
  };

  const result = await supabase.from('app_projects').upsert(payload).select('*').single();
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

async function deleteProjectForUser(userId, projectId) {
  if (!projectId) throw new Error('Project id is required.');
  const { project: row } = await requireProjectAdmin(userId, projectId);
  const supabase = requireAppSupabase();
  const result = await supabase.from('app_projects').delete().eq('id', projectId);
  if (result.error) throw result.error;
}

async function upsertProjectSecretRaw(projectId, secretType, value) {
  const supabase = requireAppSupabase();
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

async function saveProjectSecret(userId, projectId, secretType, value) {
  await requireProjectAdmin(userId, projectId);
  await upsertProjectSecretRaw(projectId, secretType, value);
}

async function deleteProjectSecretRaw(projectId, secretType) {
  const supabase = requireAppSupabase();
  const result = await supabase.from('app_project_secrets').delete().eq('project_id', projectId).eq('secret_type', secretType);
  if (result.error) throw result.error;
}

async function deleteProjectSecret(userId, projectId, secretType) {
  await requireProjectAdmin(userId, projectId);
  await deleteProjectSecretRaw(projectId, secretType);
}

async function getProjectSecret(projectId, secretType) {
  const supabase = requireAppSupabase();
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

async function getProjectManagementOAuthSession(projectId) {
  const raw = await getProjectSecret(projectId, 'supabase_management_oauth');
  if (!raw) return null;
  return JSON.parse(raw);
}

async function setProjectManagementOAuthSession(projectId, tokens) {
  await upsertProjectSecretRaw(projectId, 'supabase_management_oauth', JSON.stringify(tokens));
}

async function deleteProjectManagementOAuthSession(projectId) {
  await deleteProjectSecretRaw(projectId, 'supabase_management_oauth');
}

async function ensureProjectManagementOAuthTokens(projectId) {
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
    await deleteProjectManagementOAuthSession(projectId).catch(() => {});
    throw error;
  }
}

function normalizeAuthSession(session) {
  if (!session?.access_token || !session?.refresh_token) {
    throw new Error('Supabase Auth session is incomplete.');
  }
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at ?? null,
    expires_in: session.expires_in ?? null,
    user: session.user
      ? {
          id: session.user.id ?? null,
          email: session.user.email ?? null,
        }
      : null,
  };
}

async function getProjectAuthSession(projectId) {
  const raw = await getProjectSecret(projectId, 'supabase_auth_session');
  if (!raw) return null;
  return JSON.parse(raw);
}

function createProjectAnonClient(project) {
  return createClient(project.connection.supabaseUrl, project.connection.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function ensureProjectAuthSession(project) {
  const stored = project._supabaseAuthSession ?? (await getProjectAuthSession(project.id));
  if (!stored?.access_token || !stored?.refresh_token) {
    throw new Error('No Supabase Auth user is connected for this project.');
  }
  const client = createProjectAnonClient(project);
  const { data, error } = await client.auth.setSession({
    access_token: stored.access_token,
    refresh_token: stored.refresh_token,
  });
  if (error || !data.session) {
    await deleteProjectSecretRaw(project.id, 'supabase_auth_session').catch(() => {});
    throw new Error('The saved Supabase Auth session is no longer valid. Reconnect the project user.');
  }
  const normalized = normalizeAuthSession(data.session);
  project._supabaseAuthSession = normalized;
  await upsertProjectSecretRaw(project.id, 'supabase_auth_session', JSON.stringify(normalized));
  return normalized;
}

async function loadManagedProject(userId, projectId) {
  const row = await assertProjectAccess(userId, projectId);
  const postgresConnectionString = await getProjectSecret(projectId, 'postgres_session_pooler');
  const supabaseAuthSession = await getProjectAuthSession(projectId);
  return {
    ...projectRowToApi(row, Boolean(postgresConnectionString)),
    proxyServiceRoleKey: '',
    jwtAccessToken: '',
    _postgresConnectionString: postgresConnectionString,
    _supabaseAuthSession: supabaseAuthSession,
  };
}

async function getUserEmail(userId) {
  const supabase = requireAppSupabase();
  const result = await supabase.auth.admin.getUserById(userId);
  if (result.error || !result.data.user) return '';
  return result.data.user.email ?? '';
}

async function listProjectUsersForUser(userId, projectId, appOrigin) {
  const { project, membership } = await loadProjectAccess(userId, projectId);
  const supabase = requireAppSupabase();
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

  const emails = new Map();
  await Promise.all(
    (members.data ?? []).map(async (row) => {
      emails.set(row.user_id, await getUserEmail(row.user_id));
    }),
  );

  return {
    currentUserRole: membership.role,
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

async function ensureNotLastAdmin(projectId, userId, nextRole) {
  const supabase = requireAppSupabase();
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

async function createProjectInviteForUser(user, projectId, payload, appOrigin) {
  await requireProjectAdmin(user.id, projectId);
  const supabase = requireAppSupabase();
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

async function updateProjectMemberRoleForUser(userId, projectId, targetUserId, role) {
  await requireProjectAdmin(userId, projectId);
  const nextRole = normalizeProjectRole(role, 'reviewer');
  await ensureNotLastAdmin(projectId, targetUserId, nextRole);
  const supabase = requireAppSupabase();
  const result = await supabase
    .from('app_project_members')
    .update({ role: nextRole })
    .eq('project_id', projectId)
    .eq('user_id', targetUserId);
  if (result.error) throw result.error;
}

async function removeProjectMemberForUser(userId, projectId, targetUserId) {
  await requireProjectAdmin(userId, projectId);
  await ensureNotLastAdmin(projectId, targetUserId, '');
  const supabase = requireAppSupabase();
  const result = await supabase
    .from('app_project_members')
    .delete()
    .eq('project_id', projectId)
    .eq('user_id', targetUserId);
  if (result.error) throw result.error;
}

async function revokeProjectInviteForUser(userId, projectId, inviteId) {
  await requireProjectAdmin(userId, projectId);
  const supabase = requireAppSupabase();
  const result = await supabase
    .from('app_project_invites')
    .update({ status: 'revoked' })
    .eq('project_id', projectId)
    .eq('id', inviteId);
  if (result.error) throw result.error;
}

async function getProjectInvitePreview(inviteToken) {
  const supabase = requireAppSupabase();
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

async function acceptProjectInviteForUser(user, inviteToken) {
  const invite = await getProjectInvitePreview(inviteToken);
  if (invite.status !== 'pending') {
    throw new Error('This invite is no longer active.');
  }
  if (new Date(invite.expiresAt).getTime() < Date.now()) {
    const supabase = requireAppSupabase();
    await supabase.from('app_project_invites').update({ status: 'expired' }).eq('id', invite.id);
    throw new Error('This invite has expired.');
  }
  if (invite.email && invite.email.toLowerCase() !== String(user.email || '').trim().toLowerCase()) {
    throw new Error(`This invite is for ${invite.email}. Sign in with that email to join.`);
  }

  const supabase = requireAppSupabase();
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

function getPostgresConnectionString(project) {
  if (!project?._postgresConnectionString) {
    throw new Error('No Postgres connection string is saved for this project. Add the session pooler string in settings.');
  }
  return project._postgresConnectionString;
}

function getPostgresPool(project) {
  const connectionString = getPostgresConnectionString(project);
  const existing = pgPools.get(project.id);
  if (existing?.connectionString === connectionString) return existing.pool;
  if (existing) existing.pool.end().catch(() => {});
  const pool = new Pool({ connectionString });
  pgPools.set(project.id, { connectionString, pool });
  return pool;
}

async function getOrCreateSession(req, res) {
  let sid = req.cookies.cms_sid;
  let session = sid ? await loadOAuthSession(sid) : null;
  if (!sid || !session) {
    sid = crypto.randomUUID();
    session = { createdAt: Date.now() };
    await saveOAuthSession(sid, session);
    res.cookie('cms_sid', sid, cookieOptions);
  }
  return { sid, session };
}

function requireOAuthConfig(res) {
  if (!clientId || !clientSecret) {
    res.status(500).json({
      error: 'Supabase OAuth is not configured. Set SUPABASE_OAUTH_CLIENT_ID and SUPABASE_OAUTH_CLIENT_SECRET.',
    });
    return false;
  }
  return true;
}

async function mgmtFetch(pathname, accessToken, init = {}) {
  const response = await fetch(`https://api.supabase.com${pathname}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers || {}),
    },
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    const msg = data?.message || data?.error_description || data?.error || response.statusText;
    throw new Error(`Management API ${pathname} failed (${response.status}): ${msg}`);
  }
  return data;
}

app.get('/api/supabase/oauth/start', async (req, res) => {
  if (!requireOAuthConfig(res)) return;
  try {
    const { sid, session } = await getOrCreateSession(req, res);

    const state = crypto.randomUUID();
    const codeVerifier = base64Url(crypto.randomBytes(32));
    const codeChallenge = sha256base64url(codeVerifier);
    const returnTo = typeof req.query.return_to === 'string' ? req.query.return_to : '/projects';

    await saveOAuthSession(sid, {
      ...session,
      oauthState: state,
      codeVerifier,
      returnTo,
    });

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    res.redirect(`https://api.supabase.com/v1/oauth/authorize?${params.toString()}`);
  } catch (error) {
    res.status(500).json({ error: getErrorMessage(error, 'Could not start OAuth session') });
  }
});

app.get('/api/supabase/oauth/callback', async (req, res) => {
  if (!requireOAuthConfig(res)) return;
  const { sid, session } = await getOrCreateSession(req, res);
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  if (!code || !state || !session?.oauthState || !session?.codeVerifier || state !== session.oauthState) {
    return res.status(400).send('Invalid OAuth callback state. Please retry connection.');
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: session.codeVerifier,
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
    return res.status(400).send(tokenJson?.error_description || tokenJson?.error || 'OAuth token exchange failed');
  }

  await saveOAuthSession(sid, {
    ...session,
    oauthState: undefined,
    codeVerifier: undefined,
    tokens: {
      access_token: tokenJson.access_token,
      refresh_token: tokenJson.refresh_token,
      expires_in: tokenJson.expires_in,
      acquired_at: Date.now(),
    },
  });

  const returnTo = session?.returnTo || '/projects';
  res.redirect(`${frontendOrigin}${returnTo}?connected=supabase`);
});

app.post('/api/supabase/oauth/disconnect', async (req, res) => {
  const sid = req.cookies.cms_sid;
  try {
    if (sid) {
      await deleteOAuthSession(sid);
    }
    res.clearCookie('cms_sid', { path: '/', httpOnly: true, sameSite: 'lax', secure: cookieSecure });
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not disconnect OAuth session') });
  }
});

app.get('/api/supabase/oauth/session', async (req, res) => {
  const sid = req.cookies.cms_sid;
  if (!sid) {
    return res.json({ connected: false });
  }

  const session = await loadOAuthSession(sid);
  const tokens = session ? await ensureOAuthSessionTokens(sid, session).catch(() => null) : null;
  if (!tokens?.access_token) {
    return res.json({ connected: false });
  }

  try {
    const projects = await mgmtFetch('/v1/projects', tokens.access_token);
    return res.json({ connected: true, projects });
  } catch (error) {
    return res.status(401).json({ connected: false, error: getErrorMessage(error, 'Session invalid') });
  }
});

app.get('/api/supabase/oauth/projects', async (req, res) => {
  const sid = req.cookies.cms_sid;
  const session = sid ? await loadOAuthSession(sid) : null;
  const tokens = session ? await ensureOAuthSessionTokens(sid, session).catch(() => null) : null;
  if (!tokens?.access_token) {
    return res.status(401).json({ error: 'Not connected' });
  }

  try {
    const projects = await mgmtFetch('/v1/projects', tokens.access_token);
    res.json(projects);
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not load projects') });
  }
});

app.get('/api/supabase/oauth/projects/:ref/credentials', async (req, res) => {
  const sid = req.cookies.cms_sid;
  const session = sid ? await loadOAuthSession(sid) : null;
  const tokens = session ? await ensureOAuthSessionTokens(sid, session).catch(() => null) : null;
  if (!tokens?.access_token) {
    return res.status(401).json({ error: 'Not connected' });
  }

  const ref = req.params.ref;

  try {
    const keys = await mgmtFetch(`/v1/projects/${ref}/api-keys?reveal=true`, tokens.access_token);
    const anon =
      keys.find((k) => k?.name === 'anon')?.api_key ||
      keys.find((k) => String(k?.name || '').toLowerCase().includes('publishable'))?.api_key ||
      keys.find((k) => String(k?.description || '').toLowerCase().includes('public'))?.api_key;

    if (!anon) {
      return res.status(400).json({
        error: 'Could not find a publishable/anon API key for this project. Check OAuth scopes and project key configuration.',
      });
    }

    res.json({
      ref,
      supabaseUrl: `https://${ref}.supabase.co`,
      anonKey: anon,
    });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not load project credentials') });
  }
});

app.get('/api/app/projects/:id/supabase-oauth/session', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const projectId = String(req.params.id || '').trim();
    if (!projectId) throw new Error('Project id is required.');
    await assertProjectAccess(user.id, projectId);

    const storedTokens = await ensureProjectManagementOAuthTokens(projectId).catch(() => null);
    const sid = req.cookies.cms_sid;
    const browserSession = sid ? await loadOAuthSession(sid) : null;
    const browserTokens = sid && browserSession ? await ensureOAuthSessionTokens(sid, browserSession).catch(() => null) : null;
    const tokens = storedTokens ?? browserTokens;
    if (!tokens?.access_token) {
      return res.json({ connected: false, projects: [] });
    }

    if (!storedTokens?.access_token && browserTokens?.access_token) {
      await setProjectManagementOAuthSession(projectId, browserTokens).catch(() => {});
    }

    const projects = await mgmtFetch('/v1/projects', tokens.access_token);
    res.json({ connected: true, projects });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not load linked Supabase account') });
  }
});

app.get('/api/app/projects/:id/supabase-oauth/projects/:ref/credentials', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const projectId = String(req.params.id || '').trim();
    const ref = String(req.params.ref || '').trim();
    const preferBrowserSession = String(req.query.prefer_browser || '').trim() === '1';
    if (!projectId) throw new Error('Project id is required.');
    if (!ref) throw new Error('Supabase project ref is required.');

    await requireProjectAdmin(user.id, projectId);

    const sid = req.cookies.cms_sid;
    const browserSession = sid ? await loadOAuthSession(sid) : null;
    const browserTokens = sid && browserSession ? await ensureOAuthSessionTokens(sid, browserSession).catch(() => null) : null;
    const storedTokens = await ensureProjectManagementOAuthTokens(projectId).catch(() => null);
    const tokens = preferBrowserSession ? browserTokens ?? storedTokens : storedTokens ?? browserTokens;
    if (!tokens?.access_token) {
      return res.status(401).json({ error: 'No Supabase account is connected for this project.' });
    }

    if ((!storedTokens?.access_token && browserTokens?.access_token) || (preferBrowserSession && browserTokens?.access_token)) {
      await setProjectManagementOAuthSession(projectId, browserTokens);
    }

    const keys = await mgmtFetch(`/v1/projects/${ref}/api-keys?reveal=true`, tokens.access_token);
    const anon =
      keys.find((k) => k?.name === 'anon')?.api_key ||
      keys.find((k) => String(k?.name || '').toLowerCase().includes('publishable'))?.api_key ||
      keys.find((k) => String(k?.description || '').toLowerCase().includes('public'))?.api_key;

    if (!anon) {
      return res.status(400).json({
        error: 'Could not find a publishable/anon API key for this project. Check OAuth scopes and project key configuration.',
      });
    }

    res.json({
      ref,
      supabaseUrl: `https://${ref}.supabase.co`,
      anonKey: anon,
    });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not fetch linked Supabase project credentials') });
  }
});

app.delete('/api/app/projects/:id/supabase-oauth/session', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const projectId = String(req.params.id || '').trim();
    if (!projectId) throw new Error('Project id is required.');
    await requireProjectAdmin(user.id, projectId);
    await deleteProjectManagementOAuthSession(projectId).catch(() => {});
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not disconnect linked Supabase account') });
  }
});

app.get('/api/app/projects', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    res.json(await listProjectsForUser(user.id));
  } catch (error) {
    res.status(401).json({ error: getErrorMessage(error, 'Could not load projects') });
  }
});

app.post('/api/app/projects/upsert', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    res.json(await saveProjectForUser(user, req.body?.project));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not save project') });
  }
});

app.get('/api/app/projects/:id/users', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const appOrigin = String(req.headers.origin || frontendOrigin).replace(/\/+$/, '');
    res.json(await listProjectUsersForUser(user.id, String(req.params.id || '').trim(), appOrigin));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not load project users') });
  }
});

app.post('/api/app/projects/:id/invites', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const appOrigin = String(req.headers.origin || frontendOrigin).replace(/\/+$/, '');
    res.json(await createProjectInviteForUser(user, String(req.params.id || '').trim(), req.body, appOrigin));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not create invite') });
  }
});

app.patch('/api/app/projects/:id/members/:userId', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    await updateProjectMemberRoleForUser(
      user.id,
      String(req.params.id || '').trim(),
      String(req.params.userId || '').trim(),
      req.body?.role,
    );
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not update member role') });
  }
});

app.delete('/api/app/projects/:id/members/:userId', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    await removeProjectMemberForUser(user.id, String(req.params.id || '').trim(), String(req.params.userId || '').trim());
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not remove project member') });
  }
});

app.delete('/api/app/projects/:id/invites/:inviteId', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    await revokeProjectInviteForUser(user.id, String(req.params.id || '').trim(), String(req.params.inviteId || '').trim());
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not revoke invite') });
  }
});

app.delete('/api/app/projects/:id', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    await deleteProjectForUser(user.id, String(req.params.id || '').trim());
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not delete project') });
  }
});

app.post('/api/app/projects/:id/delete', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    await deleteProjectForUser(user.id, String(req.params.id || '').trim());
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not delete project') });
  }
});

app.get('/api/app/invites/:token', async (req, res) => {
  try {
    res.json(await getProjectInvitePreview(String(req.params.token || '').trim()));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not load invite') });
  }
});

app.post('/api/app/invites/:token/accept', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    res.json(await acceptProjectInviteForUser(user, String(req.params.token || '').trim()));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not accept invite') });
  }
});

app.post('/api/app/projects/:id/secrets/postgres', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const projectId = String(req.params.id || '').trim();
    const connectionString = String(req.body?.connectionString || '').trim();
    if (!projectId) throw new Error('Project id is required.');
    if (!connectionString) throw new Error('Postgres connection string is required.');
    if (!/^postgres(ql)?:\/\//i.test(connectionString)) {
      throw new Error('Connection string must start with postgres:// or postgresql://');
    }
    await saveProjectSecret(user.id, projectId, 'postgres_session_pooler', connectionString);
    const existing = pgPools.get(projectId);
    if (existing) {
      existing.pool.end().catch(() => {});
      pgPools.delete(projectId);
    }
    res.json({ ok: true, configured: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not save Postgres connection') });
  }
});

app.get('/api/app/projects/:id/auth-session', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const project = await loadManagedProject(user.id, String(req.params.id || '').trim());
    const session = await ensureProjectAuthSession(project);
    res.json({
      connected: true,
      user: session.user ? { id: session.user.id, email: session.user.email } : null,
    });
  } catch (error) {
    const message = getErrorMessage(error, 'Could not load project auth session');
    if (message.includes('No Supabase Auth user is connected')) {
      return res.json({ connected: false });
    }
    res.status(400).json({ error: message });
  }
});

app.post('/api/app/projects/:id/auth-session', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const project = await loadManagedProject(user.id, String(req.params.id || '').trim());
    const email = String(req.body?.email || '').trim();
    const password = String(req.body?.password || '');
    if (!email || !password) throw new Error('Supabase user email and password are required.');

    const client = createProjectAnonClient(project);
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.session) throw error || new Error('Could not connect project user.');

    const normalized = normalizeAuthSession(data.session);
    await upsertProjectSecretRaw(project.id, 'supabase_auth_session', JSON.stringify(normalized));
    res.json({
      connected: true,
      user: normalized.user,
    });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not save project auth session') });
  }
});

app.delete('/api/app/projects/:id/auth-session', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const projectId = String(req.params.id || '').trim();
    if (!projectId) throw new Error('Project id is required.');
    await deleteProjectSecret(user.id, projectId, 'supabase_auth_session');
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Could not clear project auth session') });
  }
});

app.post('/api/content/connection/test', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const project = await loadManagedProject(user.id, String(req.body?.project?.id || ''));
    await testContentConnection(project);
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ ok: false, reason: getErrorMessage(error, 'Connection test failed') });
  }
});

app.post('/api/content/schema/columns', async (req, res) => {
  try {
    const user = await requireAppUser(req);
    const project = await loadManagedProject(user.id, String(req.body?.project?.id || ''));
    if (project?.accessMode !== 'postgres') {
      throw new Error('Schema introspection endpoint currently supports postgres mode only.');
    }
    const columns = await listSchemaColumnsFromPostgres(project);
    res.json(columns);
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to load schema columns') });
  }
});

app.post('/api/content/entities/rows', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const table = String(req.body?.table || '').trim();
    const columns = Array.isArray(req.body?.columns) ? req.body.columns.map((value) => String(value || '').trim()).filter(Boolean) : [];
    const limit = Number(req.body?.limit || 100);
    const inFilter =
      req.body?.inFilter && typeof req.body.inFilter === 'object'
        ? {
            column: String(req.body.inFilter.column || '').trim(),
            values: Array.isArray(req.body.inFilter.values) ? req.body.inFilter.values.map((value) => String(value || '').trim()).filter(Boolean) : [],
          }
        : null;

    if (!table) throw new Error('Table is required.');
    if (columns.length === 0) throw new Error('At least one column is required.');

    if (project.accessMode === 'postgres') {
      return res.json(await listRowsViaPostgres(project, table, columns, limit, inFilter));
    }

    return res.json(await listRowsViaContentClient(project, table, columns, limit, inFilter));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to list entity rows') });
  }
});

async function requireManagedProjectForContent(req) {
  const user = await requireAppUser(req);
  const projectId = String(req.body?.projectId || '').trim();
  if (!projectId) throw new Error('Project id is required.');
  return loadManagedProject(user.id, projectId);
}

app.post('/api/content/articles/list', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const { search } = req.body;
    if (!Array.isArray(project.mappings) || project.mappings.length === 0 || project.mappings.every((mapping) => String(mapping?.table || '').trim() === 'cms_articles')) {
      return res.json([]);
    }
    if (project.accessMode === 'postgres') {
      return res.json(await listArticlesViaPostgres(project, search));
    }

    const client = await getContentClient(project);
    const table = resolveArticlesTable(project.mappings);
    const title = mappedColumn(project.mappings, 'title', 'title');
    const slug = mappedColumn(project.mappings, 'slug', 'slug');
    const updatedAt = mappedColumn(project.mappings, 'updated_at', '');
    const searchValue = String(search || '').trim();

    let query = fromMappedTable(client, table).select('*').limit(50);
    if (updatedAt) query = query.order(updatedAt, { ascending: false });
    if (searchValue) query = query.or(`${title}.ilike.%${searchValue}%,${slug}.ilike.%${searchValue}%`);
    let { data, error } = await query;
    if (error && updatedAt) {
      const retry = await fromMappedTable(client, table).select('*').limit(50);
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;
    res.json((data ?? []).map((row) => mapRowToArticle(row, project.mappings)));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to list articles') });
  }
});

app.post('/api/content/articles/get', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const { id } = req.body;
    if (project.accessMode === 'postgres') {
      return res.json(await getArticleViaPostgres(project, id));
    }
    const client = await getContentClient(project);
    const table = resolveArticlesTable(project.mappings);
    const idColumn = mappedColumn(project.mappings, 'id', 'id');
    const { data, error } = await fromMappedTable(client, table).select('*').eq(idColumn, id).single();
    if (error) throw error;
    res.json(mapRowToArticle(data, project.mappings));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to fetch article') });
  }
});

app.post('/api/content/articles/upsert', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const { article } = req.body;
    if (project.accessMode === 'postgres') {
      return res.json(await upsertArticleViaPostgres(project, article));
    }
    const client = await getContentClient(project);
    const table = resolveArticlesTable(project.mappings);
    const row = mapArticleToRow(article, project.mappings);
    const { data, error } = await fromMappedTable(client, table).upsert(row).select('*').single();
    if (error) throw error;
    res.json(mapRowToArticle(data, project.mappings));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to upsert article') });
  }
});

app.post('/api/content/articles/patch', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const { id, patch } = req.body;
    if (project.accessMode === 'postgres') {
      return res.json(await patchArticleViaPostgres(project, id, patch));
    }
    const client = await getContentClient(project);
    const table = resolveArticlesTable(project.mappings);
    const idColumn = mappedColumn(project.mappings, 'id', 'id');
    const row = mapArticleToRow(patch, project.mappings);
    const { data, error } = await fromMappedTable(client, table).update(row).eq(idColumn, id).select('*').single();
    if (error) throw error;
    res.json(mapRowToArticle(data, project.mappings));
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to patch article') });
  }
});

app.post('/api/content/articles/delete', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const { id } = req.body;
    if (project.accessMode === 'postgres') {
      await deleteArticleViaPostgres(project, id);
      return res.json({ ok: true });
    }
    const client = await getContentClient(project);
    const table = resolveArticlesTable(project.mappings);
    const idColumn = mappedColumn(project.mappings, 'id', 'id');
    const { error } = await fromMappedTable(client, table).delete().eq(idColumn, id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to delete article') });
  }
});

app.post('/api/content/articles/check-slug', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const { slugValue, currentId } = req.body;
    if (project.accessMode === 'postgres') {
      return res.json({ unique: await checkSlugViaPostgres(project, slugValue, currentId) });
    }
    const client = await getContentClient(project);
    const table = resolveArticlesTable(project.mappings);
    const slug = mappedColumn(project.mappings, 'slug', 'slug');
    const id = mappedColumn(project.mappings, 'id', 'id');
    let query = fromMappedTable(client, table).select(id, { count: 'exact', head: true }).eq(slug, slugValue);
    if (currentId) query = query.neq(id, currentId);
    const { count, error } = await query;
    if (error) throw error;
    res.json({ unique: (count ?? 0) === 0 });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to validate slug') });
  }
});

app.post('/api/content/media/list', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const limit = Number(req.body?.limit || 200);
    const client = await getStorageClient(project);
    const { data, error } = await client.storage.from(project.mediaBucket).list('', {
      limit,
      sortBy: { column: 'updated_at', order: 'desc' },
    });
    if (error) throw error;
    res.json(data ?? []);
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to list media') });
  }
});

app.post('/api/content/media/upload', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const path = String(req.body?.path || '').trim();
    const contentType = String(req.body?.contentType || 'application/octet-stream');
    const base64 = String(req.body?.base64 || '');
    if (!path) throw new Error('Upload path is required.');
    if (!base64) throw new Error('Upload payload is required.');
    const client = await getStorageClient(project);
    const buffer = Buffer.from(base64, 'base64');
    const { data, error } = await client.storage.from(project.mediaBucket).upload(path, buffer, {
      contentType,
      upsert: false,
    });
    if (error) throw error;
    const { data: pub } = client.storage.from(project.mediaBucket).getPublicUrl(path);
    res.json({ ...(data ?? {}), publicUrl: pub.publicUrl });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to upload media') });
  }
});

app.post('/api/content/media/delete', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const paths = Array.isArray(req.body?.paths) ? req.body.paths.map((value) => String(value || '').trim()).filter(Boolean) : [];
    if (paths.length === 0) throw new Error('At least one media path is required.');
    const client = await getStorageClient(project);
    const { error } = await client.storage.from(project.mediaBucket).remove(paths);
    if (error) throw error;
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to delete media') });
  }
});

app.post('/api/content/storage/buckets', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const client = project.accessMode === 'postgres' ? await getStorageClient(project) : await getContentClient(project);
    const { data, error } = await client.storage.listBuckets();
    if (error) throw error;
    res.json({ buckets: (data ?? []).map((bucket) => bucket.name) });
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed to list storage buckets') });
  }
});

app.post('/api/content/capabilities/check', async (req, res) => {
  try {
    const project = await requireManagedProjectForContent(req);
    const table = resolveArticlesTable(project.mappings);
    const checks = {
      rlsRead: { ok: false, message: 'Not checked' },
      storage: { ok: false, message: 'Not checked' },
      mappingPreview: { ok: false, message: 'Not checked', sample: null },
    };

    try {
      let sample = null;
      if (project.accessMode === 'postgres') {
        const rows = await listArticlesViaPostgres(project);
        sample = rows[0] ?? null;
        checks.rlsRead = { ok: true, message: 'Table read is allowed via Postgres connection.' };
      } else {
        const client = await getContentClient(project);
        const { data, error } = await fromMappedTable(client, table).select('*').limit(1);
        if (error) throw error;
        sample = data?.[0] ? mapRowToArticle(data[0], project.mappings) : null;
        checks.rlsRead = { ok: true, message: 'Table read is allowed for current mode.' };
      }
      checks.mappingPreview = sample
        ? { ok: true, message: 'Sample row mapped successfully.', sample }
        : { ok: true, message: 'Read works. Table currently has no rows.', sample: null };
    } catch (error) {
      checks.rlsRead = { ok: false, message: getErrorMessage(error, 'Read failed') };
      checks.mappingPreview = { ok: false, message: 'Cannot preview mapping until table read works.', sample: null };
    }

    try {
      const storageClient = project.accessMode === 'postgres' ? await getStorageClient(project) : await getContentClient(project);
      const { data, error } = await storageClient.storage.listBuckets();
      if (error) throw error;
      checks.storage = { ok: true, message: `Storage access OK (${(data ?? []).length} buckets).` };
    } catch (error) {
      checks.storage = { ok: false, message: getErrorMessage(error, 'Storage check failed') };
    }

    res.json(checks);
  } catch (error) {
    res.status(400).json({ error: getErrorMessage(error, 'Failed capability checks') });
  }
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    oauthConfigured: Boolean(clientId && clientSecret),
    appConfigured: Boolean(appSupabase),
    redirectUri,
  });
});

app.listen(port, () => {
  console.log(`CMS API listening on http://localhost:${port}`);
});
