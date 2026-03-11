import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, Moon, PanelLeft, Search, Sun } from 'lucide-react';
import { useProject } from '../../lib/project-context';
import { useProjectAuth } from '../../lib/project-auth';
import { useTheme } from '../../lib/theme';
import { useLayoutState } from '../../lib/layout-state';
import { Input } from '../ui/input';
import { Select } from '../ui/select';
import { Button } from '../ui/button';
import { useAppAuth } from '../../lib/app-auth';

export function Topbar() {
  const { activeProject, projects, setCurrentProject } = useProject();
  const { user, signOut } = useProjectAuth(activeProject);
  const { user: appUser, signOut: signOutApp } = useAppAuth();
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { toggleSidebar } = useLayoutState();
  const mode = activeProject?.accessMode ?? 'direct';
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const usesMeta = navigator.platform.toLowerCase().includes('mac') ? event.metaKey : event.ctrlKey;
      if (usesMeta && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  function switchProject(id: string) {
    setCurrentProject(id);
    const project = projects.find((item) => item.id === id);
    if (!project) return;
    const target = !project.setupCompleted
      ? `/projects/${id}/setup`
      : project.mappingConfirmed
        ? `/projects/${id}/articles`
        : `/projects/${id}/setup?step=mapping`;
    if (pathname !== target) {
      router.push(target);
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border)] bg-[var(--bg-elev)] px-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" className="h-9 px-2" onClick={toggleSidebar}>
          <PanelLeft className="h-4 w-4" />
        </Button>
        <Select value={activeProject?.id ?? ''} onChange={(e) => switchProject(e.target.value)} className="h-9 min-w-[220px]">
          {projects.length === 0 ? <option value="">No project</option> : null}
          {projects.map((project) => (
            <option key={project.id} value={project.id}>{project.name}</option>
          ))}
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative w-80">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--muted)]" />
          <Input ref={searchRef} className="h-9 pl-8" placeholder="Search (⌘K)" />
        </div>
        <Button variant="ghost" className="h-9 px-2" onClick={toggleTheme}>
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
        {mode === 'auth' && user ? (
          <>
            <div className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--text)]">{user.email ?? 'Authenticated'}</div>
            <Button variant="ghost" className="h-9 px-2" onClick={() => void signOut()}>
              <LogOut className="h-4 w-4" />
            </Button>
          </>
        ) : appUser ? (
          <>
            <div className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--text)]">{appUser.email ?? 'App user'}</div>
            <Button variant="ghost" className="h-9 px-2" onClick={() => void signOutApp()}>
              <LogOut className="h-4 w-4" />
            </Button>
          </>
        ) : (
          <div className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--muted)]">{mode.toUpperCase()}</div>
        )}
      </div>
    </header>
  );
}
