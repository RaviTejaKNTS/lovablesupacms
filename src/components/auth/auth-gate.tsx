import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';

interface AuthGateProps {
  projectName: string;
  onSignIn: (email: string, password: string) => Promise<void>;
  loading?: boolean;
}

export function AuthGate({ projectName, onSignIn, loading }: AuthGateProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setSubmitting(true);
    try {
      await onSignIn(email, password);
      toast.success('Signed in successfully');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-[calc(100vh-56px)] items-center justify-center p-6">
      <Card className="w-full max-w-md p-6">
        <h2 className="text-lg font-semibold text-[var(--text)]">Sign in to {projectName}</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">Your project RLS requires an authenticated Supabase user.</p>
        <div className="mt-4 space-y-3">
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            disabled={loading || submitting}
          />
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            disabled={loading || submitting}
          />
          <Button onClick={() => void submit()} disabled={!email || !password || loading || submitting} className="w-full">
            {submitting ? 'Signing in...' : 'Sign in'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
