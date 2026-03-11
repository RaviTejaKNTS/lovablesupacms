import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, Database, Link2, ShieldCheck, Sparkles, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { Screen } from '../../components/layout/screen';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { detectArticleSource } from '../../domain/article-detection';
import { buildProjectContentModel } from '../../domain/canonical-content';
import { detectAuthorSource, detectTaxonomySource } from '../../domain/entity-detection';
import { inferMappings, inferRelationMappings } from '../../domain/mapping';
import { buildSchemaGraph } from '../../domain/schema-graph';
import type { AccessMode, ArticleDetectionResult, CmsProject, EntityDetectionResult, RelationMapping, SchemaColumn } from '../../types';
import { useProject } from '../../lib/project-context';
import { useProjectAuth } from '../../lib/project-auth';
import { listSchemaColumns, listStorageBuckets } from '../../lib/supabase';
import {
  getOAuthProjects,
  getProjectCredentials,
  getOAuthSession,
  getOAuthStartUrl,
  getManagedProjectCredentials,
  getProjectOAuthSession,
  savePostgresConnection,
  disconnectProjectSupabase,
  type OAuthProject,
} from '../../lib/backend';

type WizardStep = 1 | 2 | 3;

type ProjectKind = 'new' | 'existing';

interface ProjectAssessment {
  kind: ProjectKind;
  tableCount: number;
  bucketCount: number;
  articleDetection?: ArticleDetectionResult;
  authorDetection?: EntityDetectionResult;
  categoryDetection?: EntityDetectionResult;
  tagDetection?: EntityDetectionResult;
}

