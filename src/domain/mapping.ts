import { z } from 'zod';
import type {
  CanonicalEntityName,
  CmsField,
  FieldMapping,
  ProjectContentModel,
  RelationMapping,
  SchemaColumn,
  SchemaGraph,
  SchemaGraphTable,
} from '../types';
import { detectArticleSource, inferMappingsFromArticleDetection } from './article-detection';
import { buildSchemaGraph, getSchemaGraphColumns } from './schema-graph';

const requiredFields: CmsField[] = [
  'id',
  'title',
  'slug',
  'content',
  'updated_at',
  'published_at',
];

export const mappingSchema = z.object({
  cmsField: z.string(),
  table: z.string().min(1),
  column: z.string().min(1),
  kind: z.enum(['text', 'boolean', 'timestamp', 'uuid', 'integer', 'json', 'array', 'unknown']),
  required: z.boolean(),
});

export const projectSchema = z.object({
  name: z.string().min(2),
  supabaseUrl: z.string().url(),
  anonKey: z.string().min(20),
  mediaBucket: z.string().min(1).default('media'),
});

function articleMappingTemplate(): FieldMapping[] {
  return [
    map('id', 'cms_articles', 'id', 'uuid', true),
    map('title', 'cms_articles', 'title', 'text', true),
    map('slug', 'cms_articles', 'slug', 'text', true),
    map('content', 'cms_articles', 'content_md', 'text', true),
    map('status', 'cms_articles', 'status', 'text', false),
    map('is_published', 'cms_articles', 'is_published', 'boolean', false),
    map('created_at', 'cms_articles', 'created_at', 'timestamp', false),
    map('updated_at', 'cms_articles', 'updated_at', 'timestamp', true),
    map('published_at', 'cms_articles', 'published_at', 'timestamp', true),
    map('excerpt', 'cms_articles', 'excerpt', 'text', false),
    map('seo_title', 'cms_articles', 'seo_title', 'text', false),
    map('meta_description', 'cms_articles', 'meta_description', 'text', false),
    map('canonical_url', 'cms_articles', 'canonical_url', 'text', false),
    map('og_image', 'cms_articles', 'og_image', 'text', false),
    map('cover_image', 'cms_articles', 'cover_image', 'text', false),
    map('tags', 'cms_articles', 'tags', 'array', false),
    map('categories', 'cms_articles', 'categories', 'array', false),
    map('author_id', 'cms_articles', 'author_id', 'uuid', false),
    map('reading_time', 'cms_articles', 'reading_time', 'integer', false),
    map('noindex', 'cms_articles', 'noindex', 'boolean', false),
    map('featured', 'cms_articles', 'featured', 'boolean', false),
    map('language', 'cms_articles', 'language', 'text', false),
    map('series', 'cms_articles', 'series', 'text', false),
    map('custom_json', 'cms_articles', 'custom_json', 'json', false),
  ];
}

export function defaultArticleMappings(): FieldMapping[] {
  return [];
}

function toSchemaGraph(input: SchemaColumn[] | SchemaGraph): SchemaGraph {
  return Array.isArray(input) ? buildSchemaGraph(input) : input;
}

function getSchemaColumns(input: SchemaColumn[] | SchemaGraph): SchemaColumn[] {
  return Array.isArray(input) ? input : getSchemaGraphColumns(input);
}

function getSchemaTables(input: SchemaColumn[] | SchemaGraph): SchemaGraphTable[] {
  return toSchemaGraph(input).tables;
}

function map(
  cmsField: CmsField,
  table: string,
  column: string,
  kind: FieldMapping['kind'],
  required: boolean,
): FieldMapping {
  return { cmsField, table, column, kind, required };
}

function normalizeType(dataType: string): FieldMapping['kind'] {
  const dt = dataType.toLowerCase();
  if (dt.includes('timestamp') || dt.includes('date')) return 'timestamp';
  if (dt.includes('bool')) return 'boolean';
  if (dt.includes('uuid')) return 'uuid';
  if (dt.includes('int') || dt.includes('numeric')) return 'integer';
  if (dt.includes('json')) return 'json';
  if (dt.includes('array') || dt.startsWith('_')) return 'array';
  if (dt.includes('text') || dt.includes('char')) return 'text';
  return 'unknown';
}

