import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CmsProject, RelationMapping, SchemaColumn } from '../types';
import { hasConfiguredArticleMappings, mapArticleToRow, mapRowToArticle, resolveArticlesTable } from '../domain/mapping';
import { pushAudit } from './audit';
import { getAppAccessToken } from './app-supabase';
import { getServerSchemaColumns, getServerTableRows, testServerConnection } from './backend';

const clients = new Map<string, SupabaseClient>();

function usesServerMode(project: CmsProject) {
  return project.accessMode === 'auth' || project.accessMode === 'proxy' || project.accessMode === 'jwt' || project.accessMode === 'postgres';
}

export interface CapabilityChecks {
  rlsRead: { ok: boolean; message: string };
  storage: { ok: boolean; message: string };
  mappingPreview: { ok: boolean; message: string; sample?: Record<string, unknown> | null };
}

async function proxyJson<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const token = await getAppAccessToken();
  if (!token) {
    throw new Error('Sign in to TheSupaPress first, then retry.');
  }
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return payload;
}

function parseTableRef(tableRef: string): { schema?: string; table: string } {
  const trimmed = tableRef.trim();
  if (!trimmed) return { table: '' };
  const parts = trimmed.split('.');
  if (parts.length >= 2) {
    return { schema: parts[0], table: parts.slice(1).join('.') };
  }
  return { table: trimmed };
}

function fromMappedTable(project: CmsProject, tableRef: string) {
  const client = getClient(project);
  const { schema, table } = parseTableRef(tableRef);
  if (schema) {
    return client.schema(schema).from(table);
  }
  return client.from(table);
}

export async function listRowsFromTable(
  project: CmsProject,
  tableRef: string,
  columns: string[],
  limit = 100,
  inFilter?: { column: string; values: string[] },
): Promise<Array<Record<string, unknown>>> {
  if (!tableRef.trim()) return [];
  if (usesServerMode(project)) {
    return getServerTableRows({
      projectId: project.id,
      table: tableRef,
      columns,
      limit,
      inFilter,
    });
  }

  const selectClause = Array.from(new Set(columns.filter(Boolean))).join(',');
  if (!selectClause) return [];

  let query = fromMappedTable(project, tableRef).select(selectClause).limit(limit);
  if (inFilter?.column && inFilter.values.length > 0) {
    query = query.in(inFilter.column, inFilter.values);
  }
  const { data, error } = await query;
  if (error) throw error;
  return ((data ?? []) as unknown) as Array<Record<string, unknown>>;
}

export function getClient(project: CmsProject): SupabaseClient {
  const key = `${project.id}::${project.accessMode}::${project.connection.supabaseUrl}::${project.connection.anonKey}`;
  const existing = clients.get(key);
  if (existing) return existing;
  const client = createClient(project.connection.supabaseUrl, project.connection.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'X-Client-Info': 'supabase-cms/0.1.0' } },
  });
  clients.set(key, client);
  return client;
}

export async function testConnection(project: CmsProject): Promise<{ ok: boolean; reason?: string }> {
  if (project.accessMode === 'auth' || project.accessMode === 'postgres') {
    return testServerConnection(project);
  }
  try {
    const client = getClient(project);
    const { error } = await client.auth.getSession();
    if (error) return { ok: false, reason: error.message };
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'Unknown error' };
  }
}

export async function listSchemaColumns(project: CmsProject): Promise<SchemaColumn[]> {
  if (project.accessMode === 'postgres') {
    return getServerSchemaColumns(project);
  }
  const client = getClient(project);

  // Preferred: dedicated SQL function users can add for safe introspection.
  const { data: rpcData, error: rpcError } = await client.rpc('cms_schema_columns');
  if (!rpcError && Array.isArray(rpcData)) {
    return rpcData as SchemaColumn[];
  }

  // Fallback: pull table/column metadata from PostgREST OpenAPI spec.
  const openApiColumns = await listSchemaColumnsFromOpenApi(project);
  return openApiColumns;
}

