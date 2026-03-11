import type { CmsProject, EntityListRecord } from '../types';
import { getEntityModel } from './canonical-content';
import { resolveArticlesTable } from './mapping';
import { listRowsFromTable } from '../lib/supabase';

function articleTable(project: CmsProject) {
  return getEntityModel(project, 'article')?.source.table ?? resolveArticlesTable(project.mappings);
}

function toLabel(value: unknown) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function compositeName(record: Record<string, unknown>) {
  const first = toLabel(record.first_name);
  const last = toLabel(record.last_name);
  return `${first} ${last}`.trim();
}

function rowLabel(row: Record<string, unknown>, preferred?: string | null, fallbackKey?: string | null) {
  const preferredLabel = preferred ? toLabel(row[preferred]) : '';
  if (preferredLabel) return preferredLabel;

  const derived = [
    compositeName(row),
    toLabel(row.name),
    toLabel(row.display_name),
    toLabel(row.full_name),
    toLabel(row.title),
    toLabel(row.slug),
    toLabel(row.email),
    fallbackKey ? toLabel(row[fallbackKey]) : '',
  ].find(Boolean);

  return derived ?? '';
}

function uniqueRecords(records: EntityListRecord[]) {
  const seen = new Set<string>();
  return records.filter((record) => {
    const key = `${record.id}::${record.label}`;
    if (!record.label || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseEmbeddedValues(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => {
        if (typeof item === 'string') return [item.trim()];
        if (item && typeof item === 'object') {
          const record = item as Record<string, unknown>;
          return [toLabel(record.name), toLabel(record.title), toLabel(record.slug)].filter(Boolean);
        }
        return [];
      })
      .filter(Boolean);
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        return parseEmbeddedValues(JSON.parse(trimmed));
      } catch {
        return trimmed
          .split(/[,\n;|]/)
          .map((entry) => entry.trim())
          .filter(Boolean);
      }
    }
    return trimmed
      .split(/[,\n;|]/)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const direct = [
      toLabel(record.name),
      toLabel(record.title),
      toLabel(record.slug),
      compositeName(record),
    ].filter(Boolean);

    const nested = ['items', 'values', 'data', 'nodes']
      .flatMap((key) => parseEmbeddedValues(record[key]))
      .filter(Boolean);

    return [...direct, ...nested];
  }

  return [];
}

function normalizeSearch(records: EntityListRecord[], search: string) {
  const query = search.trim().toLowerCase();
  if (!query) return records;
  return records.filter((record) => `${record.label} ${record.detail ?? ''}`.toLowerCase().includes(query));
}

export function paginateEntityRecords(records: EntityListRecord[], page: number, pageSize: number) {
  const safePage = Math.max(1, page);
  const safePageSize = Math.max(1, pageSize);
  const start = (safePage - 1) * safePageSize;
  return {
    total: records.length,
    page: safePage,
    pageSize: safePageSize,
    items: records.slice(start, start + safePageSize),
    hasPrevious: start > 0,
    hasNext: start + safePageSize < records.length,
  };
}

export async function listEntityRecords(
  project: CmsProject,
  entity: 'author' | 'category' | 'tag',
  limit = 24,
): Promise<EntityListRecord[]> {
  const model = getEntityModel(project, entity);
  if (!model || model.capability === 'not_available' || model.source.kind === 'none') return [];

  if (model.source.kind === 'table' && model.source.table) {
    const rows = await listRowsFromTable(project, model.source.table, [model.source.keyColumn ?? 'id', model.source.labelColumn ?? 'name'], limit);
    return uniqueRecords(
      rows.map((row) => ({
        id: toLabel(row[model.source.keyColumn ?? 'id']) || rowLabel(row, model.source.labelColumn ?? 'name', model.source.keyColumn ?? 'id'),
        label: rowLabel(row, model.source.labelColumn ?? 'name', model.source.keyColumn ?? 'id'),
      })),
    );
  }

  if (model.source.kind === 'foreign_key' && model.source.table && model.source.relationField) {
    const sourceArticleTable = articleTable(project);
    if (!sourceArticleTable) return [];
    const articleRows = await listRowsFromTable(project, sourceArticleTable, [model.source.relationField], limit * 4);
    const ids = Array.from(
      new Set(articleRows.map((row) => toLabel(row[model.source.relationField ?? ''])).filter(Boolean)),
    ).slice(0, limit);
    if (ids.length === 0) return [];
    const targetRows = await listRowsFromTable(
      project,
      model.source.table,
      [model.source.keyColumn ?? 'id', model.source.labelColumn ?? 'name'],
      limit * 2,
      { column: model.source.keyColumn ?? 'id', values: ids },
    );
    return uniqueRecords(
      targetRows
        .filter((row) => ids.includes(toLabel(row[model.source.keyColumn ?? 'id'])))
        .map((row) => ({
          id: toLabel(row[model.source.keyColumn ?? 'id']) || rowLabel(row, model.source.labelColumn ?? 'name', model.source.keyColumn ?? 'id'),
          label: rowLabel(row, model.source.labelColumn ?? 'name', model.source.keyColumn ?? 'id'),
          detail: model.source.relationField,
        })),
    );
  }

  if (model.source.kind === 'join' && model.source.table && model.source.joinTable) {
    const joinRows = await listRowsFromTable(
      project,
      model.source.joinTable,
      [model.source.articleJoinColumn ?? '', model.source.targetJoinColumn ?? ''],
      limit * 8,
    );
    const targetIds = Array.from(
      new Set(joinRows.map((row) => toLabel(row[model.source.targetJoinColumn ?? ''])).filter(Boolean)),
    ).slice(0, limit);
    if (targetIds.length === 0) return [];

    const targetRows = await listRowsFromTable(
      project,
      model.source.table,
      [model.source.keyColumn ?? 'id', model.source.labelColumn ?? 'name'],
      limit * 2,
      { column: model.source.keyColumn ?? 'id', values: targetIds },
    );
    return uniqueRecords(
      targetRows
        .filter((row) => targetIds.includes(toLabel(row[model.source.keyColumn ?? 'id'])))
        .map((row) => ({
          id: toLabel(row[model.source.keyColumn ?? 'id']) || rowLabel(row, model.source.labelColumn ?? 'name', model.source.keyColumn ?? 'id'),
          label: rowLabel(row, model.source.labelColumn ?? 'name', model.source.keyColumn ?? 'id'),
          detail: model.source.joinTable,
        })),
    );
  }

  if (model.source.kind === 'array' || model.source.kind === 'json_array' || model.source.kind === 'embedded') {
    const sourceTable = model.source.table ?? articleTable(project);
    const valueColumn = model.source.valueColumn ?? model.source.relationField ?? null;
    if (!sourceTable || !valueColumn) return [];

    const rows = await listRowsFromTable(project, sourceTable, [valueColumn], limit * 6);
    const values = rows.flatMap((row) => parseEmbeddedValues(row[valueColumn]));
    const distinct = Array.from(new Set(values.filter(Boolean))).slice(0, limit);
    return distinct.map((value) => ({
      id: value,
      label: value,
      rawValue: valueColumn,
    }));
  }

  return [];
}

