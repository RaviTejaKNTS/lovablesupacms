'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { detectArticleSource, inferMappingsFromArticleDetection } from '../../domain/article-detection';
import { buildProjectContentModel } from '../../domain/canonical-content';
import { detectAuthorSource, detectTaxonomySource } from '../../domain/entity-detection';
import { inferRelationMappings, validateContentModel, validateMappings } from '../../domain/mapping';
import { buildSchemaGraph } from '../../domain/schema-graph';
import { Screen } from '../../components/layout/screen';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Select } from '../../components/ui/select';
import { useProject } from '../../lib/project-context';
import { listSchemaColumns, listStorageBuckets } from '../../lib/supabase';
import type {
  CanonicalEntityName,
  CmsField,
  CmsProject,
  ColumnKind,
  EntitySourceStrategyKind,
  FieldMapping,
  ProjectContentModel,
  RelationMapping,
  SchemaColumn,
} from '../../types';

const fieldOptions: CmsField[] = [
  'id',
  'title',
  'slug',
  'content',
  'status',
  'is_published',
  'created_at',
  'updated_at',
  'published_at',
  'excerpt',
  'seo_title',
  'meta_description',
  'canonical_url',
  'og_image',
  'cover_image',
  'tags',
  'categories',
  'author_id',
  'reading_time',
  'noindex',
  'featured',
  'language',
  'series',
  'custom_json',
];

const articleFieldGroups: Array<{ title: string; description: string; fields: CmsField[] }> = [
  {
    title: 'Required Fields',
    description: 'Start with the fields TheSupaPress must understand to read and save articles.',
    fields: ['id', 'title', 'slug', 'content', 'excerpt', 'status', 'published_at', 'updated_at'],
  },
];
const firstClassArticleFields = articleFieldGroups.flatMap((group) => group.fields);
const advancedFieldOptions = fieldOptions.filter((field) => !firstClassArticleFields.includes(field));
const kindOptions: ColumnKind[] = ['text', 'boolean', 'timestamp', 'uuid', 'integer', 'json', 'array', 'unknown'];
const supportingEntityOptions: CanonicalEntityName[] = ['author', 'category', 'tag', 'media'];
const strategyOptionsByEntity: Record<CanonicalEntityName, EntitySourceStrategyKind[]> = {
  article: ['table', 'none'],
  author: ['table', 'foreign_key', 'embedded', 'none'],
  category: ['table', 'join', 'array', 'json_array', 'embedded', 'none'],
  tag: ['table', 'join', 'array', 'json_array', 'embedded', 'none'],
  media: ['bucket', 'none'],
};

const fieldLabels: Record<CmsField, string> = {
  id: 'Article ID',
  title: 'Title',
  slug: 'Slug',
  content: 'Content',
  status: 'Status',
  is_published: 'Is Published',
  created_at: 'Created At',
  updated_at: 'Updated At',
  published_at: 'Published At',
  excerpt: 'Excerpt',
  seo_title: 'SEO Title',
  meta_description: 'Meta Description',
  canonical_url: 'Canonical URL',
  og_image: 'OG Image',
  cover_image: 'Cover Image',
  tags: 'Tags',
  categories: 'Categories',
  author_id: 'Author',
  reading_time: 'Reading Time',
  noindex: 'No Index',
  featured: 'Featured',
  language: 'Language',
  series: 'Series',
  custom_json: 'Custom JSON',
};

const entityLabels: Record<CanonicalEntityName, string> = {
  article: 'Articles',
  author: 'Authors',
  category: 'Categories',
  tag: 'Tags',
  media: 'Media',
};

const strategyDescriptions: Record<EntitySourceStrategyKind, string> = {
  table: 'Read records directly from a dedicated source table.',
  foreign_key: 'Resolve records through a reference column stored on each article.',
  join: 'Resolve records through a junction table that links articles to another table.',
  array: 'Read values from an array column stored on the article row.',
  json_array: 'Read values from a JSON or JSONB field stored on the article row.',
  embedded: 'Read values directly from article columns or embedded article data.',
  bucket: 'Read media from a Supabase Storage bucket.',
  none: 'Leave this concept unconfigured for now.',
};

