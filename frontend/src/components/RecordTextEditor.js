import React, { useRef, useState } from "react";
import RichText, { looksLikeHtml } from "./RichText";

export default function RecordTextEditor({ label, value, onChange, inputComponent: Input, ...textareaProps }) {
  const [preview, setPreview] = useState(false);
  const inputRef = useRef(null);
  const isHtml = looksLikeHtml(value);

  const insert = (start, end, text, selectionStart, selectionEnd) => {
    onChange({ target: { value: value.slice(0, start) + text + value.slice(end) } });
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(selectionStart, selectionEnd);
    });
  };

  const wrapSelection = (marker, placeholder) => {
    const { selectionStart: start, selectionEnd: end } = inputRef.current;
    const text = value.slice(start, end) || placeholder;
    insert(start, end, marker + text + marker, start + marker.length, start + marker.length + text.length);
  };

  const addBullets = () => {
    const { selectionStart, selectionEnd } = inputRef.current;
    const start = value.slice(0, selectionStart).lastIndexOf("\n") + 1;
    const nextBreak = value.indexOf("\n", Math.max(selectionStart, selectionEnd - 1));
    const end = nextBreak < 0 ? value.length : nextBreak;
    const text = (value.slice(start, end) || "List item").replace(/^(?!- )/gm, "- ");
    insert(start, end, text, start + 2, start + text.length);
  };

  const inputProps = { ...textareaProps, "aria-label": label, value, onChange };

  return (
    <div className="record-text-editor">
      <div className="record-text-editor-bar">
        <div className="record-editor-controls" role="group" aria-label={`${label} view`}>
          <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>Write</button>
          <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>Preview</button>
        </div>
        {!preview && !isHtml && (
          <div className="record-editor-controls record-editor-format" role="group" aria-label="Text formatting">
            <button type="button" onClick={() => wrapSelection("**", "bold text")}><strong>Bold</strong></button>
            <button type="button" onClick={() => wrapSelection("*", "italic text")}><em>Italic</em></button>
            <button type="button" onClick={addBullets}>Bulleted list</button>
          </div>
        )}
      </div>
      <div hidden={preview}>
        {Input ? <Input {...inputProps} inputRef={inputRef} /> : <textarea {...inputProps} ref={inputRef} />}
      </div>
      {preview && (
        <div className="record-text-preview" aria-label={`${label} preview`} role="region">
          {value.trim() ? <RichText record content={value} /> : <p>No text to preview.</p>}
        </div>
      )}
    </div>
  );
}
