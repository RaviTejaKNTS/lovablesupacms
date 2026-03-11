import type { AuditLogEntry } from '../types';

const KEY = 'cms.audit.v1';

function getAuditStorage() {
  if (typeof window === 'undefined') return null;
  return window.localStorage;
}

export function pushAudit(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>) {
  const storage = getAuditStorage();
  if (!storage) return;
  const existing = listAudit();
  const next: AuditLogEntry = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...entry,
  };
  storage.setItem(KEY, JSON.stringify([next, ...existing].slice(0, 500)));
}

export function listAudit(): AuditLogEntry[] {
  const storage = getAuditStorage();
  if (!storage) return [];
  const raw = storage.getItem(KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as AuditLogEntry[];
  } catch {
    return [];
  }
}
