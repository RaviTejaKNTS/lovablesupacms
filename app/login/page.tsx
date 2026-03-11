'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AppAuthGate } from '@/src/components/auth/app-auth-gate';
import { useAppAuth } from '@/src/lib/app-auth';

export default function LoginPage() {
  const router = useRouter();
  const { ready, configured, user, session, loading, signIn, signUp, signInWithProvider } = useAppAuth();

  useEffect(() => {
    if (!loading && user && session) {
      router.replace('/projects');
    }
  }, [loading, router, session, user]);

  if (!ready || (loading && configured)) {
    return <div className="p-6 text-sm text-[var(--muted)]">Checking session...</div>;
  }

  return <AppAuthGate configured={configured} onSignIn={signIn} onSignUp={signUp} onSignInWithProvider={signInWithProvider} />;
}
