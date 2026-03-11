import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Screen } from '../../components/layout/screen';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { Table, Td, Th } from '../../components/ui/table';
import { useProject } from '../../lib/project-context';
import { deleteArticle, listArticles, patchArticle } from '../../lib/supabase';
import { formatDate } from '../../lib/utils';
import { toast } from 'sonner';
import { getArticleFieldCapability, getEntityModel, isArticleFieldAvailable, mapArticleRecordToCanonicalArticle } from '../../domain/canonical-content';
import { resolveArticleEntityDisplays } from '../../domain/entity-records';

interface ArticleRow {
  id: string;
  title: string;
  slug: string;
  status: string;
  updated_at: string;
  published_at: string | null;
  tags?: string[];
  categories?: string[];
  author_id?: string;
}

export function ArticlesPage() {
  const router = useRouter();
  const { activeProject } = useProject();
  const [rows, setRows] = useState<ArticleRow[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'draft' | 'published' | 'scheduled'>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [authorLabels, setAuthorLabels] = useState<Record<string, string>>({});
  const [tagsByArticleId, setTagsByArticleId] = useState<Record<string, string[]>>({});
  const [categoriesByArticleId, setCategoriesByArticleId] = useState<Record<string, string[]>>({});
  const hasStatus = isArticleFieldAvailable(activeProject, 'status');
  const authorEntity = getEntityModel(activeProject, 'author');
  const tagEntity = getEntityModel(activeProject, 'tag');
  const categoryEntity = getEntityModel(activeProject, 'category');
  const hasAuthor = (authorEntity?.capability ?? 'not_available') !== 'not_available';
  const hasUpdatedAt = isArticleFieldAvailable(activeProject, 'updated_at');
  const hasPublishedAt = isArticleFieldAvailable(activeProject, 'published_at');
  const hasTags = (tagEntity?.capability ?? 'not_available') !== 'not_available';
  const hasCategories = (categoryEntity?.capability ?? 'not_available') !== 'not_available';
  const canBulkPublish = ['supported', 'derived'].includes(getArticleFieldCapability(activeProject, 'status')) || hasPublishedAt;

  async function refresh() {
    if (!activeProject) return;
    try {
      const data = (await listArticles(activeProject, search)) as Array<Record<string, unknown>>;
      const nextRows = data.map((item) => {
        const article = mapArticleRecordToCanonicalArticle(item);
        return {
          id: String(item.id ?? ''),
          title: article.title,
          slug: article.slug,
          status: article.publishState.status,
          updated_at: String(item.updated_at ?? ''),
          published_at: article.publishState.publishedAt ?? null,
          tags: article.tags.labels,
          categories: article.categories.labels,
          author_id: article.author?.id ?? undefined,
        };
      });
      setRows(nextRows);
      try {
        const resolved = await resolveArticleEntityDisplays(activeProject, nextRows);
        setAuthorLabels(resolved.authorLabels);
        setTagsByArticleId(resolved.tagsByArticleId);
        setCategoriesByArticleId(resolved.categoriesByArticleId);
      } catch {
        setAuthorLabels({});
        setTagsByArticleId(Object.fromEntries(nextRows.map((row) => [row.id, row.tags ?? []])));
        setCategoriesByArticleId(Object.fromEntries(nextRows.map((row) => [row.id, row.categories ?? []])));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to fetch articles');
    }
  }

  useEffect(() => {
    refresh();
  }, [activeProject?.id, activeProject?.updatedAt, search]);

  const filtered = useMemo(() => {
    if (status === 'all') return rows;
    return rows.filter((row) => row.status === status);
  }, [rows, status]);

  async function runBulk(action: 'publish' | 'unpublish' | 'delete') {
    if (!activeProject || selected.length === 0) return;
    try {
      if (action === 'delete') {
        for (const id of selected) {
          await deleteArticle(activeProject, id);
        }
      } else {
        for (const id of selected) {
          await patchArticle(activeProject, id, {
            status: action === 'publish' ? 'published' : 'draft',
            is_published: action === 'publish',
            published_at: action === 'publish' ? new Date().toISOString() : null,
          });
        }
      }
      setSelected([]);
      toast.success(`Bulk ${action} complete`);
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Bulk ${action} failed`);
    }
  }

  return (
    <Screen
      title="Articles"
      actions={<Button onClick={() => router.push(`/projects/${activeProject?.id}/articles/new`)}>New Article</Button>}
    >
      <Card>
        <div className="grid gap-3 md:grid-cols-4">
          <Input placeholder="Search title or slug" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} disabled={!hasStatus && !hasPublishedAt}>
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="scheduled">Scheduled</option>
          </Select>
          <div className="col-span-2 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => runBulk('publish')} disabled={selected.length === 0 || !canBulkPublish}>
              Bulk publish
            </Button>
            <Button variant="secondary" onClick={() => runBulk('unpublish')} disabled={selected.length === 0 || !canBulkPublish}>
              Bulk unpublish
            </Button>
            <Button variant="danger" onClick={() => runBulk('delete')} disabled={selected.length === 0}>
              Bulk delete
            </Button>
          </div>
        </div>
      </Card>

      <Card className="mt-4 overflow-hidden p-0">
        {filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState title="No articles visible" message="Either no rows match your mapping, or your current access mode cannot read due to RLS." />
            <div className="mt-3 flex gap-2">
              <Button variant="secondary" onClick={() => router.push(`/projects/${activeProject?.id}/settings`)}>
                Open Access Mode Settings
              </Button>
              <Button variant="ghost" onClick={() => router.push(`/projects/${activeProject?.id}/setup`)}>Open Setup</Button>
            </div>
          </div>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th className="w-10">
                  <input
                    type="checkbox"
                    onChange={(e) => setSelected(e.target.checked ? filtered.map((f) => f.id) : [])}
                    checked={filtered.length > 0 && selected.length === filtered.length}
                  />
                </Th>
                <Th>Title</Th>
                {hasStatus || hasPublishedAt ? <Th>Status</Th> : null}
                {hasAuthor ? <Th>Author</Th> : null}
                {hasCategories ? <Th>Categories</Th> : null}
                {hasUpdatedAt ? <Th>Updated</Th> : null}
                {hasPublishedAt ? <Th>Published</Th> : null}
                {hasTags ? <Th>Tags</Th> : null}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.id}>
                  <Td>
                    <input
                      type="checkbox"
                      checked={selected.includes(row.id)}
                      onChange={(e) =>
                        setSelected((prev) =>
                          e.target.checked ? prev.concat(row.id) : prev.filter((id) => id !== row.id),
                        )
                      }
                    />
                  </Td>
                  <Td>
                    <Link href={`/projects/${activeProject?.id}/articles/${row.id}`} className="font-medium text-[var(--text)] hover:underline">
                      {row.title}
                    </Link>
                    <div className="text-xs text-[var(--muted)]">/{row.slug}</div>
                  </Td>
                  {hasStatus || hasPublishedAt ? <Td className="capitalize">{row.status}</Td> : null}
                  {hasAuthor ? <Td>{row.author_id ? authorLabels[row.author_id] ?? row.author_id : '—'}</Td> : null}
                  {hasCategories ? <Td>{categoriesByArticleId[row.id]?.join(', ') || row.categories?.join(', ') || '—'}</Td> : null}
                  {hasUpdatedAt ? <Td>{formatDate(row.updated_at)}</Td> : null}
                  {hasPublishedAt ? <Td>{formatDate(row.published_at)}</Td> : null}
                  {hasTags ? <Td>{tagsByArticleId[row.id]?.join(', ') || row.tags?.join(', ') || '—'}</Td> : null}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </Screen>
  );
}
