import { useCallback, useEffect, useState } from 'react';
import type { CmsProject } from '../types';
import {
  connectProjectAuthSession,
  disconnectProjectAuthSession,
  getProjectAuthSession,
} from './backend';

interface ProjectAuthUser {
  id: string | null;
  email: string | null;
}

export function useProjectAuth(project: CmsProject | null) {
  const [user, setUser] = useState<ProjectAuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!project || project.accessMode !== 'auth') {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const state = await getProjectAuthSession(project.id);
      setUser(state.connected ? state.user ?? null : null);
    } finally {
      setLoading(false);
    }
  }, [project?.id, project?.accessMode]);

  useEffect(() => {
    setLoading(true);
    void refresh();
  }, [refresh]);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      if (!project) throw new Error('No project selected');
      if (project.accessMode !== 'auth') throw new Error('Sign-in is only available in Supabase Auth mode.');
      const state = await connectProjectAuthSession(project.id, email, password);
      setUser(state.user ?? null);
      setLoading(false);
    },
    [project?.id, project?.accessMode],
  );

  const signOut = useCallback(async () => {
    if (!project || project.accessMode !== 'auth') return;
    await disconnectProjectAuthSession(project.id);
    setUser(null);
  }, [project?.id, project?.accessMode]);

  return {
    user,
    loading,
    signInWithPassword,
    signOut,
    refresh,
  };
}
