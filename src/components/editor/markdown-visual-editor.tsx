import MDEditor from '@uiw/react-md-editor';

interface MarkdownVisualEditorProps {
  value: string;
  preview: boolean;
  onChange: (value: string) => void;
}

export function MarkdownVisualEditor({ value, preview, onChange }: MarkdownVisualEditorProps) {
  return (
    <div data-color-mode="light">
      <MDEditor
        value={value}
        onChange={(next) => onChange(next ?? '')}
        preview={preview ? 'preview' : 'edit'}
        visibleDragbar={false}
        textareaProps={{
          placeholder: 'Start writing your story...',
        }}
        height={640}
      />
    </div>
  );
}
