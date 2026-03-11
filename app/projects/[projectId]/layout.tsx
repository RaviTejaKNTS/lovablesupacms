'use client';

import { useEffect } from 'react';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { AdminLayout } from '@/src/components/layout/admin-layout';
import { useAppAuth } from '@/src/lib/app-auth';
import { useProject } from '@/src/lib/project-context';

export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ projectId: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const { ready, user, session, loading: authLoading } = useAppAuth();
  const { loading, projects, activeProject, setCurrentProject } = useProject();
  const projectId = params.projectId;
  const inSetup = pathname.endsWith('/setup');

  useEffect(() => {
    if (!projectId) return;
    if (activeProject?.id !== projectId) {
      setCurrentProject(projectId);
    }
  }, [activeProject?.id, projectId, setCurrentProject]);

  useEffect(() => {
    if (ready && !authLoading && (!user || !session)) {
      router.replace('/login');
    }
  }, [ready, authLoading, router, session, user]);

  useEffect(() => {
    if (!ready || authLoading || loading || !projectId) return;
    const project = projects.find((item) => item.id === projectId);
    if (!project) {
      router.replace('/projects');
      return;
    }
    if (!project.setupCompleted && !inSetup) {
      router.replace(`/projects/${projectId}/setup`);
      return;
    }
  }, [ready, authLoading, inSetup, loading, pathname, projectId, projects, router]);

  if (!ready || authLoading || loading || !activeProject || activeProject.id !== projectId) {
    return <div className="p-6 text-sm text-[var(--muted)]">Loading project...</div>;
  }

  if (inSetup) {
    return <div className="min-h-screen bg-[var(--bg)]">{children}</div>;
  }

  return <AdminLayout>{children}</AdminLayout>;
}
