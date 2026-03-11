import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';

interface AppAuthGateProps {
  configured: boolean;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (email: string, password: string) => Promise<void>;
  onSignInWithProvider: (provider: 'google' | 'github') => Promise<void>;
}

export function AppAuthGate({ configured, onSignIn, onSignUp, onSignInWithProvider }: AppAuthGateProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [providerSubmitting, setProviderSubmitting] = useState<'google' | 'github' | null>(null);

  async function submit() {
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await onSignIn(email, password);
        toast.success('Welcome back.');
      } else {
        await onSignUp(email, password);
        toast.success('Account created. Please check your email to finish setup if confirmation is enabled.');
      }
    } catch {
      toast.error(mode === 'signin' ? 'Unable to sign in. Please check your details and try again.' : 'Unable to create account right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function signInWithProvider(provider: 'google' | 'github') {
    setProviderSubmitting(provider);
    try {
      await onSignInWithProvider(provider);
    } catch {
      toast.error(`Unable to continue with ${provider === 'google' ? 'Google' : 'GitHub'}. Please try again.`);
      setProviderSubmitting(null);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-md p-6">
        <h1 className="text-xl font-semibold text-[var(--text)]">TheSupaPress</h1>
        {!configured ? (
          <p className="mt-3 text-sm text-[var(--muted)]">Sign in is temporarily unavailable. Please try again later.</p>
        ) : (
          <>
            <p className="mt-2 text-sm text-[var(--muted)]">Use your account to access projects and manage content.</p>
            <div className="mt-4 space-y-2">
              <Button
                variant="secondary"
                onClick={() => void signInWithProvider('google')}
                disabled={submitting || providerSubmitting !== null}
                className="w-full"
              >
                {providerSubmitting === 'google' ? 'Connecting Google...' : 'Continue with Google'}
              </Button>
              <Button
                variant="secondary"
                onClick={() => void signInWithProvider('github')}
                disabled={submitting || providerSubmitting !== null}
                className="w-full"
              >
                {providerSubmitting === 'github' ? 'Connecting GitHub...' : 'Continue with GitHub'}
              </Button>
            </div>
            <div className="my-4 text-center text-xs uppercase tracking-[0.12em] text-[var(--muted)]">or</div>
            <div className="mt-4 space-y-3">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                disabled={submitting || providerSubmitting !== null}
              />
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                disabled={submitting || providerSubmitting !== null}
              />
              <Button
                onClick={() => void submit()}
                disabled={!email || !password || submitting || providerSubmitting !== null}
                className="w-full"
              >
                {submitting ? 'Working...' : mode === 'signin' ? 'Sign in' : 'Create account'}
              </Button>
            </div>
            <button
              className="mt-4 text-sm text-[var(--accent)]"
              onClick={() => setMode((prev) => (prev === 'signin' ? 'signup' : 'signin'))}
              type="button"
            >
              {mode === 'signin' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
            </button>
          </>
        )}
      </Card>
    </div>
  );
}
