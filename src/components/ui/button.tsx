import type React from 'react';
import { cn } from '../../lib/utils';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}

export function Button({ className, variant = 'primary', ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex h-10 items-center justify-center rounded-md border border-transparent px-3 text-sm font-medium transition duration-150 focus:outline-none focus:ring-2 focus:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-55',
        variant === 'primary' &&
          'bg-[var(--accent)] text-[var(--accent-contrast)] hover:bg-[var(--accent-hover)] active:bg-[var(--accent-active)]',
        variant === 'secondary' &&
          'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elev)]',
        variant === 'ghost' &&
          'text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]',
        variant === 'danger' && 'bg-[var(--danger)] text-white hover:opacity-90',
        className,
      )}
      {...props}
    />
  );
}