export function inferMappings(input: SchemaColumn[] | SchemaGraph): FieldMapping[] {
  const graph = toSchemaGraph(input);
  const detected = inferMappingsFromArticleDetection(detectArticleSource(graph));
  if (detected.length > 0) {
    return detected;
  }
  const columns = getSchemaColumns(graph);
  const out: FieldMapping[] = [];
  const preferred = articleMappingTemplate();
  for (const pref of preferred) {
    const hit = columns.find((c) => c.table === pref.table && c.column === pref.column);
    if (hit) {
      out.push({ ...pref, kind: normalizeType(hit.dataType) });
      continue;
    }
    const fallback = columns.find((c) => c.column === pref.column || c.column === pref.cmsField);
    if (fallback) {
      const inferredKind = normalizeType(fallback.dataType);
      out.push({
        cmsField: pref.cmsField,
        table: fallback.table,
        column: fallback.column,
        kind: inferredKind === 'unknown' ? inferKindFromColumnName(fallback.column, pref.kind) : inferredKind,
        required: pref.required,
      });
    }
  }
  return out;
}

function relationCandidateLabel(columns: SchemaColumn[]): string | null {
  const preference = ['name', 'display_name', 'full_name', 'title', 'email', 'slug'];
  for (const pick of preference) {
    const hit = columns.find((c) => c.column === pick);
    if (hit) return hit.column;
  }
  return null;
}

function relationCandidateKey(columns: SchemaColumn[], base: string): string | null {
  const preference = ['id', `${base}_id`];
  for (const pick of preference) {
    const hit = columns.find((c) => c.column === pick);
    if (hit) return hit.column;
  }
  return null;
}

export function inferRelationMappings(input: SchemaColumn[] | SchemaGraph, mappings: FieldMapping[]): RelationMapping[] {
  const out: RelationMapping[] = [];
  const tables = getSchemaTables(input);

  for (const mapping of mappings) {
    if (!mapping.column.endsWith('_id')) continue;
    const base = mapping.column.replace(/_id$/, '');
    const candidates = tables
      .filter((table) => table.name !== mapping.table && table.ref !== mapping.table)
      .map((table) => {
        let score = 0;
        if (table.name === base || table.name === `${base}s`) score += 3;
        if (table.likelyJunction) score -= 2;
        if (mapping.cmsField === 'author_id' && (table.name.includes('author') || table.name.includes('user'))) score += 2;
        if (table.namingHints.includes(base)) score += 1;
        const cols = table.columns.map((column) => ({
          schema: table.schema,
          table: table.name,
          column: column.name,
          dataType: column.dataType,
          nullable: column.nullable,
        }));
        const label = relationCandidateLabel(cols);
        const key = relationCandidateKey(cols, base);
        if (label) score += 2;
        if (key) score += 2;
        return { table: table.ref, cols, label, key, score };
      })
      .filter((candidate) => candidate.label && candidate.key)
      .sort((a, b) => b.score - a.score);

    const best = candidates[0];
    if (!best) continue;

    out.push({
      cmsField: mapping.cmsField,
      sourceTable: best.table,
      keyColumn: best.key ?? 'id',
      labelColumn: best.label ?? 'name',
      enabled: true,
    });
  }

  return out;
}

function inferKindFromColumnName(column: string, fallback: FieldMapping['kind']): FieldMapping['kind'] {
  const c = column.toLowerCase();
  if (c.endsWith('_at') || c.includes('date') || c.includes('time')) return 'timestamp';
  if (c.startsWith('is_') || c.startsWith('has_')) return 'boolean';
  if (c.endsWith('_id') || c === 'id') return 'uuid';
  if (c.includes('json') || c.includes('meta')) return 'json';
  if (c.includes('tags') || c.includes('categories') || c.endsWith('[]')) return 'array';
  return fallback;
}