const entityModeLabels: Partial<Record<CanonicalEntityName, Partial<Record<EntitySourceStrategyKind, string>>>> = {
  author: {
    table: 'Separate table',
    foreign_key: 'Foreign key on article',
    embedded: 'Embedded on article',
    none: 'Not used',
  },
  category: {
    table: 'Separate table',
    join: 'Join table',
    array: 'Array column on article',
    json_array: 'JSON field on article',
    embedded: 'Embedded on article',
    none: 'Not used',
  },
  tag: {
    table: 'Separate table',
    join: 'Join table',
    array: 'Array column on article',
    json_array: 'JSON field on article',
    embedded: 'Embedded on article',
    none: 'Not used',
  },
  media: {
    bucket: 'Supabase storage bucket',
    none: 'Not used',
  },
};

function toTableRef(column: SchemaColumn) {
  return `${column.schema}.${column.table}`;
}

function columnKindFromDataType(dataType: string | null | undefined): ColumnKind {
  const normalized = String(dataType || '').toLowerCase();
  if (normalized.includes('bool')) return 'boolean';
  if (normalized.includes('timestamp') || normalized.includes('date') || normalized.includes('time')) return 'timestamp';
  if (normalized.includes('uuid')) return 'uuid';
  if (normalized.includes('json')) return 'json';
  if (normalized.includes('array') || normalized.startsWith('_')) return 'array';
  if (
    normalized.includes('int') ||
    normalized.includes('numeric') ||
    normalized.includes('decimal') ||
    normalized.includes('double') ||
    normalized.includes('real')
  ) {
    return 'integer';
  }
  if (
    normalized.includes('text') ||
    normalized.includes('char') ||
    normalized.includes('varchar') ||
    normalized.includes('citext')
  ) {
    return 'text';
  }
  return 'unknown';
}

function resolveTableRef(tableRef: string, options: string[]) {
  if (!tableRef.trim()) return '';
  if (options.includes(tableRef)) return tableRef;
  const matches = options.filter((option) => option.endsWith(`.${tableRef}`));
  if (matches.length === 1) return matches[0];
  return tableRef;
}

function createEmptyMapping(cmsField: CmsField): FieldMapping {
  return {
    cmsField,
    table: '',
    column: '',
    kind: 'unknown',
    required: false,
  };
}

function formatStrategyLabel(strategy: EntitySourceStrategyKind) {
  return strategy.replaceAll('_', ' ');
}

function modeLabel(entity: CanonicalEntityName, strategy: EntitySourceStrategyKind) {
  return entityModeLabels[entity]?.[strategy] ?? formatStrategyLabel(strategy);
}

function entitySourceSummary(project: ProjectContentModel['entities'] | null, field: CmsField) {
  if (!project) return null;
  if (field === 'author_id') {
    const source = project.author.source.kind;
    if (source === 'foreign_key') return 'Author is resolved from an article reference field.';
    if (source === 'embedded') return 'Author is stored directly on the article row.';
    if (source === 'none') return 'No author source is configured yet.';
  }
  if (field === 'categories') {
    const source = project.category.source.kind;
    if (source === 'join') return 'Categories are resolved through a join table.';
    if (source === 'table') return 'Categories come from a dedicated categories source.';
    if (source === 'array' || source === 'json_array' || source === 'embedded') return 'Categories are stored directly on article rows.';
    if (source === 'none') return 'No category source is configured yet.';
  }
  if (field === 'tags') {
    const source = project.tag.source.kind;
    if (source === 'join') return 'Tags are resolved through a join table.';
    if (source === 'table') return 'Tags come from a dedicated tags source.';
    if (source === 'array' || source === 'json_array' || source === 'embedded') return 'Tags are stored directly on article rows.';
    if (source === 'none') return 'No tag source is configured yet.';
  }
  if (field === 'custom_json') return 'Stores extra article-specific payload as JSON.';
  if (field === 'cover_image') return 'Maps the article cover image URL or asset reference.';
  if (field === 'seo_title' || field === 'meta_description' || field === 'canonical_url' || field === 'og_image' || field === 'noindex') {
    return 'These fields collectively power the canonical SEO object.';
  }
  return null;
}

function requiresDirectArticleColumn(project: ProjectContentModel['entities'] | null, field: CmsField) {
  if (!project) return true;
  if (field === 'author_id') {
    return project.author.source.kind === 'foreign_key' || project.author.source.kind === 'embedded';
  }
  if (field === 'categories') {
    return ['array', 'json_array', 'embedded'].includes(project.category.source.kind);
  }
  if (field === 'tags') {
    return ['array', 'json_array', 'embedded'].includes(project.tag.source.kind);
  }
  return true;
}

