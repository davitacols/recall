import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRightIcon,
  ChatBubbleLeftIcon,
  ClipboardDocumentListIcon,
  ClockIcon,
  DocumentCheckIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
  LinkIcon,
  UserGroupIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import { Button } from "./atlas";
import Spinner from "./Spinner";
import "./RecordSidebar.css";

function formatLinkStrength(value) {
  if (typeof value !== "number") return null;
  return `${Math.round(value * 100)}% relevant`;
}

function formatLinkTypeLabel(value) {
  if (!value) return "Relates to";
  return value.replace(/_/g, " ");
}

function getContextCacheKey(contentType, objectId) {
  return `context_${contentType}_${objectId}`;
}

function isProviderErrorPreview(value) {
  return /^(?:AI processing error:|Summary unavailable:|Error code:\s*\d{3}\b)/i.test(String(value || "").trim());
}

function getContextItemUrl(item) {
  if (item?.url) return item.url;
  switch (item?.content_type || item?.type) {
    case "conversations.conversation":
    case "conversation":
      return `/conversations/${item.id}`;
    case "decisions.decision":
    case "decision":
      return `/decisions/${item.id}`;
    case "business.document":
    case "document":
      return `/business/documents/${item.id}`;
    case "business.task":
    case "task":
      return "/business/tasks";
    default:
      return "";
  }
}

function getSuggestionKey(item) {
  return `${item?.content_type || item?.type || "item"}:${item?.id}`;
}

const RELATED_GROUPS = [
  { field: "related_conversations", title: "Related conversations", type: "conversation", Icon: ChatBubbleLeftIcon },
  { field: "related_decisions", title: "Related decisions", type: "decision", Icon: DocumentCheckIcon },
  { field: "related_tasks", title: "Linked tasks", type: "task", Icon: ClipboardDocumentListIcon },
  { field: "related_documents", title: "Linked documents", type: "document", Icon: DocumentTextIcon },
];

function RecordSection({ title, Icon, children }) {
  return (
    <section className="record-section">
      <h2 className="record-heading"><Icon aria-hidden="true" />{title}</h2>
      {children}
    </section>
  );
}

