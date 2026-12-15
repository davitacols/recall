import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import { useTheme } from "../utils/ThemeAndAccessibility";

const SHORTCUTS = [
  { title: "Create issue", url: "/issues/new", keywords: "new issue" },
  { title: "Projects", url: "/projects", keywords: "boards issues backlog releases" },
  { title: "Current sprint", url: "/sprint" },
  { title: "Manage sprints", url: "/sprint-management", keywords: "new sprint" },
  { title: "Sprint history", url: "/sprint-history" },
  { title: "Blockers", url: "/blockers" },
  { title: "Retrospectives", url: "/retrospectives" },
  { title: "Tasks", url: "/business/tasks", keywords: "my tasks create task" },
  { title: "Goals", url: "/business/goals", keywords: "create goal" },
  { title: "Meetings", url: "/business/meetings", keywords: "create meeting" },
  { title: "Conversations", url: "/conversations" },
  { title: "Dashboard", url: "/dashboard" },
].map((entry) => ({ ...entry, id: entry.url, type: "Shortcut" }));

export const GlobalSearch = ({ isOpen, onClose }) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);
  const navigate = useNavigate();
  const { darkMode } = useTheme();

  const palette = useMemo(
    () =>
      darkMode
        ? {
            panel: "#1d171b",
            border: "var(--app-border)",
            text: "var(--app-text)",
            muted: "var(--app-muted)",
            hover: "var(--app-info-soft)",
            active: "rgba(255,173,105,0.18)",
          }
        : {
            panel: "var(--app-surface)",
            border: "var(--app-border)",
            text: "var(--app-text)",
            muted: "var(--app-muted)",
            hover: "rgba(35,24,20,0.06)",
            active: "rgba(255,158,87,0.2)",
          },
    [darkMode]
  );

  const searchText = query.trim().toLowerCase();
  const shortcuts = SHORTCUTS.filter(({ title, keywords }) =>
    `${title} ${keywords || ""}`.toLowerCase().includes(searchText)
  );
  const visibleResults = [...shortcuts, ...results].slice(0, 12);

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
    } else {
      setQuery("");
      setSelected(0);
    }
  }, [isOpen]);

  useEffect(() => {
    setResults([]);
    if (!isOpen || searchText.length < 2) {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const response = await api.get("/api/knowledge/search-all/", {
          params: { q: query.trim() },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setResults(Array.isArray(response.data?.results) ? response.data.results : []);
        }
      } catch (error) {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 260);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, searchText, query]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!visibleResults.length) return;
        setSelected((s) => (s + 1) % visibleResults.length);
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!visibleResults.length) return;
        setSelected((s) => (s - 1 + visibleResults.length) % visibleResults.length);
      }
      if (e.key === "Enter" && visibleResults[selected]) {
        e.preventDefault();
        onPick(visibleResults[selected]);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, visibleResults, selected, onClose]);

  const onPick = (item) => {
    const url =
      item.url ||
      (item.type === "conversation" ? `/conversations/${item.id}` :
      item.type === "decision" ? `/decisions/${item.id}` :
      item.type === "project" ? `/projects/${item.id}` :
      item.type === "issue" ? `/issues/${item.id}` :
      item.type === "goal" ? `/business/goals/${item.id}` :
      item.type === "document" ? `/business/documents/${item.id}` : "/");
    navigate(url);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div style={overlay} onClick={onClose}>
      <div role="dialog" aria-label="Workspace search" style={{ ...panel, background: palette.panel, border: `1px solid ${palette.border}` }} onClick={(e) => e.stopPropagation()}>
        <div style={{ ...searchWrap, borderBottom: `1px solid ${palette.border}` }}>
          <MagnifyingGlassIcon style={{ width: 18, height: 18, color: palette.muted }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            aria-label="Search records or run a shortcut"
            placeholder="Search records or run a shortcut…"
            style={{ ...input, color: palette.text }}
          />
        </div>

        <div style={list}>
          {visibleResults.length === 0 ? (
            <div style={{ ...state, color: palette.muted }}>{loading ? "Searching…" : "No results found"}</div>
          ) : (
            visibleResults.map((item, index) => (
              <button
                key={`${item.type}-${item.id}-${index}`}
                onClick={() => onPick(item)}
                onMouseEnter={() => setSelected(index)}
                style={{
                  ...row,
                  background: index === selected ? palette.active : "transparent",
                  color: index === selected ? palette.text : palette.muted,
                  borderBottom: `1px solid ${palette.border}`,
                }}
              >
                <span style={typePill}>{item.type || "item"}</span>
                <span style={title}>{item.title || item.name || "Untitled"}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

const overlay = { position: "fixed", inset: 0, background: "var(--app-overlay)", display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: 120, zIndex: 120 };
const panel = { width: "min(820px, 94vw)", borderRadius: 12, overflow: "hidden", boxShadow: "0 18px 40px rgba(0,0,0,0.28)" };
const searchWrap = { display: "flex", alignItems: "center", gap: 10, padding: "12px 14px" };
const input = { width: "100%", border: "none", outline: "none", background: "transparent", fontSize: 15, fontFamily: "inherit" };
const list = { maxHeight: 420, overflowY: "auto" };
const row = { width: "100%", border: "none", textAlign: "left", padding: "10px 14px", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontFamily: "inherit" };
const typePill = { borderRadius: 999, padding: "2px 8px", fontSize: 10, textTransform: "uppercase", border: "1px solid var(--app-border-strong)", fontWeight: 700, flexShrink: 0 };
const title = { fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const state = { textAlign: "center", padding: "18px 12px", fontSize: 13 };
