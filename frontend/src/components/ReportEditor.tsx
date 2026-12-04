import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import Heading from "@tiptap/extension-heading";

type Props = {
  initialHtml?: string;
  initialDoc?: unknown;
  editable?: boolean;
  placeholder?: string;
  onChange?: (payload: { html: string; json: unknown }) => void;
};

export function ReportEditor({
  initialHtml = "",
  initialDoc,
  editable = true,
  placeholder = "Тайлангийн агуулга…",
  onChange,
}: Props) {
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      StarterKit.configure({ heading: false }),
      Heading.configure({ levels: [2, 3] }),
      Placeholder.configure({ placeholder }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: (initialDoc as object) || initialHtml || "",
    onUpdate: ({ editor: current }) => {
      onChange?.({ html: current.getHTML(), json: current.getJSON() });
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable);
  }, [editor, editable]);

  if (!editor) return <div className="report-editor-skeleton" />;

  return (
    <div className={`report-editor${editable ? "" : " is-readonly"}`}>
      {editable && (
        <div className="report-editor-toolbar" role="toolbar" aria-label="Формат">
          <button
            type="button"
            className={editor.isActive("heading", { level: 2 }) ? "active" : undefined}
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            H2
          </button>
          <button
            type="button"
            className={editor.isActive("bold") ? "active" : undefined}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            B
          </button>
          <button
            type="button"
            className={editor.isActive("bulletList") ? "active" : undefined}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            •
          </button>
          <button
            type="button"
            className={editor.isActive("orderedList") ? "active" : undefined}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            1.
          </button>
          <button
            type="button"
            onClick={() =>
              editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }
          >
            Table
          </button>
        </div>
      )}
      <EditorContent editor={editor} className="report-editor-content" />
    </div>
  );
}
