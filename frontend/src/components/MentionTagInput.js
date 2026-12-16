import React, { useEffect, useId, useRef, useState } from "react";
import api from "../services/api";

const TOKEN_BEFORE_CARET = /(?:^|[^\p{L}\p{N}_@.+/-])([@#])([\p{L}\p{N}_.+@-]*)$/u;
const TOKEN_AFTER_CARET = /^[\p{L}\p{N}_.+@-]*/u;

export function mentionAtCaret(text, caret) {
  if (caret == null) return null;
  const match = TOKEN_BEFORE_CARET.exec(text.slice(0, caret));
  if (!match) return null;
  const [, prefix, query] = match;
  if (prefix === "#" && /[^\p{L}\p{N}_]/u.test(query)) return null;
  return { prefix, query, start: caret - query.length, end: caret + (text.slice(caret).match(TOKEN_AFTER_CARET)?.[0].length || 0) };
}

export function suggestionText(prefix, item) {
  return prefix === "@" ? item.username : item.name;
}

export function useMentionSuggestions(prefix, query, open) {
  const [result, setResult] = useState(null);
  const key = open ? prefix + query : null;

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    const path = prefix === "@" ? "users" : "tags";
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get(`/api/conversations/${path}/`, {
          params: { q: query },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setResult({ key, items: Array.isArray(data) ? data : [] });
      } catch {
        if (!controller.signal.aborted) setResult({ key, items: [], failed: true });
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, prefix, query]);

  if (key === null) return { items: [], loading: false };
  if (result?.key !== key) return { items: [], loading: true };
  return result;
}

export function MentionSuggestions({ id, prefix, items, loading, failed, selected, onPick }) {
  if (!items.length) {
    const noun = prefix === "@" ? "workspace members" : "tags";
    return (
      <div className="mention-picker" role="status">
        {loading ? `Finding ${noun}…` : failed ? `Could not load ${noun}.` : `No matching ${noun}.`}
      </div>
    );
  }

  return (
    <div id={id} className="mention-picker" role="listbox" aria-label={prefix === "@" ? "Workspace members" : "Tags"}>
      {items.map((item, index) => (
        <div
          key={item.id}
          id={`${id}-${index}`}
          role="option"
          aria-selected={index === selected}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(item)}
        >
          {prefix === "@" && item.full_name && item.full_name !== item.username && <strong>{item.full_name}</strong>}
          <span>{prefix}{suggestionText(prefix, item)}</span>
        </div>
      ))}
    </div>
  );
}

export default function MentionTagInput({ value, onChange, inputRef, ...textareaProps }) {
  const id = useId();
  const ownRef = useRef(null);
  const textareaRef = inputRef || ownRef;
  const [caret, setCaret] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [selected, setSelected] = useState(0);
  const token = mentionAtCaret(value, caret);
  const open = Boolean(token && !dismissed);
  const { items, loading, failed } = useMentionSuggestions(token?.prefix, token?.query, open);
  const selectedIndex = Math.min(selected, Math.max(0, items.length - 1));

  useEffect(() => {
    if (open && items.length) {
      document.getElementById(`${id}-${selectedIndex}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [id, items, open, selectedIndex]);

  const trackCaret = (position) => {
    if (position !== caret) {
      setCaret(position);
      setSelected(0);
      setDismissed(false);
    }
  };

  const pick = (item) => {
    const replacement = suggestionText(token.prefix, item);
    const suffix = value.slice(token.end);
    const separator = /^\s/.test(suffix) ? "" : " ";
    const nextValue = value.slice(0, token.start) + replacement + separator + suffix;
    const position = token.start + replacement.length + 1;
    onChange({ target: { value: nextValue } });
    setCaret(position);
    setDismissed(true);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(position, position);
    });
  };

  const handleKeyDown = (event) => {
    if (!open || event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setDismissed(true);
    } else if (items.length && ["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "Enter" || event.key === "Tab") pick(items[selectedIndex]);
      else setSelected((selectedIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    }
  };

  return (
    <div className="mention-input">
      <textarea
        {...textareaProps}
        ref={textareaRef}
        value={value}
        aria-autocomplete="list"
        aria-controls={open && items.length ? id : undefined}
        aria-activedescendant={open && items.length ? `${id}-${selectedIndex}` : undefined}
        onChange={(event) => {
          setCaret(event.target.selectionStart);
          setSelected(0);
          setDismissed(false);
          onChange(event);
        }}
        onKeyDown={handleKeyDown}
        onSelect={(event) => trackCaret(event.target.selectionStart)}
        onFocus={(event) => {
          trackCaret(event.target.selectionStart);
          setDismissed(false);
        }}
        onBlur={() => setDismissed(true)}
      />
      {open && <MentionSuggestions id={id} prefix={token.prefix} items={items} loading={loading} failed={failed} selected={selectedIndex} onPick={pick} />}
    </div>
  );
}
