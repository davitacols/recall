import RecordPageHeader from "../components/RecordPageHeader";
import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ChartBarIcon,
  ChatBubbleLeftRightIcon,
  CodeBracketIcon,
  DocumentCheckIcon,
  FolderIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import {
  Avatar,
  Button,
  EmptyState,
  Lozenge,
  SectionMessage,
  Tabs,
} from "../components/atlas";

const STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "proposed", label: "Proposed" },
  { id: "under_review", label: "Under review" },
  { id: "approved", label: "Approved" },
  { id: "implemented", label: "Implemented" },
];

function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function stripHtml(value) {
  if (!value) return "";
  return String(value).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function statusToVariant(status) {
  const s = String(status || "").toLowerCase();
  if (s === "proposed") return "new";
  if (s === "under_review") return "inprogress";
  if (s === "approved") return "success";
  if (s === "implemented") return "success";
  if (s === "rejected" || s === "cancelled") return "removed";
  return "default";
}

export default function Decisions() {
  const navigate = useNavigate();
  const location = useLocation();
  const [missingOnly, setMissingOnly] = useState(false);
  const [decisions, setDecisions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("recent");

  useEffect(() => {
    let mounted = true;
    api.get("/api/decisions/")
      .then((res) => {
        if (!mounted) return;
        const data = res.data?.data || res.data?.results || res.data || [];
        setDecisions(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.response?.data?.detail || err?.message || "Failed to load decisions");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const nextStatus = params.get("status");
    if (nextStatus && STATUS_TABS.some((t) => t.id === nextStatus)) setTab(nextStatus);
    const nextQuery = params.get("q") || "";
    if (nextQuery) setSearch(nextQuery);
    // Arriving from the sidebar meter, which used to be a number you could
    // only look at.
    setMissingOnly(params.get("missing") === "why");
  }, [location.search]);

  const visible = useMemo(() => {
    let list = decisions;
    if (missingOnly) list = list.filter((d) => !d.has_rationale);
    if (tab !== "all") list = list.filter((d) => (d.status || "").toLowerCase() === tab);
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((d) => {
        const hay = `${d.title || ""} ${d.summary || ""} ${d.rationale || ""}`.toLowerCase();
        return hay.includes(q);
      });
    }
    if (sort === "recent") list = [...list].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    if (sort === "oldest") list = [...list].sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
    if (sort === "title") list = [...list].sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));
    return list;
  }, [decisions, tab, search, sort, missingOnly]);

  const tabs = STATUS_TABS.map((t) => ({
    id: t.id,
    label: t.label,
    count: t.id === "all" ? decisions.length : decisions.filter((d) => (d.status || "").toLowerCase() === t.id).length,
  }));

  return (
    <div className="memory-page memory-page--decisions">
      <RecordPageHeader
        breadcrumb={[{ label: "Knoledgr", to: "/" }, { label: "Decisions" }]}
        title="Decisions"
        subtitle="Review what your team decided and the reasoning behind it."
        actions={
          <>
            <Button
              appearance="subtle"
              iconBefore={<ChartBarIcon style={{ width: 14, height: 14 }} />}
              onClick={() => navigate("/decisions/intelligence")}
              title="Workspace scorecard: predicted outcomes vs. reality"
            >
              Intelligence
            </Button>
            <Button appearance="subtle" iconBefore={<SparklesIcon style={{ width: 14, height: 14 }} />} onClick={() => navigate("/decision-proposals")}>
              Proposed decisions
            </Button>
            <Button appearance="subtle" onClick={() => navigate("/proposals")}>
              Review drafts
            </Button>
            <Button
              appearance="primary"
              iconBefore={<PlusIcon style={{ width: 14, height: 14 }} />}
              onClick={() => navigate("/decisions/new")}
            >
              New decision
            </Button>
          </>
        }
        tabs={<Tabs tabs={tabs} value={tab} onChange={setTab} />}
      />

      <div className="memory-toolbar">
        <div className="memory-search">
          <MagnifyingGlassIcon aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search decisions"
            className="atlas-input"
            aria-label="Search decisions"
          />
        </div>
        <label className="memory-sort">Sort
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="atlas-input">
          <option value="recent">Most recent</option>
          <option value="oldest">Oldest first</option>
          <option value="title">Title (A–Z)</option>
        </select>
        </label>
      </div>

      {error ? <SectionMessage tone="error" style={{ marginBottom: 16 }}>{error}</SectionMessage> : null}

      {/* Filtered views must announce themselves. A list quietly showing a
          subset looks like missing data, and the reader has no way to tell
          the difference. */}
      {missingOnly ? (
        <SectionMessage tone="warning" style={{ marginBottom: 16 }}>
          Showing decisions without a recorded rationale.{" "}
          <Link to="/decisions">Show all decisions</Link>
        </SectionMessage>
      ) : null}

      {loading ? (
        <SkeletonTable />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<DocumentCheckIcon style={{ width: "100%", height: "100%" }} />}
          title={search.trim() ? "No matching decisions" : tab === "all" ? "No decisions yet" : "No decisions in this state"}
          description="A decision here records the reasoning behind a choice, so the next person does not have to guess at it."
          primaryAction={<Button appearance="primary" onClick={() => navigate("/decisions/new")}>New decision</Button>}
        />
      ) : (
        <ul className="memory-list">
          {visible.map((d) => (
            <li key={d.id}>
              <div className="memory-list-top">
                <Link to={`/decisions/${d.id}`} className="memory-title-link">
                  <span className="memory-list-ref">DEC-{d.id}</span>
                  {d.title || "Untitled decision"}
                </Link>
                <Lozenge variant={statusToVariant(d.status)}>
                  {(d.status || "proposed").replace(/_/g, " ")}
                </Lozenge>
              </div>

              {/* The why is the body. It was previously searchable and never
                  rendered, which is how a record reaches 44% with nobody
                  noticing: a gap nobody can see is a gap nobody fills. */}
              {d.has_rationale ? (
                <p className="memory-list-copy">{d.rationale}</p>
              ) : (
                <div style={whyMissing}>
                  <span>No rationale recorded.</span>
                  <Button
                    appearance="subtle"
                    size="sm"
                    onClick={() => navigate(`/decisions/${d.id}?focus=rationale`)}
                  >
                    Add rationale
                  </Button>
                </div>
              )}

              <div className="memory-list-meta">
                {d.pull_request_count ? (
                  <Link to={`/decisions/${d.id}#code`} style={metaLink}>
                    <CodeBracketIcon style={metaIcon} />
                    {d.pull_request_count} pull request{d.pull_request_count === 1 ? "" : "s"}
                  </Link>
                ) : null}

                {d.conversation_id ? (
                  <Link to={`/conversations/${d.conversation_id}`} style={metaLink}>
                    <ChatBubbleLeftRightIcon style={metaIcon} />
                    Source discussion
                  </Link>
                ) : null}

                {d.project_name ? (
                  <span style={metaMuted}>
                    <FolderIcon style={metaIcon} />
                    {d.project_name}
                  </span>
                ) : null}

                <span style={{ flex: 1 }} />

                <span style={metaMuted}>
                  <Avatar size="sm" name={d.decision_maker_name || d.owner_name || "—"} />
                  {d.decision_maker_name || d.owner_name || "Unattributed"}
                </span>
                <span style={metaMuted}>
                  {formatDate(d.decided_at || d.updated_at || d.created_at)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SkeletonTable() {
  return (
    <div style={tableWrap}>
      <div style={{ padding: 12 }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} style={{ height: 36, background: "var(--n20)", borderRadius: 3, marginBottom: 6 }} />
        ))}
      </div>
    </div>
  );
}

const tableWrap = { background: "var(--app-surface)", border: "1px solid var(--app-border)", borderRadius: 10, overflow: "hidden" };

const whyMissing = { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "8px 0 0", padding: "8px 10px", borderRadius: 8, border: "1px dashed var(--app-border-strong, var(--app-border))", fontSize: 13, color: "var(--app-muted)" };
const metaLink = { display: "inline-flex", alignItems: "center", gap: 5, color: "var(--app-muted)", textDecoration: "none" };
const metaMuted = { display: "inline-flex", alignItems: "center", gap: 5, color: "var(--app-muted)" };
const metaIcon = { width: 13, height: 13 };
