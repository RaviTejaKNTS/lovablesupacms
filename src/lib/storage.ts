import type { CmsProject } from '../types';

const PROJECTS_KEY = 'cms.projects.v1';
const ACTIVE_PROJECT_KEY = 'cms.active_project.v1';

function getBrowserStorage() {
  if (typeof window === 'undefined') return null;
  return window.localStorage;
}

export function listProjects(): CmsProject[] {
  const storage = getBrowserStorage();
  if (!storage) return [];
  const raw = storage.getItem(PROJECTS_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as CmsProject[];
  } catch {
    return [];
  }
}

export function saveProject(project: CmsProject): void {
  const storage = getBrowserStorage();
  if (!storage) return;
  const projects = listProjects();
  const next = projects.filter((p) => p.id !== project.id).concat(project);
  storage.setItem(PROJECTS_KEY, JSON.stringify(next));
  storage.setItem(ACTIVE_PROJECT_KEY, project.id);
}

export function getActiveProject(): CmsProject | null {
  const storage = getBrowserStorage();
  if (!storage) return null;
  const activeId = storage.getItem(ACTIVE_PROJECT_KEY);
  if (!activeId) return null;
  return listProjects().find((p) => p.id === activeId) ?? null;
}

export function setActiveProject(id: string): void {
  const storage = getBrowserStorage();
  if (!storage) return;
  storage.setItem(ACTIVE_PROJECT_KEY, id);
}

export function clearActiveProject(): void {
  const storage = getBrowserStorage();
  if (!storage) return;
  storage.removeItem(ACTIVE_PROJECT_KEY);
}