const accessModeOptions: Array<{
  mode: AccessMode;
  title: string;
  summary: string;
  guidance: string;
  recommended?: boolean;
  disabled?: boolean;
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

const stepMeta = [
  { id: 1, title: 'Connect', icon: Link2 },
  { id: 2, title: 'Access', icon: ShieldCheck },
  { id: 3, title: 'Review', icon: CheckCircle2 },
] as const;

function getOAuthProjectRef(project: OAuthProject) {
  return String(project.ref || project.id || '').trim();
}

function formatConfidence(confidence: number) {
  return `${Math.round(confidence * 100)}%`;
}

function countUserTables(columns: SchemaColumn[]) {
  return buildSchemaGraph(columns).tables.filter((table) => table.schema === 'public').length;
}

function describeEntityDetection(entity: 'author' | 'category' | 'tag', detection?: EntityDetectionResult) {
  if (!detection || detection.kind === 'none') {
    return `${entity === 'author' ? 'Authors were' : entity === 'category' ? 'Categories were' : 'Tags were'} not detected.`;
  }

  switch (detection.kind) {
    case 'foreign_key':
      return `${entity === 'author' ? 'Authors' : entity === 'category' ? 'Categories' : 'Tags'} appear to come from a related table.`;
    case 'join':
      return `${entity === 'category' ? 'Categories' : 'Tags'} appear to use a join table.`;
    case 'array':
      return `${entity === 'category' ? 'Categories' : 'Tags'} appear to be stored as an array.`;
    case 'json_array':
      return `${entity === 'category' ? 'Categories' : 'Tags'} appear to be stored in JSON.`;
    case 'embedded':
      return `${entity === 'author' ? 'Authors appear to be stored in article rows.' : entity === 'category' ? 'Categories appear to be embedded in article rows.' : 'Tags appear to be embedded in article rows.'}`;
    case 'table':
      return `${entity === 'author' ? 'Authors' : entity === 'category' ? 'Categories' : 'Tags'} appear to have a dedicated table.`;
    default:
      return `${entity === 'author' ? 'Authors' : entity === 'category' ? 'Categories' : 'Tags'} were detected.`;
  }
}

async function assessConnectedProject(project: CmsProject): Promise<ProjectAssessment> {
  const detectionProject: CmsProject = {
    ...project,
    accessMode: 'direct',
  };
  const [schemaColumns, buckets] = await Promise.all([
    listSchemaColumns(detectionProject).catch(() => [] as SchemaColumn[]),
    listStorageBuckets(detectionProject).catch(() => [] as string[]),
  ]);
  const tableCount = countUserTables(schemaColumns);
  const bucketCount = buckets.length;
  const schemaGraph = buildSchemaGraph(schemaColumns);
  const articleDetection = detectArticleSource(schemaGraph);
  const authorDetection = detectAuthorSource(schemaGraph, articleDetection.table);
  const categoryDetection = detectTaxonomySource(schemaGraph, articleDetection.table, 'category');
  const tagDetection = detectTaxonomySource(schemaGraph, articleDetection.table, 'tag');
  return {
    kind: tableCount > 0 || bucketCount > 0 ? 'existing' : 'new',
    tableCount,
    bucketCount,
    articleDetection,
    authorDetection,
    categoryDetection,
    tagDetection,
  };
}

export function OnboardingPage() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeProject, upsertProject } = useProject();

  const [step, setStep] = useState<WizardStep>(1);
  const [connecting, setConnecting] = useState(false);
  const [loading, setLoading] = useState(false);

  const [connected, setConnected] = useState(false);
  const [supabaseProjects, setSupabaseProjects] = useState<OAuthProject[]>([]);
  const [selectedProjectRef, setSelectedProjectRef] = useState('');
  const [selectedProjectName, setSelectedProjectName] = useState('');

  const [url, setUrl] = useState(activeProject?.connection.supabaseUrl ?? '');
  const [anonKey, setAnonKey] = useState(activeProject?.connection.anonKey ?? '');
  const [accessMode, setAccessMode] = useState<AccessMode>(activeProject?.accessMode ?? 'direct');
  const [postgresConnectionString, setPostgresConnectionString] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');

  const [relationMappings, setRelationMappings] = useState<RelationMapping[]>(activeProject?.relationMappings ?? []);
  const [mediaBucket, setMediaBucket] = useState(activeProject?.mediaBucket ?? 'media');
  const [errors, setErrors] = useState<string[]>([]);
  const [projectAssessment, setProjectAssessment] = useState<ProjectAssessment | null>(null);
  const [detectingProjectState, setDetectingProjectState] = useState(false);
  const [awaitingProjectSelection, setAwaitingProjectSelection] = useState(false);

  const reviewProject = useMemo<CmsProject | null>(() => {
    if (!activeProject) return null;
    return {
      ...activeProject,
      name: selectedProjectName || activeProject.name,
      connection: { supabaseUrl: url, anonKey },
      accessMode,
      postgresConfigured: accessMode === 'postgres' ? activeProject.postgresConfigured || Boolean(postgresConnectionString.trim()) : false,
      mappingConfirmed: activeProject.mappingConfirmed ?? false,
      mappingConfirmedAt: activeProject.mappingConfirmedAt ?? null,
      relationMappings,
      mediaBucket,
    };
  }, [activeProject, selectedProjectName, url, anonKey, accessMode, postgresConnectionString, relationMappings, mediaBucket]);
  const { user: authUser, loading: authLoading, signInWithPassword, signOut } = useProjectAuth(reviewProject);

  const returnedFromOAuth = searchParams.get('connected') === 'supabase';
  const requestedStep = searchParams.get('step');
  const projectSessionBoot = useMemo(
    () => ({
      activeProjectId: activeProject?.id ?? null,
      blocked: returnedFromOAuth || awaitingProjectSelection,
    }),
    [activeProject?.id, awaitingProjectSelection, returnedFromOAuth],
  );

  useEffect(() => {
    if (!returnedFromOAuth) return;
    setAwaitingProjectSelection(true);
  }, [returnedFromOAuth]);

  useEffect(() => {
    if (step !== 3 || !reviewProject) return;
    const currentProject = reviewProject;

    let cancelled = false;

    async function detectProjectState() {
      setDetectingProjectState(true);
      try {
        const assessment = await assessConnectedProject(currentProject);
        if (!cancelled) {
          setProjectAssessment(assessment);
        }
      } catch (error) {
        if (!cancelled) {
          setErrors([error instanceof Error ? error.message : 'Could not inspect connected project.']);
        }
      } finally {
        if (!cancelled) {
          setDetectingProjectState(false);
        }
      }
    }

    void detectProjectState();
    return () => {
      cancelled = true;
    };
  }, [step, reviewProject]);

  useEffect(() => {
    async function boot() {
      if (projectSessionBoot.blocked) {
        return;
      }

      if (!projectSessionBoot.activeProjectId) {
        setConnected(false);
        setSupabaseProjects([]);
        return;
      }

      try {
        const session = await getProjectOAuthSession(projectSessionBoot.activeProjectId);
        if (!session.connected) {
          setConnected(false);
          setSupabaseProjects([]);
          return;
        }
        setConnected(true);
        const projectList = session.projects ?? [];
        setSupabaseProjects(projectList);
      } catch {
        setConnected(false);
        setSupabaseProjects([]);
        // ignore until user initiates
      }
    }
    void boot();
  }, [projectSessionBoot]);

  useEffect(() => {
    if (!returnedFromOAuth) return;

    let cancelled = false;

    async function loadBrowserOAuthSession() {
      try {
        const session = await getOAuthSession();
        if (!session.connected || cancelled) {
          if (!cancelled) {
            setConnected(false);
            setSupabaseProjects([]);
          }
          return;
        }
        setConnected(true);
        const projectList = session.projects ?? (await getOAuthProjects());
        if (!cancelled) {
          setSupabaseProjects(projectList);
        }
      } catch {
        // ignore until user retries
      }
    }

    void loadBrowserOAuthSession();
    return () => {
      cancelled = true;
    };
  }, [returnedFromOAuth]);

  useEffect(() => {
    if (!activeProject) return;
    setUrl(activeProject.connection.supabaseUrl);
    setAnonKey(activeProject.connection.anonKey);
    setAccessMode(activeProject.accessMode);
    setMediaBucket(activeProject.mediaBucket);
    setRelationMappings(activeProject.relationMappings ?? []);
    setAuthEmail('');
    setAuthPassword('');
    setStep((current) => {
      if (awaitingProjectSelection) return 1;
      if (requestedStep === 'review') return 3;
      if (requestedStep === 'mapping') return 3;
      if (activeProject.setupCompleted) return 3;
      if (activeProject.mappingConfirmed) return 3;
      if (activeProject.connection.supabaseUrl && activeProject.connection.anonKey) {
        return current < 2 ? 2 : current;
      }
      return 1;
    });
  }, [activeProject, awaitingProjectSelection, requestedStep]);

  async function refreshProjectMetadata(project: CmsProject) {
    const [schemaColumns, buckets] = await Promise.all([
      listSchemaColumns(project).catch(() => [] as SchemaColumn[]),
      listStorageBuckets(project).catch(() => [] as string[]),
    ]);
    const schemaGraph = buildSchemaGraph(schemaColumns);
    const articleDetection = detectArticleSource(schemaGraph);
    const authorDetection = detectAuthorSource(schemaGraph, articleDetection.table);
    const categoryDetection = detectTaxonomySource(schemaGraph, articleDetection.table, 'category');
    const tagDetection = detectTaxonomySource(schemaGraph, articleDetection.table, 'tag');
    const mappings = inferMappings(schemaGraph);
    const nextMappings = mappings;
    const nextRelationMappings = inferRelationMappings(schemaGraph, nextMappings);
    const nextContentModel = buildProjectContentModel(
      {
        ...project,
        mappings: nextMappings,
        relationMappings: nextRelationMappings,
        mediaBucket: buckets[0] ?? project.mediaBucket,
      },
      {
        detections: {
          ...(project.contentModel?.detections ?? {}),
          article: articleDetection,
          author: authorDetection,
          category: categoryDetection,
          tag: tagDetection,
        },
      },
    );
    setRelationMappings(nextRelationMappings);
    if (buckets.length > 0) {
      setMediaBucket(buckets[0]);
    }
    return {
      mappings: nextMappings,
      relationMappings: nextRelationMappings,
      contentModel: nextContentModel,
      mediaBucket: buckets[0] ?? project.mediaBucket,
    };
  }

  async function startConnect() {
    setConnecting(true);
    window.location.href = getOAuthStartUrl(`/projects/${activeProject?.id}/setup`);
  }

  async function handleDisconnectSupabase() {
    if (!activeProject) return;
    await disconnectProjectSupabase(activeProject.id);
    setConnected(false);
    setSupabaseProjects([]);
    setSelectedProjectRef('');
    setSelectedProjectName('');
    setStep(1);
  }

  async function connectProject() {
    if (!activeProject) {
      setErrors(['Create a project first.']);
      return;
    }
    if (!selectedProjectRef) {
      setErrors(['Select a Supabase project first.']);
      toast.error('Select a Supabase project first.');
      return;
    }

    setLoading(true);
    setErrors([]);
    try {
      const creds = awaitingProjectSelection
        ? await getProjectCredentials(selectedProjectRef)
        : await getManagedProjectCredentials(activeProject.id, selectedProjectRef).catch(async (error) => {
            if (error instanceof Error && error.message.includes('No Supabase account is connected for this project.')) {
              return getProjectCredentials(selectedProjectRef);
            }
            throw error;
          });
      const selected = supabaseProjects.find((project) => getOAuthProjectRef(project) === selectedProjectRef);
      const nextName = selected?.name || activeProject.name;
      const draftProject: CmsProject = {
        ...activeProject,
        name: nextName,
        connection: { supabaseUrl: creds.supabaseUrl, anonKey: creds.anonKey },
        accessMode: 'direct',
        updatedAt: new Date().toISOString(),
      };

      const inferred = await refreshProjectMetadata(draftProject);
      await upsertProject({
        ...draftProject,
        mappings: inferred.mappings,
        relationMappings: inferred.relationMappings,
        contentModel: inferred.contentModel,
        mediaBucket: inferred.mediaBucket,
        mappingConfirmed: false,
        mappingConfirmedAt: null,
      });

      setAwaitingProjectSelection(false);
      setProjectAssessment(null);
      setSelectedProjectName(nextName);
      setUrl(creds.supabaseUrl);
      setAnonKey(creds.anonKey);
      setStep(2);
      router.replace(pathname);
      toast.success('Supabase project connected.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to connect project';
      setErrors([message]);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function continueToReview() {
    if (!reviewProject) {
      setErrors(['Create a project first.']);
      return;
    }
    if (accessMode === 'auth' && !authUser) {
      setErrors(['Connect a Supabase user for this project first.']);
      return;
    }
    if (accessMode === 'postgres' && !reviewProject.postgresConfigured && !postgresConnectionString.trim()) {
      setErrors(['Session pooler connection string is required for Postgres mode.']);
      return;
    }

    try {
      setProjectAssessment(null);
      const saved = await upsertProject({
        ...reviewProject,
        setupCompleted: false,
        updatedAt: new Date().toISOString(),
      });
      if (accessMode === 'postgres' && postgresConnectionString.trim()) {
        await savePostgresConnection(saved.id, postgresConnectionString);
        await upsertProject({
          ...saved,
          postgresConfigured: true,
          updatedAt: new Date().toISOString(),
        });
      }
      setErrors([]);
      setStep(3);
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'Failed to save access settings']);
    }
  }

  async function launchProject() {
    if (!reviewProject) return;
    await upsertProject({
      ...reviewProject,
      setupCompleted: true,
      updatedAt: new Date().toISOString(),
    });
    setStep(3);
    router.replace(`/projects/${reviewProject.id}/articles`);
  }

  async function connectAuthUser() {
    if (!reviewProject) {
      setErrors(['Create a project first.']);
      return;
    }
    if (!authEmail.trim() || !authPassword) {
      setErrors(['Enter the Supabase user email and password for this project.']);
      return;
    }

    setErrors([]);
    try {
      await signInWithPassword(authEmail.trim(), authPassword);
      setAuthPassword('');
      toast.success('Project user connected.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not connect project user.';
      setErrors([message]);
      toast.error(message);
    }
  }

  return (
    <Screen title="TheSupaPress Setup">
      <div className="mx-auto w-full max-w-5xl">
        {!activeProject ? (
          <Card className="p-6">
            <div className="flex items-center gap-3 text-[var(--text)]">
              <Sparkles className="h-5 w-5 text-[var(--accent)]" />
              <div>
                <h2 className="text-xl font-semibold">Project not found</h2>
                <p className="mt-1 text-sm text-[var(--muted)]">Create or select a TheSupaPress project from the Projects page first.</p>
              </div>
            </div>
            <div className="mt-5">
              <Button onClick={() => router.push('/projects')}>Back to Projects</Button>
            </div>
          </Card>
        ) : (
          <>
            <Card className="mb-5 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 text-[var(--text)]">
                  <img
                    src="/supablogs-supabase-cms-logo.png"
                    alt="TheSupaPress logo"
                    className="h-8 w-auto max-w-[164px] object-contain"
                    onError={(event) => {
                      event.currentTarget.style.display = 'none';
                    }}
                  />
                  <Sparkles className="h-5 w-5 text-[var(--accent)]" />
                  <div className="text-base font-semibold">{selectedProjectName || activeProject.name}</div>
                </div>
                <div className="text-sm text-[var(--muted)]">Setup wizard</div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {stepMeta.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      if (item.id <= step) setStep(item.id as WizardStep);
                    }}
                    className={`rounded-md border px-3 py-2 text-left transition ${
                      step === item.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-2 text-xs font-medium">
                      <item.icon className="h-3.5 w-3.5" /> Step {item.id}
                    </div>
                    <div className="text-sm font-semibold">{item.title}</div>
                  </button>
                ))}
              </div>
            </Card>

            <Card className="p-6">
              {step === 1 ? (
                <div className="space-y-5">
                  <h2 className="text-xl font-semibold text-[var(--text)]">Connect your Supabase project</h2>
                  <p className="text-sm text-[var(--muted)]">Connect the customer Supabase account, then choose which Supabase project this TheSupaPress project should use.</p>
                  <div className="space-y-3">
                    <div className="flex gap-2">
                      {!connected ? (
                        <Button onClick={() => void startConnect()} disabled={connecting}>
                          {connecting ? 'Redirecting...' : 'Connect Supabase'}
                        </Button>
                      ) : null}
                      {connected ? (
                        <Button variant="ghost" onClick={() => void handleDisconnectSupabase()}>
                          Disconnect account
                        </Button>
                      ) : null}
                    </div>
                    {connected ? (
                      <>
                        <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]">
                          Supabase account connected. Choose the customer project to use in TheSupaPress.
                        </div>
                        <Select
                          value={selectedProjectRef}
                          onChange={(event) => {
                            const ref = event.target.value;
                            setSelectedProjectRef(ref);
                            const project = supabaseProjects.find((item) => getOAuthProjectRef(item) === ref);
                            setSelectedProjectName(project?.name || '');
                          }}
                        >
                          <option value="">Select project</option>
                          {supabaseProjects.map((project) => (
                            <option key={getOAuthProjectRef(project)} value={getOAuthProjectRef(project)}>
                              {project.name || getOAuthProjectRef(project)} ({getOAuthProjectRef(project)})
                            </option>
                          ))}
                        </Select>
                        <Button onClick={() => void connectProject()} disabled={!selectedProjectRef || loading}>
                          {loading ? 'Connecting...' : 'Continue'}
                        </Button>
                      </>
                    ) : (
                      <p className="text-sm text-[var(--muted)]">Click `Connect Supabase`, complete OAuth, and then choose the project.</p>
                    )}
                  </div>
                </div>
              ) : null}

              {step === 2 ? (
                <div className="space-y-4">
                  <h2 className="text-xl font-semibold text-[var(--text)]">Choose access</h2>
                  <p className="text-sm text-[var(--muted)]">Which method should be used to access the data from your Supabase?</p>
                  <div className="grid gap-3 md:grid-cols-3">
                    {accessModeOptions.map((option) => {
                      const selected = accessMode === option.mode;
                      return (
                        <button
                          key={option.mode}
                          type="button"
                          onClick={() => {
                            if (!option.disabled) setAccessMode(option.mode);
                          }}
                          disabled={option.disabled}
                          className={`rounded-md border p-4 text-left transition ${
                            selected
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
                          } ${option.disabled ? 'cursor-not-allowed opacity-55' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <option.icon className="h-4 w-4 text-[var(--accent)]" />
                              <div className="font-medium text-[var(--text)]">{option.title}</div>
                            </div>
                            {option.recommended ? (
                              <div className="rounded-full border border-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                                Recommended
                              </div>
                            ) : null}
                          </div>
                          <div className="mt-2 text-sm text-[var(--text)]">{option.summary}</div>
                          <div className="mt-2 text-xs text-[var(--muted)]">{option.guidance}</div>
                        </button>
                      );
                    })}
                  </div>
                  {accessMode === 'postgres' ? (
                    <>
                      <Input
                        type="password"
                        value={postgresConnectionString}
                        onChange={(event) => setPostgresConnectionString(event.target.value)}
                        placeholder="postgresql://...pooler.supabase.com:5432/postgres"
                      />
                      <p className="text-xs text-[var(--muted)]">Stored server-side only. Paste the session pooler string with the real DB password.</p>
                    </>
                  ) : null}
                  {accessMode === 'auth' ? (
                    <div className="space-y-3 rounded-md border border-[var(--border)] bg-[var(--surface)] p-4">
                      <div className="text-sm text-[var(--text)]">Select one Supabase user for this project.</div>
                      <Input
                        type="email"
                        value={authEmail}
                        onChange={(event) => setAuthEmail(event.target.value)}
                        placeholder="user@example.com"
                      />
                      <Input
                        type="password"
                        value={authPassword}
                        onChange={(event) => setAuthPassword(event.target.value)}
                        placeholder="User password"
                      />
                      <div className="flex items-center gap-2">
                        <Button variant="secondary" onClick={() => void connectAuthUser()} disabled={authLoading}>
                          {authLoading ? 'Connecting user...' : authUser ? 'Reconnect user' : 'Connect user'}
                        </Button>
                        {authUser ? (
                          <Button variant="ghost" onClick={() => void signOut()}>
                            Disconnect user
                          </Button>
                        ) : null}
                      </div>
                      <div className="text-xs text-[var(--muted)]">
                        {authUser ? `Connected as ${authUser.email ?? 'authenticated user'}.` : 'Only this selected user access will be used for this project.'}
                      </div>
                    </div>
                  ) : null}
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => setStep(1)}>Back</Button>
                    <Button onClick={() => void continueToReview()}>Next</Button>
                  </div>
                </div>
              ) : null}

              {step === 3 ? (
                <div className="space-y-4">
                  <h2 className="text-xl font-semibold text-[var(--text)]">Review and launch</h2>
                  <p className="text-sm text-[var(--muted)]">Your Supabase account is connected and access to the selected project has been granted.</p>
                  <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--text)]">
                    <div><span className="text-[var(--muted)]">TheSupaPress project:</span> {selectedProjectName || activeProject.name}</div>
                    <div><span className="text-[var(--muted)]">Supabase account:</span> {connected ? 'Connected' : 'Not connected'}</div>
                    <div><span className="text-[var(--muted)]">Project access:</span> {url ? 'Granted' : 'Not granted'}</div>
                    <div><span className="text-[var(--muted)]">Supabase URL:</span> {url || 'Not connected'}</div>
                    <div><span className="text-[var(--muted)]">Access mode:</span> {accessMode.toUpperCase()}</div>
                    {accessMode === 'auth' ? (
                      <div><span className="text-[var(--muted)]">Project user:</span> {authUser?.email ?? 'Not connected'}</div>
                    ) : null}
                  </div>
                  <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4">
                    <div className="mb-2 text-sm font-semibold text-[var(--text)]">Detected project state</div>
                    {detectingProjectState ? (
                      <div className="text-sm text-[var(--muted)]">Inspecting the connected Supabase project...</div>
                    ) : projectAssessment ? (
                      <div className="space-y-2 text-sm text-[var(--text)]">
                        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3">
                          <div className="font-medium">{projectAssessment.kind === 'new' ? 'New project' : 'Existing project'}</div>
                          <div className="mt-1 text-xs text-[var(--muted)]">
                            {projectAssessment.kind === 'new'
                              ? 'No public tables or storage buckets were detected.'
                              : 'Existing public tables or storage buckets were detected. No changes have been made to the connected project.'}
                          </div>
                        </div>
                        <div><span className="text-[var(--muted)]">Public tables detected:</span> {projectAssessment.tableCount}</div>
                        <div><span className="text-[var(--muted)]">Storage buckets detected:</span> {projectAssessment.bucketCount}</div>
                        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3">
                          <div className="font-medium">Article detection</div>
                          {projectAssessment.articleDetection?.table ? (
                            <div className="mt-1 space-y-1 text-xs text-[var(--muted)]">
                              <div>
                                Likely articles table: <span className="text-[var(--text)]">{projectAssessment.articleDetection.table}</span>{' '}
                                ({formatConfidence(projectAssessment.articleDetection.confidence)})
                              </div>
                              <div>
                                Detected fields:
                                <span className="text-[var(--text)]">
                                  {' '}
                                  title={projectAssessment.articleDetection.fields.title.column ?? 'not found'}, slug={projectAssessment.articleDetection.fields.slug.column ?? 'not found'}, content={projectAssessment.articleDetection.fields.content.column ?? 'not found'}
                                </span>
                              </div>
                              <div>
                                Publish fields:
                                <span className="text-[var(--text)]">
                                  {' '}
                                  status={projectAssessment.articleDetection.fields.status.column ?? 'not found'}, published_at={projectAssessment.articleDetection.fields.published_at.column ?? 'not found'}, updated_at={projectAssessment.articleDetection.fields.updated_at.column ?? 'not found'}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-1 text-xs text-[var(--muted)]">
                              No likely article table was detected yet. You can still continue and refine setup later.
                            </div>
                          )}
                        </div>
                        <div className="grid gap-2 md:grid-cols-3">
                          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3">
                            <div className="font-medium">Authors</div>
                            <div className="mt-1 text-xs text-[var(--muted)]">
                              {describeEntityDetection('author', projectAssessment.authorDetection)}
                            </div>
                            {projectAssessment.authorDetection?.kind && projectAssessment.authorDetection.kind !== 'none' ? (
                              <div className="mt-1 text-xs text-[var(--muted)]">
                                Confidence: <span className="text-[var(--text)]">{formatConfidence(projectAssessment.authorDetection.confidence)}</span>
                              </div>
                            ) : null}
                          </div>
                          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3">
                            <div className="font-medium">Categories</div>
                            <div className="mt-1 text-xs text-[var(--muted)]">
                              {describeEntityDetection('category', projectAssessment.categoryDetection)}
                            </div>
                            {projectAssessment.categoryDetection?.kind && projectAssessment.categoryDetection.kind !== 'none' ? (
                              <div className="mt-1 text-xs text-[var(--muted)]">
                                Confidence: <span className="text-[var(--text)]">{formatConfidence(projectAssessment.categoryDetection.confidence)}</span>
                              </div>
                            ) : null}
                          </div>
                          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3">
                            <div className="font-medium">Tags</div>
                            <div className="mt-1 text-xs text-[var(--muted)]">
                              {describeEntityDetection('tag', projectAssessment.tagDetection)}
                            </div>
                            {projectAssessment.tagDetection?.kind && projectAssessment.tagDetection.kind !== 'none' ? (
                              <div className="mt-1 text-xs text-[var(--muted)]">
                                Confidence: <span className="text-[var(--text)]">{formatConfidence(projectAssessment.tagDetection.confidence)}</span>
                              </div>
                            ) : null}
                          </div>
                        </div>
                        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 text-xs text-[var(--muted)]">
                          TheSupaPress will start with these detected structures. You can review and adjust them on the Mapping page after launch.
                        </div>
                      </div>
                    ) : (
                      <div className="text-sm text-[var(--muted)]">Project state could not be determined yet.</div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => setStep(2)}>Back</Button>
                    <Button onClick={() => void launchProject()}>Launch TheSupaPress</Button>
                  </div>
                </div>
              ) : null}

              {errors.length > 0 ? (
                <div className="mt-4 rounded-md border border-[var(--danger)] bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">
                  {errors.map((error) => (
                    <div key={error}>{error}</div>
                  ))}
                </div>
              ) : null}
            </Card>
          </>
        )}
      </div>
    </Screen>
  );
}