async function listSchemaColumnsFromOpenApi(project: CmsProject): Promise<SchemaColumn[]> {
  try {
    const response = await fetch(`${project.connection.supabaseUrl}/rest/v1/`, {
      method: 'GET',
      headers: {
        apikey: project.connection.anonKey,
        Authorization: `Bearer ${project.connection.anonKey}`,
        Accept: 'application/openapi+json',
      },
    });

    if (!response.ok) return [];
    const spec = (await response.json()) as {
      definitions?: Record<string, { properties?: Record<string, { type?: string; format?: string }> }>;
      components?: { schemas?: Record<string, { properties?: Record<string, { type?: string; format?: string }> }> };
    };

    const schemas = spec.components?.schemas ?? spec.definitions ?? {};
    const rows: SchemaColumn[] = [];

    for (const [schemaName, schemaDef] of Object.entries(schemas)) {
      const properties = schemaDef?.properties ?? {};
      for (const [columnName, colDef] of Object.entries(properties)) {
        const dataType = normalizeOpenApiType(colDef?.type, colDef?.format);
        rows.push({
          schema: 'public',
          table: schemaName,
          column: columnName,
          dataType,
          nullable: true,
        });
      }
    }

    return rows;
  } catch {
    return [];
  }
}

function normalizeOpenApiType(type?: string, format?: string): string {
  if (format === 'uuid') return 'uuid';
  if (format === 'date-time') return 'timestamp with time zone';
  if (type === 'boolean') return 'boolean';
  if (type === 'integer' || type === 'number') return 'integer';
  if (type === 'array') return 'array';
  if (type === 'object') return 'jsonb';
  if (type === 'string') return 'unknown';
  return 'unknown';
}

export async function listArticles(project: CmsProject, search?: string) {
  if (!hasConfiguredArticleMappings(project.mappings)) {
    return [];
  }
  if (usesServerMode(project)) {
    const payload = await proxyJson<Array<Record<string, unknown>>>('/api/content/articles/list', { projectId: project.id, search });
    return payload;
  }
  const table = resolveArticlesTable(project.mappings);
  const title = project.mappings.find((m) => m.cmsField === 'title')?.column ?? 'title';
  const slug = project.mappings.find((m) => m.cmsField === 'slug')?.column ?? 'slug';
  const updatedAt = project.mappings.find((m) => m.cmsField === 'updated_at')?.column ?? 'updated_at';
  const searchValue = search?.trim();

  const runQuery = (ordered: boolean) => {
    let query = fromMappedTable(project, table).select('*').limit(50);
    if (ordered && updatedAt) {
      query = query.order(updatedAt, { ascending: false });
    }
    if (searchValue) {
      query = query.or(`${title}.ilike.%${searchValue}%,${slug}.ilike.%${searchValue}%`);
    }
    return query;
  };

  let { data, error } = await runQuery(true);
  if (error) {
    // Mapping may be valid enough to read data but have an invalid sort column.
    const retry = await runQuery(false);
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  return (data ?? []).map((row) => mapRowToArticle(row, project.mappings));
}

export async function resolveRelationLabels(
  project: CmsProject,
  relation: RelationMapping,
  ids: string[],
): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return {};
  if (usesServerMode(project)) return {};

  const selectClause = `${relation.keyColumn},${relation.labelColumn}`;
  const { data, error } = await fromMappedTable(project, relation.sourceTable)
    .select(selectClause)
    .in(relation.keyColumn, uniqueIds);

  if (error) throw error;

  const out: Record<string, string> = {};
  for (const row of (data ?? []) as unknown as Array<Record<string, unknown>>) {
    const id = row[relation.keyColumn];
    if (id === null || id === undefined) continue;
    const label = row[relation.labelColumn];
    out[String(id)] = label === null || label === undefined ? String(id) : String(label);
  }
  return out;
}