export async function resolveArticleEntityDisplays(
  project: CmsProject,
  rows: Array<{ id: string; author_id?: string; tags?: string[]; categories?: string[] }>,
) {
  const authorModel = getEntityModel(project, 'author');
  const tagModel = getEntityModel(project, 'tag');
  const categoryModel = getEntityModel(project, 'category');

  const authorLabels: Record<string, string> = {};
  const tagsByArticleId: Record<string, string[]> = Object.fromEntries(rows.map((row) => [row.id, row.tags ?? []]));
  const categoriesByArticleId: Record<string, string[]> = Object.fromEntries(rows.map((row) => [row.id, row.categories ?? []]));

  if (authorModel?.source.kind && ['table', 'foreign_key'].includes(authorModel.source.kind) && authorModel.source.table) {
    const authorIds = Array.from(new Set(rows.map((row) => row.author_id).filter((value): value is string => Boolean(value))));
    if (authorIds.length > 0) {
      const authorRows = await listRowsFromTable(
        project,
        authorModel.source.table,
        [authorModel.source.keyColumn ?? 'id', authorModel.source.labelColumn ?? 'name'],
        authorIds.length * 2,
        { column: authorModel.source.keyColumn ?? 'id', values: authorIds },
      );
      for (const row of authorRows) {
        const id = toLabel(row[authorModel.source.keyColumn ?? 'id']);
        const label = toLabel(row[authorModel.source.labelColumn ?? 'name']) || id;
        if (id) authorLabels[id] = label;
      }
    }
  }

  async function resolveJoinTaxonomy(
    model: ReturnType<typeof getEntityModel>,
    target: Record<string, string[]>,
  ) {
    if (!model || model.source.kind !== 'join' || !model.source.joinTable || !model.source.table) return;
    const articleIds = rows.map((row) => row.id).filter(Boolean);
    if (articleIds.length === 0) return;

    const joinRows = await listRowsFromTable(
      project,
      model.source.joinTable,
      [model.source.articleJoinColumn ?? '', model.source.targetJoinColumn ?? ''],
      articleIds.length * 10,
      { column: model.source.articleJoinColumn ?? '', values: articleIds },
    );
    const targetIds = Array.from(
      new Set(joinRows.map((row) => toLabel(row[model.source.targetJoinColumn ?? ''])).filter(Boolean)),
    );
    if (targetIds.length === 0) return;

    const targetRows = await listRowsFromTable(
      project,
      model.source.table,
      [model.source.keyColumn ?? 'id', model.source.labelColumn ?? 'name'],
      targetIds.length * 2,
      { column: model.source.keyColumn ?? 'id', values: targetIds },
    );
    const labelById = Object.fromEntries(
      targetRows.map((row) => [
        toLabel(row[model.source.keyColumn ?? 'id']),
        rowLabel(row, model.source.labelColumn ?? 'name', model.source.keyColumn ?? 'id'),
      ]),
    );

    for (const joinRow of joinRows) {
      const articleId = toLabel(joinRow[model.source.articleJoinColumn ?? '']);
      const targetId = toLabel(joinRow[model.source.targetJoinColumn ?? '']);
      if (!articleId || !targetId || !labelById[targetId]) continue;
      target[articleId] = Array.from(new Set([...(target[articleId] ?? []), labelById[targetId]]));
    }
  }

  await Promise.all([
    resolveJoinTaxonomy(tagModel, tagsByArticleId),
    resolveJoinTaxonomy(categoryModel, categoriesByArticleId),
  ]);

  return {
    authorLabels,
    tagsByArticleId,
    categoriesByArticleId,
  };
}

export function filterEntityRecords(records: EntityListRecord[], search: string) {
  return normalizeSearch(records, search);
}
