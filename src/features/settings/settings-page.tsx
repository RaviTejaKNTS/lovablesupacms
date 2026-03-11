import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Database, Link2, UserRound } from 'lucide-react';
import { Screen } from '../../components/layout/screen';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { useProject } from '../../lib/project-context';
import { testConnection } from '../../lib/supabase';
import type { AccessMode } from '../../types';
import { useProjectAuth } from '../../lib/project-auth';
import { savePostgresConnection } from '../../lib/backend';

const accessModeOptions: Array<{
  mode: AccessMode;
  title: string;
  summary: string;
  guidance: string;
  recommended?: boolean;
  icon: typeof Database;
}> = [
  {
    mode: 'direct',
    title: 'Direct',
    summary: 'Uses your anon key and existing public policies.',
    guidance: 'Works best if articles and related data is not under RLS.',
    icon: Link2,
  },
  {
    mode: 'auth',
    title: 'Supabase Auth',
    summary: 'Uses a selected Supabase user access context.',
    guidance: 'TheSupaPress editor can access only data the selected user can access.',
    icon: UserRound,
  },
  {
    mode: 'postgres',
    title: 'Postgres',
    summary: 'Uses the Supabase session pooler for server-side access.',
    guidance: 'Recommended if you want TheSupaPress editor to access all needed data directly connecting to the database.',
    recommended: true,
    icon: Database,
  },
];

