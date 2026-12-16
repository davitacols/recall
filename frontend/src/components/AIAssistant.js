import { useState } from "react";
import { SparklesIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import { Button } from "./atlas";
import "./RecordSidebar.css";

const INSIGHT_MESSAGES = {
  billing: "AI insights are paused because the provider’s credits are exhausted.",
  disabled: "AI processing is disabled for this workspace.",
  unconfigured: "AI is not configured for this deployment.",
  authorization: "The AI provider could not authorize this request.",
};

export default function AIAssistant({ content, contentType = "conversation", onApply }) {
  const [loading, setLoading] = useState(false);
  const [insights, setInsights] = useState(null);
  const [failure, setFailure] = useState(null);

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
      const message = INSIGHT_MESSAGES[data?.code]
        || (error.response?.status === 400 ? "Add more content to generate insights." : "AI insights are temporarily unavailable.");
      setFailure({
        message,
        excerpt: typeof data?.excerpt === "string" ? data.excerpt : "",
      });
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
      {!insights && !failure && <p className="record-note">Summarize the thread and surface next steps.</p>}
      {failure && (
        <div role="status">
          <p className="record-message">{failure.message}</p>
          {failure.excerpt && !insights && (
            <div className="record-insights">
              <Result title="Source excerpt"><p>{failure.excerpt}</p></Result>
            </div>
          )}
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
      <div className="record-actions">
        <Button size="sm" isLoading={loading} aria-busy={loading} onClick={generate}>
          {loading ? "Generating…" : failure ? "Retry" : insights ? "Regenerate" : "Generate insights"}
        </Button>
        {(insights || failure) && (
          <Button size="sm" appearance="subtle" onClick={() => { setInsights(null); setFailure(null); }}>Hide results</Button>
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
