import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Screen } from '../../components/layout/screen';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { EmptyState } from '../../components/ui/empty-state';
import { useProject } from '../../lib/project-context';
import { deleteMedia, listMedia, uploadMedia } from '../../lib/supabase';
import { toast } from 'sonner';

interface MediaItem {
  id?: string;
  name: string;
  created_at?: string;
  updated_at?: string;
  metadata?: { size?: number; mimetype?: string };
}

export function MediaPage() {
  const { activeProject } = useProject();
  const [items, setItems] = useState<MediaItem[]>([]);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => items.filter((i) => i.name.toLowerCase().includes(query.toLowerCase())), [items, query]);

  async function refresh() {
    if (!activeProject) return;
    try {
      const data = await listMedia(activeProject);
      setItems(data as MediaItem[]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load media');
    }
  }

  useEffect(() => {
    refresh();
  }, [activeProject?.id]);

  async function onUpload(event: React.ChangeEvent<HTMLInputElement>) {
    if (!activeProject || !event.target.files?.length) return;
    const file = event.target.files[0];
    const path = `${Date.now()}-${file.name}`;
    try {
      await uploadMedia(activeProject, path, file);
      toast.success('Image uploaded');
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Upload failed');
    }
  }

  async function onDelete(name: string) {
    if (!activeProject) return;
    if (!confirm(`Delete ${name}?`)) return;
    try {
      await deleteMedia(activeProject, [name]);
      toast.success('Deleted');
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Delete failed');
    }
  }

  function publicUrl(name: string) {
    if (!activeProject) return name;
    return `${activeProject.connection.supabaseUrl}/storage/v1/object/public/${activeProject.mediaBucket}/${name}`;
  }

  return (
    <Screen
      title="Media Library"
      actions={<input type="file" accept="image/*" onChange={onUpload} className="text-sm" />}
    >
      <Card>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search media" />
      </Card>
      {filtered.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="No assets yet" message="Upload images to reuse inside article content." />
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => (
            <Card key={item.name}>
              <div className="truncate text-sm font-medium text-[var(--text)]">{item.name}</div>
              <div className="mt-2 text-xs text-[var(--muted)]">{item.metadata?.mimetype ?? 'asset'}</div>
              <div className="mt-4 flex gap-2">
                <Button variant="secondary" onClick={() => navigator.clipboard.writeText(item.name)}>
                  Copy Path
                </Button>
                <Button variant="secondary" onClick={() => navigator.clipboard.writeText(publicUrl(item.name))}>
                  Copy URL
                </Button>
                <Button variant="danger" onClick={() => onDelete(item.name)}>
                  Delete
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Screen>
  );
}
