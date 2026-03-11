import type { ArticleDetectionResult, DetectedField, FieldMapping, SchemaGraph, SchemaGraphColumn, SchemaGraphTable } from '../types';

const articleTableHints = ['article', 'articles', 'post', 'posts', 'blog', 'blogs', 'entry', 'entries', 'story', 'stories', 'news'];

const fieldCandidates = {
  id: ['id', 'article_id', 'post_id'],
  title: ['title', 'headline', 'name'],
  slug: ['slug', 'permalink', 'handle'],
  content: ['content', 'body', 'content_md', 'markdown', 'html', 'description'],
  status: ['status', 'state'],
  published_at: ['published_at', 'published_on', 'publish_at', 'publish_date', 'live_at'],
  updated_at: ['updated_at', 'updated_on', 'modified_at', 'modified_on'],
} satisfies Record<keyof ArticleDetectionResult['fields'], string[]>;

function clampConfidence(value: number): number {
  return Math.max(0, Math.min(1, Number(value.toFixed(2))));
}

function hasHint(haystack: string, hints: string[]) {
  const normalized = haystack.toLowerCase();
  return hints.some((hint) => normalized === hint || normalized.includes(hint));
}

function tableScore(table: SchemaGraphTable): { score: number; evidence: string[] } {
  let score = 0;
  const evidence: string[] = [];
  const columnNames = new Set(table.columns.map((column) => column.name.toLowerCase()));

  if (hasHint(table.name, articleTableHints)) {
    score += 5;
    evidence.push(`table name looks article-like (${table.name})`);
  }
  if (columnNames.has('title') || columnNames.has('headline')) {
    score += 3;
    evidence.push('has a likely title column');
  }
  if (columnNames.has('slug')) {
    score += 2;
    evidence.push('has a slug column');
  }
  if (['content', 'body', 'content_md', 'markdown', 'html'].some((name) => columnNames.has(name))) {
    score += 4;
    evidence.push('has a likely content column');
  }
  if (['published_at', 'publish_at', 'publish_date'].some((name) => columnNames.has(name))) {
    score += 2;
    evidence.push('has a publish timestamp');
  }
  if (['updated_at', 'modified_at'].some((name) => columnNames.has(name))) {
    score += 1;
    evidence.push('has an update timestamp');
  }
  if (table.likelyJunction) {
    score -= 4;
    evidence.push('looks like a junction table');
  }

  return { score, evidence };
}

function columnScore(column: SchemaGraphColumn, aliases: string[], preferredKinds: SchemaGraphColumn['kind'][]): { score: number; evidence: string[] } {
  let score = 0;
  const evidence: string[] = [];
  const name = column.name.toLowerCase();

  if (aliases.includes(name)) {
    score += 5;
    evidence.push(`column name matches ${name}`);
  } else if (aliases.some((alias) => name.includes(alias))) {
    score += 3;
    evidence.push(`column name is close to ${name}`);
  }

  if (preferredKinds.includes(column.kind)) {
    score += 2;
    evidence.push(`column kind ${column.kind} fits`);
  }

  if (column.kind === 'unknown') {
    score += 0.5;
  }

  return { score, evidence };
}

function detectField(
  table: SchemaGraphTable,
  aliases: string[],
  preferredKinds: SchemaGraphColumn['kind'][],
  fallback?: (column: SchemaGraphColumn) => boolean,
): DetectedField {
  const ranked = table.columns
    .map((column) => {
      let result = columnScore(column, aliases, preferredKinds);
      if (fallback?.(column)) {
        result = {
          score: result.score + 1.5,
          evidence: [...result.evidence, 'matched a fallback heuristic'],
        };
      }
      return { column, ...result };
    })
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score);

  const best = ranked[0];
  if (!best) {
    return { column: null, confidence: 0, evidence: [] };
  }

  return {
    column: best.column.name,
    confidence: clampConfidence(best.score / 7),
    evidence: best.evidence,
  };
}

export function detectArticleSource(graph: SchemaGraph): ArticleDetectionResult {
  const rankedTables = graph.tables
    .map((table) => ({ table, ...tableScore(table) }))
    .sort((left, right) => right.score - left.score);

  const bestTable = rankedTables[0];
  if (!bestTable || bestTable.score <= 0) {
    return {
      table: null,
      confidence: 0,
      evidence: [],
      fields: {
        id: { column: null, confidence: 0, evidence: [] },
        title: { column: null, confidence: 0, evidence: [] },
        slug: { column: null, confidence: 0, evidence: [] },
        content: { column: null, confidence: 0, evidence: [] },
        status: { column: null, confidence: 0, evidence: [] },
        published_at: { column: null, confidence: 0, evidence: [] },
        updated_at: { column: null, confidence: 0, evidence: [] },
      },
    };
  }

  const table = bestTable.table;
  const fields: ArticleDetectionResult['fields'] = {
    id: detectField(table, fieldCandidates.id, ['uuid', 'integer', 'text'], (column) => column.isPrimaryKey),
    title: detectField(table, fieldCandidates.title, ['text']),
    slug: detectField(table, fieldCandidates.slug, ['text']),
    content: detectField(table, fieldCandidates.content, ['text', 'json']),
    status: detectField(table, fieldCandidates.status, ['text']),
    published_at: detectField(table, fieldCandidates.published_at, ['timestamp', 'text']),
    updated_at: detectField(table, fieldCandidates.updated_at, ['timestamp', 'text']),
  };

  const fieldConfidenceValues = Object.values(fields)
    .map((field) => field.confidence)
    .filter((value) => value > 0);
  const averageFieldConfidence =
    fieldConfidenceValues.length > 0
      ? fieldConfidenceValues.reduce((total, value) => total + value, 0) / fieldConfidenceValues.length
      : 0;

  return {
    table: table.ref,
    confidence: clampConfidence((bestTable.score / 17 + averageFieldConfidence) / 2),
    evidence: bestTable.evidence,
    fields,
  };
}

export function inferMappingsFromArticleDetection(detection: ArticleDetectionResult): FieldMapping[] {
  if (!detection.table) return [];
  const tableRef = detection.table;

  const mappings: FieldMapping[] = [];

  const pushField = (
    cmsField: FieldMapping['cmsField'],
    column: string | null,
    kind: FieldMapping['kind'],
    required: boolean,
  ) => {
    if (!column) return;
    mappings.push({
      cmsField,
      table: tableRef,
      column,
      kind,
      required,
    });
  };

  pushField('id', detection.fields.id.column, 'uuid', true);
  pushField('title', detection.fields.title.column, 'text', true);
  pushField('slug', detection.fields.slug.column, 'text', true);
  pushField('content', detection.fields.content.column, 'text', true);
  pushField('status', detection.fields.status.column, 'text', false);
  pushField('published_at', detection.fields.published_at.column, 'timestamp', true);
  pushField('updated_at', detection.fields.updated_at.column, 'timestamp', true);

  return mappings;
}
