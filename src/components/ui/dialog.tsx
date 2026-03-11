import type React from 'react';
import { cn } from '../../lib/utils';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export function Dialog({ open, onClose, title, children }: DialogProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4" onClick={onClose}>
      <div
        className={cn('w-full max-w-xl rounded-md border border-[var(--border)] bg-[var(--bg-elev)] p-5')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 text-lg font-semibold text-[var(--text)]">{title}</div>
        {children}
      </div>
    </div>
  );
}
