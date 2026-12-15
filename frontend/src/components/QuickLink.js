import { useEffect, useRef, useState } from "react";
import { Dialog } from "@headlessui/react";
import {
  CheckCircleIcon,
  LinkIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import { Button } from "./atlas";
import Spinner from "./Spinner";
import "./RecordSidebar.css";

const TARGET_OPTIONS = [
  {
    value: "conversations.conversation",
    label: "Conversation",
    searchType: "conversation",
  },
  {
    value: "decisions.decision",
    label: "Decision",
    searchType: "decision",
  },
  {
    value: "business.task",
    label: "Task",
    searchType: "task",
  },
  {
    value: "business.document",
    label: "Document",
    searchType: "document",
  },
];

const LINK_TYPE_OPTIONS = [
  { value: "relates_to", label: "Relates to" },
  { value: "implements", label: "Implements" },
  { value: "blocks", label: "Blocks" },
  { value: "references", label: "References" },
  { value: "supersedes", label: "Supersedes" },
  { value: "derived_from", label: "Derived from" },
];

const RESULT_TYPE_TO_TARGET_TYPE = {
  conversation: "conversations.conversation",
  decision: "decisions.decision",
  task: "business.task",
  document: "business.document",
};

function getDefaultTargetType(sourceType) {
  if (sourceType === "decisions.decision") return "business.task";
  if (sourceType === "conversations.conversation") return "decisions.decision";
  return "conversations.conversation";
}

function getDefaultLinkType(sourceType, targetType) {
  if (sourceType === "decisions.decision" && targetType === "business.task") return "implements";
  if (sourceType === "decisions.decision" && targetType === "business.document") return "references";
  if (sourceType === "conversations.conversation" && targetType === "decisions.decision") return "derived_from";
  return "relates_to";
}

function getContextCacheKey(contentType, objectId) {
  return `context_${contentType}_${objectId}`;
}

function getRecordOption(value) {
  return TARGET_OPTIONS.find((option) => option.value === value) || null;
}

export default function QuickLink({ sourceType, sourceId, onLinked }) {
  const searchInputRef = useRef(null);
  const [showModal, setShowModal] = useState(false);
  const [targetType, setTargetType] = useState(() => getDefaultTargetType(sourceType));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [linkType, setLinkType] = useState(() => getDefaultLinkType(sourceType, getDefaultTargetType(sourceType)));
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const sourceOption = getRecordOption(sourceType);
  const activeTargetOption = getRecordOption(targetType) || TARGET_OPTIONS[0];

  function openDialog() {
    setTargetType(getDefaultTargetType(sourceType));
    setQuery("");
    setResults([]);
    setSelectedTarget(null);
    setError("");
    setShowModal(true);
  }

  useEffect(() => {
    if (!showModal) return;
    setSelectedTarget(null);
    setResults([]);
    setError("");
    setLinkType(getDefaultLinkType(sourceType, targetType));
  }, [showModal, sourceType, targetType]);

  useEffect(() => {
    if (!showModal) return undefined;

    const trimmedQuery = query.trim();
    if (trimmedQuery.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const response = await api.get("/api/knowledge/search-all/", {
          params: { q: trimmedQuery },
        });
        if (cancelled) return;

        const filtered = (response.data?.results || []).filter((item) => {
          const mappedType = RESULT_TYPE_TO_TARGET_TYPE[item.type];
          if (mappedType !== targetType) return false;
          if (mappedType === sourceType && Number(item.id) === Number(sourceId)) return false;
          return true;
        });

        setResults(filtered);
      } catch (searchError) {
        if (!cancelled) {
          setResults([]);
          setError("Unable to search records right now.");
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, showModal, sourceId, sourceType, targetType]);

  const directIdCandidate = /^\d+$/.test(query.trim()) ? Number(query.trim()) : null;
  const resolvedTargetId = selectedTarget?.id || directIdCandidate;
  const createLink = async () => {
    if (!resolvedTargetId) {
      setError(`Choose a ${activeTargetOption.label.toLowerCase()} or enter its numeric ID.`);
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const response = await api.post("/api/knowledge/link/", {
        source_type: sourceType,
        source_id: Number(sourceId),
        target_type: targetType,
        target_id: Number(resolvedTargetId),
        link_type: linkType,
      });

      sessionStorage.removeItem(getContextCacheKey(sourceType, sourceId));
      sessionStorage.removeItem(getContextCacheKey(targetType, resolvedTargetId));

      onLinked?.(response.data);
      setShowModal(false);
    } catch (linkError) {
      setError(linkError?.response?.data?.error || "Failed to create link.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button size="sm" iconBefore={<LinkIcon className="record-button-icon" aria-hidden="true" />} onClick={openDialog}>
        Link record
      </Button>
      <Dialog
        className="record-dialog"
        open={showModal}
        onClose={(open) => { if (!submitting) setShowModal(open); }}
        initialFocus={searchInputRef}
      >
        <div className="record-dialog-backdrop" aria-hidden="true" />
        <div className="record-dialog-position">
          <Dialog.Panel className="record-dialog-panel">
            <header className="record-dialog-header">
              <div>
                <Dialog.Title>Link record</Dialog.Title>
                <Dialog.Description>{sourceOption?.label || "Record"} #{sourceId}</Dialog.Description>
              </div>
              <Button size="sm" appearance="subtle" aria-label="Close" isDisabled={submitting} onClick={() => setShowModal(false)}>
                <XMarkIcon className="record-button-icon" aria-hidden="true" />
              </Button>
            </header>
            <form onSubmit={(event) => { event.preventDefault(); if (!submitting) createLink(); }}>
              <div className="record-dialog-fields">
                <div className="record-dialog-selects">
                  <label>Record type
                    <select className="atlas-input" value={targetType} onChange={(event) => setTargetType(event.target.value)}>
                      {TARGET_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>
                  <label>Relationship
                    <select className="atlas-input" value={linkType} onChange={(event) => setLinkType(event.target.value)}>
                      {LINK_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>
                </div>
                <label>Find a {activeTargetOption.label.toLowerCase()}
                  <input
                    ref={searchInputRef}
                    className="atlas-input"
                    type="search"
                    placeholder="Search by title or enter a record ID"
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setSelectedTarget(null);
                      setError("");
                    }}
                  />
                </label>
                {error && <p className="record-message" role="alert">{error}</p>}
                {searching ? <Spinner size={14} label="Searching records" /> : (
                  results.length > 0 ? (
                    <ul className="record-picker-results" aria-label="Search results">
                      {results.map((item) => {
                        const selected = Number(selectedTarget?.id) === Number(item.id);
                        return (
                          <li key={`${item.type}-${item.id}`}>
                            <button
                              type="button"
                              aria-pressed={selected}
                              onClick={() => { setSelectedTarget(item); setError(""); }}
                            >
                              <span>
                                <strong>{item.title}</strong>
                                <small>{item.excerpt || `#${item.id}`}</small>
                              </span>
                              {selected && <CheckCircleIcon className="record-button-icon" aria-hidden="true" />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : query.trim().length >= 2 && !directIdCandidate && !error && (
                    <p className="record-note">No matching records.</p>
                  )
                )}
                {directIdCandidate && !selectedTarget && (
                  <p className="record-note">Selected {activeTargetOption.label.toLowerCase()} #{directIdCandidate}.</p>
                )}
              </div>
              <footer className="record-dialog-footer">
                <Button isDisabled={submitting} onClick={() => setShowModal(false)}>Cancel</Button>
                <Button type="submit" appearance="primary" isLoading={submitting} isDisabled={!resolvedTargetId}>
                  {submitting ? "Linking…" : "Create link"}
                </Button>
              </footer>
            </form>
          </Dialog.Panel>
        </div>
      </Dialog>
    </>
  );
}