export default function ContextPanel({ contentType, objectId, refreshKey = 0 }) {
  const [context, setContext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [localRefreshKey, setLocalRefreshKey] = useState(0);
  const [linkingSuggestionKey, setLinkingSuggestionKey] = useState("");
  const [autoLinking, setAutoLinking] = useState(false);
  const [actionError, setActionError] = useState("");
  const cacheKey = getContextCacheKey(contentType, objectId);

  useEffect(() => {
    let active = true;

    const fetchContext = async () => {
      setLoading(true);
      const shouldBypassCache = refreshKey > 0 || localRefreshKey > 0;

      if (shouldBypassCache) {
        sessionStorage.removeItem(cacheKey);
      } else {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) {
          try {
            const parsed = JSON.parse(cached);
            const stalePreview = parsed.data?.suggested_links?.some((item) => isProviderErrorPreview(item.preview));
            if (!stalePreview && Date.now() - parsed.timestamp < 3600000) {
              if (active) {
                setContext(parsed.data);
                setLoading(false);
              }
              return;
            }
            if (stalePreview) sessionStorage.removeItem(cacheKey);
          } catch (error) {
            sessionStorage.removeItem(cacheKey);
          }
        }
      }

      try {
        const response = await api.get(`/api/knowledge/context/${contentType}/${objectId}/`);
        if (!active) return;
        setContext(response.data);
        setActionError("");
        sessionStorage.setItem(
          cacheKey,
          JSON.stringify({
            data: response.data,
            timestamp: Date.now(),
          })
        );
      } catch (error) {
        if (!active) return;
        console.error("Error fetching context:", error);
        setContext({ error: true });
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    fetchContext();
    return () => {
      active = false;
    };
  }, [cacheKey, contentType, objectId, refreshKey, localRefreshKey]);

  const invalidateContextCache = (items = []) => {
    sessionStorage.removeItem(cacheKey);
    items.forEach((item) => {
      if (!item?.content_type || !item?.id) return;
      sessionStorage.removeItem(getContextCacheKey(item.content_type, item.id));
    });
  };

  const refreshContext = (items = []) => {
    invalidateContextCache(items);
    setLocalRefreshKey((current) => current + 1);
  };

  const handleLinkSuggestion = async (suggestion) => {
    const suggestionKey = getSuggestionKey(suggestion);
    setActionError("");
    setLinkingSuggestionKey(suggestionKey);
    try {
      await api.post("/api/knowledge/link/", {
        source_type: contentType,
        source_id: Number(objectId),
        target_type: suggestion.content_type,
        target_id: Number(suggestion.id),
        link_type: suggestion.recommended_link_type || "relates_to",
      });
      refreshContext([suggestion]);
    } catch (error) {
      setActionError(error?.response?.data?.error || "Unable to create the suggested link right now.");
    } finally {
      setLinkingSuggestionKey("");
    }
  };

  const handleAutoLinkStrongest = async () => {
    setActionError("");
    setAutoLinking(true);
    try {
      const response = await api.post(
        `/api/knowledge/context/${contentType}/${objectId}/apply-suggestions/`,
        { limit: 3 }
      );
      refreshContext(response.data?.applied_links || []);
    } catch (error) {
      setActionError(error?.response?.data?.error || "Unable to apply suggested links right now.");
    } finally {
      setAutoLinking(false);
    }
  };

  if (loading || !context || context.error) {
    return (
      <RecordSection title="Related context" Icon={LinkIcon}>
        {loading ? <Spinner size={14} label="Loading related context" /> : (
          <>
            <p className="record-note">{context?.error ? "Couldn’t load related context." : "No related records yet."}</p>
            {context?.error && <Button size="sm" onClick={() => refreshContext()}>Try again</Button>}
          </>
        )}
      </RecordSection>
    );
  }

  const suggestions = context.suggested_links || [];
  const groups = RELATED_GROUPS.filter(({ field }) => context[field]?.length);
  const outcomes = context.outcome_patterns;
  const hasContent = suggestions.length || groups.length || context.expert_users?.length ||
    context.similar_past_items?.length || outcomes?.reviewed_count || context.risk_indicators?.length;
  const isLinking = autoLinking || Boolean(linkingSuggestionKey);

  if (!hasContent) {
    return (
      <RecordSection title="Related context" Icon={LinkIcon}>
        <p className="record-note">No related records yet. Use Link record to add one.</p>
      </RecordSection>
    );
  }

  return (
    <>
      {suggestions.length > 0 && (
        <RecordSection title="Suggested links" Icon={LinkIcon}>
          {actionError && <p className="record-message" role="alert">{actionError}</p>}
          <ul className="record-list">
            {suggestions.map((item) => {
              const key = getSuggestionKey(item);
              const url = getContextItemUrl(item);
              const relevance = formatLinkStrength(item.strength);
              return (
                <li className="record-list-item" key={key}>
                  {url ? <Link className="record-link" to={url}>{item.title}<ArrowUpRightIcon aria-hidden="true" /></Link>
                    : <p className="record-item-title">{item.title}</p>}
                  {item.preview && !isProviderErrorPreview(item.preview) && <p className="record-note">{item.preview}</p>}
                  <div className="record-item-footer">
                    <div className="record-tags">
                      <span>{formatLinkTypeLabel(item.recommended_link_type)}</span>
                      {item.is_direct_reference && <span>Direct reference</span>}
                      {relevance && <span>{relevance}</span>}
                    </div>
                    <Button
                      size="sm"
                      isDisabled={isLinking}
                      aria-label={`Link ${item.title}`}
                      onClick={() => handleLinkSuggestion(item)}
                    >
                      {linkingSuggestionKey === key ? "Linking…" : "Link"}
                    </Button>
                  </div>
                  {item.reason && <p className="record-note">{item.reason}</p>}
                </li>
              );
            })}
          </ul>
          <Button size="sm" appearance="subtle" isDisabled={isLinking} onClick={handleAutoLinkStrongest}>
            {autoLinking ? "Linking…" : "Auto-link strongest"}
          </Button>
        </RecordSection>
      )}

      {groups.map(({ field, title, type, Icon }) => (
        <RecordSection key={field} title={title} Icon={Icon}>
          <ul className="record-list">
            {context[field].map((item) => {
              const url = getContextItemUrl({ ...item, type });
              const meta = [item.link_type && formatLinkTypeLabel(item.link_type), formatLinkStrength(item.strength)]
                .filter(Boolean).join(" · ");
              return (
                <li className="record-list-item" key={item.id}>
                  {url ? <Link className="record-link" to={url}>{item.title}<ArrowUpRightIcon aria-hidden="true" /></Link>
                    : <p className="record-item-title">{item.title}</p>}
                  {meta && <p className="record-note">{meta}</p>}
                </li>
              );
            })}
          </ul>
        </RecordSection>
      ))}

      {context.expert_users?.length > 0 && (
        <RecordSection title="People with context" Icon={UserGroupIcon}>
          <ul className="record-list">
            {context.expert_users.map((expert, index) => (
              <li className="record-list-item record-person" key={expert.user_id || index}>
                <span className="record-person-avatar" aria-hidden="true">{expert.name?.charAt(0) || "?"}</span>
                <div>
                  <p className="record-item-title">{expert.name}</p>
                  {expert.reason && <p className="record-note">{expert.reason}</p>}
                </div>
              </li>
            ))}
          </ul>
        </RecordSection>
      )}

      {context.similar_past_items?.length > 0 && (
        <RecordSection title="Historical context" Icon={ClockIcon}>
          <ul className="record-list">
            {context.similar_past_items.map((item, index) => (
              <li className="record-list-item" key={item.id || index}>
                <p className="record-item-title">{item.title}</p>
                <div className="record-tags">
                  {item.outcome && <span className={item.was_successful ? "record-tag-success" : "record-tag-danger"}>{item.outcome}</span>}
                  {typeof item.similarity === "number" && <span>{Math.round(item.similarity * 100)}% similar</span>}
                </div>
                {item.lessons && <p className="record-note">{item.lessons}</p>}
              </li>
            ))}
          </ul>
        </RecordSection>
      )}

      {outcomes?.reviewed_count > 0 && (
        <RecordSection title="Similar outcomes" Icon={ClipboardDocumentListIcon}>
          <dl className="record-metadata">
            <div><dt>Reviewed</dt><dd>{outcomes.reviewed_count}</dd></div>
            <div><dt>Failure rate</dt><dd>{outcomes.failure_rate == null ? "—" : `${outcomes.failure_rate}%`}</dd></div>
            <div><dt>Successful</dt><dd>{outcomes.successful_count}</dd></div>
            <div><dt>Failed</dt><dd>{outcomes.failed_count}</dd></div>
          </dl>
        </RecordSection>
      )}

      {context.risk_indicators?.length > 0 && (
        <RecordSection title="Risk indicators" Icon={ExclamationTriangleIcon}>
          <ul className="record-bullets record-warning">
            {context.risk_indicators.map((risk, index) => <li key={`${risk}-${index}`}>{risk}</li>)}
          </ul>
        </RecordSection>
      )}
    </>
  );
}
