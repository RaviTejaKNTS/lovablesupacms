import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getAppClient, getAppSession, getAppUser, isAppAuthConfigured } from './app-supabase';

type AppAuthProviderName = 'google' | 'github';

interface AppAuthContextValue {
  ready: boolean;
  configured: boolean;
  user: User | null;
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signInWithProvider: (provider: AppAuthProviderName) => Promise<void>;
  signOut: () => Promise<void>;
}

const AppAuthContext = createContext<AppAuthContextValue | undefined>(undefined);

export function AppAuthProvider({ children }: { children: React.ReactNode }) {
  const configured = isAppAuthConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      setReady(true);
      return;
    }

    let cancelled = false;
    async function boot() {
      const [nextSession, nextUser] = await Promise.all([getAppSession(), getAppUser()]);
      if (cancelled) return;
      setSession(nextSession);
      setUser(nextUser);
      setLoading(false);
      setReady(true);
    }

    void boot();
    const client = getAppClient();
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
      setReady(true);
    });

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, [configured]);

  const value = useMemo<AppAuthContextValue>(
    () => ({
      ready,
      configured,
      user,
      session,
      loading,
      signIn: async (email, password) => {
        const { error } = await getAppClient().auth.signInWithPassword({ email, password });
        if (error) throw error;
      },
      signUp: async (email, password) => {
        const { error } = await getAppClient().auth.signUp({ email, password });
        if (error) throw error;
      },
      signInWithProvider: async (provider) => {
        const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/projects` : undefined;
        const { error } = await getAppClient().auth.signInWithOAuth({
          provider,
          options: redirectTo ? { redirectTo } : undefined,
        });
        if (error) throw error;
      },
      signOut: async () => {
        await getAppClient().auth.signOut();
      },
    }),
    [ready, configured, user, session, loading],
  );

  return <AppAuthContext.Provider value={value}>{children}</AppAuthContext.Provider>;
}

export function useAppAuth() {
  const ctx = useContext(AppAuthContext);
  if (!ctx) throw new Error('useAppAuth must be used under AppAuthProvider');
  return ctx;
}