function strategyHint(entity: CanonicalEntityName, strategy: EntitySourceStrategyKind) {
  if (entity === 'author' && strategy === 'foreign_key') return 'Use this when the article row stores an author id like `author_id`.';
  if ((entity === 'category' || entity === 'tag') && strategy === 'join') {
    return 'Use this when articles and taxonomy values are linked through a junction table.';
  }
  if ((entity === 'category' || entity === 'tag') && (strategy === 'array' || strategy === 'json_array')) {
    return 'Use this when article rows store categories or tags directly in one field.';
  }
  if (entity === 'media' && strategy === 'bucket') return 'Use this when media files live in a Supabase Storage bucket.';
  if (strategy === 'embedded') return 'Use this when display values live directly on the article row.';
  if (strategy === 'table') return 'Use this when the concept has its own dedicated source table.';
  return strategyDescriptions[strategy];
}

function preserveScrollAroundUpdate(update: () => void) {
  const beforeY = window.scrollY;
  update();
  requestAnimationFrame(() => {
    if (Math.abs(window.scrollY - beforeY) > 1) {
      window.scrollTo({ top: beforeY });
    }
  });
}

interface MappingPageProps {
  onSaveComplete?: () => void | Promise<void>;
  primaryActionLabel?: string;
  hideOpenArticlesAction?: boolean;
  embedded?: boolean;
}

