import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRightIcon, CalendarIcon, ExclamationTriangleIcon, PlusIcon, RocketLaunchIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import { emptySprintForm, sprintError } from "../utils/sprintForm";
import { Button, EmptyState, Field, Lozenge, SectionMessage, Tabs } from "../components/atlas";
import { WorkDialog, WorkHeader, WorkSearch } from "../components/ProjectWorkspace";

const STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "planning", label: "Planned" },
  { id: "completed", label: "Completed" },
];

const dateRange = new Intl.DateTimeFormat(undefined, {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

function sprintDates(start, end) {
  const from = start ? new Date(start) : null;
  const to = end ? new Date(end) : null;
  if (!from || !to || !Number.isFinite(+from) || !Number.isFinite(+to) || from > to) return "Dates unavailable";
  return dateRange.formatRange(from, to);
}

function normalizeSprint(sprint, source = "primary") {
  if (!sprint) return null;
  return {
    id: sprint.id,
    name: sprint.name || `Sprint ${sprint.id}`,
    goal: sprint.goal || "",
    start_date: sprint.start_date,
    end_date: sprint.end_date,
    status: sprint.status === "planned" ? "planning" : sprint.status || (source === "current" ? "active" : "completed"),
    completed_count: sprint.completed_count ?? sprint.completed ?? 0,
    blocked_count: sprint.blocked_count ?? sprint.blocked ?? 0,
    decisions_made: sprint.decisions_made ?? sprint.decisions ?? 0,
    issue_count: sprint.issue_count ?? sprint.total ?? null,
    project_id: sprint.project_id ?? null,
    project_name: sprint.project_name || "",
  };
}

export default function SprintManagement() {
  const navigate = useNavigate();
  const [sprints, setSprints] = useState([]);
  const [blockers, setBlockers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [createError, setCreateError] = useState("");
  const [tab, setTab] = useState("all");
  const [filterProject, setFilterProject] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(emptySprintForm);

  useEffect(() => {
    fetchAll();
  }, []);

  const fetchAll = async () => {
    setLoading(true);
    setError("");
    try {
      const [projRes, blockersRes] = await Promise.allSettled([
        api.get("/api/agile/projects/"),
        api.get("/api/agile/blockers/"),
      ]);
      const projects = projRes.status === "fulfilled" && Array.isArray(projRes.value?.data) ? projRes.value.data : [];
      setProjects(projects);
      setProjectId((current) => projects.some((project) => String(project.id) === current)
        ? current
        : projects.length === 1 ? String(projects[0].id) : "");

      let list = [];
      try {
        const res = await api.get("/api/agile/sprints/");
        list = (Array.isArray(res.data) ? res.data : []).map((s) => normalizeSprint(s));
      } catch (err) {
        if (err?.response?.status === 404) {
          const [currentResult, historyResult] = await Promise.allSettled([
            api.get("/api/agile/current-sprint/"),
            api.get("/api/agile/sprint-history/"),
          ]);
          const current = currentResult.status === "fulfilled" && currentResult.value?.data ? normalizeSprint(currentResult.value.data, "current") : null;
          const history = historyResult.status === "fulfilled" && Array.isArray(historyResult.value?.data)
            ? historyResult.value.data.map((s) => normalizeSprint(s, "history"))
            : [];
          const merged = new Map();
          if (current?.id) merged.set(current.id, current);
          history.forEach((s) => merged.set(s.id, s));
          list = Array.from(merged.values());
        } else {
          throw err;
        }
      }
      list.sort((a, b) => new Date(b.end_date || b.start_date || 0) - new Date(a.end_date || a.start_date || 0));
      setSprints(list);

      const blockersData = blockersRes.status === "fulfilled" ? blockersRes.value?.data || [] : [];
      setBlockers(Array.isArray(blockersData) ? blockersData.filter((item) => ["active", "escalated"].includes(item.status)) : []);
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || "Failed to load sprints");
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!projectId || creating) return;
    setCreateError("");
    setCreating(true);
    try {
      await api.post(`/api/agile/projects/${projectId}/sprints/`, form);
      setShowCreate(false);
      setForm(emptySprintForm);
      await fetchAll();
    } catch (err) {
      setCreateError(sprintError(err, "Could not create the sprint."));
    } finally {
      setCreating(false);
    }
  };

  const scoped = useMemo(() => {
    const term = query.trim().toLowerCase();
    return sprints.filter((sprint) => (
      (!filterProject || String(sprint.project_id) === filterProject) &&
      [sprint.name, sprint.goal, sprint.project_name].some((value) => value.toLowerCase().includes(term))
    ));
  }, [sprints, filterProject, query]);
  const tabs = STATUS_TABS.map((tab) => ({
    ...tab, count: tab.id === "all" ? scoped.length : scoped.filter((sprint) => sprint.status === tab.id).length,
  }));
  const groups = (tab === "all" ? STATUS_TABS.slice(1) : STATUS_TABS.filter((item) => item.id === tab))
    .map((group) => ({ ...group, sprints: scoped.filter((sprint) => sprint.status === group.id) }))
    .filter((group) => group.sprints.length);
  const activeCount = sprints.filter((sprint) => sprint.status === "active").length;

  return (
    <div className="pw-page pw-sprints">
      <WorkHeader
        title="Sprint management"
        breadcrumb={[{ label: "Projects", to: "/projects" }]}
        actions={
          <Button appearance="primary" iconBefore={<PlusIcon width={16} />} onClick={() => setShowCreate(true)}>
            New sprint
          </Button>
        }
      />

      {error && <SectionMessage tone="error">
        {error} <Button appearance="link" onClick={fetchAll}>Retry</Button>
      </SectionMessage>}

      {!loading && <nav className="pw-sprint-overview" aria-label="Sprint shortcuts">
        <Link className="pw-sprint-shortcut" data-tone="active" to="/sprint">
          <span className="pw-shortcut-icon"><RocketLaunchIcon width={19} aria-hidden="true" /></span>
          <span><strong>Current sprint</strong><small>{activeCount} active across projects</small></span>
          <ArrowRightIcon width={16} aria-hidden="true" />
        </Link>
        <Link className="pw-sprint-shortcut" data-tone={blockers.length ? "attention" : "neutral"} to="/blockers">
          <span className="pw-shortcut-icon"><ExclamationTriangleIcon width={19} aria-hidden="true" /></span>
          <span><strong>Blockers</strong><small>{blockers.length} open across projects</small></span>
          <ArrowRightIcon width={16} aria-hidden="true" />
        </Link>
        <Link className="pw-sprint-shortcut" to="/sprint-history">
          <span className="pw-shortcut-icon"><CalendarIcon width={19} aria-hidden="true" /></span>
          <span><strong>Sprint history</strong><small>Review completed work</small></span>
          <ArrowRightIcon width={16} aria-hidden="true" />
        </Link>
      </nav>}

      <section className="pw-sprint-list" aria-label="Workspace sprints" aria-busy={loading}>
        <div className="pw-sprint-toolbar">
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
          <div className="pw-sprint-filters">
            <WorkSearch label="Search sprints" value={query} onChange={setQuery} />
            <select aria-label="Filter by project" className="atlas-input" value={filterProject}
              onChange={(event) => setFilterProject(event.target.value)}>
              <option value="">All projects</option>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </div>
        </div>

        {loading ? <div className="pw-sprint-loading" role="status">Loading sprints…</div>
          : groups.length ? groups.map((group) => (
            <section key={group.id} className="pw-sprint-group" aria-label={group.label}>
              <h2>{group.label}</h2>
              <ul>
                {group.sprints.map((sprint) => (
                  <li key={sprint.id}>
                    <button className="pw-sprint-row" type="button" onClick={() => navigate(`/sprints/${sprint.id}`)}>
                      <span className="pw-sprint-identity">
                        {sprint.project_name && <span className="pw-sprint-project">{sprint.project_name}</span>}
                        <strong>{sprint.name}</strong>
                        {sprint.goal && <span className="pw-sprint-goal">{sprint.goal}</span>}
                      </span>
                      <span className="pw-sprint-dates">
                        <CalendarIcon width={15} aria-hidden="true" />
                        {sprintDates(sprint.start_date, sprint.end_date)}
                      </span>
                      <span className="pw-sprint-metrics">
                        <span>
                          {sprint.issue_count == null ? `${sprint.completed_count} done` : `${sprint.completed_count} of ${sprint.issue_count} done`}
                        </span>
                        {sprint.blocked_count > 0 && <Lozenge variant="removed">{sprint.blocked_count} blocked</Lozenge>}
                        {sprint.decisions_made > 0 && <span>{sprint.decisions_made} {sprint.decisions_made === 1 ? "decision" : "decisions"}</span>}
                      </span>
                      <ArrowRightIcon className="pw-sprint-arrow" width={17} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )) : !error && (
            <EmptyState
              icon={<CalendarIcon aria-hidden="true" />}
              title={query || filterProject ? "No matching sprints" : "No sprints in this view"}
              primaryAction={query || filterProject
                ? <Button onClick={() => { setQuery(""); setFilterProject(""); }}>Clear filters</Button>
                : <Button onClick={() => setShowCreate(true)}>New sprint</Button>}
            />
          )}
      </section>

      {showCreate ? (
        <WorkDialog title="Create sprint" busy={creating} onClose={() => setShowCreate(false)}>
          <form className="pw-form" onSubmit={handleCreate}>
            {createError && <SectionMessage tone="error">{createError}</SectionMessage>}
            <Field label="Project" isRequired htmlFor="sprint-project">
              <select id="sprint-project" required className="atlas-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Choose a project</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </Field>
            <Field label="Name" isRequired htmlFor="new-sprint-name">
              <input id="new-sprint-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="atlas-input" required maxLength={100} autoFocus />
            </Field>
            <div className="pw-form-grid">
              <Field label="Start date" isRequired htmlFor="new-sprint-start">
                <input id="new-sprint-start" type="date" required value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} className="atlas-input" />
              </Field>
              <Field label="End date" isRequired htmlFor="new-sprint-end">
                <input id="new-sprint-end" type="date" required min={form.start_date || undefined} value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} className="atlas-input" />
              </Field>
            </div>
            <Field label="Goal" htmlFor="new-sprint-goal">
              <textarea id="new-sprint-goal" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} className="atlas-input" rows={3} />
            </Field>
            <div className="pw-form-footer">
              <Button type="button" appearance="subtle" isDisabled={creating} onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button type="submit" appearance="primary" isDisabled={creating || !projectId || !form.name.trim()}>{creating ? "Creating…" : "Create"}</Button>
            </div>
          </form>
        </WorkDialog>
      ) : null}
    </div>
  );
}