export function validateMappings(mappings: FieldMapping[], columns: SchemaColumn[]): string[] {
  const errors: string[] = [];
  const usableMappings = mappings.filter((m) => m.table.trim() && m.column.trim());
  const index = new Set(columns.flatMap((c) => [`${c.table}.${c.column}`, `${c.schema}.${c.table}.${c.column}`]));
  const canCheckExistence = columns.length > 0;

  for (const mapping of usableMappings) {
    const key = `${mapping.table}.${mapping.column}`;
    if (canCheckExistence && mapping.required && !index.has(key)) {
      errors.push(`Mapped field '${mapping.cmsField}' points to missing column ${key}.`);
    }
  }

  for (const required of requiredFields) {
    if (!usableMappings.some((m) => m.cmsField === required)) {
      errors.push(`Required CMS field '${required}' is not mapped.`);
    }
  }

  const slug = usableMappings.find((m) => m.cmsField === 'slug');
  if (slug && slug.kind !== 'text' && slug.kind !== 'unknown') {
    errors.push('Slug must map to a text/varchar column.');
  }

  const content = usableMappings.find((m) => m.cmsField === 'content');
  if (content && content.kind !== 'text' && content.kind !== 'unknown') {
    errors.push('Content must map to a text column.');
  }

  const status = usableMappings.find((m) => m.cmsField === 'status');
  if (status && status.kind !== 'text' && status.kind !== 'unknown') {
    errors.push('Status must map to a text-like column.');
  }

  const publishedAt = usableMappings.find((m) => m.cmsField === 'published_at');
  if (
    publishedAt &&
    publishedAt.kind !== 'timestamp' &&
    publishedAt.kind !== 'unknown' &&
    publishedAt.kind !== 'text'
  ) {
    errors.push('Published at must map to a timestamp/date column.');
  }

  return errors;
}

function tableExists(tableRef: string | null | undefined, columns: SchemaColumn[]) {
  if (!tableRef?.trim()) return false;
  return columns.some((column) => `${column.schema}.${column.table}` === tableRef || column.table === tableRef);
}

function columnExists(tableRef: string | null | undefined, columnName: string | null | undefined, columns: SchemaColumn[]) {
  if (!tableRef?.trim() || !columnName?.trim()) return false;
  return columns.some(
    (column) =>
      column.column === columnName &&
      (`${column.schema}.${column.table}` === tableRef || column.table === tableRef),
  );
}

