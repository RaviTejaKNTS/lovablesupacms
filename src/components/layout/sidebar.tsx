'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookText, FolderCog, House, Images, Settings, Shield, Tags, Users } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useLayoutState } from '../../lib/layout-state';
import { useProject } from '../../lib/project-context';

const items = [
  { slug: '', label: 'Projects', icon: House },
  { slug: 'articles', label: 'Articles', icon: BookText },
  { slug: 'media', label: 'Media', icon: Images },
  { slug: 'categories', label: 'Categories', icon: FolderCog },
  { slug: 'tags', label: 'Tags', icon: Tags },
  { slug: 'authors', label: 'Authors', icon: Users },
  { slug: 'users', label: 'Users', icon: Shield },
  { slug: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar() {
  const { collapsed } = useLayoutState();
  const { activeProject } = useProject();
  const pathname = usePathname();
  const base = activeProject ? `/projects/${activeProject.id}` : '/projects';
  const visibleItems = items.filter((item) => item.slug !== 'settings' || activeProject?.currentUserRole === 'admin');

  return (
    <aside
      className={cn(
        'hidden shrink-0 border-r border-[var(--border)] bg-[var(--bg-elev)] md:block',
        collapsed ? 'w-[72px]' : 'w-[272px]',
      )}
    >
      <div className="border-b border-[var(--border)] px-4 py-4">
        <div className={cn('flex items-center', collapsed ? 'justify-center' : 'justify-start')}>
          <img
            src="/supablogs-supabase-cms-logo.png"
            alt="TheSupaPress logo"
            className={cn('h-8 w-auto object-contain', collapsed ? 'max-w-[36px]' : 'max-w-[148px]')}
            onError={(event) => {
              event.currentTarget.style.display = 'none';
            }}
          />
        </div>
        {!collapsed ? (
          <>
            <div className="mt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">TheSupaPress</div>
            <div className="mt-1 text-sm font-medium text-[var(--text)]">Article Studio</div>
          </>
        ) : null}
      </div>

      <nav className="p-3">
        {visibleItems.map((item) => (
          <Link
            key={item.slug}
            href={item.slug ? `${base}/${item.slug}` : '/projects'}
            className={cn(
              'mb-1 flex items-center rounded-md px-3 py-2 text-sm transition',
              collapsed ? 'justify-center' : 'gap-2',
              (item.slug === ''
                ? pathname === '/projects'
                : pathname === `${base}/${item.slug}` || pathname.startsWith(`${base}/${item.slug}/`))
                ? 'border border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--text)]'
                : 'text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]',
            )}
            title={collapsed ? item.label : undefined}
          >
            <item.icon className="h-4 w-4" />
            {!collapsed ? item.label : null}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
