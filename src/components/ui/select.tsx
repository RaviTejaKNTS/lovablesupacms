import type React from 'react';
import { cn } from '../../lib/utils';

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn(
        'h-10 w-full rounded-md border border-[var(--border)] bg-[var(--bg-elev)] px-3 text-sm text-[var(--text)] outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--ring)]',
        props.className,
      )}
    />
  );
}