function validateEntitySource(
  entity: CanonicalEntityName,
  source: ProjectContentModel['entities'][CanonicalEntityName]['source'],
  columns: SchemaColumn[],
): string[] {
  const label = entity === 'media' ? 'media' : `${entity}s`;
  const errors: string[] = [];
  if (source.kind === 'none') return errors;

  if (source.kind === 'table') {
    if (!source.table) errors.push(`Choose a source table for ${label}.`);
    if (entity !== 'media' && !source.keyColumn) errors.push(`Choose a key column for ${label}.`);
    if (entity !== 'media' && !source.labelColumn) errors.push(`Choose a label column for ${label}.`);
  }

  if (source.kind === 'bucket') {
    if (entity !== 'media') {
      errors.push(`Bucket sources are only supported for media.`);
    }
    if (!source.bucket) {
      errors.push('Choose a Supabase bucket for media.');
    }
  }

  if (source.kind === 'foreign_key') {
    if (!source.table) errors.push(`Choose a source table for ${label}.`);
    if (!source.relationField) errors.push(`Choose the article reference field for ${label}.`);
    if (!source.keyColumn) errors.push(`Choose a key column for ${label}.`);
    if (!source.labelColumn) errors.push(`Choose a label column for ${label}.`);
  }

  if (source.kind === 'join') {
    if (!source.table) errors.push(`Choose a source table for ${label}.`);
    if (!source.joinTable) errors.push(`Choose a join table for ${label}.`);
    if (!source.articleJoinColumn) errors.push(`Choose the article join column for ${label}.`);
    if (!source.targetJoinColumn) errors.push(`Choose the target join column for ${label}.`);
    if (!source.keyColumn) errors.push(`Choose a key column for ${label}.`);
    if (!source.labelColumn) errors.push(`Choose a label column for ${label}.`);
  }

  if (source.kind === 'array' || source.kind === 'json_array' || source.kind === 'embedded') {
    if (!source.table) errors.push(`Choose the article table used to resolve ${label}.`);
    if (!source.valueColumn && !source.relationField) errors.push(`Choose a value field for ${label}.`);
  }

  if (columns.length === 0) return errors;

  if (source.table && !tableExists(source.table, columns)) {
    errors.push(`The configured ${label} table '${source.table}' does not exist.`);
  }
  if (source.joinTable && !tableExists(source.joinTable, columns)) {
    errors.push(`The configured join table '${source.joinTable}' for ${label} does not exist.`);
  }
  if (source.table && source.keyColumn && !columnExists(source.table, source.keyColumn, columns)) {
    errors.push(`The ${label} key column '${source.keyColumn}' was not found on '${source.table}'.`);
  }
  if (source.table && source.labelColumn && !columnExists(source.table, source.labelColumn, columns)) {
    errors.push(`The ${label} label column '${source.labelColumn}' was not found on '${source.table}'.`);
  }
  if (source.table && source.valueColumn && !columnExists(source.table, source.valueColumn, columns)) {
    errors.push(`The ${label} value column '${source.valueColumn}' was not found on '${source.table}'.`);
  }
  if (source.joinTable && source.articleJoinColumn && !columnExists(source.joinTable, source.articleJoinColumn, columns)) {
    errors.push(`The article join column '${source.articleJoinColumn}' was not found on '${source.joinTable}'.`);
  }
  if (source.joinTable && source.targetJoinColumn && !columnExists(source.joinTable, source.targetJoinColumn, columns)) {
    errors.push(`The target join column '${source.targetJoinColumn}' was not found on '${source.joinTable}'.`);
  }

  return errors;
}

export function validateContentModel(contentModel: ProjectContentModel | undefined, columns: SchemaColumn[]): string[] {
  if (!contentModel) return [];
  const entities: CanonicalEntityName[] = ['author', 'category', 'tag', 'media'];
  return entities.flatMap((entity) => validateEntitySource(entity, contentModel.entities[entity].source, columns));
}

export function mapRowToArticle(row: Record<string, unknown>, mappings: FieldMapping[]) {
  const result: Record<string, unknown> = {};
  for (const m of mappings.filter((v) => v.table.trim() && v.column.trim())) {
    result[m.cmsField] = row[m.column as keyof typeof row];
  }
  return result;
}

export function mapArticleToRow(article: Record<string, unknown>, mappings: FieldMapping[]) {
  const row: Record<string, unknown> = {};
  for (const m of mappings.filter((v) => v.table.trim() && v.column.trim())) {
    const value = article[m.cmsField];
    if (value !== undefined) {
      row[m.column] = value;
    }
  }
  return row;
}

export function hasConfiguredArticleMappings(mappings: FieldMapping[]): boolean {
  const usable = mappings.filter((mapping) => mapping.table.trim() && mapping.column.trim());
  if (usable.length === 0) return false;
  return !usable.every((mapping) => mapping.table.trim() === 'cms_articles');
}

export function resolveArticlesTable(mappings: FieldMapping[]): string {
  if (!hasConfiguredArticleMappings(mappings)) {
    throw new Error('Article mappings are not configured yet.');
  }
  const preferredFields: CmsField[] = ['title', 'id', 'slug', 'content', 'updated_at', 'published_at', 'created_at'];

  for (const field of preferredFields) {
    const match = mappings.find((mapping) => mapping.cmsField === field && mapping.table.trim() && mapping.column.trim());
    if (match) {
      return match.table;
    }
  }

  const fallback = mappings.find((mapping) => mapping.table.trim() && mapping.column.trim());
  if (!fallback) throw new Error('Cannot resolve mapped articles table.');
  return fallback.table;
}

export function hasMappedField(mappings: FieldMapping[], field: CmsField): boolean {
  if (!hasConfiguredArticleMappings(mappings)) return false;
  return mappings.some((m) => m.cmsField === field && m.table.trim() && m.column.trim());
}
