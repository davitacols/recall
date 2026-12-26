import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ExclamationTriangleIcon,
  PlusIcon,
  RocketLaunchIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import { ProjectNavigation, WorkDialog, WorkHeader, WorkIssueList, WorkStats } from "../components/ProjectWorkspace";
import {
  Button,
  EmptyState,
  Field,
  Lozenge,
  SectionMessage,
} from "../components/atlas";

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
  const diff = Math.ceil((e - Date.now()) / (1000 * 60 * 60 * 24));
  return diff;
}

export default function CurrentSprint() {
  const [sprint, setSprint] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [blockers, setBlockers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showBlocker, setShowBlocker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", type: "blocker" });

  const fetchSprint = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/api/agile/current-sprint/", { params: projectId ? { project_id: projectId } : {} });
      const current = res.data;
      setSprint(current);
      if (current?.id) {
        const blockersRes = await api.get(`/api/agile/blockers/?sprint_id=${current.id}`).catch(() => ({ data: [] }));
        setBlockers(Array.isArray(blockersRes.data) ? blockersRes.data : blockersRes.data?.results || []);
      } else {
        setBlockers([]);
      }
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || "Failed to load sprint");
      setSprint(null);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    let mounted = true;
    api.get("/api/agile/projects/").then(({ data }) => {
      if (mounted) setProjects(Array.isArray(data) ? data : data?.results || []);
    }).catch(() => { if (mounted) setError("Could not load projects."); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    fetchSprint();
  }, [fetchSprint]);

  const handleAddBlocker = async (e) => {
    e.preventDefault();
    if (!sprint?.id) return;
    setSubmitting(true);
    try {
      await api.post("/api/agile/blockers/", {
        sprint_id: sprint.id,
        title: form.title,
        description: form.description,
        type: form.type,
      });
      setShowBlocker(false);
      setForm({ title: "", description: "", type: "blocker" });
      await fetchSprint();
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || "Failed to add blocker");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div style={{ padding: 32, color: "var(--app-muted)" }}>Loading sprint…</div>;
  }

  const projectPicker = (
    <label className="pw-field">Project
      <select className="atlas-input" value={projectId || sprint?.project_id || ""} onChange={(event) => setProjectId(event.target.value)}>
        <option value="">Latest active sprint</option>
        {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
    </label>
  );

  if (!sprint) {
    return (
      <div className="pw-page">
        <WorkHeader title="Current sprint" breadcrumb={[{ label: "Sprint history", to: "/sprint-history" }]} />
        {projectPicker}
        {error && <SectionMessage tone="error">{error}</SectionMessage>}
        <EmptyState
          icon={<RocketLaunchIcon style={{ width: "100%", height: "100%" }} />}
          title="No active sprint"
          description="Plan a sprint to start tracking delivery rhythm."
          primaryAction={<Link className="atlas-btn atlas-btn--primary" to="/sprint-management">Plan a sprint</Link>}
        />
      </div>
    );
  }

  const remaining = daysLeft(sprint.end_date);
  const issues = sprint.issues || [];
  const done = issues.filter((i) => ["done", "closed", "resolved"].includes(String(i.status || "").toLowerCase())).length;
  const inProgress = issues.filter((i) => ["in_progress", "in_review", "testing"].includes(String(i.status || "").toLowerCase())).length;
  const todo = issues.length - done - inProgress;
  const percent = issues.length ? Math.round((done / issues.length) * 100) : 0;

  return (
    <div className="pw-page">
      <WorkHeader title={sprint.name || "Current sprint"} description={sprint.goal}
        breadcrumb={[
          { label: "Sprint history", to: "/sprint-history" },
          ...(sprint.project_id ? [{ label: sprint.project_name || "Project", to: `/projects/${sprint.project_id}?tab=sprints` }] : []),
        ]}
        meta={<Lozenge variant="inprogress">Active</Lozenge>}
        actions={<Button appearance="primary" iconBefore={<PlusIcon width={16} />} onClick={() => setShowBlocker(true)}>Report blocker</Button>}
      />
      {projectPicker}
      {sprint.project_id && <ProjectNavigation projectId={sprint.project_id} />}
      {error && <SectionMessage tone="error">{error}</SectionMessage>}
      <div style={{ marginTop: 14 }}>
        <WorkStats items={[["To do", todo], ["In progress", inProgress], ["Done", done], ["Days left", remaining ?? "—"], ["Progress", `${percent}%`]]} />
      </div>
      <div style={progressTrack}>
        <div style={{ ...progressFill, width: `${percent}%` }} />
      </div>
      <div style={{ marginTop: 4, display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--app-muted)" }}>
        <span>{formatDate(sprint.start_date)}</span>
        <span>{formatDate(sprint.end_date)}</span>
      </div>

      {blockers.length > 0 ? (
        <SectionMessage
          tone="warning"
          title={`${blockers.length} active blocker${blockers.length === 1 ? "" : "s"}`}
          style={{ marginTop: 16 }}
        >
          {blockers.slice(0, 3).map((b) => (
            <div key={b.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 4 }}>
              <ExclamationTriangleIcon style={{ width: 14, height: 14, color: "var(--y500)", flexShrink: 0, marginTop: 2 }} />
              <span style={{ fontSize: 13 }}>
                <strong>{b.title}</strong>
                {b.description ? <span style={{ color: "var(--app-muted)" }}> — {b.description}</span> : null}
              </span>
            </div>
          ))}
        </SectionMessage>
      ) : null}

      <h2 style={sectionHeading}>Issues in this sprint</h2>
      <div className="pw-panel"><WorkIssueList issues={issues} empty="No issues in this sprint." /></div>

      {showBlocker ? (
        <WorkDialog busy={submitting} title="Report blocker" onClose={() => setShowBlocker(false)}>
          <form onSubmit={handleAddBlocker} className="pw-form">
            <Field label="Title" isRequired htmlFor="currentsprint-field-1">
              <input id="currentsprint-field-1" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="atlas-input" required autoFocus />
            </Field>
            <Field label="Description" htmlFor="currentsprint-field-2">
              <textarea id="currentsprint-field-2" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="atlas-input" rows={4} />
            </Field>
            <Field label="Type" htmlFor="currentsprint-field-3">
              <select id="currentsprint-field-3" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="atlas-input">
                <option value="blocker">Blocker</option>
                <option value="risk">Risk</option>
                <option value="dependency">Dependency</option>
              </select>
            </Field>
            <div className="pw-form-footer">
              <Button type="button" appearance="subtle" onClick={() => setShowBlocker(false)}>Cancel</Button>
              <Button type="submit" appearance="primary" isDisabled={submitting || !form.title.trim()}>{submitting ? "Saving…" : "Report"}</Button>
            </div>
          </form>
        </WorkDialog>
      ) : null}
    </div>
  );
}

const progressTrack = {
  marginTop: 16,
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

const sectionHeading = {
  margin: "32px 0 8px",
  fontSize: 16,
  fontWeight: 600,
  color: "var(--app-text)",
};
