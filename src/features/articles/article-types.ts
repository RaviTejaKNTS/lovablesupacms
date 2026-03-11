import { z } from 'zod';
import { createEmptyCanonicalArticle, mapArticleRecordToCanonicalArticle } from '../../domain/canonical-content';
import type { CanonicalArticle } from '../../types';

export const articleFormSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1, 'Title is required'),
  slug: z.string().min(1, 'Slug is required'),
  content: z.string().default(''),
  status: z.enum(['draft', 'published', 'scheduled']),
  is_published: z.boolean().default(false),
  excerpt: z.string().optional(),
  seo_title: z.string().optional(),
  meta_description: z.string().optional(),
  canonical_url: z.string().optional(),
  og_image: z.string().optional(),
  cover_image: z.string().optional(),
  tags: z.array(z.string()).default([]),
  categories: z.array(z.string()).default([]),
  author_id: z.string().optional(),
  reading_time: z.number().optional(),
  noindex: z.boolean().default(false),
  featured: z.boolean().default(false),
  language: z.string().optional(),
  series: z.string().optional(),
  custom_json: z.record(z.string(), z.unknown()).default({}),
  published_at: z.string().nullable().default(null),
});

export type ArticleFormValues = z.infer<typeof articleFormSchema>;

export function createEmptyArticleFormValues(): ArticleFormValues {
  return canonicalArticleToFormValues(createEmptyCanonicalArticle());
}

export function canonicalArticleToFormValues(article: CanonicalArticle): ArticleFormValues {
  return {
    id: article.id ?? undefined,
    title: article.title,
    slug: article.slug,
    content: article.content,
    status: article.publishState.status,
    is_published: article.publishState.isPublished,
    excerpt: article.excerpt ?? '',
    seo_title: article.seo.title ?? '',
    meta_description: article.seo.metaDescription ?? '',
    canonical_url: article.seo.canonicalUrl ?? '',
    og_image: article.seo.ogImage ?? '',
    cover_image: article.coverImage?.url ?? '',
    tags: article.tags.labels,
    categories: article.categories.labels,
    author_id: article.author?.id ?? '',
    reading_time: undefined,
    noindex: article.seo.noindex ?? false,
    featured: false,
    language: 'en',
    series: '',
    custom_json: article.customFields,
    published_at: article.publishState.publishedAt ?? null,
  };
}

export function articleRecordToFormValues(record: Record<string, unknown>): ArticleFormValues {
  return canonicalArticleToFormValues(mapArticleRecordToCanonicalArticle(record));
}

export function formValuesToCanonicalArticle(values: ArticleFormValues): CanonicalArticle {
  return {
    id: values.id ?? null,
    title: values.title,
    slug: values.slug,
    content: values.content,
    excerpt: values.excerpt ?? null,
    publishState: {
      status: values.status,
      isPublished: values.is_published,
      publishedAt: values.published_at,
    },
    author: values.author_id ? { id: values.author_id, name: values.author_id } : null,
    categories: { labels: values.categories },
    tags: { labels: values.tags },
    seo: {
      title: values.seo_title ?? null,
      metaDescription: values.meta_description ?? null,
      canonicalUrl: values.canonical_url ?? null,
      ogImage: values.og_image ?? null,
      noindex: values.noindex,
    },
    coverImage: values.cover_image ? { url: values.cover_image } : null,
    customFields: values.custom_json,
  };
}