export async function getArticleById(project: CmsProject, id: string) {
  if (!hasConfiguredArticleMappings(project.mappings)) {
    throw new Error('Article mappings are not configured yet.');
  }
  if (usesServerMode(project)) {
    return proxyJson<Record<string, unknown>>('/api/content/articles/get', { projectId: project.id, id });
  }
  const table = resolveArticlesTable(project.mappings);
  const idColumn = project.mappings.find((m) => m.cmsField === 'id')?.column ?? 'id';
  const { data, error } = await fromMappedTable(project, table).select('*').eq(idColumn, id).single();
  if (error) throw error;
  return mapRowToArticle(data, project.mappings);
}

export async function upsertArticle(project: CmsProject, article: Record<string, unknown>) {
  if (!hasConfiguredArticleMappings(project.mappings)) {
    throw new Error('Article mappings are not configured yet.');
  }
  if (usesServerMode(project)) {
    return proxyJson<Record<string, unknown>>('/api/content/articles/upsert', { projectId: project.id, article });
  }
  const table = resolveArticlesTable(project.mappings);
  const row = mapArticleToRow(article, project.mappings);
  const { error, data } = await fromMappedTable(project, table).upsert(row).select('*').single();
  if (error) throw error;
  pushAudit({
    actorId: null,
    action: 'article.upsert',
    entityType: table,
    entityId: String(data?.[project.mappings.find((m) => m.cmsField === 'id')?.column ?? 'id'] ?? ''),
    metadata: { table },
  });
  return mapRowToArticle(data, project.mappings);
}

export async function patchArticle(project: CmsProject, id: string, patch: Record<string, unknown>) {
  if (!hasConfiguredArticleMappings(project.mappings)) {
    throw new Error('Article mappings are not configured yet.');
  }
  if (usesServerMode(project)) {
    return proxyJson<Record<string, unknown>>('/api/content/articles/patch', { projectId: project.id, id, patch });
  }
  const table = resolveArticlesTable(project.mappings);
  const idColumn = project.mappings.find((m) => m.cmsField === 'id')?.column ?? 'id';
  const row = mapArticleToRow(patch, project.mappings);
  const { error, data } = await fromMappedTable(project, table).update(row).eq(idColumn, id).select('*').single();
  if (error) throw error;
  pushAudit({
    actorId: null,
    action: 'article.patch',
    entityType: table,
    entityId: id,
    metadata: { table, keys: Object.keys(patch) },
  });
  return mapRowToArticle(data, project.mappings);
}

export async function deleteArticle(project: CmsProject, id: string) {
  if (usesServerMode(project)) {
    await proxyJson<{ ok: true }>('/api/content/articles/delete', { projectId: project.id, id });
    return;
  }
  const table = resolveArticlesTable(project.mappings);
  const idColumn = project.mappings.find((m) => m.cmsField === 'id')?.column ?? 'id';
  const { error } = await fromMappedTable(project, table).delete().eq(idColumn, id);
  if (error) throw error;
  pushAudit({
    actorId: null,
    action: 'article.delete',
    entityType: table,
    entityId: id,
    metadata: { table },
  });
}

export async function checkSlugUniqueness(project: CmsProject, slugValue: string, currentId?: string): Promise<boolean> {
  if (usesServerMode(project)) {
    const result = await proxyJson<{ unique: boolean }>('/api/content/articles/check-slug', {
      projectId: project.id,
      slugValue,
      currentId,
    });
    return result.unique;
  }
  const table = resolveArticlesTable(project.mappings);
  const slug = project.mappings.find((m) => m.cmsField === 'slug')?.column ?? 'slug';
  const id = project.mappings.find((m) => m.cmsField === 'id')?.column ?? 'id';

  let query = fromMappedTable(project, table).select(id, { count: 'exact', head: true }).eq(slug, slugValue);
  if (currentId) query = query.neq(id, currentId);
  const { count, error } = await query;
  if (error) throw error;
  return (count ?? 0) === 0;
}

export async function listMedia(project: CmsProject, limit = 200) {
  if (usesServerMode(project)) {
    const result = await proxyJson<Array<Record<string, unknown>>>('/api/content/media/list', { projectId: project.id, limit });
    return result;
  }
  const client = getClient(project);
  const { data, error } = await client.storage.from(project.mediaBucket).list('', {
    limit,
    sortBy: { column: 'updated_at', order: 'desc' },
  });
  if (error) throw error;
  return data ?? [];
}

