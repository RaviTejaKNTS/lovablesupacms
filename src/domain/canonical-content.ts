import type {
  ArticleDetectionResult,
  CanonicalArticle,
  CanonicalArticleField,
  CanonicalFieldBinding,
  CanonicalEntityModel,
  CanonicalEntitySource,
  CapabilityState,
  CmsField,
  CmsProject,
  FieldMapping,
  ProjectContentModel,
  RelationMapping,
} from '../types';
import { hasConfiguredArticleMappings, resolveArticlesTable } from './mapping';

function sourceFields(...fields: CmsField[]): CmsField[] {
  return fields;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function derivePublishState(record: Record<string, unknown>): CanonicalArticle['publishState'] {
  const rawStatus = asString(record.status).trim().toLowerCase();
  const publishedAt = asNullableString(record.published_at);
  const isPublished = record.is_published === true || rawStatus === 'published';

  if (rawStatus === 'draft' || rawStatus === 'published' || rawStatus === 'scheduled') {
    return {
      status: rawStatus,
      isPublished,
      publishedAt,
    };
  }

  if (!publishedAt) {
    return {
      status: 'draft',
      isPublished: false,
      publishedAt: null,
    };
  }

  return {
    status: new Date(publishedAt).getTime() > Date.now() ? 'scheduled' : 'published',
    isPublished: true,
    publishedAt,
  };
}

function mappingForField(mappings: FieldMapping[], field: CmsField) {
  return mappings.find((mapping) => mapping.cmsField === field && mapping.table.trim() && mapping.column.trim());
}

function relationForField(relations: RelationMapping[], field: CmsField) {
  return relations.find(
    (relation) =>
      relation.cmsField === field &&
      relation.enabled &&
      relation.sourceTable.trim() &&
      relation.keyColumn.trim() &&
      relation.labelColumn.trim(),
  );
}

function capabilityForMappedField(mappings: FieldMapping[], field: CmsField): CapabilityState {
  return mappingForField(mappings, field) ? 'supported' : 'not_available';
}

function articleDetection(project: CmsProject): ArticleDetectionResult | undefined {
  return project.contentModel?.detections?.article;
}

function articleSource(project: CmsProject): CanonicalEntitySource {
  if (!hasConfiguredArticleMappings(project.mappings)) {
    return {
      kind: 'none',
      table: null,
    };
  }

  return {
    kind: 'table',
    table: resolveArticlesTable(project.mappings),
    confidence: articleDetection(project)?.confidence ?? null,
  };
}

function entityDetection(project: CmsProject, entity: 'author' | 'category' | 'tag') {
  return project.contentModel?.detections?.[entity];
}

function articleCapability(project: CmsProject): CapabilityState {
  return hasConfiguredArticleMappings(project.mappings) ? 'supported' : 'not_available';
}

function articleFieldCapability(project: CmsProject, field: CanonicalArticleField): CapabilityState {
  const { mappings, relationMappings = [] } = project;
  const authorEntity = project.contentModel?.entities?.author;
  const categoryEntity = project.contentModel?.entities?.category;
  const tagEntity = project.contentModel?.entities?.tag;

  switch (field) {
    case 'status':
      if (mappingForField(mappings, 'status')) return 'supported';
      if (mappingForField(mappings, 'published_at') || mappingForField(mappings, 'is_published')) return 'derived';
      return 'not_available';
    case 'published_at':
      if (mappingForField(mappings, 'published_at')) return 'supported';
      if (mappingForField(mappings, 'status') || mappingForField(mappings, 'is_published')) return 'derived';
      return 'not_available';
    case 'author':
      if (authorEntity?.source.kind === 'foreign_key' || authorEntity?.source.kind === 'table') return 'supported';
      if (authorEntity?.source.kind === 'embedded') return 'limited';
      if (!mappingForField(mappings, 'author_id')) return 'not_available';
      return relationForField(relationMappings, 'author_id') ? 'supported' : 'limited';
    case 'categories':
      if (categoryEntity?.source.kind === 'join' || categoryEntity?.source.kind === 'table') return 'supported';
      if (
        categoryEntity?.source.kind === 'array' ||
        categoryEntity?.source.kind === 'json_array' ||
        categoryEntity?.source.kind === 'embedded'
      ) {
        return 'limited';
      }
      return capabilityForMappedField(mappings, 'categories');
    case 'tags':
      if (tagEntity?.source.kind === 'join' || tagEntity?.source.kind === 'table') return 'supported';
      if (tagEntity?.source.kind === 'array' || tagEntity?.source.kind === 'json_array' || tagEntity?.source.kind === 'embedded') {
        return 'limited';
      }
      return capabilityForMappedField(mappings, 'tags');
    case 'seo':
      return ['seo_title', 'meta_description', 'canonical_url', 'og_image', 'noindex'].some((cmsField) =>
        Boolean(mappingForField(mappings, cmsField as CmsField)),
      )
        ? 'supported'
        : 'not_available';
    case 'cover_image':
      return capabilityForMappedField(mappings, 'cover_image');
    case 'custom_fields':
      return capabilityForMappedField(mappings, 'custom_json');
    case 'excerpt':
      return capabilityForMappedField(mappings, 'excerpt');
    case 'updated_at':
      return capabilityForMappedField(mappings, 'updated_at');
    case 'id':
      return capabilityForMappedField(mappings, 'id');
    case 'title':
      return capabilityForMappedField(mappings, 'title');
    case 'slug':
      return capabilityForMappedField(mappings, 'slug');
    case 'content':
      return capabilityForMappedField(mappings, 'content');
    default:
      return 'not_available';
  }
}

function makeArticleFieldBinding(project: CmsProject, field: CanonicalArticleField): CanonicalFieldBinding {
  const mappings = project.mappings;

  switch (field) {
    case 'id':
      return {
        capability: articleFieldCapability(project, field),
        strategy: 'table' as const,
        required: true,
        editable: false,
        sourceFields: sourceFields('id'),
      };
    case 'title':
      return {
        capability: articleFieldCapability(project, field),
        strategy: 'table' as const,
        required: true,
        editable: true,
        sourceFields: sourceFields('title'),
      };
    case 'slug':
      return {
        capability: articleFieldCapability(project, field),
        strategy: 'table' as const,
        required: true,
        editable: true,
        sourceFields: sourceFields('slug'),
      };
    case 'content':
      return {
        capability: articleFieldCapability(project, field),
        strategy: 'table' as const,
        required: true,
        editable: true,
        sourceFields: sourceFields('content'),
      };
    case 'status':
      return {
        capability: articleFieldCapability(project, field),
        strategy: mappingForField(mappings, 'status') ? ('table' as const) : ('embedded' as const),
        required: false,
        editable: Boolean(mappingForField(mappings, 'status')),
        sourceFields: sourceFields('status', 'is_published', 'published_at'),
      };
    case 'published_at':
      return {
        capability: articleFieldCapability(project, field),
        strategy: mappingForField(mappings, 'published_at') ? ('table' as const) : ('embedded' as const),
        required: false,
        editable: Boolean(mappingForField(mappings, 'published_at')),
        sourceFields: sourceFields('published_at', 'status', 'is_published'),
      };
    case 'updated_at':
      return {
        capability: articleFieldCapability(project, field),
        strategy: 'table' as const,
        required: true,
        editable: true,
        sourceFields: sourceFields('updated_at'),
      };
    case 'excerpt':
      return {
        capability: articleFieldCapability(project, field),
        strategy: mappingForField(mappings, 'excerpt') ? ('table' as const) : ('embedded' as const),
        required: false,
        editable: Boolean(mappingForField(mappings, 'excerpt')),
        sourceFields: sourceFields('excerpt'),
      };
    case 'author':
      return {
        capability: articleFieldCapability(project, field),
        strategy:
          project.contentModel?.entities?.author?.source.kind ??
          (relationForField(project.relationMappings ?? [], 'author_id') ? ('foreign_key' as const) : ('embedded' as const)),
        required: false,
        editable:
          project.contentModel?.entities?.author?.source.kind === 'foreign_key' ||
          project.contentModel?.entities?.author?.source.kind === 'embedded' ||
          Boolean(mappingForField(mappings, 'author_id')),
        sourceFields: sourceFields('author_id'),
      };
    case 'categories':
      return {
        capability: articleFieldCapability(project, field),
        strategy:
          project.contentModel?.entities?.category?.source.kind ??
          (mappingForField(mappings, 'categories')?.kind === 'json' ? ('json_array' as const) : ('array' as const)),
        required: false,
        editable:
          ['array', 'json_array', 'embedded'].includes(project.contentModel?.entities?.category?.source.kind ?? '') ||
          Boolean(mappingForField(mappings, 'categories')),
        sourceFields: sourceFields('categories'),
      };
    case 'tags':
      return {
        capability: articleFieldCapability(project, field),
        strategy:
          project.contentModel?.entities?.tag?.source.kind ??
          (mappingForField(mappings, 'tags')?.kind === 'json' ? ('json_array' as const) : ('array' as const)),
        required: false,
        editable:
          ['array', 'json_array', 'embedded'].includes(project.contentModel?.entities?.tag?.source.kind ?? '') ||
          Boolean(mappingForField(mappings, 'tags')),
        sourceFields: sourceFields('tags'),
      };
    case 'seo':
      return {
        capability: articleFieldCapability(project, field),
        strategy: 'embedded' as const,
        required: false,
        editable: true,
        sourceFields: sourceFields('seo_title', 'meta_description', 'canonical_url', 'og_image', 'noindex'),
      };
    case 'cover_image':
      return {
        capability: articleFieldCapability(project, field),
        strategy: 'embedded' as const,
        required: false,
        editable: Boolean(mappingForField(mappings, 'cover_image')),
        sourceFields: sourceFields('cover_image'),
      };
    case 'custom_fields':
      return {
        capability: articleFieldCapability(project, field),
        strategy: 'json_array' as const,
        required: false,
        editable: Boolean(mappingForField(mappings, 'custom_json')),
        sourceFields: sourceFields('custom_json'),
      };
  }
}

function buildArticleModel(project: CmsProject): ProjectContentModel['entities']['article'] {
  return {
    entity: 'article',
    capability: articleCapability(project),
    source: articleSource(project),
    fields: {
      id: makeArticleFieldBinding(project, 'id'),
      title: makeArticleFieldBinding(project, 'title'),
      slug: makeArticleFieldBinding(project, 'slug'),
      content: makeArticleFieldBinding(project, 'content'),
      excerpt: makeArticleFieldBinding(project, 'excerpt'),
      status: makeArticleFieldBinding(project, 'status'),
      published_at: makeArticleFieldBinding(project, 'published_at'),
      updated_at: makeArticleFieldBinding(project, 'updated_at'),
      author: makeArticleFieldBinding(project, 'author'),
      categories: makeArticleFieldBinding(project, 'categories'),
      tags: makeArticleFieldBinding(project, 'tags'),
      seo: makeArticleFieldBinding(project, 'seo'),
      cover_image: makeArticleFieldBinding(project, 'cover_image'),
      custom_fields: makeArticleFieldBinding(project, 'custom_fields'),
    },
  };
}

function buildAuthorModel(project: CmsProject): ProjectContentModel['entities']['author'] {
  const detection = entityDetection(project, 'author');
  const relation = relationForField(project.relationMappings ?? [], 'author_id');
  const hasAuthorReference = mappingForField(project.mappings, 'author_id');

  return {
    entity: 'author',
    capability:
      detection?.kind === 'foreign_key' || detection?.kind === 'table'
        ? 'supported'
        : detection?.kind === 'embedded'
          ? 'limited'
          : relation
            ? 'supported'
            : hasAuthorReference
              ? 'limited'
              : 'not_available',
    source: detection
      ? {
          kind: detection.kind,
          table: detection.table,
          relationField: detection.relationField ?? null,
          joinTable: detection.joinTable ?? null,
          articleJoinColumn: detection.articleJoinColumn ?? null,
          targetJoinColumn: detection.targetJoinColumn ?? null,
          keyColumn: detection.keyColumn ?? null,
          labelColumn: detection.labelColumn ?? null,
          valueColumn: detection.valueColumn ?? null,
          confidence: detection.confidence,
        }
      : relation
        ? { kind: 'foreign_key', table: relation.sourceTable, relationField: 'author_id' }
        : hasAuthorReference
          ? { kind: 'embedded', relationField: 'author_id' }
          : { kind: 'none', table: null },
    fields: {},
  };
}

function buildTaxonomyModel(entity: 'category' | 'tag', project: CmsProject): CanonicalEntityModel {
  const detection = entityDetection(project, entity);
  const sourceField = entity === 'category' ? 'categories' : 'tags';
  const mapping = mappingForField(project.mappings, sourceField);

  return {
    entity,
    capability:
      detection?.kind === 'join' || detection?.kind === 'table'
        ? 'supported'
        : detection?.kind && detection.kind !== 'none'
          ? 'limited'
          : mapping
            ? 'limited'
            : 'not_available',
    source: detection
      ? {
          kind: detection.kind,
          table: detection.table,
          relationField: detection.relationField ?? null,
          joinTable: detection.joinTable ?? null,
          articleJoinColumn: detection.articleJoinColumn ?? null,
          targetJoinColumn: detection.targetJoinColumn ?? null,
          keyColumn: detection.keyColumn ?? null,
          labelColumn: detection.labelColumn ?? null,
          valueColumn: detection.valueColumn ?? null,
          confidence: detection.confidence,
        }
      : mapping
        ? {
            kind: mapping.kind === 'json' ? 'json_array' : 'array',
            table: mapping.table,
            relationField: sourceField,
          }
        : { kind: 'none', table: null },
    fields: {},
  };
}

function buildMediaModel(project: CmsProject): ProjectContentModel['entities']['media'] {
  return {
    entity: 'media',
    capability: project.mediaBucket.trim() ? 'supported' : 'limited',
    source: {
      kind: project.mediaBucket.trim() ? 'bucket' : 'none',
      bucket: project.mediaBucket.trim() || null,
    },
    fields: {},
  };
}

function mergeEntityModel<TField extends string>(
  base: CanonicalEntityModel<TField>,
  override?: CanonicalEntityModel<TField>,
): CanonicalEntityModel<TField> {
  if (!override) return base;
  return {
    ...base,
    ...override,
    source: {
      ...base.source,
      ...(override.source ?? {}),
    },
    fields: {
      ...base.fields,
      ...(override.fields ?? {}),
    },
  };
}

export function buildProjectContentModel(
  project: CmsProject,
  overrides?: {
    detections?: ProjectContentModel['detections'];
  },
): ProjectContentModel {
  const effectiveProject: CmsProject = {
    ...project,
    contentModel: {
      entities: project.contentModel?.entities ?? {
        article: buildArticleModel(project),
        author: buildAuthorModel(project),
        category: buildTaxonomyModel('category', project),
        tag: buildTaxonomyModel('tag', project),
        media: buildMediaModel(project),
      },
      detections: {
        ...(project.contentModel?.detections ?? {}),
        ...(overrides?.detections ?? {}),
      },
    },
  };

  const baseEntities = {
    article: buildArticleModel(effectiveProject),
    author: buildAuthorModel(effectiveProject),
    category: buildTaxonomyModel('category', effectiveProject),
    tag: buildTaxonomyModel('tag', effectiveProject),
    media: buildMediaModel(effectiveProject),
  };

  return {
    entities: {
      article: mergeEntityModel(baseEntities.article, project.contentModel?.entities?.article),
      author: mergeEntityModel(baseEntities.author, project.contentModel?.entities?.author),
      category: mergeEntityModel(baseEntities.category, project.contentModel?.entities?.category),
      tag: mergeEntityModel(baseEntities.tag, project.contentModel?.entities?.tag),
      media: mergeEntityModel(baseEntities.media, project.contentModel?.entities?.media),
    },
    detections: {
      ...(project.contentModel?.detections ?? {}),
      ...(overrides?.detections ?? {}),
    },
  };
}

export function getArticleFieldBinding(project: CmsProject | null, field: CanonicalArticleField) {
  if (!project) return null;
  return buildProjectContentModel(project).entities.article.fields[field] ?? null;
}

export function getArticleFieldCapability(project: CmsProject | null, field: CanonicalArticleField): CapabilityState {
  return getArticleFieldBinding(project, field)?.capability ?? 'not_available';
}

export function getEntityModel(project: CmsProject | null, entity: keyof ProjectContentModel['entities']) {
  if (!project) return null;
  return buildProjectContentModel(project).entities[entity];
}

export function isArticleFieldAvailable(project: CmsProject | null, field: CanonicalArticleField): boolean {
  return getArticleFieldCapability(project, field) !== 'not_available';
}

export function createEmptyCanonicalArticle(): CanonicalArticle {
  return {
    id: null,
    title: '',
    slug: '',
    content: '',
    excerpt: null,
    publishState: {
      status: 'draft',
      isPublished: false,
      publishedAt: null,
    },
    author: null,
    categories: { labels: [] },
    tags: { labels: [] },
    seo: {},
    coverImage: null,
    customFields: {},
  };
}

export function mapArticleRecordToCanonicalArticle(record: Record<string, unknown>): CanonicalArticle {
  const authorId = asNullableString(record.author_id);
  const coverImage = asNullableString(record.cover_image);

  return {
    id: asNullableString(record.id),
    title: asString(record.title),
    slug: asString(record.slug),
    content: asString(record.content),
    excerpt: asNullableString(record.excerpt),
    publishState: derivePublishState(record),
    author: authorId ? { id: authorId, name: authorId } : null,
    categories: { labels: asStringArray(record.categories) },
    tags: { labels: asStringArray(record.tags) },
    seo: {
      title: asNullableString(record.seo_title),
      metaDescription: asNullableString(record.meta_description),
      canonicalUrl: asNullableString(record.canonical_url),
      ogImage: asNullableString(record.og_image),
      noindex: record.noindex === true,
    },
    coverImage: coverImage
      ? {
          url: coverImage,
        }
      : null,
    customFields: asRecord(record.custom_json),
  };
}

export function mapCanonicalArticleToArticleRecord(article: CanonicalArticle): Record<string, unknown> {
  return {
    id: article.id ?? undefined,
    title: article.title,
    slug: article.slug,
    content: article.content,
    excerpt: article.excerpt ?? '',
    status: article.publishState.status,
    is_published: article.publishState.isPublished,
    published_at: article.publishState.publishedAt ?? null,
    author_id: article.author?.id ?? '',
    categories: article.categories.labels,
    tags: article.tags.labels,
    seo_title: article.seo.title ?? '',
    meta_description: article.seo.metaDescription ?? '',
    canonical_url: article.seo.canonicalUrl ?? '',
    og_image: article.seo.ogImage ?? '',
    cover_image: article.coverImage?.url ?? '',
    noindex: article.seo.noindex ?? false,
    custom_json: article.customFields,
  };
}
