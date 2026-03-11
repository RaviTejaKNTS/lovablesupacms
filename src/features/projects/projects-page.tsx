'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarDays, Database, FolderPlus, Link2, Settings, Trash2, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { AppAuthGate } from '../../components/auth/app-auth-gate';
import { Screen } from '../../components/layout/screen';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Dialog } from '../../components/ui/dialog';
import { useAppAuth } from '../../lib/app-auth';
import { useProject } from '../../lib/project-context';
import { formatDate } from '../../lib/utils';
import type { CmsProject } from '../../types';
import { nanoid } from '../settings/random-id';

function makeBlankProject(): CmsProject {
  return {
    id: nanoid(),
    name: 'Untitled Project',
    connection: { supabaseUrl: '', anonKey: '' },
    accessMode: 'direct',
    setupCompleted: false,
    mappingConfirmed: false,
    mappingConfirmedAt: null,
    postgresConfigured: false,
    mappings: [],
    relationMappings: [],
    mediaBucket: 'media',
    revisionsEnabled: true,
    maxRevisions: 20,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function ProjectsPage() {
  const router = useRouter();
  const { ready, configured, user, session, loading: authLoading, signIn, signUp, signInWithProvider } = useAppAuth();
  const { loading, projects, upsertProject, deleteProject } = useProject();
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [projectPendingDelete, setProjectPendingDelete] = useState<CmsProject | null>(null);
  const liveProjects = projects.filter((project) => project.setupCompleted).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const draftProjects = projects.filter((project) => !project.setupCompleted).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  useEffect(() => {
    if (!authLoading && (!user || !session)) {
      router.replace('/login');
    }
  }, [authLoading, router, session, user]);

  async function createProject() {
    setCreating(true);
    try {
      const saved = await upsertProject(makeBlankProject());
      router.push(`/projects/${saved.id}/setup`);
    } finally {
      setCreating(false);
    }
  }

  async function confirmDeleteDraft() {
    if (!projectPendingDelete) return;
    setDeletingId(projectPendingDelete.id);
    try {
      await deleteProject(projectPendingDelete.id);
      toast.success('Draft deleted');
      setProjectPendingDelete(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete draft');
    } finally {
      setDeletingId(null);
    }
  }

  if (!ready) {
    return <div className="p-6 text-sm text-[var(--muted)]">Checking session...</div>;
  }

  if (!configured) {
    return <AppAuthGate configured={configured} onSignIn={signIn} onSignUp={signUp} onSignInWithProvider={signInWithProvider} />;
  }

  if (authLoading || loading) {
    return <div className="p-6 text-sm text-[var(--muted)]">Loading projects...</div>;
  }

  if (!user || !session) {
    return <AppAuthGate configured={configured} onSignIn={signIn} onSignUp={signUp} onSignInWithProvider={signInWithProvider} />;
  }

  function roleLabel(project: CmsProject) {
    if (!project.currentUserRole) return 'Unknown';
    return project.currentUserRole.charAt(0).toUpperCase() + project.currentUserRole.slice(1);
  }

  function ProjectCard({ project }: { project: CmsProject }) {
    const isLive = Boolean(project.setupCompleted);
    const primaryActionLabel = !isLive ? 'Continue Setup' : project.mappingConfirmed ? 'Open Project' : 'Finish Setup';

    return (
      <Card key={project.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
              {isLive ? 'Live Project' : 'Draft Project'}
            </div>
            <div className="mt-1 truncate text-lg font-semibold text-[var(--text)]">{project.name}</div>
          </div>
          <div
            className={[
              'rounded-full border px-2.5 py-1 text-xs font-medium',
              isLive
                ? 'border-[color-mix(in_srgb,var(--accent)_45%,var(--border))] bg-[var(--accent-soft)] text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--bg-elev)] text-[var(--muted)]',
            ].join(' ')}
          >
            {isLive ? 'Live' : 'Draft'}
          </div>
        </div>

        <div className="mt-4 grid gap-2.5">
          <div className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-elev)] px-3 py-2">
            <Database className="h-4 w-4 text-[var(--muted)]" />
            <div className="min-w-0">
              <div className="text-xs text-[var(--muted)]">Supabase project</div>
              <div className="truncate text-sm font-medium text-[var(--text)]">
                {project.connection.supabaseUrl ? project.name : 'Not connected'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-elev)] px-3 py-2">
            <UserRound className="h-4 w-4 text-[var(--muted)]" />
            <div className="min-w-0">
              <div className="text-xs text-[var(--muted)]">Your role</div>
              <div className="truncate text-sm font-medium text-[var(--text)]">{roleLabel(project)}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-elev)] px-3 py-2">
            <CalendarDays className="h-4 w-4 text-[var(--muted)]" />
            <div className="min-w-0">
              <div className="text-xs text-[var(--muted)]">Created</div>
              <div className="truncate text-sm font-medium text-[var(--text)]">{formatDate(project.createdAt)}</div>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <Button
            className="flex-1"
            onClick={() =>
              router.push(
                !isLive
                  ? `/projects/${project.id}/setup`
                  : project.mappingConfirmed
                    ? `/projects/${project.id}/articles`
                    : `/projects/${project.id}/setup?step=mapping`,
              )
            }
          >
            <Link2 className="mr-2 h-4 w-4" />
            {primaryActionLabel}
          </Button>
          {isLive ? (
            <Button
              variant="secondary"
              className="w-10 px-0"
              onClick={() => router.push(`/projects/${project.id}/settings`)}
              title="Open settings"
              aria-label="Open settings"
            >
              <Settings className="h-4 w-4" />
            </Button>
          ) : null}
          {!isLive ? (
            <Button
              variant="danger"
              className="w-10 px-0"
              onClick={() => setProjectPendingDelete(project)}
              disabled={deletingId === project.id}
              title={deletingId === project.id ? 'Deleting draft' : 'Delete draft'}
              aria-label={deletingId === project.id ? 'Deleting draft' : 'Delete draft'}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </Card>
    );
  }

  return (
    <Screen
      title="Projects"
      actions={
        <Button onClick={() => void createProject()} disabled={creating}>
          <FolderPlus className="mr-2 h-4 w-4" />
          {creating ? 'Creating...' : 'Create Project'}
        </Button>
      }
    >
      {projects.length === 0 ? (
        <Card>
          <h2 className="text-lg font-semibold text-[var(--text)]">No projects yet</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">Create a TheSupaPress project, then connect a customer Supabase project and choose access.</p>
        </Card>
      ) : (
        <div className="space-y-6">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[var(--text)]">Live Projects</h2>
              <div className="text-sm text-[var(--muted)]">{liveProjects.length}</div>
            </div>
            {liveProjects.length === 0 ? (
              <Card className="text-sm text-[var(--muted)]">No live projects yet.</Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {liveProjects.map((project) => (
                  <ProjectCard key={project.id} project={project} />
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[var(--text)]">Draft Projects</h2>
              <div className="text-sm text-[var(--muted)]">{draftProjects.length}</div>
            </div>
            {draftProjects.length === 0 ? (
              <Card className="text-sm text-[var(--muted)]">No draft projects.</Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {draftProjects.map((project) => (
                  <ProjectCard key={project.id} project={project} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <Dialog
        open={Boolean(projectPendingDelete)}
        onClose={() => {
          if (!deletingId) setProjectPendingDelete(null);
        }}
        title="Delete Draft"
      >
        <p className="text-sm text-[var(--muted)]">
          Delete "{projectPendingDelete?.name}"? This removes the draft TheSupaPress project and its saved access settings.
        </p>
        <div className="mt-4 flex gap-2">
          <Button variant="danger" onClick={() => void confirmDeleteDraft()} disabled={!projectPendingDelete || Boolean(deletingId)}>
            {deletingId ? 'Deleting...' : 'Delete Draft'}
          </Button>
          <Button variant="secondary" onClick={() => setProjectPendingDelete(null)} disabled={Boolean(deletingId)}>
            Cancel
          </Button>
        </div>
      </Dialog>
    </Screen>
  );
}
