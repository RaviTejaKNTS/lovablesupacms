import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import { useProject } from '../../lib/project-context';
import { useProjectAuth } from '../../lib/project-auth';
import { AuthGate } from '../auth/auth-gate';
import { AppAuthGate } from '../auth/app-auth-gate';
import { useAppAuth } from '../../lib/app-auth';

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const { activeProject, loading: projectsLoading } = useProject();
  const { ready, configured, user: appUser, loading: appLoading, signIn, signUp, signInWithProvider } = useAppAuth();
  const { user, loading, signInWithPassword } = useProjectAuth(activeProject);
  const needsAuth = activeProject?.accessMode === 'auth';

  return (
    <div className="nx-grid-bg flex min-h-screen bg-[var(--bg)]">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Topbar />
        {!ready || appLoading ? (
          <div className="p-6 text-sm text-[var(--muted)]">Checking session...</div>
        ) : !configured ? (
          <AppAuthGate configured={configured} onSignIn={signIn} onSignUp={signUp} onSignInWithProvider={signInWithProvider} />
        ) : !appUser ? (
          <AppAuthGate configured={configured} onSignIn={signIn} onSignUp={signUp} onSignInWithProvider={signInWithProvider} />
        ) : projectsLoading ? (
          <div className="p-6 text-sm text-[var(--muted)]">Loading projects...</div>
        ) : !activeProject ? (
          children
        ) : needsAuth && loading ? (
          <div className="p-6 text-sm text-[var(--muted)]">Checking session...</div>
        ) : !needsAuth || user ? (
          children
        ) : needsAuth ? (
          <AuthGate projectName={activeProject.name} onSignIn={signInWithPassword} loading={loading} />
        ) : (
          children
        )}
      </div>
    </div>
  );
}
