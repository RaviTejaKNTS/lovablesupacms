import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Heading1,
  Heading2,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Plus,
  Quote,
  Table2,
  Undo2,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

interface RichHtmlEditorProps {
  value: string;
  onChange: (value: string) => void;
  onRequestInsertImage?: () => void;
}

function command(cmd: string, value?: string) {
  document.execCommand(cmd, false, value);
}

type SlashAction = 'h1' | 'h2' | 'ul' | 'ol' | 'quote' | 'table' | 'image';

interface TableBuilderState {
  rows: number;
  cols: number;
  data: string[][];
}

function toTableHtml(model: TableBuilderState): string {
  const headCells = Array.from({ length: model.cols }, (_, i) => `<th>${model.data[0]?.[i] || `Column ${i + 1}`}</th>`).join('');
  const bodyRows = Array.from({ length: model.rows }, (_, r) => {
    const cells = Array.from({ length: model.cols }, (_, c) => `<td>${model.data[r + 1]?.[c] || ''}</td>`).join('');
    return `<tr>${cells}</tr>`;
  }).join('');
  return `<table><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table><p></p>`;
}

export function RichHtmlEditor({ value, onChange, onRequestInsertImage }: RichHtmlEditorProps) {
  const ref = useRef<HTMLDivElement>(null);
  const normalized = useMemo(() => value || '<p></p>', [value]);

  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState('');
  const [tableOpen, setTableOpen] = useState(false);
  const [table, setTable] = useState<TableBuilderState>({
    rows: 2,
    cols: 2,
    data: [
      ['Column 1', 'Column 2'],
      ['', ''],
      ['', ''],
    ],
  });

  useEffect(() => {
    if (!ref.current) return;
    if (ref.current.innerHTML !== normalized) ref.current.innerHTML = normalized;
  }, [normalized]);

  const slashItems: Array<{ key: SlashAction; label: string; hint: string }> = [
    { key: 'h1', label: 'Heading 1', hint: '/h1' },
    { key: 'h2', label: 'Heading 2', hint: '/h2' },
    { key: 'ul', label: 'Bullet List', hint: '/ul' },
    { key: 'ol', label: 'Numbered List', hint: '/ol' },
    { key: 'quote', label: 'Quote', hint: '/quote' },
    { key: 'table', label: 'Table', hint: '/table' },
    { key: 'image', label: 'Image', hint: '/image' },
  ];

  const filteredSlash = slashItems.filter((item) => item.hint.includes(slashQuery.toLowerCase()) || item.label.toLowerCase().includes(slashQuery.toLowerCase()));

  function runSlash(action: SlashAction) {
    setSlashOpen(false);
    setSlashQuery('');
    if (action === 'h1') command('formatBlock', 'h1');
    if (action === 'h2') command('formatBlock', 'h2');
    if (action === 'ul') command('insertUnorderedList');
    if (action === 'ol') command('insertOrderedList');
    if (action === 'quote') command('formatBlock', 'blockquote');
    if (action === 'image') onRequestInsertImage?.();
    if (action === 'table') setTableOpen(true);
  }

  function updateCell(row: number, col: number, next: string) {
    setTable((prev) => {
      const copy = prev.data.map((r) => [...r]);
      copy[row][col] = next;
      return { ...prev, data: copy };
    });
  }

  function addRow() {
    setTable((prev) => ({ ...prev, rows: prev.rows + 1, data: [...prev.data, Array.from({ length: prev.cols }, () => '')] }));
  }

  function removeRow() {
    setTable((prev) => {
      if (prev.rows <= 1) return prev;
      return { ...prev, rows: prev.rows - 1, data: prev.data.slice(0, -1) };
    });
  }

  function addCol() {
    setTable((prev) => ({
      ...prev,
      cols: prev.cols + 1,
      data: prev.data.map((row, idx) => [...row, idx === 0 ? `Column ${prev.cols + 1}` : '']),
    }));
  }

  function removeCol() {
    setTable((prev) => {
      if (prev.cols <= 1) return prev;
      return {
        ...prev,
        cols: prev.cols - 1,
        data: prev.data.map((row) => row.slice(0, -1)),
      };
    });
  }

  return (
    <div className="cms-rich-editor">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--surface)] p-2">
        <Button variant="ghost" className="h-8 px-2" onClick={() => command('bold')}><Bold className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={() => command('italic')}><Italic className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={() => command('formatBlock', 'h1')}><Heading1 className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={() => command('formatBlock', 'h2')}><Heading2 className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={() => command('insertUnorderedList')}><List className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={() => command('insertOrderedList')}><ListOrdered className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={() => command('formatBlock', 'blockquote')}><Quote className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={() => {
          const url = window.prompt('Enter URL');
          if (url) command('createLink', url);
        }}><Link2 className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={() => setTableOpen(true)}><Table2 className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={onRequestInsertImage}><ImageIcon className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-8 px-2" onClick={() => command('undo')}><Undo2 className="h-4 w-4" /></Button>
      </div>

      <div className="relative">
        <div
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          data-placeholder="Type / for commands. Write clean, structured content."
          className="cms-rich-content p-8 outline-none"
          onInput={(e) => onChange((e.currentTarget as HTMLDivElement).innerHTML)}
          onKeyUp={(e) => {
            const text = (e.currentTarget.textContent ?? '').split(/\s/).pop() ?? '';
            if (text.startsWith('/')) {
              setSlashOpen(true);
              setSlashQuery(text.slice(1));
            } else {
              setSlashOpen(false);
              setSlashQuery('');
            }
          }}
        />

        {slashOpen ? (
          <div className="absolute left-8 top-8 z-20 w-64 rounded-md border border-[var(--border)] bg-[var(--bg-elev)] p-2">
            <div className="mb-1 px-2 text-xs text-[var(--muted)]">Slash commands</div>
            {filteredSlash.map((item) => (
              <button
                key={item.key}
                onMouseDown={(e) => {
                  e.preventDefault();
                  runSlash(item.key);
                }}
                className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm text-[var(--text)] hover:bg-[var(--surface)]"
              >
                <span>{item.label}</span>
                <span className="text-xs text-[var(--muted)]">{item.hint}</span>
              </button>
            ))}
          </div>
        ) : null}

        {tableOpen ? (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/30 p-6">
            <div className="w-full max-w-3xl rounded-md border border-[var(--border)] bg-[var(--bg-elev)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-base font-semibold text-[var(--text)]">Structured Table Builder</h3>
                <div className="flex gap-1">
                  <Button variant="secondary" className="h-8 px-2" onClick={addRow}><Plus className="mr-1 h-3 w-3" />Row</Button>
                  <Button variant="secondary" className="h-8 px-2" onClick={removeRow}>- Row</Button>
                  <Button variant="secondary" className="h-8 px-2" onClick={addCol}><Plus className="mr-1 h-3 w-3" />Col</Button>
                  <Button variant="secondary" className="h-8 px-2" onClick={removeCol}>- Col</Button>
                </div>
              </div>
              <div className="max-h-[380px] overflow-auto rounded-md border border-[var(--border)]">
                <table className="w-full border-collapse text-sm">
                  <tbody>
                    {table.data.slice(0, table.rows + 1).map((row, r) => (
                      <tr key={r}>
                        {row.slice(0, table.cols).map((cell, c) => (
                          <td key={c} className="border border-[var(--border)] p-1.5">
                            <Input
                              value={cell}
                              onChange={(e) => updateCell(r, c, e.target.value)}
                              placeholder={r === 0 ? `Column ${c + 1}` : 'Cell value'}
                              className="h-8"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setTableOpen(false)}>Cancel</Button>
                <Button
                  onClick={() => {
                    command('insertHTML', toTableHtml(table));
                    setTableOpen(false);
                  }}
                >
                  Insert Table
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
