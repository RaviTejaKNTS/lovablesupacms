export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export function countWords(markdown: string): number {
  return markdown
    .replace(/(#|\*|_|`|>|-|\[|\]|\(|\))/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
}

export function estimateReadingTime(words: number): number {
  const wpm = 225;
  return Math.max(1, Math.round(words / wpm));
}

export function extractOutline(markdown: string): Array<{ level: number; text: string }> {
  const lines = markdown.split('\n');
  return lines
    .map((line) => {
      const match = /^(#{1,6})\s+(.+)/.exec(line);
      if (!match) return null;
      return { level: match[1].length, text: match[2].trim() };
    })
    .filter((v): v is { level: number; text: string } => !!v);
}
