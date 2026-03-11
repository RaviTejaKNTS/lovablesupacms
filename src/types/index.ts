export type CmsRole = 'admin' | 'editor';

export type PublishStatus = 'draft' | 'published' | 'scheduled';

export type CapabilityState = 'supported' | 'derived' | 'limited' | 'not_available';

export type EntitySourceStrategyKind = 'table' | 'foreign_key' | 'join' | 'array' | 'json_array' | 'embedded' | 'bucket' | 'none';

export type CanonicalEntityName = 'article' | 'author' | 'category' | 'tag' | 'media';

export type ColumnKind =
  | 'text'
  | 'boolean'
  | 'timestamp'
  | 'uuid'
  | 'integer'
  | 'json'
  | 'array'
  | 'unknown';

export type CmsField =
  | 'id'
  | 'title'
  | 'slug'
  | 'content'
  | 'status'
  | 'is_published'
  | 'created_at'
  | 'updated_at'
  | 'published_at'
  | 'excerpt'
  | 'seo_title'
  | 'meta_description'
  | 'canonical_url'
  | 'og_image'
  | 'cover_image'
  | 'tags'
  | 'categories'
  | 'author_id'
  | 'reading_time'
  | 'noindex'
  | 'featured'
  | 'language'
  | 'series'
  | 'custom_json';

export type CanonicalArticleField =
  | 'id'
  | 'title'
  | 'slug'
  | 'content'
  | 'excerpt'
  | 'status'
  | 'published_at'
  | 'updated_at'
  | 'author'
  | 'categories'
  | 'tags'
  | 'seo'
  | 'cover_image'
  | 'custom_fields';

export type CanonicalAuthorField = 'id' | 'name' | 'email' | 'bio' | 'avatar';
export type CanonicalCategoryField = 'id' | 'name' | 'slug' | 'description';
export type CanonicalTagField = 'id' | 'name' | 'slug';
export type CanonicalMediaField = 'id' | 'url' | 'alt' | 'caption';

export interface FieldMapping {
  cmsField: CmsField;
  table: string;
  column: string;
  kind: ColumnKind;
  required: boolean;
}

export interface RelationMapping {
  cmsField: CmsField;
  sourceTable: string;
  keyColumn: string;
  labelColumn: string;
  enabled: boolean;
}

export interface CanonicalFieldBinding {
  capability: CapabilityState;
  strategy: EntitySourceStrategyKind;
  required: boolean;
  editable: boolean;
  sourceFields: CmsField[];
}

export interface CanonicalEntitySource {
  kind: EntitySourceStrategyKind;
  table?: string | null;
  bucket?: string | null;
  relationField?: CmsField | null;
  joinTable?: string | null;
  articleJoinColumn?: string | null;
  targetJoinColumn?: string | null;
  keyColumn?: string | null;
  labelColumn?: string | null;
  valueColumn?: string | null;
  confidence?: number | null;
}

export interface CanonicalEntityModel<TField extends string = string> {
  entity: CanonicalEntityName;
  capability: CapabilityState;
  source: CanonicalEntitySource;
  fields: Partial<Record<TField, CanonicalFieldBinding>>;
}

export interface CanonicalSeoData {
  title?: string | null;
  metaDescription?: string | null;
  canonicalUrl?: string | null;
  ogImage?: string | null;
  noindex?: boolean;
}

export interface CanonicalPublishState {
  status: PublishStatus;
  isPublished: boolean;
  publishedAt?: string | null;
}

export interface CanonicalDisplayData {
  title: string;
  subtitle?: string | null;
  description?: string | null;
  imageUrl?: string | null;
}

export interface CanonicalTaxonomyCollection {
  ids?: string[];
  labels: string[];
}

export interface CanonicalAuthor {
  id?: string | null;
  name: string;
  email?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
  display?: CanonicalDisplayData;
}

export interface CanonicalCategory {
  id?: string | null;
  name: string;
  slug?: string | null;
  description?: string | null;
  display?: CanonicalDisplayData;
}

export interface CanonicalTag {
  id?: string | null;
  name: string;
  slug?: string | null;
  display?: CanonicalDisplayData;
}

export interface EntityListRecord {
  id: string;
  label: string;
  detail?: string | null;
  rawValue?: string | null;
}

export interface CanonicalMedia {
  id?: string | null;
  url: string;
  alt?: string | null;
  caption?: string | null;
  display?: CanonicalDisplayData;
}

