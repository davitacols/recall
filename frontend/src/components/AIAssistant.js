import { useMemo, useState } from "react";
import { SparklesIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import { Button } from "./atlas";
import { getThreadHighlights } from "../utils/threadHighlights";
import "./RecordSidebar.css";

export default function AIAssistant({ content, contentType = "conversation", onApply }) {
  const [loading, setLoading] = useState(false);
  const [insights, setInsights] = useState(null);
  const [failure, setFailure] = useState(null);

  const local = useMemo(() => getThreadHighlights(content), [content]);

  if (!String(content || "").trim()) return null;

  async function generate() {
    if (loading) return;
    setLoading(true);
    setFailure(null);
    try {
      const { data } = await api.post(
        "/api/organizations/ai/insights/",
        { content, content_type: contentType },
        { skipAuthRedirect: true }
      );
      setInsights({
        summary: typeof data?.summary === "string" ? data.summary : "",
        suggestions: Array.isArray(data?.suggestions) ? data.suggestions : [],
        actionItems: Array.isArray(data?.action_items) ? data.action_items : [],
        tags: Array.isArray(data?.tags) ? data.tags : [],
      });
    } catch (error) {
      const data = error.response?.data;
      setFailure(data?.code === "disabled" ? "AI is turned off for this workspace." : "AI-generated insights are temporarily unavailable.");
    } finally {
      setLoading(false);
    }
  }

  const hasInsights = insights && (insights.summary || insights.suggestions.length || insights.actionItems.length || insights.tags.length);

  return (
    <section className="record-section" aria-labelledby="conversation-insights-title">
      <h2 className="record-heading" id="conversation-insights-title">
        <SparklesIcon aria-hidden="true" />{insights ? "AI insights" : "Thread highlights"}
      </h2>
      {!insights && (
        <div className="record-insights">
          <InsightList title="Key points" items={local.highlights} />
          <InsightList title="Decisions mentioned" items={local.decisions} />
          <InsightList title="Follow-ups mentioned" items={local.followUps} />
        </div>
      )}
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
      {failure && <p className="record-note" role="status">{failure}</p>}
      <div className="record-actions">
        <Button size="sm" appearance={insights ? "default" : "subtle"} isLoading={loading} aria-busy={loading} onClick={generate}>
          {loading ? "Generating…" : failure ? "Retry AI" : insights ? "Regenerate" : "Generate AI insights"}
        </Button>
        {insights && (
          <Button size="sm" appearance="subtle" onClick={() => { setInsights(null); setFailure(null); }}>Show thread highlights</Button>
        )}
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