export function MappingPage({
  onSaveComplete,
  primaryActionLabel = 'Save And Open Articles',
  hideOpenArticlesAction = false,
  embedded = false,
}: MappingPageProps = {}) {
  const router = useRouter();
  const { activeProject, upsertProject } = useProject();
  const [schemaColumns, setSchemaColumns] = useState<SchemaColumn[]>([]);
  const [loadingSchema, setLoadingSchema] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [fieldMappings, setFieldMappings] = useState<FieldMapping[]>([]);
  const [relationMappings, setRelationMappings] = useState<RelationMapping[]>([]);
  const [entityModels, setEntityModels] = useState<ProjectContentModel['entities'] | null>(null);
  const [bucketOptions, setBucketOptions] = useState<string[]>([]);

  const schemaGraph = useMemo(() => buildSchemaGraph(schemaColumns), [schemaColumns]);
  const tableOptions = useMemo(() => Array.from(new Set(schemaColumns.map(toTableRef))).sort((a, b) => a.localeCompare(b)), [schemaColumns]);
  const columnsByTable = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const column of schemaColumns) {
      const ref = toTableRef(column);
      const existing = map.get(ref) ?? [];
      existing.push(column.column);
      map.set(ref, Array.from(new Set(existing)).sort((a, b) => a.localeCompare(b)));
    }
    return map;
  }, [schemaColumns]);

  const detections = useMemo(() => {
    if (!activeProject) return null;
    const article = activeProject.contentModel?.detections?.article ?? detectArticleSource(schemaGraph);
    const author = activeProject.contentModel?.detections?.author ?? detectAuthorSource(schemaGraph, article.table);
    const category = activeProject.contentModel?.detections?.category ?? detectTaxonomySource(schemaGraph, article.table, 'category');
    const tag = activeProject.contentModel?.detections?.tag ?? detectTaxonomySource(schemaGraph, article.table, 'tag');
    return { article, author, category, tag };
  }, [activeProject, schemaGraph]);

  useEffect(() => {
    if (!activeProject) return;
    const project = activeProject;
    let cancelled = false;

    async function loadSchema() {
      setLoadingSchema(true);
      try {
        const [nextColumns, nextBuckets] = await Promise.all([
          listSchemaColumns(project).catch(() => [] as SchemaColumn[]),
          listStorageBuckets(project).catch(() => [] as string[]),
        ]);
        if (!cancelled) {
          setSchemaColumns(nextColumns);
          setBucketOptions(nextBuckets);
        }
      } finally {
        if (!cancelled) setLoadingSchema(false);
      }
    }

    void loadSchema();
    return () => {
      cancelled = true;
    };
  }, [activeProject]);

  useEffect(() => {
    if (!activeProject) return;
    const contentModel = buildProjectContentModel(activeProject, detections ? { detections } : undefined);
    const normalizedTableOptions = Array.from(new Set(schemaColumns.map(toTableRef)));

    setFieldMappings(
      fieldOptions.map((field) => {
        const existing = activeProject.mappings.find((mapping) => mapping.cmsField === field) ?? createEmptyMapping(field);
        return {
          ...existing,
          table: resolveTableRef(existing.table, normalizedTableOptions),
        };
      }),
    );
    setRelationMappings(
      activeProject.relationMappings?.length
        ? activeProject.relationMappings.map((relation) => ({
            ...relation,
            sourceTable: resolveTableRef(relation.sourceTable, normalizedTableOptions),
          }))
        : [],
    );
    setEntityModels(contentModel.entities);
  }, [activeProject, detections, schemaColumns]);

  const project = activeProject;
  const isAdmin = project?.currentUserRole === 'admin';
  const articleTable = (() => {
    const fromEntity = entityModels?.article.source.table ?? '';
    if (fromEntity) return resolveTableRef(fromEntity, tableOptions);
    const fromMappings = fieldMappings.find((mapping) => firstClassArticleFields.includes(mapping.cmsField) && mapping.table)?.table ?? '';
    if (fromMappings) return resolveTableRef(fromMappings, tableOptions);
    return detections?.article.table ?? '';
  })();

  function columnsForTable(table: string | null | undefined) {
    return table ? columnsByTable.get(table) ?? [] : [];
  }

  function schemaColumnFor(table: string | null | undefined, columnName: string | null | undefined) {
    if (!table || !columnName) return null;
    return (
      schemaColumns.find((column) => toTableRef(column) === table && column.column === columnName) ??
      schemaColumns.find((column) => column.table === table && column.column === columnName) ??
      null
    );
  }

  const draftProject = useMemo<CmsProject | null>(() => {
    if (!project || !entityModels) return null;
    const usableMappings = fieldMappings.filter((mapping) => mapping.table.trim() && mapping.column.trim());
    const usableRelations = relationMappings.filter(
      (relation) => relation.sourceTable.trim() && relation.keyColumn.trim() && relation.labelColumn.trim(),
    );

    return {
      ...project,
      mappings: usableMappings,
      relationMappings: usableRelations,
      mediaBucket: entityModels.media.source.kind === 'bucket' ? entityModels.media.source.bucket?.trim() || '' : '',
      contentModel: buildProjectContentModel(
        {
          ...project,
          mappings: usableMappings,
          relationMappings: usableRelations,
          mediaBucket: entityModels.media.source.kind === 'bucket' ? entityModels.media.source.bucket?.trim() || '' : '',
          contentModel: {
            ...(project.contentModel ?? { detections: {} }),
            entities: entityModels,
          } as ProjectContentModel,
        },
        detections ? { detections } : undefined,
      ),
    };
  }, [detections, entityModels, fieldMappings, project, relationMappings]);

  const mappingErrors = useMemo(() => {
    if (!draftProject) return [];
    return [
      ...validateMappings(draftProject.mappings, schemaColumns),
      ...validateContentModel(draftProject.contentModel, schemaColumns),
    ];
  }, [draftProject, schemaColumns]);

  function mappingForField(cmsField: CmsField) {
    return fieldMappings.find((mapping) => mapping.cmsField === cmsField) ?? createEmptyMapping(cmsField);
  }

  function updateFieldMappingByField(cmsField: CmsField, patch: Partial<FieldMapping>) {
    setFieldMappings((current) =>
      current.map((item) => (item.cmsField === cmsField ? { ...item, ...patch, cmsField } : item)),
    );
  }

  function setFieldColumn(cmsField: CmsField, table: string, column: string) {
    const schemaColumn = schemaColumnFor(table, column);
    updateFieldMappingByField(cmsField, {
      table,
      column,
      kind: columnKindFromDataType(schemaColumn?.dataType),
    });
  }

  function setArticleTable(nextTable: string) {
    setFieldMappings((current) =>
      current.map((item) =>
        fieldOptions.includes(item.cmsField)
          ? {
              ...item,
              table: nextTable,
              column: item.table === nextTable ? item.column : '',
            }
          : item,
      ),
    );
    updateEntityModel('article', {
      source: {
        ...(entityModels?.article.source ?? {}),
        kind: nextTable ? 'table' : 'none',
        table: nextTable || null,
      },
    });
  }

  function updateEntityModel(entity: CanonicalEntityName, patch: Partial<ProjectContentModel['entities'][CanonicalEntityName]>) {
    setEntityModels((current) => {
      if (!current) return current;
      const target = current[entity];
      return {
        ...current,
        [entity]: {
          ...target,
          ...patch,
          source: {
            ...target.source,
            ...(patch.source ?? {}),
          },
          fields: {
            ...target.fields,
            ...(patch.fields ?? {}),
          },
        },
      };
    });
  }

  function resetToDetection() {
    if (!project) return;
    const article = detectArticleSource(schemaGraph);
    const author = detectAuthorSource(schemaGraph, article.table);
    const category = detectTaxonomySource(schemaGraph, article.table, 'category');
    const tag = detectTaxonomySource(schemaGraph, article.table, 'tag');
    const inferredMappings = inferMappingsFromArticleDetection(article);
    const inferredRelations = inferRelationMappings(schemaGraph, inferredMappings);
    const inferredProject: CmsProject = {
      ...project,
      mappings: inferredMappings,
      relationMappings: inferredRelations,
    };
    const inferredModel = buildProjectContentModel(inferredProject, {
      detections: { article, author, category, tag },
    });

    setFieldMappings(
      fieldOptions.map((field) => {
        const inferred = inferredMappings.find((mapping) => mapping.cmsField === field) ?? createEmptyMapping(field);
        return {
          ...inferred,
          table: resolveTableRef(inferred.table, tableOptions),
        };
      }),
    );
    setRelationMappings(inferredRelations);
    setEntityModels(inferredModel.entities);
    toast.success('Reset mapping draft to detected structure.');
  }

  async function saveMapping(openArticles: boolean) {
    if (!project || !entityModels) return;
    setSaving(true);
    try {
      if (!draftProject?.contentModel) {
        throw new Error('Mapping draft is not ready yet.');
      }
      if (mappingErrors.length > 0) {
        throw new Error(mappingErrors[0]);
      }

      await upsertProject({
        ...project,
        mappings: draftProject.mappings,
        relationMappings: draftProject.relationMappings,
        mediaBucket: draftProject.mediaBucket,
        contentModel: draftProject.contentModel,
        mappingConfirmed: true,
        mappingConfirmedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      toast.success('Mapping saved.');
      if (openArticles && onSaveComplete) {
        await onSaveComplete();
      } else if (openArticles) {
        router.push(`/projects/${project.id}/articles`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save mapping.');
    } finally {
      setSaving(false);
    }
  }

  const actionButtons = isAdmin ? (
    <>
      <Button variant="secondary" onClick={resetToDetection} disabled={saving || loadingSchema}>
        Reset To Detected
      </Button>
      <Button variant="secondary" onClick={() => void saveMapping(false)} disabled={saving || mappingErrors.length > 0}>
        {saving ? 'Saving...' : 'Save Mapping'}
      </Button>
      {!hideOpenArticlesAction ? (
        <Button onClick={() => void saveMapping(true)} disabled={saving || mappingErrors.length > 0}>
          {saving ? 'Saving...' : primaryActionLabel}
        </Button>
      ) : null}
      {hideOpenArticlesAction ? (
        <Button onClick={() => void saveMapping(true)} disabled={saving || mappingErrors.length > 0}>
          {saving ? 'Saving...' : primaryActionLabel}
        </Button>
      ) : null}
    </>
  ) : null;

  if (!project) {
    if (embedded) {
      return <Card>Select a project first.</Card>;
    }
    return (
      <Screen title="Mapping" actions={actionButtons}>
        <Card>Select a project first.</Card>
      </Screen>
    );
  }

  const content = (
    <>
      <Card>
        <div className="text-sm text-[var(--muted)]">
          Tell TheSupaPress where your articles, relationships, and media live. We prefilled this from your schema where possible.
        </div>
      </Card>

      <Card className="mt-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text)]">Articles</h2>
            <div className="mt-1 text-sm text-[var(--muted)]">
              Choose the table that stores articles, then confirm the core columns TheSupaPress should use.
            </div>
          </div>
        </div>
        <div className="mt-4 space-y-4">
          <div className="space-y-2">
            <div className="text-sm font-medium text-[var(--text)]">Articles Table</div>
            <Select
              value={articleTable}
              onChange={(event) => preserveScrollAroundUpdate(() => setArticleTable(event.target.value))}
              disabled={!isAdmin}
            >
              <option value="">No table</option>
              {tableOptions.map((table) => (
                <option key={table} value={table}>
                  {table}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3">
            {articleFieldGroups.map((group) => {
              const tableColumns = columnsForTable(articleTable);
              return (
                <div key={group.title} className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text)]">{group.title}</div>
                    <div className="mt-1 text-xs text-[var(--muted)]">{group.description}</div>
                  </div>
                  <div className="mt-3 space-y-3">
                    {group.fields.map((field) => {
                      const mapping = mappingForField(field);
                      const needsDirectColumn = requiresDirectArticleColumn(entityModels, field);
                      const helper = entitySourceSummary(entityModels, field);
                      return (
                        <div key={field} className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3">
                          <div className="grid gap-3 lg:grid-cols-[220px_1fr]">
                            <div>
                              <div className="text-sm font-medium text-[var(--text)]">{fieldLabels[field]}</div>
                              {helper ? <div className="mt-1 text-xs text-[var(--muted)]">{helper}</div> : null}
                            </div>
                            <Select
                              value={mapping.column}
                              onChange={(event) => preserveScrollAroundUpdate(() => setFieldColumn(field, articleTable, event.target.value))}
                              disabled={!isAdmin || !articleTable || !needsDirectColumn}
                            >
                              <option value="">{needsDirectColumn ? 'No column' : 'Handled below'}</option>
                              {tableColumns.map((column) => (
                                <option key={column} value={column}>
                                  {column}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      {entityModels
        ? supportingEntityOptions.map((entity) => {
            const title = entityLabels[entity];
            const question =
              entity === 'author'
                ? 'How are authors stored?'
                : entity === 'category'
                  ? 'How are categories stored?'
                  : entity === 'tag'
                    ? 'How are tags stored?'
                    : 'Which Supabase bucket stores media?';
            return (
              <Card key={entity} className="mt-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--text)]">{title}</h2>
                    <div className="mt-1 text-sm text-[var(--muted)]">{question}</div>
                  </div>
                </div>
                <div className="mt-3 grid gap-4 lg:grid-cols-2">
                  {(() => {
                const model = entityModels[entity];
                const sourceTable = resolveTableRef(model.source.table ?? '', tableOptions);
                const joinTable = resolveTableRef(model.source.joinTable ?? '', tableOptions);
                const tableColumns = columnsForTable(sourceTable);
                const joinColumns = columnsForTable(joinTable);
                const strategyOptions = strategyOptionsByEntity[entity];

                return (
                  <>
                    <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-[var(--text)]">Source</div>
                        <div className="mt-1 text-xs text-[var(--muted)]">{strategyHint(entity, model.source.kind)}</div>
                      </div>
                      <div className="text-xs text-[var(--muted)] capitalize">{model.capability.replaceAll('_', ' ')}</div>
                    </div>
                    <div className="mt-3 grid gap-3">
                      <div className="grid gap-1">
                        <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Technique</div>
                        <Select
                          value={model.source.kind}
                          onChange={(event) =>
                            preserveScrollAroundUpdate(() =>
                              updateEntityModel(entity, {
                                source: {
                                  ...model.source,
                                  kind: event.target.value as EntitySourceStrategyKind,
                                  bucket: entity === 'media' ? model.source.bucket ?? project.mediaBucket : null,
                                },
                              }),
                            )
                          }
                          disabled={!isAdmin}
                        >
                          {strategyOptions.map((option) => (
                            <option key={option} value={option}>
                              {modeLabel(entity, option)}
                            </option>
                          ))}
                        </Select>
                        <div className="text-xs text-[var(--muted)]">{strategyDescriptions[model.source.kind]}</div>
                      </div>

                      {entity !== 'media' ? (
                        <div className="grid gap-1">
                          <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">
                            {model.source.kind === 'array' || model.source.kind === 'json_array' || model.source.kind === 'embedded'
                              ? 'Article table'
                              : 'Source table'}
                          </div>
                          <Select
                            value={sourceTable}
                            onChange={(event) =>
                              preserveScrollAroundUpdate(() =>
                                updateEntityModel(entity, {
                                  source: {
                                    ...model.source,
                                    table: event.target.value || null,
                                    keyColumn: null,
                                    labelColumn: null,
                                    valueColumn: null,
                                  },
                                }),
                              )
                            }
                            disabled={!isAdmin}
                          >
                            <option value="">No table</option>
                            {tableOptions.map((table) => (
                              <option key={table} value={table}>
                                {table}
                              </option>
                            ))}
                          </Select>
                        </div>
                      ) : (
                        <div className="grid gap-1">
                          <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Supabase bucket</div>
                          <Select
                            value={model.source.bucket ?? draftProject?.mediaBucket ?? project.mediaBucket}
                            onChange={(event) =>
                              preserveScrollAroundUpdate(() =>
                                updateEntityModel(entity, {
                                  source: {
                                    ...model.source,
                                    kind: event.target.value ? 'bucket' : 'none',
                                    bucket: event.target.value || null,
                                    table: null,
                                  },
                                }),
                              )
                            }
                            disabled={!isAdmin}
                          >
                            <option value="">No bucket</option>
                            {bucketOptions.map((bucket) => (
                              <option key={bucket} value={bucket}>
                                {bucket}
                              </option>
                            ))}
                          </Select>
                        </div>
                      )}

                      {model.source.kind === 'join' ? (
                        <div className="grid gap-1">
                          <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Join table</div>
                          <Select
                            value={joinTable}
                            onChange={(event) =>
                              preserveScrollAroundUpdate(() =>
                                updateEntityModel(entity, {
                                  source: {
                                    ...model.source,
                                    joinTable: event.target.value || null,
                                    articleJoinColumn: null,
                                    targetJoinColumn: null,
                                  },
                                }),
                              )
                            }
                            disabled={!isAdmin}
                          >
                            <option value="">No join table</option>
                            {tableOptions.map((table) => (
                              <option key={table} value={table}>
                                {table}
                              </option>
                            ))}
                          </Select>
                        </div>
                      ) : null}

                      {(model.source.kind === 'foreign_key' || model.source.kind === 'embedded') && entity !== 'media' ? (
                        <div className="grid gap-1">
                          <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">
                            {model.source.kind === 'foreign_key' ? 'Reference field on article' : 'Embedded article field'}
                          </div>
                          <Select
                            value={model.source.relationField ?? ''}
                            onChange={(event) =>
                              preserveScrollAroundUpdate(() =>
                                updateEntityModel(entity, {
                                  source: {
                                    ...model.source,
                                    relationField: (event.target.value as CmsField) || null,
                                  },
                                }),
                              )
                            }
                            disabled={!isAdmin}
                          >
                            <option value="">No relation field</option>
                            {fieldOptions.map((field) => (
                              <option key={field} value={field}>
                                {field}
                              </option>
                            ))}
                          </Select>
                        </div>
                      ) : null}

                      {(model.source.kind === 'table' || model.source.kind === 'foreign_key' || model.source.kind === 'join') && sourceTable ? (
                        <>
                          <div className="grid gap-1">
                            <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Key column</div>
                            <Select
                              value={model.source.keyColumn ?? ''}
                              onChange={(event) =>
                                preserveScrollAroundUpdate(() =>
                                  updateEntityModel(entity, {
                                    source: {
                                      ...model.source,
                                      keyColumn: event.target.value || null,
                                    },
                                  }),
                                )
                              }
                              disabled={!isAdmin}
                            >
                              <option value="">Key column</option>
                              {tableColumns.map((column) => (
                                <option key={column} value={column}>
                                  {column}
                                </option>
                              ))}
                            </Select>
                          </div>
                          <div className="grid gap-1">
                            <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Label column</div>
                            <Select
                              value={model.source.labelColumn ?? ''}
                              onChange={(event) =>
                                preserveScrollAroundUpdate(() =>
                                  updateEntityModel(entity, {
                                    source: {
                                      ...model.source,
                                      labelColumn: event.target.value || null,
                                    },
                                  }),
                                )
                              }
                              disabled={!isAdmin}
                            >
                              <option value="">Label column</option>
                              {tableColumns.map((column) => (
                                <option key={column} value={column}>
                                  {column}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </>
                      ) : null}

                      {(model.source.kind === 'array' || model.source.kind === 'json_array' || model.source.kind === 'embedded') && sourceTable ? (
                        <div className="grid gap-1">
                          <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Value column</div>
                          <Select
                            value={model.source.valueColumn ?? ''}
                            onChange={(event) =>
                              preserveScrollAroundUpdate(() =>
                                updateEntityModel(entity, {
                                  source: {
                                    ...model.source,
                                    valueColumn: event.target.value || null,
                                  },
                                }),
                              )
                            }
                            disabled={!isAdmin}
                          >
                            <option value="">Value column</option>
                            {tableColumns.map((column) => (
                              <option key={column} value={column}>
                                {column}
                              </option>
                            ))}
                          </Select>
                        </div>
                      ) : null}

                      {model.source.kind === 'join' && joinTable ? (
                        <div className="grid gap-1">
                          <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Article join column</div>
                          <Select
                            value={model.source.articleJoinColumn ?? ''}
                            onChange={(event) =>
                              preserveScrollAroundUpdate(() =>
                                updateEntityModel(entity, {
                                  source: {
                                    ...model.source,
                                    articleJoinColumn: event.target.value || null,
                                  },
                                }),
                              )
                            }
                            disabled={!isAdmin}
                          >
                            <option value="">Article join column</option>
                            {joinColumns.map((column) => (
                              <option key={column} value={column}>
                                {column}
                              </option>
                            ))}
                          </Select>
                        </div>
                      ) : null}

                      {model.source.kind === 'join' && joinTable ? (
                        <div className="grid gap-1">
                          <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Target join column</div>
                          <Select
                            value={model.source.targetJoinColumn ?? ''}
                            onChange={(event) =>
                              preserveScrollAroundUpdate(() =>
                                updateEntityModel(entity, {
                                  source: {
                                    ...model.source,
                                    targetJoinColumn: event.target.value || null,
                                  },
                                }),
                              )
                            }
                            disabled={!isAdmin}
                          >
                            <option value="">Target join column</option>
                            {joinColumns.map((column) => (
                              <option key={column} value={column}>
                                {column}
                              </option>
                            ))}
                          </Select>
                        </div>
                      ) : null}
                    </div>
                    </div>
                  </>
                );
                  })()}
                </div>
              </Card>
            );
          })
        : null}

      <Card className="mt-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text)]">Advanced Mapping</h2>
            <div className="mt-1 text-sm text-[var(--muted)]">Use this only if you need to override secondary fields or manual relations.</div>
          </div>
          <Button variant="secondary" onClick={() => setShowAdvanced((current) => !current)}>
            {showAdvanced ? 'Hide Advanced' : 'Show Advanced'}
          </Button>
        </div>

        {showAdvanced ? (
          <div className="mt-4 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">Secondary Fields</h3>
              <div className="mt-3 space-y-3">
                {advancedFieldOptions.map((field) => {
                  const mapping = mappingForField(field);
                  const tableColumns = columnsForTable(mapping.table);
                  return (
                    <div key={field} className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3">
                      <div className="grid gap-3 lg:grid-cols-[180px_1fr_1fr_140px_100px]">
                        <div>
                          <div className="text-sm font-medium text-[var(--text)]">{fieldLabels[field]}</div>
                          <div className="text-xs text-[var(--muted)]">{field}</div>
                        </div>
                        <Select
                          value={mapping.table}
                          onChange={(event) => updateFieldMappingByField(field, { table: event.target.value, column: '' })}
                          disabled={!isAdmin}
                        >
                          <option value="">No table</option>
                          {tableOptions.map((table) => (
                            <option key={table} value={table}>
                              {table}
                            </option>
                          ))}
                        </Select>
                        <Select
                          value={mapping.column}
                          onChange={(event) => updateFieldMappingByField(field, { column: event.target.value })}
                          disabled={!isAdmin || !mapping.table}
                        >
                          <option value="">No column</option>
                          {tableColumns.map((column) => (
                            <option key={column} value={column}>
                              {column}
                            </option>
                          ))}
                        </Select>
                        <Select
                          value={mapping.kind}
                          onChange={(event) => updateFieldMappingByField(field, { kind: event.target.value as ColumnKind })}
                          disabled={!isAdmin}
                        >
                          {kindOptions.map((kind) => (
                            <option key={kind} value={kind}>
                              {kind}
                            </option>
                          ))}
                        </Select>
                        <label className="flex items-center gap-2 text-sm text-[var(--text)]">
                          <input
                            type="checkbox"
                            checked={mapping.required}
                            onChange={(event) => updateFieldMappingByField(field, { required: event.target.checked })}
                            disabled={!isAdmin}
                          />
                          Required
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
        ) : null}
      </Card>

      {embedded && actionButtons ? <div className="mt-4 flex flex-wrap gap-2">{actionButtons}</div> : null}

      {!embedded ? (
        <div className="mt-4 flex gap-2">
          <Button variant="secondary" onClick={() => router.push(`/projects/${project.id}/setup`)}>
            Back To Setup
          </Button>
          <Button variant="secondary" onClick={() => router.push(`/projects/${project.id}/settings`)}>
            Settings
          </Button>
        </div>
      ) : null}
    </>
  );

  if (embedded) {
    return content;
  }

  return (
    <Screen title="Mapping" actions={actionButtons}>
      {content}
    </Screen>
  );
}
