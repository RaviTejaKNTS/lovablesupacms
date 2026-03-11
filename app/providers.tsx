'use client';

import { Toaster } from 'sonner';
import { AppAuthProvider } from '@/src/lib/app-auth';
import { LayoutStateProvider } from '@/src/lib/layout-state';
import { ProjectProvider } from '@/src/lib/project-context';
import { ThemeProvider } from '@/src/lib/theme';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <LayoutStateProvider>
        <AppAuthProvider>
          <ProjectProvider>
            {children}
            <Toaster richColors position="top-right" />
          </ProjectProvider>
        </AppAuthProvider>
      </LayoutStateProvider>
    </ThemeProvider>
  );
}