export async function listStorageBuckets(project: CmsProject): Promise<string[]> {
  if (usesServerMode(project)) {
    const result = await proxyJson<{ buckets: string[] }>('/api/content/storage/buckets', { projectId: project.id });
    return result.buckets;
  }
  const client = getClient(project);
  const { data, error } = await client.storage.listBuckets();
  if (error) throw error;
  return (data ?? []).map((bucket) => bucket.name);
}

async function fileToBase64(file: File) {
  const buffer = await file.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function runCapabilityChecks(project: CmsProject): Promise<CapabilityChecks> {
  if (!hasConfiguredArticleMappings(project.mappings)) {
    return {
      rlsRead: { ok: true, message: 'Skipped until article mappings are configured.' },
      storage: { ok: true, message: 'Not checked here.' },
      mappingPreview: { ok: true, message: 'Mapping preview is disabled for now.', sample: null },
    };
  }
  if (usesServerMode(project)) {
    return proxyJson<CapabilityChecks>('/api/content/capabilities/check', { projectId: project.id });
  }

  const table = resolveArticlesTable(project.mappings);
  const checks: CapabilityChecks = {
    rlsRead: { ok: false, message: 'Not checked' },
    storage: { ok: false, message: 'Not checked' },
    mappingPreview: { ok: false, message: 'Not checked', sample: null },
  };

  try {
    const { data, error } = await fromMappedTable(project, table).select('*').limit(1);
    if (error) throw error;
    checks.rlsRead = { ok: true, message: 'Table read is allowed for current mode.' };
    const row = data?.[0] as Record<string, unknown> | undefined;
    if (row) {
      checks.mappingPreview = { ok: true, message: 'Sample row mapped successfully.', sample: mapRowToArticle(row, project.mappings) };
    } else {
      checks.mappingPreview = { ok: true, message: 'Read works. Table currently has no rows.', sample: null };
    }
  } catch (error) {
    checks.rlsRead = { ok: false, message: error instanceof Error ? error.message : 'Read failed' };
    checks.mappingPreview = { ok: false, message: 'Cannot preview mapping until table read works.', sample: null };
  }

  try {
    const buckets = await listStorageBuckets(project);
    checks.storage = { ok: true, message: `Storage access OK (${buckets.length} bucket${buckets.length === 1 ? '' : 's'}).` };
  } catch (error) {
    checks.storage = { ok: false, message: error instanceof Error ? error.message : 'Storage check failed' };
  }

  return checks;
}

export async function uploadMedia(project: CmsProject, path: string, file: File) {
  if (usesServerMode(project)) {
    const result = await proxyJson<{ path: string; publicUrl: string }>('/api/content/media/upload', {
      projectId: project.id,
      path,
      fileName: file.name,
      contentType: file.type,
      base64: await fileToBase64(file),
    });
    return result;
  }
  const client = getClient(project);
  const { data, error } = await client.storage.from(project.mediaBucket).upload(path, file, { upsert: false });
  if (error) throw error;
  const { data: pub } = client.storage.from(project.mediaBucket).getPublicUrl(path);
  pushAudit({
    actorId: null,
    action: 'media.upload',
    entityType: 'storage.objects',
    entityId: path,
    metadata: { bucket: project.mediaBucket, size: file.size, type: file.type },
  });
  return { ...data, publicUrl: pub.publicUrl };
}

export async function deleteMedia(project: CmsProject, paths: string[]) {
  if (usesServerMode(project)) {
    await proxyJson<{ ok: true }>('/api/content/media/delete', { projectId: project.id, paths });
    return;
  }
  const client = getClient(project);
  const { error } = await client.storage.from(project.mediaBucket).remove(paths);
  if (error) throw error;
  for (const path of paths) {
    pushAudit({
      actorId: null,
      action: 'media.delete',
      entityType: 'storage.objects',
      entityId: path,
      metadata: { bucket: project.mediaBucket },
    });
  }
}