export function SettingsPage() {
  const router = useRouter();
  const { activeProject, upsertProject, deleteProject } = useProject();
  const [connectionMessage, setConnectionMessage] = useState('');
  const [projectName, setProjectName] = useState(activeProject?.name ?? '');
  const [accessMode, setAccessMode] = useState<AccessMode>(activeProject?.accessMode ?? 'direct');
  const [postgresConnectionString, setPostgresConnectionString] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [editingProjectName, setEditingProjectName] = useState(false);
  const [editingAccessMode, setEditingAccessMode] = useState(false);
  const [editingAuthUser, setEditingAuthUser] = useState(false);
  const [editingPostgres, setEditingPostgres] = useState(false);
  const authProject = useMemo(() => {
    if (!activeProject) return null;
    return {
      ...activeProject,
      accessMode,
    };
  }, [activeProject, accessMode]);
  const { user: authUser, loading: authLoading, signInWithPassword, signOut } = useProjectAuth(authProject);

  useEffect(() => {
    setProjectName(activeProject?.name ?? '');
    setAccessMode(activeProject?.accessMode ?? 'direct');
    setPostgresConnectionString('');
    setAuthEmail('');
    setAuthPassword('');
    setEditingProjectName(false);
    setEditingAccessMode(false);
    setEditingAuthUser(false);
    setEditingPostgres(false);
  }, [activeProject?.id, activeProject?.updatedAt]);

  useEffect(() => {
    if (activeProject && activeProject.currentUserRole !== 'admin') {
      router.replace(`/projects/${activeProject.id}/articles`);
    }
  }, [activeProject?.id, activeProject?.currentUserRole, router]);

  const maskedKey = useMemo(() => {
    if (!activeProject) return '';
    const key = activeProject.connection.anonKey;
    return `${key.slice(0, 8)}...${key.slice(-6)}`;
  }, [activeProject]);

  if (!activeProject) {
    return (
      <Screen title="Settings">
        <Card>Select a project from the Projects page first.</Card>
      </Screen>
    );
  }

  if (activeProject.currentUserRole !== 'admin') {
    return <div className="p-6 text-sm text-[var(--muted)]">Redirecting...</div>;
  }
  const project = activeProject;

  const activeAccessMode = accessModeOptions.find((option) => option.mode === accessMode);

  async function runTest() {
    const result = await testConnection(project);
    setConnectionMessage(result.ok ? 'Connection is healthy.' : `Connection failed: ${result.reason}`);
  }

  async function saveAccessMode() {
    if (accessMode === 'auth' && !authUser) {
      setConnectionMessage('Connect a Supabase user for this project first.');
      return;
    }
    if (accessMode === 'postgres' && !project.postgresConfigured && !postgresConnectionString.trim()) {
      setConnectionMessage('Postgres mode needs a session pooler connection string.');
      return;
    }

    try {
      if (accessMode === 'postgres' && postgresConnectionString.trim()) {
        await savePostgresConnection(project.id, postgresConnectionString);
      }

      await upsertProject({
        ...project,
        name: projectName.trim() || project.name,
        accessMode,
        postgresConfigured: accessMode === 'postgres' ? true : project.postgresConfigured,
        updatedAt: new Date().toISOString(),
      });
      setPostgresConnectionString('');
      setEditingProjectName(false);
      setEditingAccessMode(false);
      setEditingPostgres(false);
      setConnectionMessage(`Saved. Active mode: ${accessMode.toUpperCase()}`);
    } catch (error) {
      setConnectionMessage(error instanceof Error ? error.message : 'Could not save access mode.');
    }
  }

  async function connectAuthUser() {
    if (!authEmail.trim() || !authPassword) {
      setConnectionMessage('Enter the Supabase user email and password for this project.');
      return;
    }
    try {
      await signInWithPassword(authEmail.trim(), authPassword);
      setAuthPassword('');
      setEditingAuthUser(false);
      setConnectionMessage('Project user connected.');
    } catch (error) {
      setConnectionMessage(error instanceof Error ? error.message : 'Could not connect project user.');
    }
  }

  async function handleDeleteProject() {
    if (!activeProject) return;
    const confirmed = window.confirm(`Delete "${activeProject.name}"? This cannot be undone.`);
    if (!confirmed) return;
    setDeleting(true);
    try {
      await deleteProject(activeProject.id);
      router.push('/projects');
    } catch (error) {
      setConnectionMessage(error instanceof Error ? error.message : 'Could not delete project.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Screen title="Settings">
      <Card className="mb-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text)]">Content Mapping</h2>
            <div className="mt-1 text-sm text-[var(--muted)]">
              Mapping is completed during onboarding. Use this only when you need to review or adjust it later.
            </div>
          </div>
          <Button variant="secondary" onClick={() => router.push(`/projects/${project.id}/mapping`)}>
            Open Mapping
          </Button>
        </div>
      </Card>

      <Card>
        <h2 className="text-base font-semibold text-[var(--text)]">Connection & Access Mode</h2>
        <div className="mt-4 space-y-3">
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Project Name</div>
                {!editingProjectName ? (
                  <div className="mt-1 text-sm text-[var(--text)]">{project.name}</div>
                ) : (
                  <div className="mt-3 space-y-3">
                    <Input value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="TheSupaPress project name" />
                    <div className="flex gap-2">
                      <Button onClick={() => void saveAccessMode()}>Save</Button>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setProjectName(project.name);
                          setEditingProjectName(false);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
              {!editingProjectName ? (
                <Button variant="secondary" onClick={() => setEditingProjectName(true)}>
                  Change
                </Button>
              ) : null}
            </div>
          </div>

          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Supabase Project</div>
            <div className="mt-1 break-all text-sm text-[var(--text)]">{project.connection.supabaseUrl || 'Not connected'}</div>
            <div className="mt-3 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Publishable Key</div>
            <div className="mt-1 text-sm text-[var(--text)]">{maskedKey}</div>
          </div>

          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Access Mode</div>
                <div className="mt-1 text-sm font-medium text-[var(--text)]">{activeAccessMode?.title ?? accessMode}</div>
                <div className="mt-1 text-sm text-[var(--muted)]">{activeAccessMode?.guidance}</div>
              </div>
              {!editingAccessMode ? (
                <Button variant="secondary" onClick={() => setEditingAccessMode(true)}>
                  Change
                </Button>
              ) : null}
            </div>

            {editingAccessMode ? (
              <div className="mt-4 space-y-3">
                {accessModeOptions.map((option) => {
                  const selected = option.mode === accessMode;
                  return (
                    <button
                      key={option.mode}
                      type="button"
                      onClick={() => setAccessMode(option.mode)}
                      className={[
                        'w-full rounded-md border p-4 text-left transition',
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border)] bg-[var(--bg-elev)] hover:border-[var(--border-strong)]',
                      ].join(' ')}
                    >
                      <div className="flex items-start gap-3">
                        <option.icon className="mt-0.5 h-4 w-4 text-[var(--muted)]" />
                        <div>
                          <div className="flex items-center gap-2">
                            <div className="text-sm font-semibold text-[var(--text)]">{option.title}</div>
                            {option.recommended ? (
                              <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
                                Recommended
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1 text-sm text-[var(--muted)]">{option.summary}</div>
                          <div className="mt-2 text-xs text-[var(--muted)]">{option.guidance}</div>
                        </div>
                      </div>
                    </button>
                  );
                })}
                <div className="flex gap-2">
                  <Button onClick={() => void saveAccessMode()}>Save access mode</Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setAccessMode(project.accessMode);
                      setEditingAccessMode(false);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          {accessMode === 'auth' ? (
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Supabase Auth User</div>
                  <div className="mt-1 text-sm text-[var(--text)]">{authUser?.email ?? 'No user connected'}</div>
                  <div className="mt-1 text-sm text-[var(--muted)]">
                    This project will only access data the connected user can access.
                  </div>
                </div>
                {!editingAuthUser ? (
                  <Button variant="secondary" onClick={() => setEditingAuthUser(true)}>
                    {authUser ? 'Change' : 'Connect'}
                  </Button>
                ) : null}
              </div>

              {editingAuthUser ? (
                <div className="mt-4 space-y-3">
                  <Input type="email" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="user@example.com" />
                  <Input type="password" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} placeholder="User password" />
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => void connectAuthUser()} disabled={authLoading}>
                      {authLoading ? 'Connecting user...' : authUser ? 'Reconnect user' : 'Connect user'}
                    </Button>
                    {authUser ? (
                      <Button variant="ghost" onClick={() => void signOut()}>
                        Disconnect user
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setAuthEmail('');
                        setAuthPassword('');
                        setEditingAuthUser(false);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {accessMode === 'postgres' ? (
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Session Pooler</div>
                  <div className="mt-1 text-sm text-[var(--text)]">
                    {activeProject.postgresConfigured ? 'Saved on server' : 'Not connected yet'}
                  </div>
                  <div className="mt-1 text-sm text-[var(--muted)]">
                    Use this if TheSupaPress should access the database directly.
                  </div>
                </div>
                {!editingPostgres ? (
                  <Button variant="secondary" onClick={() => setEditingPostgres(true)}>
                    {activeProject.postgresConfigured ? 'Replace' : 'Add'}
                  </Button>
                ) : null}
              </div>

              {editingPostgres ? (
                <div className="mt-4 space-y-3">
                  <Input
                    type="password"
                    value={postgresConnectionString}
                    onChange={(e) => setPostgresConnectionString(e.target.value)}
                    placeholder="postgresql://...pooler.supabase.com:6543/postgres?sslmode=require"
                  />
                  <div className="flex gap-2">
                    <Button onClick={() => void saveAccessMode()}>Save connection</Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setPostgresConnectionString('');
                        setEditingPostgres(false);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="mt-3 flex gap-2">
          <Button variant="secondary" onClick={() => void runTest()}>
            Test connection
          </Button>
        </div>
        {connectionMessage && <p className="mt-2 text-sm text-[var(--muted)]">{connectionMessage}</p>}
        <p className="mt-2 text-xs text-[var(--muted)]">
          For a server-backed CMS, Postgres mode with the Supabase session pooler is the preferred setup.
        </p>
      </Card>

      <Card className="mt-4">
        <h2 className="text-base font-semibold text-[var(--text)]">Delete project</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Delete this TheSupaPress project and its stored access settings. This does not delete the connected Supabase project itself.
        </p>
        <div className="mt-3">
          <Button variant="danger" onClick={() => void handleDeleteProject()} disabled={deleting}>
            {deleting ? 'Deleting...' : 'Delete project'}
          </Button>
        </div>
      </Card>
    </Screen>
  );
}
