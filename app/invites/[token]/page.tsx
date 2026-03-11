'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AppAuthGate } from '@/src/components/auth/app-auth-gate';
import { Button } from '@/src/components/ui/button';
import { Card } from '@/src/components/ui/card';
import { acceptProjectInvite, getProjectInvite } from '@/src/lib/backend';
import { useAppAuth } from '@/src/lib/app-auth';

export default function InvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { ready, configured, user, session, loading, signIn, signUp, signInWithProvider } = useAppAuth();
  const [invite, setInvite] = useState<{
    id: string;
    projectId: string;
    projectName: string;
    email: string | null;
    role: string;
    status: string;
    expiresAt: string;
  } | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const token = params.token;
    if (!token) return;
    getProjectInvite(token)
      .then(setInvite)
      .catch((error) => {
        setErrorMessage(error instanceof Error ? error.message : 'Could not load invite');
      });
  }, [params.token]);

  async function handleAccept() {
    if (!params.token) return;
    setAccepting(true);
    try {
      const result = await acceptProjectInvite(params.token);
      toast.success(`Joined ${result.projectName}`);
      router.replace(`/projects/${result.projectId}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not accept invite');
    } finally {
      setAccepting(false);
    }
  }

  if (!ready || loading) {
    return <div className="p-6 text-sm text-[var(--muted)]">Checking session...</div>;
  }

  if (!configured || !user || !session) {
    return <AppAuthGate configured={configured} onSignIn={signIn} onSignUp={signUp} onSignInWithProvider={signInWithProvider} />;
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl items-center p-6">
      <Card className="w-full">
        <h1 className="text-xl font-semibold text-[var(--text)]">Project Invite</h1>
        {invite ? (
          <div className="mt-4 space-y-2 text-sm text-[var(--muted)]">
            <p>
              Join <span className="text-[var(--text)]">{invite.projectName}</span>
            </p>
            <p>Role: {invite.role}</p>
            {invite.email ? <p>Invite email: {invite.email}</p> : <p>This invite link can be used by any signed-in user.</p>}
            <p>Status: {invite.status}</p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-[var(--muted)]">Loading invite...</p>
        )}
        {errorMessage ? <p className="mt-4 text-sm text-[var(--danger)]">{errorMessage}</p> : null}
        <div className="mt-4 flex gap-2">
          <Button onClick={() => void handleAccept()} disabled={!invite || accepting || invite?.status !== 'pending'}>
            {accepting ? 'Joining...' : 'Accept Invite'}
          </Button>
          <Button variant="secondary" onClick={() => router.push('/projects')}>
            Back to Projects
          </Button>
        </div>
      </Card>
    </main>
  );
}
