import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Screen } from '../../components/layout/screen';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { Textarea } from '../../components/ui/textarea';
import { MarkdownVisualEditor } from '../../components/editor/markdown-visual-editor';
import { RichHtmlEditor } from '../../components/editor/rich-html-editor';
import { checkSlugUniqueness, getArticleById, uploadMedia, upsertArticle } from '../../lib/supabase';
import { useProject } from '../../lib/project-context';
import { countWords, estimateReadingTime, extractOutline, slugify } from '../../domain/editor';
import { useKeyboardShortcut } from '../../lib/hooks';
import {
  articleFormSchema,
  articleRecordToFormValues,
  createEmptyArticleFormValues,
  formValuesToCanonicalArticle,
  type ArticleFormValues,
} from './article-types';
import { formatDate } from '../../lib/utils';
import { getArticleFieldCapability, isArticleFieldAvailable, mapCanonicalArticleToArticleRecord } from '../../domain/canonical-content';
import { detectEditorMode, stripHtmlToText, type EditorMode } from '../../domain/content-format';

export function ArticleEditorPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params.id;
  const { activeProject } = useProject();
  const mappings = activeProject?.mappings ?? [];
  const hasStatus = isArticleFieldAvailable(activeProject, 'status');
  const hasPublishedAt = isArticleFieldAvailable(activeProject, 'published_at');
  const hasExcerpt = isArticleFieldAvailable(activeProject, 'excerpt');
  const hasSeoPanel =
    isArticleFieldAvailable(activeProject, 'seo');
  const hasTaxonomy = isArticleFieldAvailable(activeProject, 'tags') || isArticleFieldAvailable(activeProject, 'categories');
  const [article, setArticle] = useState<ArticleFormValues>(createEmptyArticleFormValues());
  const [editorMode, setEditorMode] = useState<EditorMode>('markdown');
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const words = useMemo(
    () => countWords(editorMode === 'html' ? stripHtmlToText(article.content) : article.content),
    [article.content, editorMode],
  );
  const readingTime = useMemo(() => estimateReadingTime(words), [words]);
  const outline = useMemo(
    () => extractOutline(editorMode === 'html' ? stripHtmlToText(article.content) : article.content),
    [article.content, editorMode],
  );

  useEffect(() => {
    async function load() {
      if (!activeProject || !id || id === 'new') return;
      try {
        const data = await getArticleById(activeProject, id);
        const next = { ...createEmptyArticleFormValues(), ...articleRecordToFormValues(data as Record<string, unknown>) };
        setArticle(next);
        setEditorMode(detectEditorMode(next.content ?? ''));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Failed to load article');
      }
    }

    load();
  }, [id, activeProject?.id]);

  useEffect(() => {
    const key = `draft.${id ?? 'new'}`;
    localStorage.setItem(key, JSON.stringify(article));
  }, [article, id]);

  const saveArticle = useCallback(async (silent = false) => {
    if (!activeProject) return;
    const parsed = articleFormSchema.safeParse({ ...article, reading_time: readingTime });
    if (!parsed.success) {
      if (!silent) toast.error(parsed.error.issues[0]?.message ?? 'Validation failed');
      return;
    }

    setSaving(true);
    try {
      const unique = await checkSlugUniqueness(activeProject, parsed.data.slug, parsed.data.id);
      if (!unique) {
        toast.error('Slug is already in use');
        return;
      }

      const status = parsed.data.status;
      const canonical = formValuesToCanonicalArticle({
        ...parsed.data,
        is_published: status === 'published',
        reading_time: readingTime,
      });
      const payload: Record<string, unknown> = {
        ...parsed.data,
        ...mapCanonicalArticleToArticleRecord(canonical),
        reading_time: readingTime,
        updated_at: new Date().toISOString(),
      };
      if (mappings.some((mapping) => mapping.cmsField === 'is_published' && mapping.table.trim() && mapping.column.trim())) {
        payload.is_published = status === 'published';
      }
      if (hasPublishedAt) {
        payload.published_at =
          status === 'published' ? parsed.data.published_at ?? new Date().toISOString() : parsed.data.published_at;
      }
      if (mappings.some((mapping) => mapping.cmsField === 'created_at' && mapping.table.trim() && mapping.column.trim()) && !parsed.data.id) {
        payload.created_at = new Date().toISOString();
      }

      const saved = await upsertArticle(activeProject, payload);
      setArticle((prev) => ({ ...prev, id: String((saved as { id?: string }).id ?? prev.id) }));
      setLastSavedAt(new Date().toISOString());
      if (!silent) toast.success('Saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }, [activeProject, article, hasPublishedAt, mappings, readingTime]);

  useEffect(() => {
    const timer = setInterval(() => {
      void saveArticle(true);
    }, 30000);
    return () => clearInterval(timer);
  }, [saveArticle]);

  useKeyboardShortcut('s', true, () => {
    void saveArticle(false);
  });

  useKeyboardShortcut('p', true, () => {
    if (editorMode === 'markdown') setPreview((prev) => !prev);
  });

  async function pasteImageFromFile(file: File) {
    if (!activeProject) return;
    try {
      const path = `${Date.now()}-${file.name}`;
      const up = await uploadMedia(activeProject, path, file);
      if (editorMode === 'html') {
        setArticle((prev) => ({ ...prev, content: `${prev.content}<p><img src="${up.publicUrl}" alt="${file.name}" /></p>` }));
      } else {
        setArticle((prev) => ({ ...prev, content: `${prev.content}\n\n![${file.name}](${up.publicUrl})\n` }));
      }
      toast.success('Image inserted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Image upload failed');
    }
  }

  return (
    <Screen
      title={id === 'new' ? 'New Article' : 'Edit Article'}
      actions={
        <>
          <Button variant="secondary" onClick={() => router.push(`/projects/${activeProject?.id}/articles`)}>
            Back
          </Button>
          <Select value={editorMode} onChange={(e) => setEditorMode(e.target.value as EditorMode)} className="w-[170px]">
            <option value="html">Visual Editor</option>
            <option value="markdown">Markdown Editor</option>
          </Select>
          <Button variant="secondary" onClick={() => setPreview((prev) => !prev)}>
            {editorMode === 'html' ? 'Visual' : preview ? 'Edit Mode' : 'Preview'}
          </Button>
          <Button onClick={() => void saveArticle(false)} disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3 lg:sticky lg:top-20 lg:self-start">
          <Input
            value={article.title}
            placeholder="Article title"
            className="h-12 text-lg font-semibold"
            onChange={(e) => {
              const title = e.target.value;
              setArticle((prev) => ({
                ...prev,
                title,
                slug: prev.slug ? prev.slug : slugify(title),
              }));
            }}
          />

          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Input
              value={article.slug}
              placeholder="slug"
              onChange={(e) => setArticle((prev) => ({ ...prev, slug: slugify(e.target.value) }))}
            />
            <Button
              variant="secondary"
              onClick={async () => {
                if (!activeProject) return;
                const ok = await checkSlugUniqueness(activeProject, article.slug, article.id);
                toast[ok ? 'success' : 'error'](ok ? 'Slug available' : 'Slug already exists');
              }}
            >
              Check Slug
            </Button>
          </div>

          {hasExcerpt ? (
            <Textarea
              value={article.excerpt}
              placeholder="Short excerpt"
              onChange={(e) => setArticle((prev) => ({ ...prev, excerpt: e.target.value }))}
            />
          ) : null}

          <div
            onPaste={(event) => {
              const file = Array.from(event.clipboardData.files).find((f) => f.type.startsWith('image/'));
              if (file) {
                event.preventDefault();
                void pasteImageFromFile(file);
              }
            }}
          >
            {editorMode === 'html' ? (
              <RichHtmlEditor
                value={article.content}
                onChange={(content) => setArticle((prev) => ({ ...prev, content }))}
              />
            ) : (
              <MarkdownVisualEditor
                value={article.content}
                preview={preview}
                onChange={(content) => setArticle((prev) => ({ ...prev, content }))}
              />
            )}
          </div>
        </div>

        <div className="space-y-3">
          {hasStatus || hasPublishedAt ? (
            <Card>
              <h3 className="text-sm font-semibold text-[var(--text)]">Publish</h3>
              {hasStatus ? (
                <Select
                  className="mt-2"
                  value={article.status}
                  onChange={(e) => setArticle((prev) => ({ ...prev, status: e.target.value as ArticleFormValues['status'] }))}
                >
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="scheduled">Scheduled</option>
                </Select>
              ) : null}
              {hasPublishedAt ? (
                <Input
                  className="mt-2"
                  type="datetime-local"
                  value={article.published_at ? article.published_at.slice(0, 16) : ''}
                  onChange={(e) =>
                    setArticle((prev) => ({ ...prev, published_at: e.target.value ? new Date(e.target.value).toISOString() : null }))
                  }
                />
              ) : null}
              <div className="mt-3 text-xs text-[var(--muted)]">Updated: {formatDate(lastSavedAt)}</div>
            </Card>
          ) : null}

          {hasSeoPanel ? (
            <Card>
              <h3 className="text-sm font-semibold text-[var(--text)]">SEO</h3>
              {getArticleFieldCapability(activeProject, 'seo') !== 'not_available' && mappings.some((mapping) => mapping.cmsField === 'seo_title' && mapping.table.trim() && mapping.column.trim()) ? (
                <>
                  <Input
                    className="mt-2"
                    placeholder="SEO title"
                    maxLength={60}
                    value={article.seo_title}
                    onChange={(e) => setArticle((prev) => ({ ...prev, seo_title: e.target.value }))}
                  />
                  <div className="mt-1 text-xs text-[var(--muted)]">{article.seo_title?.length ?? 0}/60</div>
                </>
              ) : null}
              {mappings.some((mapping) => mapping.cmsField === 'meta_description' && mapping.table.trim() && mapping.column.trim()) ? (
                <>
                  <Textarea
                    className="mt-2"
                    placeholder="Meta description"
                    maxLength={160}
                    value={article.meta_description}
                    onChange={(e) => setArticle((prev) => ({ ...prev, meta_description: e.target.value }))}
                  />
                  <div className="mt-1 text-xs text-[var(--muted)]">{article.meta_description?.length ?? 0}/160</div>
                </>
              ) : null}
              {mappings.some((mapping) => mapping.cmsField === 'canonical_url' && mapping.table.trim() && mapping.column.trim()) ? (
                <Input
                  className="mt-2"
                  placeholder="Canonical URL"
                  value={article.canonical_url}
                  onChange={(e) => setArticle((prev) => ({ ...prev, canonical_url: e.target.value }))}
                />
              ) : null}
            </Card>
          ) : null}

          {hasTaxonomy ? (
            <Card>
              <h3 className="text-sm font-semibold text-[var(--text)]">Taxonomy</h3>
              {isArticleFieldAvailable(activeProject, 'tags') ? (
                <Input
                  className="mt-2"
                  placeholder="Tags (comma separated)"
                  value={article.tags.join(', ')}
                  onChange={(e) => setArticle((prev) => ({ ...prev, tags: e.target.value.split(',').map((v) => v.trim()).filter(Boolean) }))}
                />
              ) : null}
              {isArticleFieldAvailable(activeProject, 'categories') ? (
                <Input
                  className="mt-2"
                  placeholder="Categories (comma separated)"
                  value={article.categories.join(', ')}
                  onChange={(e) => setArticle((prev) => ({ ...prev, categories: e.target.value.split(',').map((v) => v.trim()).filter(Boolean) }))}
                />
              ) : null}
            </Card>
          ) : null}

          <Card>
            <h3 className="text-sm font-semibold text-[var(--text)]">Writing insights</h3>
            <div className="mt-2 text-sm text-[var(--muted)]">Word count: {words}</div>
            <div className="text-sm text-[var(--muted)]">Reading time: {readingTime} min</div>
            <div className="mt-2 text-xs uppercase tracking-wide text-[var(--muted)]">Outline</div>
            <div className="mt-1 space-y-1 text-sm text-[var(--text)]">
              {outline.length === 0 && <div className="text-[var(--muted)]">No headings yet</div>}
              {outline.map((h) => (
                <div key={`${h.level}-${h.text}`} style={{ paddingLeft: `${(h.level - 1) * 8}px` }}>
                  {h.text}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </Screen>
  );
}
