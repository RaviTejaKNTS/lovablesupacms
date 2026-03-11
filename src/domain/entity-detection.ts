import type { CmsField, EntityDetectionResult, SchemaGraph, SchemaGraphTable } from '../types';

function clampConfidence(value: number) {
  return Math.max(0, Math.min(1, Number(value.toFixed(2))));
}

function getArticleTable(graph: SchemaGraph, tableRef: string | null) {
  if (!tableRef) return null;
  return graph.tables.find((table) => table.ref === tableRef || table.name === tableRef) ?? null;
}

function hasColumn(table: SchemaGraphTable | null, names: string[]) {
  if (!table) return false;
  const set = new Set(table.columns.map((column) => column.name.toLowerCase()));
  return names.some((name) => set.has(name));
}

function findColumn(table: SchemaGraphTable | null, names: string[]) {
  if (!table) return null;
  const lower = names.map((name) => name.toLowerCase());
  return table.columns.find((column) => lower.includes(column.name.toLowerCase())) ?? null;
}

function bestLabelColumn(table: SchemaGraphTable | null) {
  if (!table) return null;
  return findColumn(table, ['name', 'display_name', 'full_name', 'first_name', 'title', 'slug', 'email']);
}

function detectAuthorTable(graph: SchemaGraphTable[]) {
  return graph
    .map((table) => {
      let score = 0;
      const evidence: string[] = [];
      if (table.name.includes('author')) {
        score += 4;
        evidence.push(`table name looks author-like (${table.name})`);
      }
      if (table.name.includes('user') || table.name.includes('profile')) {
        score += 2;
        evidence.push('table name looks user/profile-like');
      }
      if (bestLabelColumn(table)) {
        score += 2;
        evidence.push('has a likely display column');
      }
      if (hasColumn(table, ['first_name', 'last_name'])) {
        score += 2;
        evidence.push('has first/last name columns');
      }
      if (hasColumn(table, ['id', 'user_id', 'author_id'])) {
        score += 1;
        evidence.push('has a likely key column');
      }
      return { table, score, evidence };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score)[0] ?? null;
}

function detectTaxonomyTable(graph: SchemaGraphTable[], entity: 'category' | 'tag') {
  const names = entity === 'category' ? ['category', 'categories'] : ['tag', 'tags'];
  return graph
    .map((table) => {
      let score = 0;
      const evidence: string[] = [];
      if (names.some((name) => table.name.includes(name))) {
        score += 4;
        evidence.push(`table name looks ${entity}-like (${table.name})`);
      }
      if (bestLabelColumn(table)) {
        score += 2;
        evidence.push('has a likely label column');
      }
      if (hasColumn(table, ['id', `${entity}_id`])) {
        score += 1;
        evidence.push('has a likely key column');
      }
      return { table, score, evidence };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score)[0] ?? null;
}

function detectJunctionTable(
  graph: SchemaGraphTable[],
  articleTable: SchemaGraphTable | null,
  targetTable: SchemaGraphTable | null,
) {
  if (!articleTable || !targetTable) return null;
  const articleHints = [articleTable.name, `${articleTable.name}_id`, 'article_id', 'post_id'];
  const targetHints = [targetTable.name, `${targetTable.name}_id`];
  return graph.find(
    (table) =>
      table.likelyJunction &&
      articleHints.some((hint) => table.relationKeyColumns.includes(hint)) &&
      targetHints.some((hint) => table.relationKeyColumns.includes(hint)),
  ) ?? null;
}

function findJoinColumn(table: SchemaGraphTable | null, names: string[]) {
  if (!table) return null;
  const lower = names.map((name) => name.toLowerCase());
  return table.columns.find((column) => lower.includes(column.name.toLowerCase()))?.name ?? null;
}

function detectEmbeddedTaxonomy(articleTable: SchemaGraphTable | null, entity: 'category' | 'tag') {
  if (!articleTable) return null;
  const fieldNames = entity === 'category' ? ['categories', 'category', 'category_name'] : ['tags', 'tag', 'tag_list'];
  const column = findColumn(articleTable, fieldNames);
  if (!column) return null;
  return column;
}

export function detectAuthorSource(graph: SchemaGraph, articleTableRef: string | null): EntityDetectionResult {
  const articleTable = getArticleTable(graph, articleTableRef);
  const authorRefColumn = findColumn(articleTable, ['author_id', 'user_id']);
  const embeddedAuthorColumn = findColumn(articleTable, ['author_name', 'author', 'author_email']);
  const candidate = detectAuthorTable(graph.tables.filter((table) => table !== articleTable));

  if (authorRefColumn && candidate) {
    return {
      entity: 'author',
      kind: 'foreign_key',
      table: candidate.table.ref,
      relationField: authorRefColumn.name as CmsField,
      keyColumn: findColumn(candidate.table, ['id', 'user_id', 'author_id'])?.name ?? 'id',
      labelColumn: bestLabelColumn(candidate.table)?.name ?? 'name',
      confidence: clampConfidence((candidate.score + 2) / 8),
      evidence: [...candidate.evidence, `article table references ${authorRefColumn.name}`],
    };
  }

  if (embeddedAuthorColumn) {
    return {
      entity: 'author',
      kind: 'embedded',
      table: articleTable?.ref ?? null,
      valueColumn: embeddedAuthorColumn.name,
      confidence: 0.62,
      evidence: [`article rows contain ${embeddedAuthorColumn.name}`],
    };
  }

  if (authorRefColumn) {
    return {
      entity: 'author',
      kind: 'embedded',
      table: articleTable?.ref ?? null,
      relationField: authorRefColumn.name as CmsField,
      confidence: 0.4,
      evidence: [`article rows contain ${authorRefColumn.name} but no related author source was identified`],
    };
  }

  return {
    entity: 'author',
    kind: 'none',
    table: null,
    confidence: 0,
    evidence: [],
  };
}

export function detectTaxonomySource(
  graph: SchemaGraph,
  articleTableRef: string | null,
  entity: 'category' | 'tag',
): EntityDetectionResult {
  const articleTable = getArticleTable(graph, articleTableRef);
  const directColumn = detectEmbeddedTaxonomy(articleTable, entity);
  const taxonomyCandidate = detectTaxonomyTable(graph.tables.filter((table) => table !== articleTable), entity);
  const junction = detectJunctionTable(graph.tables, articleTable, taxonomyCandidate?.table ?? null);

  if (taxonomyCandidate && junction) {
    return {
      entity,
      kind: 'join',
      table: taxonomyCandidate.table.ref,
      joinTable: junction.ref,
      articleJoinColumn:
        findJoinColumn(junction, [`${articleTable?.name}_id`, 'article_id', 'post_id']) ??
        findJoinColumn(junction, [articleTable?.name ?? '']),
      targetJoinColumn:
        findJoinColumn(junction, [`${entity}_id`, `${taxonomyCandidate.table.name}_id`, taxonomyCandidate.table.name]) ??
        findJoinColumn(junction, [taxonomyCandidate.table.name]),
      keyColumn: findColumn(taxonomyCandidate.table, ['id', `${entity}_id`])?.name ?? 'id',
      labelColumn: bestLabelColumn(taxonomyCandidate.table)?.name ?? 'name',
      confidence: clampConfidence((taxonomyCandidate.score + 3) / 9),
      evidence: [...taxonomyCandidate.evidence, `junction table ${junction.name} links articles to ${entity}s`],
    };
  }

  if (directColumn) {
    const kind = directColumn.kind === 'json' ? 'json_array' : directColumn.kind === 'array' ? 'array' : 'embedded';
    return {
      entity,
      kind,
      table: articleTable?.ref ?? null,
      valueColumn: directColumn.name,
      confidence: directColumn.kind === 'text' ? 0.58 : 0.7,
      evidence: [`article rows contain ${directColumn.name} as ${directColumn.kind}`],
    };
  }

  if (taxonomyCandidate) {
    return {
      entity,
      kind: 'table',
      table: taxonomyCandidate.table.ref,
      keyColumn: findColumn(taxonomyCandidate.table, ['id', `${entity}_id`])?.name ?? 'id',
      labelColumn: bestLabelColumn(taxonomyCandidate.table)?.name ?? 'name',
      confidence: clampConfidence(taxonomyCandidate.score / 7),
      evidence: taxonomyCandidate.evidence,
    };
  }

  return {
    entity,
    kind: 'none',
    table: null,
    confidence: 0,
    evidence: [],
  };
}
