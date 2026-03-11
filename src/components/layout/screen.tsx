import type React from 'react';
export function Screen({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-[-0.01em] text-[var(--text)]">{title}</h1>
        <div className="flex items-center gap-2">{actions}</div>
      </div>
      {children}
    </main>
  );
}
