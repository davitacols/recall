import React, { useId, useMemo, useRef, useState } from 'react';
import ReactQuill from 'react-quill';
import { MentionSuggestions, mentionAtCaret, suggestionText, useMentionSuggestions } from './MentionTagInput';
import 'react-quill/dist/quill.snow.css';

export default function RichTextEditor({ value, onChange, placeholder, darkMode, enableMentions = false }) {
  const editorRef = useRef(null);
  const menuId = useId();
  const [token, setToken] = useState(null);
  const [selected, setSelected] = useState(0);
  const open = enableMentions && Boolean(token);
  const { items, loading, failed } = useMentionSuggestions(token?.prefix, token?.query, open);
  const selectedIndex = Math.min(selected, Math.max(0, items.length - 1));

  const updateToken = (range) => {
    if (!enableMentions) return;
    const editor = editorRef.current?.getEditor();
    setToken(range?.length === 0 && editor ? mentionAtCaret(editor.getText(), range.index) : null);
    setSelected(0);
  };

  const pick = (item) => {
    const editor = editorRef.current.getEditor();
    const text = suggestionText(token.prefix, item) + " ";
    const Delta = ReactQuill.Quill.import('delta');
    editor.updateContents(
      new Delta().retain(token.start).delete(token.end - token.start).insert(text),
      'user',
    );
    editor.setSelection(token.start + text.length, 0, 'silent');
    setToken(null);
  };

  const handleMenuKeys = (event) => {
    if (!open || event.nativeEvent.isComposing) return;
    const key = event.key;
    if (key !== "Escape" && (!items.length || !["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(key))) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === "Escape") setToken(null);
    else if (key === "Enter" || key === "Tab") pick(items[selectedIndex]);
    else setSelected((selectedIndex + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
  };

  const modules = useMemo(() => ({
    toolbar: [
      [{ 'header': [1, 2, 3, false] }],
      ['bold', 'italic', 'underline'],
      [{ 'list': 'ordered'}, { 'list': 'bullet' }],
      ['blockquote', 'code-block'],
      ['link'],
      ['clean']
    ]
  }), []);

  const formats = [
    'header', 'bold', 'italic', 'underline',
    'list', 'bullet', 'blockquote', 'code-block', 'link'
  ];

  const bgColor = darkMode ? 'var(--app-surface)' : 'var(--app-surface-alt)';
  const borderColor = darkMode ? '#292524' : 'var(--app-border)';
  const textColor = darkMode ? 'var(--app-text)' : 'var(--app-text)';
  const toolbarBg = darkMode ? '#292524' : '#f9fafb';

  return (
    <div>
      <style>{`
        .quill-wrapper .ql-toolbar {
          background: ${toolbarBg};
          border: 1px solid ${borderColor};
          border-radius: 5px 5px 0 0;
        }
        .quill-wrapper .ql-container {
          background: ${bgColor};
          border: 1px solid ${borderColor};
          border-top: none;
          border-radius: 0 0 5px 5px;
          font-size: 14px;
        }
        .quill-wrapper .ql-editor {
          min-height: 150px;
          color: ${textColor} !important;
        }
        .quill-wrapper .ql-editor * {
          color: ${textColor} !important;
        }
        .quill-wrapper .ql-editor.ql-blank::before {
          color: ${darkMode ? 'var(--app-muted)' : 'var(--app-muted)'} !important;
        }
        .quill-wrapper .ql-stroke {
          stroke: ${textColor};
        }
        .quill-wrapper .ql-fill {
          fill: ${textColor};
        }
        .quill-wrapper .ql-picker-label {
          color: ${textColor};
        }
      `}</style>
      <div className="quill-wrapper mention-input" onKeyDownCapture={handleMenuKeys}>
        <ReactQuill
          ref={editorRef}
          theme="snow"
          value={value}
          onChange={(html, delta, source) => {
            onChange(html);
            if (enableMentions && source === 'user') {
              requestAnimationFrame(() => updateToken(editorRef.current?.getEditor().getSelection()));
            }
          }}
          onChangeSelection={updateToken}
          modules={modules}
          formats={formats}
          placeholder={placeholder}
        />
        {open && <MentionSuggestions id={menuId} prefix={token.prefix} items={items} loading={loading} failed={failed} selected={selectedIndex} onPick={pick} />}
      </div>
    </div>
  );
}
