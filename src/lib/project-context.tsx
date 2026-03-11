import type React from 'react';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { CmsProject } from '../types';
import { clearActiveProject, getActiveProject, setActiveProject } from './storage';
import { deleteManagedProject, listManagedProjects, upsertManagedProject } from './backend';
import { useAppAuth } from './app-auth';

interface ProjectContextValue {
  loading: boolean;
  projects: CmsProject[];
  activeProject: CmsProject | null;
  setCurrentProject: (id: string) => void;
  refreshProjects: () => Promise<void>;
  upsertProject: (project: CmsProject) => Promise<CmsProject>;
  deleteProject: (id: string) => Promise<void>;
}

const ProjectContext = createContext<ProjectContextValue | undefined>(undefined);

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const { ready, user, session, configured } = useAppAuth();
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<CmsProject[]>([]);
  const [activeProject, setProject] = useState<CmsProject | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!ready) {
        if (!cancelled) {
          setLoading(true);
        }
        return;
      }

      if (!configured || !user || !session) {
        if (!cancelled) {
          setProjects([]);
          setProject(null);
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      try {
        const next = await listManagedProjects();
        if (cancelled) return;
        setProjects(next);
        const activeId = getActiveProject()?.id;
        const selected = next.find((project) => project.id === activeId) ?? next[0] ?? null;
        if (selected) {
          setActiveProject(selected.id);
        }
        setProject(selected);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [ready, configured, user?.id, session?.access_token]);

  const value = useMemo<ProjectContextValue>(
    () => ({
      loading,
      projects,
      activeProject,
      setCurrentProject: (id) => {
        setActiveProject(id);
        const project = projects.find((p) => p.id === id) ?? null;
        setProject(project);
      },
      refreshProjects: async () => {
        if (!ready || !configured || !user || !session) return;
        const next = await listManagedProjects();
        setProjects(next);
        const current = next.find((project) => project.id === (activeProject?.id ?? getActiveProject()?.id)) ?? next[0] ?? null;
        if (current) setActiveProject(current.id);
        setProject(current);
      },
      upsertProject: async (project) => {
        if (!ready || !configured || !user || !session) {
          throw new Error('Sign in to TheSupaPress first, then retry.');
        }
        const saved = await upsertManagedProject(project);
        const next = await listManagedProjects();
        setProjects(next);
        setProject(saved);
        setActiveProject(saved.id);
        return saved;
      },
      deleteProject: async (id) => {
        if (!ready || !configured || !user || !session) {
          throw new Error('Sign in to TheSupaPress first, then retry.');
        }
        await deleteManagedProject(id);
        const next = await listManagedProjects();
        setProjects(next);
        const current = next.find((project) => project.id === (activeProject?.id === id ? '' : activeProject?.id ?? getActiveProject()?.id)) ?? next[0] ?? null;
        if (current) {
          setActiveProject(current.id);
        } else {
          clearActiveProject();
        }
        setProject(current);
      },
    }),
    [loading, projects, activeProject, ready, configured, user?.id, session?.access_token],
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used under ProjectProvider');
  return ctx;
}
