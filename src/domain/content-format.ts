export type EditorMode = 'markdown' | 'html';

export function detectEditorMode(content: string): EditorMode {
  const value = content.trim();
  if (!value) return 'markdown';
  if (/<\/?[a-z][\s\S]*>/i.test(value)) return 'html';
  return 'markdown';
}

export function stripHtmlToText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