export interface CanonicalArticle {
  id?: string | null;
  title: string;
  slug: string;
  content: string;
  excerpt?: string | null;
  publishState: CanonicalPublishState;
  author?: CanonicalAuthor | null;
  categories: CanonicalTaxonomyCollection;
  tags: CanonicalTaxonomyCollection;
  seo: CanonicalSeoData;
  coverImage?: CanonicalMedia | null;
  customFields: Record<string, unknown>;
}

export interface ProjectContentModel {
  entities: {
    article: CanonicalEntityModel<CanonicalArticleField>;
    author: CanonicalEntityModel<CanonicalAuthorField>;
    category: CanonicalEntityModel<CanonicalCategoryField>;
    tag: CanonicalEntityModel<CanonicalTagField>;
    media: CanonicalEntityModel<CanonicalMediaField>;
  };
  detections?: {
    article?: ArticleDetectionResult;
    author?: EntityDetectionResult;
    category?: EntityDetectionResult;
    tag?: EntityDetectionResult;
  };
}

export interface DetectedField {
  column: string | null;
  confidence: number;
  evidence: string[];
}

export interface ArticleDetectionResult {
  table: string | null;
  confidence: number;
  evidence: string[];
  fields: {
    id: DetectedField;
    title: DetectedField;
    slug: DetectedField;
    content: DetectedField;
    status: DetectedField;
    published_at: DetectedField;
    updated_at: DetectedField;
  };
}

export interface EntityDetectionResult {
  entity: 'author' | 'category' | 'tag';
  kind: EntitySourceStrategyKind;
  table: string | null;
  relationField?: CmsField | null;
  joinTable?: string | null;
  articleJoinColumn?: string | null;
  targetJoinColumn?: string | null;
  keyColumn?: string | null;
  labelColumn?: string | null;
  valueColumn?: string | null;
  confidence: number;
  evidence: string[];
}

export interface ProjectConnection {
  supabaseUrl: string;
  anonKey: string;
}

export type AccessMode = 'direct' | 'auth' | 'proxy' | 'jwt' | 'postgres';
export type ProjectRole = 'reviewer' | 'author' | 'editor' | 'admin';

export interface CmsProject {
  id: string;
  name: string;
  connection: ProjectConnection;
  accessMode: AccessMode;
  currentUserRole?: ProjectRole | null;
  setupCompleted?: boolean;
  mappingConfirmed?: boolean;
  mappingConfirmedAt?: string | null;
  proxyServiceRoleKey?: string;
  jwtAccessToken?: string;
  postgresConfigured?: boolean;
  mappings: FieldMapping[];
  relationMappings?: RelationMapping[];
  contentModel?: ProjectContentModel;
  mediaBucket: string;
  revisionsEnabled: boolean;
  maxRevisions: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMember {
  userId: string;
  email: string;
  role: ProjectRole;
  createdAt: string;
  isCurrentUser?: boolean;
}

export interface ProjectInvite {
  id: string;
  email: string | null;
  role: ProjectRole;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  inviteLink: string;
  createdAt: string;
  expiresAt: string;
}

export interface SchemaColumn {
  schema: string;
  table: string;
  column: string;
  dataType: string;
  nullable: boolean;
}

export interface SchemaGraphColumn {
  name: string;
  dataType: string;
  kind: ColumnKind;
  nullable: boolean;
  isPrimaryKey: boolean;
  isForeignKeyCandidate: boolean;
}

export interface SchemaGraphTable {
  schema: string;
  name: string;
  ref: string;
  columns: SchemaGraphColumn[];
  relationKeyColumns: string[];
  arrayColumns: string[];
  jsonColumns: string[];
  likelyJunction: boolean;
  namingHints: string[];
}

export interface SchemaGraph {
  tables: SchemaGraphTable[];
}

export interface ArticleRecord {
  id: string;
  title: string;
  slug: string;
  content: string;
  status: PublishStatus;
  is_published: boolean;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  excerpt?: string | null;
  seo_title?: string | null;
  meta_description?: string | null;
  canonical_url?: string | null;
  og_image?: string | null;
  cover_image?: string | null;
  tags?: string[];
  categories?: string[];
  author_id?: string | null;
  reading_time?: number | null;
  noindex?: boolean;
  featured?: boolean;
  language?: string | null;
  series?: string | null;
  custom_json?: Record<string, unknown>;
}

export interface ArticleFilters {
  query?: string;
  status?: PublishStatus | 'all';
  author?: string;
  tag?: string;
  category?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
  sortBy?: 'updated_at' | 'published_at';
  sortDir?: 'asc' | 'desc';
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
  metadata: Record<string, unknown>;
}
