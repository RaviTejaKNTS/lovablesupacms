import React from 'react';
import { cn } from '../../lib/utils';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input(
  props,
  ref,
) {
  return (
    <input
      ref={ref}
      {...props}
      className={cn(
        'h-10 w-full rounded-md border border-[var(--border)] bg-[var(--bg-elev)] px-3 text-sm text-[var(--text)] outline-none transition placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--ring)]',
        props.className,
      )}
    />
  );
});
