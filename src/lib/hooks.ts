import { useEffect } from 'react';

export function useKeyboardShortcut(key: string, metaOrCtrl: boolean, callback: () => void) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const usesMeta = navigator.platform.toLowerCase().includes('mac') ? event.metaKey : event.ctrlKey;
      if (event.key.toLowerCase() === key.toLowerCase() && (!metaOrCtrl || usesMeta)) {
        event.preventDefault();
        callback();
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [key, metaOrCtrl, callback]);
}
