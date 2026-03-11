import { createContext, useContext, useMemo, useState } from 'react';

interface LayoutStateContextValue {
  collapsed: boolean;
  toggleSidebar: () => void;
  setCollapsed: (value: boolean) => void;
}

const LayoutStateContext = createContext<LayoutStateContextValue | undefined>(undefined);

function getStoredSidebarState() {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem('nexora.sidebar') === 'collapsed';
}

function persistSidebarState(value: boolean) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('nexora.sidebar', value ? 'collapsed' : 'expanded');
}

export function LayoutStateProvider({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState<boolean>(getStoredSidebarState);

  const value = useMemo(
    () => ({
      collapsed,
      toggleSidebar: () => {
        setCollapsed((prev) => {
          const next = !prev;
          persistSidebarState(next);
          return next;
        });
      },
      setCollapsed: (value: boolean) => {
        persistSidebarState(value);
        setCollapsed(value);
      },
    }),
    [collapsed],
  );

  return <LayoutStateContext.Provider value={value}>{children}</LayoutStateContext.Provider>;
}

export function useLayoutState() {
  const ctx = useContext(LayoutStateContext);
  if (!ctx) throw new Error('useLayoutState must be used under LayoutStateProvider');
  return ctx;
}
