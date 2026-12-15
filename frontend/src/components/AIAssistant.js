import { useState } from "react";
import { SparklesIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import { Button } from "./atlas";
import "./RecordSidebar.css";

const INSIGHT_REQUESTS = [
  { endpoint: "summary", field: "summary" },
  { endpoint: "suggestions", field: "suggestions" },
  { endpoint: "actions", field: "action_items" },
  { endpoint: "tags", field: "tags" },
];

export default function AIAssistant({ content, contentType = "conversation", onApply }) {
  const [loading, setLoading] = useState(false);
  const [insights, setInsights] = useState(null);
  const [error, setError] = useState("");

  if (!String(content || "").trim()) return null;

  async function generate() {
    setLoading(true);
    setError("");
    try {
      const results = await Promise.allSettled(INSIGHT_REQUESTS.map(({ endpoint }) =>
        api.post(`/api/organizations/ai/${endpoint}/`, {
          content,
          ...(endpoint === "summary" || endpoint === "suggestions" ? { content_type: contentType } : {}),
        }, { skipAuthRedirect: true })
      ));
      const next = Object.fromEntries(INSIGHT_REQUESTS.map(({ field }, index) => {
        const result = results[index];
        return [field, result.status === "fulfilled" ? result.value.data?.[field] : undefined];
      }));
      if (typeof next.summary !== "string" && ![next.suggestions, next.action_items, next.tags].some(Array.isArray)) {
        setError("Couldn’t generate insights. Try again.");
        return;
      }
      setInsights({
        summary: typeof next.summary === "string" ? next.summary : "",
        suggestions: Array.isArray(next.suggestions) ? next.suggestions : [],
        actionItems: Array.isArray(next.action_items) ? next.action_items : [],
        tags: Array.isArray(next.tags) ? next.tags : [],
      });
      if (results.some((result) => result.status === "rejected")) {
        setError("Some insights couldn’t be generated.");
      }
    } finally {
      setLoading(false);
    }
  }

  const hasInsights = insights && (insights.summary || insights.suggestions.length || insights.actionItems.length || insights.tags.length);

  return (
    <section className="record-section" aria-labelledby="conversation-insights-title">
      <h2 className="record-heading" id="conversation-insights-title">
        <SparklesIcon aria-hidden="true" />AI insights
      </h2>
      {!insights && <p className="record-note">Summarize the thread and surface next steps.</p>}
      {error && <p className="record-message" role="alert">{error}</p>}
      {insights && (
        <div className="record-insights" aria-live="polite">
          {!hasInsights && <p className="record-note">No insights were returned.</p>}
          {insights.summary && <Result title="Summary"><p>{insights.summary}</p></Result>}
          <InsightList title="Related topics" items={insights.suggestions} />
          <InsightList title="Next steps" items={insights.actionItems} />
          {insights.tags.length > 0 && (
            <Result title="Suggested tags">
              <div className="record-tags">
                {insights.tags.map((tag, index) => <span key={`${tag}-${index}`}>{tag}</span>)}
              </div>
            </Result>
          )}
          {onApply && (insights.summary || insights.actionItems.length > 0) && (
            <div className="record-actions">
              {insights.summary && <Button size="sm" onClick={() => onApply({ kind: "summary", ...insights })}>Use summary</Button>}
              {insights.actionItems.length > 0 && <Button size="sm" onClick={() => onApply({ kind: "actions", ...insights })}>Append actions</Button>}
            </div>
          )}
        </div>
      )}
      <div className="record-actions">
        <Button size="sm" isLoading={loading} aria-busy={loading} onClick={generate}>
          {loading ? "Generating…" : insights ? "Regenerate" : "Generate insights"}
        </Button>
        {insights && <Button size="sm" appearance="subtle" onClick={() => { setInsights(null); setError(""); }}>Hide results</Button>}
      </div>
    </section>
  );
}

function Result({ title, children }) {
  return (
    <div>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

function InsightList({ title, items }) {
  if (!items.length) return null;
  return (
    <Result title={title}>
      <ul className="record-bullets">
        {items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
      </ul>
    </Result>
  );
}
