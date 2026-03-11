'use client';

import { useRouter } from 'next/navigation';
import { ArrowRight, FolderOpen, Sparkles } from 'lucide-react';
import { Card } from '@/src/components/ui/card';
import { Button } from '@/src/components/ui/button';
import { useAppAuth } from '@/src/lib/app-auth';

export default function HomePage() {
  const router = useRouter();
  const { ready, configured, user, session, loading } = useAppAuth();

  const isSignedIn = Boolean(user && session);
  const ctaLabel = isSignedIn ? 'Open Projects' : 'Get Started';
  const ctaIcon = isSignedIn ? <FolderOpen className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />;

  return (
    <main className="min-h-screen overflow-hidden">
      <div className="mx-auto flex min-h-screen max-w-6xl items-center px-6 py-16">
        <div className="grid w-full gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)] lg:items-center">
          <section>
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-elev)]/85 px-3 py-1 text-xs font-medium uppercase tracking-[0.18em] text-[var(--muted)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              Supabase-native editorial control
            </div>
            <h1 className="mt-6 max-w-4xl text-5xl font-semibold leading-[1.02] tracking-[-0.03em] text-[var(--text)] sm:text-6xl">
              The editorial layer for existing Supabase products.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-[var(--muted)]">
              Connect a customer project, detect the content model, and move straight into writing without forcing a new backend shape.
            </p>
            <div className="mt-8 grid max-w-2xl gap-3 sm:grid-cols-3">
              {[
                ['Projects', 'Manage multiple editorial workspaces from one account'],
                ['Detection', 'Start from inferred structure instead of schema setup'],
                ['Switching', 'Open any project without reconnecting other projects'],
              ].map(([title, copy]) => (
                <div key={title} className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                  <div className="text-sm font-semibold text-[var(--text)]">{title}</div>
                  <div className="mt-1 text-sm text-[var(--muted)]">{copy}</div>
                </div>
              ))}
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button
                onClick={() => router.push(isSignedIn ? '/projects' : '/login')}
                disabled={!ready || (configured && loading)}
                className="gap-2 px-5"
              >
                {ctaIcon}
                {!ready || (configured && loading) ? 'Checking session...' : ctaLabel}
              </Button>
            </div>
          </section>

          <Card className="nx-grid-bg overflow-hidden rounded-2xl p-0">
            <div className="border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--brand-teal)_88%,transparent)] px-6 py-5 text-white">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold tracking-[0.08em] text-white/80 uppercase">Project Flow</div>
                  <div className="mt-1 text-lg font-semibold">Connect once per project, then switch freely.</div>
                </div>
                <div className="rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-medium text-white">
                  Multi-project
                </div>
              </div>
            </div>
            <div className="space-y-3 p-6">
              {[
                'Create multiple TheSupaPress projects under one account',
                'Link each project to its own Supabase account and project',
                'Jump back into Projects without reconnecting everything',
              ].map((item, index) => (
                <div key={item} className="flex items-start gap-3 rounded-md border border-[var(--border)] bg-[var(--bg-elev)] px-4 py-3">
                  <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-semibold text-[var(--accent-contrast)]">
                    {index + 1}
                  </div>
                  <div className="text-sm leading-6 text-[var(--text)]">{item}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </main>
  );
}
