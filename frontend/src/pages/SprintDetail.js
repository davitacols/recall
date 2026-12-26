import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  CalendarIcon,
  ExclamationTriangleIcon,
  PlusIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import { sprintError } from "../utils/sprintForm";
import {
  Button,
  EmptyState,
  Field,
  Lozenge,
  SectionMessage,
  Tabs,
} from "../components/atlas";
import { ProjectNavigation, WorkDialog, WorkHeader, WorkIssueList } from "../components/ProjectWorkspace";
import { useAgentContextHint } from "../components/AgentDock";

function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function daysLeft(end) {
  if (!end) return null;
  const e = new Date(end);
  if (isNaN(e.getTime())) return null;
  return Math.ceil((e - Date.now()) / 86400000);
}

function statusVariant(s) {
  const v = String(s || "").toLowerCase();
  if (v === "active") return "inprogress";
  if (v === "completed") return "success";
  return "default";
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "issues", label: "Issues" },
  { id: "blockers", label: "Blockers" },
  { id: "autopilot", label: "Autopilot" },
];

export default function SprintDetail() {
  const { id } = useParams();
  const [sprint, setSprint] = useState(null);
  const [autopilot, setAutopilot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [blockers, setBlockers] = useState([]);
  const [blockerError, setBlockerError] = useState("");
  const [sprintDraft, setSprintDraft] = useState(null);
  const [editError, setEditError] = useState("");
  const [savingSprint, setSavingSprint] = useState(false);
  const [resolvingId, setResolvingId] = useState(null);
  const [tab, setTab] = useState("overview");
  const [showBlocker, setShowBlocker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [blockerForm, setBlockerForm] = useState({ title: "", description: "", type: "technical" });

  // Frame the global agent dock around this sprint.
  useAgentContextHint(
    sprint
      ? {
          kind: "sprint",
          label: `Sprint · ${sprint.name || `#${id}`}`,
          goalPrefix: `Review sprint "${sprint.name || `#${id}`}" and tell me what's at risk. `,
          profile_slug: "sprint-coach",
        }
      : null
  );

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const fetchData = async () => {
    setLoading(true);
    setError("");
    try {
      const [sprintRes, autopilotRes, blockerRes] = await Promise.allSettled([
        api.get(`/api/agile/sprints/${id}/detail/`),
        api.get(`/api/agile/sprints/${id}/autopilot/`),
        api.get("/api/agile/blockers/", { params: { sprint_id: id } }),
      ]);
      if (sprintRes.status === "fulfilled") {
        setSprint(sprintRes.value.data?.data || sprintRes.value.data);
      } else {
        setSprint(null);
        setError(sprintError(sprintRes.reason, "Failed to load sprint"));
      }
      setAutopilot(autopilotRes.status === "fulfilled" ? autopilotRes.value.data : null);
      if (blockerRes.status === "fulfilled") {
        setBlockers(blockerRes.value.data);
        setBlockerError("");
      } else {
        setBlockers([]);
        setBlockerError(sprintError(blockerRes.reason, "Could not load sprint blockers."));
      }
    } catch (err) {
      setError(err?.message || "Failed to load sprint");
    } finally {
      setLoading(false);
    }
  };

  const saveSprint = async (changes) => {
    setError("");
    setEditError("");
    setSavingSprint(true);
    try {
      await api.patch(`/api/agile/sprints/${id}/detail/`, changes);
      setSprintDraft(null);
      await fetchData();
    } catch (err) {
      (sprintDraft ? setEditError : setError)(sprintError(err, "Could not save the sprint."));
    } finally {
      setSavingSprint(false);
    }
  };

  const resolveBlocker = async (blockerId) => {
    setError("");
    setResolvingId(blockerId);
    try {
      await api.post(`/api/agile/blockers/${blockerId}/resolve/`);
      await fetchData();
    } catch (err) {
      setError(sprintError(err, "Could not resolve the blocker."));
    } finally {
      setResolvingId(null);
    }
  };

  const handleAddBlocker = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await api.post("/api/agile/blockers/", {
        sprint_id: id,
        title: blockerForm.title,
        description: blockerForm.description,
        type: blockerForm.type,
      });
      setShowBlocker(false);
      setBlockerForm({ title: "", description: "", type: "technical" });
      await fetchData();
    } catch (err) {
      setError(sprintError(err, "Could not add the blocker."));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div style={{ padding: 32, color: "var(--app-muted)" }}>Loading sprint…</div>;
  if (!sprint) {
    return (
      <div style={{ padding: 32 }}>
        <SectionMessage tone="error" title="Sprint not found">{error || "We couldn't find that sprint."}</SectionMessage>
      </div>
    );
  }

  const issues = sprint.issues || [];
  const isPlanned = ["planning", "planned"].includes(sprint.status);
  const done = issues.filter((i) => ["done", "closed", "resolved"].includes(String(i.status || "").toLowerCase())).length;
  const inProgress = issues.filter((i) => ["in_progress", "in_review", "testing"].includes(String(i.status || "").toLowerCase())).length;
  const todo = issues.length - done - inProgress;
  const percent = issues.length ? Math.round((done / issues.length) * 100) : 0;
  const remaining = daysLeft(sprint.end_date);

  return (
    <div className="pw-page">
      <WorkHeader title={sprint.name || "Sprint"} description={sprint.goal}
        breadcrumb={[
          { label: "Projects", to: "/projects" },
          { label: sprint.project_name || "Sprints", to: sprint.project_id ? `/projects/${sprint.project_id}?tab=sprints` : "/sprint-history" },
        ]}
        meta={<Lozenge variant={statusVariant(sprint.status)}>{sprint.status || "planned"}</Lozenge>}
        actions={<>
          {sprint.can_edit && <>
            <Button onClick={() => {
              setEditError("");
              setSprintDraft({ name: sprint.name, goal: sprint.goal || "", start_date: sprint.start_date, end_date: sprint.end_date });
            }}>Edit sprint</Button>
            {(isPlanned || sprint.status === "active") && (
              <Button appearance="primary" isDisabled={savingSprint}
                onClick={() => saveSprint({ status: isPlanned ? "active" : "completed" })}>
                {isPlanned ? "Start sprint" : "Complete sprint"}
              </Button>
            )}
          </>}
          <Button iconBefore={<PlusIcon width={16} />} onClick={() => { setError(""); setShowBlocker(true); }}>Report blocker</Button>
        </>} />
      {sprint.project_id && <ProjectNavigation projectId={sprint.project_id} />}
      <div className="pw-tabs" style={{ marginTop: 12 }}>
        <Tabs tabs={TABS.map((t) => ({ ...t, count: t.id === "issues" ? issues.length : t.id === "blockers" ? blockers.length : undefined }))} value={tab} onChange={setTab} />
      </div>

      {error ? <SectionMessage tone="error" style={{ marginTop: 16 }}>{error}</SectionMessage> : null}

      {tab === "overview" ? (
        <Overview
          sprint={sprint}
          stats={{ todo, inProgress, done, total: issues.length, percent, remaining }}
          blockers={blockers}
        />
      ) : null}

      {tab === "issues" ? <IssueList issues={issues} /> : null}

      {tab === "blockers" ? (
        blockerError ? <SectionMessage tone="error">{blockerError}</SectionMessage> :
          <BlockerList blockers={blockers} onAdd={() => { setError(""); setShowBlocker(true); }}
            onResolve={sprint.can_edit ? resolveBlocker : null} resolvingId={resolvingId} />
      ) : null}

      {tab === "autopilot" ? <AutopilotView autopilot={autopilot} /> : null}

      {sprintDraft && (
        <WorkDialog busy={savingSprint} title="Edit sprint" onClose={() => setSprintDraft(null)}>
          <form className="pw-form" onSubmit={(event) => { event.preventDefault(); saveSprint(sprintDraft); }}>
            {editError && <SectionMessage tone="error">{editError}</SectionMessage>}
            <Field label="Name" htmlFor="edit-sprint-name" isRequired>
              <input id="edit-sprint-name" className="atlas-input" required maxLength={100} value={sprintDraft.name} onChange={(e) => setSprintDraft({ ...sprintDraft, name: e.target.value })} />
            </Field>
            <Field label="Start date" htmlFor="edit-sprint-start" isRequired>
              <input id="edit-sprint-start" className="atlas-input" type="date" required value={sprintDraft.start_date} onChange={(e) => setSprintDraft({ ...sprintDraft, start_date: e.target.value })} />
            </Field>
            <Field label="End date" htmlFor="edit-sprint-end" isRequired>
              <input id="edit-sprint-end" className="atlas-input" type="date" required min={sprintDraft.start_date} value={sprintDraft.end_date} onChange={(e) => setSprintDraft({ ...sprintDraft, end_date: e.target.value })} />
            </Field>
            <Field label="Goal" htmlFor="edit-sprint-goal">
              <textarea id="edit-sprint-goal" className="atlas-input" rows={3} value={sprintDraft.goal} onChange={(e) => setSprintDraft({ ...sprintDraft, goal: e.target.value })} />
            </Field>
            <div className="pw-form-footer">
              <Button type="button" onClick={() => setSprintDraft(null)}>Cancel</Button>
              <Button type="submit" appearance="primary" isDisabled={savingSprint || !sprintDraft.name.trim()}>Save changes</Button>
            </div>
          </form>
        </WorkDialog>
      )}

      {showBlocker ? (
        <WorkDialog busy={submitting} title="Report blocker" onClose={() => setShowBlocker(false)}>
          <form onSubmit={handleAddBlocker} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {error && <SectionMessage tone="error">{error}</SectionMessage>}
            <Field label="Title" isRequired htmlFor="sprintdetail-field-1">
              <input id="sprintdetail-field-1" value={blockerForm.title} onChange={(e) => setBlockerForm({ ...blockerForm, title: e.target.value })} className="atlas-input" required autoFocus />
            </Field>
            <Field label="Description" htmlFor="sprintdetail-field-2">
              <textarea id="sprintdetail-field-2" value={blockerForm.description} onChange={(e) => setBlockerForm({ ...blockerForm, description: e.target.value })} className="atlas-input" rows={3} />
            </Field>
            <Field label="Type" htmlFor="sprintdetail-field-3">
              <select id="sprintdetail-field-3" value={blockerForm.type} onChange={(e) => setBlockerForm({ ...blockerForm, type: e.target.value })} className="atlas-input">
                <option value="technical">Technical</option>
                <option value="external">External</option>
                <option value="dependency">Dependency</option>
              </select>
            </Field>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
              <Button type="button" appearance="subtle" onClick={() => setShowBlocker(false)}>Cancel</Button>
              <Button type="submit" appearance="primary" isDisabled={submitting || !blockerForm.title.trim()}>
                {submitting ? "Saving…" : "Report"}
              </Button>
            </div>
          </form>
        </WorkDialog>
      ) : null}
    </div>
  );
}

function Overview({ sprint, stats, blockers }) {
  return (
    <div className="pw-split" style={{ marginTop: 14 }}>
      <section>
        <div className="pw-stats">
          <Stat label="To do" value={stats.todo} />
          <Stat label="In progress" value={stats.inProgress} tone="b" />
          <Stat label="Done" value={stats.done} tone="g" />
          <Stat label="Days left" value={stats.remaining ?? "—"} />
          <Stat label="Progress" value={`${stats.percent}%`} />
        </div>
        <div style={progressTrack}>
          <div style={{ ...progressFill, width: `${stats.percent}%` }} />
        </div>
        <div style={{ marginTop: 4, display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--app-muted)" }}>
          <span>{formatDate(sprint.start_date)}</span>
          <span>{formatDate(sprint.end_date)}</span>
        </div>

        {blockers.length > 0 ? (
          <SectionMessage tone="warning" title={`${blockers.length} active blocker${blockers.length === 1 ? "" : "s"}`} style={{ marginTop: 16 }}>
            {blockers.slice(0, 3).map((b) => (
              <div key={b.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 4 }}>
                <ExclamationTriangleIcon style={{ width: 14, height: 14, color: "var(--y500)", flexShrink: 0, marginTop: 2 }} />
                <span style={{ fontSize: 13 }}><strong>{b.title}</strong>{b.description ? <span style={{ color: "var(--app-muted)" }}> — {b.description}</span> : null}</span>
              </div>
            ))}
          </SectionMessage>
        ) : null}
      </section>

      <aside style={sidePanel}>
        <h3 style={panelTitle}>Details</h3>
        <DetailRow label="Status" value={<Lozenge variant={statusVariant(sprint.status)}>{sprint.status || "planned"}</Lozenge>} />
        <DetailRow label="Start" value={<span style={{ fontSize: 13 }}>{formatDate(sprint.start_date)}</span>} />
        <DetailRow label="End" value={<span style={{ fontSize: 13 }}>{formatDate(sprint.end_date)}</span>} />
        {sprint.project_name ? <DetailRow label="Project" value={<Link to={sprint.project_id ? `/projects/${sprint.project_id}` : "/projects"} style={{ color: "var(--app-link)", fontSize: 13 }}>{sprint.project_name}</Link>} /> : null}
        {sprint.team_health ? <DetailRow label="Team health" value={<Lozenge variant={sprint.team_health === "healthy" ? "success" : sprint.team_health === "at_risk" ? "moved" : "removed"}>{sprint.team_health}</Lozenge>} /> : null}
      </aside>
    </div>
  );
}

function IssueList({ issues }) {
  return <div className="pw-panel" style={{ marginTop: 12 }}><WorkIssueList issues={issues} empty="No issues in this sprint." /></div>;
}

function BlockerList({ blockers, onAdd, onResolve, resolvingId }) {
  if (blockers.length === 0) {
    return (
      <EmptyState
        icon={<ExclamationTriangleIcon style={{ width: "100%", height: "100%" }} />}
        title="No active blockers"
        description="The sprint is moving without reported blockers."
        primaryAction={<Button appearance="primary" onClick={onAdd}>Report blocker</Button>}
      />
    );
  }
  return (
    <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
      {blockers.map((b) => (
        <div key={b.id} style={{ display: "flex", gap: 12, padding: 16, background: "var(--app-surface)", border: "1px solid var(--app-border)", borderRadius: 12 }}>
          <ExclamationTriangleIcon style={{ width: 20, height: 20, color: "var(--y500)", flexShrink: 0, marginTop: 2 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <p style={{ margin: 0, fontWeight: 600 }}>{b.title}</p>
              <Lozenge variant="removed">{b.type || "blocker"}</Lozenge>
            </div>
            {b.description ? <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--app-muted)" }}>{b.description}</p> : null}
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--app-muted)" }}>Reported {formatDate(b.created_at)}</p>
            {onResolve && <Button isDisabled={resolvingId !== null} onClick={() => onResolve(b.id)}>{resolvingId === b.id ? "Resolving…" : "Resolve"}</Button>}
          </div>
        </div>
      ))}
    </div>
  );
}

function AutopilotView({ autopilot }) {
  if (!autopilot) {
    return (
      <EmptyState
        icon={<SparklesIcon style={{ width: "100%", height: "100%" }} />}
        title="Autopilot not available"
        description="The autopilot service didn't return suggestions for this sprint."
      />
    );
  }
  const suggestions = autopilot?.suggestions || autopilot?.actions || [];
  return (
    <div style={{ marginTop: 16, background: "var(--app-surface)", border: "1px solid var(--app-border)", borderRadius: 12, padding: 24 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
        <SparklesIcon style={{ width: 20, height: 20, color: "var(--p400)" }} />
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 500 }}>Autopilot suggestions</h2>
      </div>
      {suggestions.length === 0 ? (
        <p style={{ color: "var(--app-muted)", fontSize: 13 }}>No suggestions right now.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          {suggestions.map((s, i) => (
            <li key={s.id || i} style={{ padding: 12, border: "1px solid var(--app-border)", borderRadius: 12 }}>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{s.title || s.label || s.action}</p>
              {s.description ? <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--app-muted)" }}>{s.description}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value, tone }) {
  const color = tone === "b" ? "var(--b400)" : tone === "g" ? "var(--g400)" : "var(--app-text)";
  return (
    <div style={statCard}>
      <p style={{ margin: 0, fontSize: 11, color: "var(--app-muted)", textTransform: "uppercase", letterSpacing: "0.04em", fontWeight: 700 }}>{label}</p>
      <p style={{ margin: "4px 0 0", fontSize: 22, fontWeight: 500, color }}>{value}</p>
    </div>
  );
}

function DetailRow({ label, value }) {
  return (
    <div className="pw-detail-row">
      <span style={{ fontSize: 12, color: "var(--app-muted)" }}>{label}</span>
      <div>{value}</div>
    </div>
  );
}

const statCard = {
  background: "var(--app-surface)",
  border: "1px solid var(--app-border)",
  borderRadius: 12,
  padding: 16,
};

const progressTrack = {
  height: 6,
  background: "var(--n30)",
  borderRadius: 999,
  overflow: "hidden",
};

const progressFill = {
  height: "100%",
  background: "linear-gradient(90deg, var(--b400), var(--g400))",
  transition: "width 240ms cubic-bezier(0.2, 0, 0, 1)",
};

const sidePanel = {
  background: "var(--app-surface-alt)",
  border: "1px solid var(--app-border)",
  borderRadius: 12,
  padding: 16,
};

const panelTitle = {
  margin: "0 0 8px",
  fontSize: 11,
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  color: "var(--app-muted)",
};
