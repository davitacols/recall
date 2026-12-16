import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowPathIcon,
  ArrowTopRightOnSquareIcon,
  BoltIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
  LinkIcon,
  PuzzlePieceIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import { useToast } from "../components/Toast";
import { PageHeader, Button, SectionMessage } from "../components/atlas";
import "./GitHubIntegration.css";

const INSTALL_URL_ENDPOINT = "/api/integrations/github/app/install-url/";
const INSTALLATION_ENDPOINT = "/api/integrations/github/app/";
const REPOS_ENDPOINT = "/api/integrations/github/app/repos/";

// Sentinel value for the dropdown row that starts a new project.
const NEW_PROJECT = "__new__";
const RESYNC_ENDPOINT = "/api/integrations/github/app/resync/";

function GitHubGlyph({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56l-.01-2c-3.2.7-3.87-1.54-3.87-1.54-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.12 3.05.74.81 1.18 1.83 1.18 3.09 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14l-.01 3.17c0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

function relTime(value) {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  const sec = Math.max(1, Math.round((Date.now() - d.getTime()) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default function GitHubIntegration() {
  const toast = useToast?.() || { addToast: () => {} };
  const navigate = useNavigate();
  const [installation, setInstallation] = useState(null);
  const [repos, setRepos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [installing, setInstalling] = useState(false);
  const [resyncing, setResyncing] = useState(false);
  const [filter, setFilter] = useState("");
  // Other workspaces this person belongs to. Empty for most users, which
  // is why the control below only appears when there is somewhere to move to.
  const [workspaces, setWorkspaces] = useState([]);
  // Projects in this workspace a repo can be the code for.
  const [projects, setProjects] = useState([]);
  const [creatingFor, setCreatingFor] = useState(null);
  const [newProjectName, setNewProjectName] = useState("");
  const [imports, setImports] = useState({});

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get(REPOS_ENDPOINT);
      const inst = data?.github_app;
      setInstallation(inst && inst.connected ? inst : null);
      setRepos(Array.isArray(data?.results) ? data.results : []);
      setWorkspaces(Array.isArray(data?.available_workspaces) ? data.available_workspaces : []);
      setProjects(Array.isArray(data?.available_projects) ? data.available_projects : []);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Could not load GitHub integration");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleConnect = async () => {
    setInstalling(true);
    try {
      const { data } = await api.get(INSTALL_URL_ENDPOINT);
      if (data?.install_url) {
        // Full-page redirect — GitHub will bounce back to our setup URL.
        window.location.href = data.install_url;
      } else {
        toast.addToast?.("GitHub App is not configured for this deployment.", "error");
      }
    } catch (err) {
      const status = err?.response?.status;
      if (status === 503) {
        toast.addToast?.(
          "The GitHub App is not configured on this deployment yet. Ask the workspace admin to set GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_APP_PRIVATE_KEY, and GITHUB_APP_WEBHOOK_SECRET.",
          "error"
        );
      } else {
        toast.addToast?.(err?.response?.data?.error || "Could not start GitHub install", "error");
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm("Disconnect the GitHub App from this workspace? Linked PRs stay in the audit, but new events will stop arriving.")) return;
    try {
      const { data } = await api.delete(INSTALLATION_ENDPOINT);
      setInstallation(null);
      setRepos([]);
      toast.addToast?.(data?.message || "GitHub App disconnected", "success");
    } catch (err) {
      toast.addToast?.(err?.response?.data?.error || "Could not disconnect", "error");
    }
  };

  const handleResync = async () => {
    setResyncing(true);
    try {
      const { data } = await api.post(RESYNC_ENDPOINT);
      setRepos(Array.isArray(data?.results) ? data.results : []);
      toast.addToast?.(data?.message || "Repos synced", "success");
    } catch (err) {
      toast.addToast?.(err?.response?.data?.error || "Resync failed", "error");
    } finally {
      setResyncing(false);
    }
  };

  // One repo, one project. Setting it here is what makes attribution
  // automatic afterwards: a decision reached through this repo inherits the
  // project without anyone remembering to say so.
  const setProject = async (repo, projectId) => {
    // The dropdown doubles as the way in to creating one. A project here is
    // just the namespace the record hangs off, so the only thing worth asking
    // for is its name.
    if (projectId === NEW_PROJECT) {
      setCreatingFor(repo.id);
      setNewProjectName("");
      return;
    }
    const previous = repo.project_id ?? null;
    const next = projectId === "" ? null : Number(projectId);
    setRepos((prev) =>
      prev.map((r) => (r.id === repo.id ? { ...r, project_id: next } : r))
    );
    try {
      const { data } = await api.patch(`${REPOS_ENDPOINT}${repo.id}/project/`, {
        project_id: next,
      });
      setRepos((prev) => prev.map((r) => (r.id === repo.id ? { ...r, ...data } : r)));
    } catch (err) {
      // Put the old value back rather than leaving the row showing a change
      // that did not happen — a 409 here means another repo already holds it.
      setRepos((prev) =>
        prev.map((r) => (r.id === repo.id ? { ...r, project_id: previous } : r))
      );
      setError(
        err?.response?.data?.error || err?.message || "Could not set the project"
      );
    }
  };

  // Create and assign in one call. Two round trips would leave a project
  // stranded in the workspace if the second failed, and a stranded project is
  // indistinguishable from one somebody meant to keep.
  const createProject = async (repo) => {
    const name = newProjectName.trim();
    if (!name) return;
    try {
      const { data } = await api.patch(`${REPOS_ENDPOINT}${repo.id}/project/`, {
        project_name: name,
      });
      setRepos((prev) => prev.map((r) => (r.id === repo.id ? { ...r, ...data } : r)));
      if (data?.project_id) {
        setProjects((prev) =>
          prev.some((p) => p.id === data.project_id)
            ? prev
            : [...prev, { id: data.project_id, name: data.project_name || name }]
        );
      }
      setCreatingFor(null);
      setNewProjectName("");
      setError("");
    } catch (err) {
      setError(
        err?.response?.data?.error || err?.message || "Could not create the project"
      );
    }
  };

  const cancelCreate = () => {
    setCreatingFor(null);
    setNewProjectName("");
  };

  // Capture rides live merge events, so a repo connected today shows nothing
  // until the next substantive merge. The team's own history is the best
  // demonstration the product has, and until now it was only reachable from a
  // shell on the server — which no customer has.
  const readImport = async (repo) => {
    try {
      const { data } = await api.get(`${REPOS_ENDPOINT}${repo.id}/import/`);
      setImports((prev) => ({ ...prev, [repo.id]: data }));
      return data;
    } catch (_) {
      return null;
    }
  };

  const startImport = async (repo) => {
    setImports((prev) => ({
      ...prev,
      [repo.id]: { ...(prev[repo.id] || {}), status: "queued", examined: 0, total: 0, captured: 0 },
    }));
    try {
      const { data } = await api.post(`${REPOS_ENDPOINT}${repo.id}/import/`);
      setImports((prev) => ({ ...prev, [repo.id]: data }));
    } catch (err) {
      setImports((prev) => ({
        ...prev,
        [repo.id]: {
          ...(prev[repo.id] || {}),
          status: "failed",
          error: err?.response?.data?.error || "Could not start the import",
        },
      }));
    }
  };


  // One read per repo when the list arrives. The durable answer to "has this
  // ever captured anything" is a count of conversations, not a cached job.
  useEffect(() => {
    if (!repos.length) return;
    repos.forEach((repo) => {
      if (imports[repo.id] === undefined) readImport(repo);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repos]);

  // Poll only while a job is actually running, and stop the moment none is.
  useEffect(() => {
    const running = repos.filter(
      (r) => ["queued", "running"].includes(imports[r.id]?.status)
    );
    if (!running.length) return undefined;
    const timer = setInterval(() => running.forEach((r) => readImport(r)), 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repos, imports]);

  const moveRepo = async (repo, orgId) => {
    if (!orgId) return;
    try {
      await api.patch(`${REPOS_ENDPOINT}${repo.id}/workspace/`, { org_id: Number(orgId) });
      // It leaves this workspace, so drop it from the list rather than
      // showing a row that now belongs somewhere else.
      setRepos((prev) => prev.filter((r) => r.id !== repo.id));
    } catch (err) {
      setError(
        err?.response?.data?.error || err?.message || "Could not move that repository"
      );
    }
  };

  const toggleRepo = async (repo, next) => {
    // Optimistic update — flip back if the server rejects.
    setRepos((prev) =>
      prev.map((r) => (r.id === repo.id ? { ...r, is_enabled_for_decisions: next } : r))
    );
    try {
      await api.patch(`${REPOS_ENDPOINT}${repo.id}/`, { is_enabled_for_decisions: next });
    } catch (err) {
      setRepos((prev) =>
        prev.map((r) => (r.id === repo.id ? { ...r, is_enabled_for_decisions: !next } : r))
      );
      toast.addToast?.(err?.response?.data?.error || "Could not update repo", "error");
    }
  };


  // Five outcomes, and the wording of each matters more than the layout.
  // "Nothing met the bar" is the filter working; a repo with no merged pull
  // requests can never produce anything at all. Reporting both as a zero
  // would make a working product look broken.
  const renderImport = (repo) => {
    const state = imports[repo.id];
    if (!state) return null;

    const status = state.status;
    const everCaptured = state.conversations_captured_total || 0;

    if (status === "queued" || status === "running") {
      const total = state.total || 0;
      const done = state.examined || 0;
      const pct = total ? Math.round((done / total) * 100) : 0;
      return (
        <div className="gh-import is-running">
          <span className="gh-import-text">
            {total
              ? `Reading merged pull requests… ${done} of ${total}`
              : "Looking for merged pull requests…"}
          </span>
          <span className="gh-import-bar" aria-hidden="true">
            <span className="gh-import-fill" style={{ width: `${pct}%` }} />
          </span>
        </div>
      );
    }

    if (status === "failed") {
      return (
        <div className="gh-import is-failed">
          <span className="gh-import-text">{state.error || "The import failed."}</span>
          <button type="button" className="gh-mini" onClick={() => startImport(repo)}>
            Try again
          </button>
        </div>
      );
    }

    if (status === "done" && state.no_pull_requests) {
      return (
        <div className="gh-import">
          <span className="gh-import-text">
            This repository has no merged pull requests. Knoledgr reads the
            discussion on pull requests, so there is nothing here to read yet.
          </span>
        </div>
      );
    }

    if (status === "done") {
      const captured = state.captured || 0;
      const already = state.already || 0;
      const total = state.total || 0;
      const passed = Math.max(0, total - captured - already);
      // Already recorded and did not clear the bar are opposite findings.
      // Saying a discussion was not substantive when we simply had it
      // already blames the team for our own bookkeeping.
      let message;
      if (captured) {
        message = `${captured} conversation${captured === 1 ? "" : "s"} captured from ${total} merged pull request${total === 1 ? "" : "s"}.`;
        if (already) message += ` ${already} were already recorded.`;
      } else if (already && !passed) {
        message = `All ${already} merged pull request${already === 1 ? " was" : "s were"} already recorded. Nothing new to read.`;
      } else if (already) {
        message = `${already} already recorded, and the other ${passed} had no substantive discussion to read.`;
      } else {
        message = `Nothing to capture from ${total} merged pull request${total === 1 ? "" : "s"}. A discussion is recorded when at least two people wrote something substantive, which most merges do not.`;
      }
      return (
        <div className="gh-import is-done">
          <span className="gh-import-text">{message}</span>
          {captured ? <Link className="gh-mini" to="/conversations?source=github_pr">Review captures</Link> : null}
        </div>
      );
    }

    if (everCaptured) {
      return (
        <div className="gh-import is-quiet">
          <span className="gh-import-text">
            {everCaptured} conversation{everCaptured === 1 ? "" : "s"} captured from this repository.
          </span>
          <Link className="gh-mini" to="/conversations?source=github_pr">Review captures</Link>
          <button type="button" className="gh-mini gh-mini-quiet" onClick={() => startImport(repo)}>
            Check for older ones
          </button>
        </div>
      );
    }

    return (
      <div className="gh-import">
        <span className="gh-import-text">
          Nothing captured yet. Knoledgr reads discussion from pull requests as
          they merge, and can look back over ones that already merged.
        </span>
        <button
          type="button"
          className="gh-mini"
          disabled={!repo.is_enabled_for_decisions}
          onClick={() => startImport(repo)}
        >
          Import past discussions
        </button>
      </div>
    );
  };

  const filteredRepos = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter((r) => r.full_name.toLowerCase().includes(q));
  }, [repos, filter]);

  const enabledCount = useMemo(() => repos.filter((r) => r.is_enabled_for_decisions).length, [repos]);
  const installationMissingOnGitHub = installation?.verification_status === "missing_on_github";
  const installationCheckFailed = installation?.verification_status === "check_failed";
  const installationCheckStale = installation?.verification_status === "check_stale";

  return (
    <div className="gh-page">
      <PageHeader
        breadcrumb={[{ label: "Knoledgr", to: "/" }, { label: "Integrations", to: "/integrations" }, { label: "GitHub" }]}
        title="GitHub"
        subtitle="Link decisions to pull requests via a proper GitHub App install — no personal access tokens, no per-repo webhook setup."
        style={{ padding: "24px 0 0", background: "transparent" }}
      />

      {error ? <SectionMessage tone="error" style={{ marginBottom: 16 }}>{error}</SectionMessage> : null}

      <section className="gh-connection">
        <div className="gh-connection-id">
          <span className="gh-connection-mark"><GitHubGlyph size={26} /></span>
          {installation ? (
            <div>
              <p className="gh-eyebrow">{installationMissingOnGitHub ? "Needs attention" : "Connected"}</p>
              <h2 className="gh-account">{installation.account_login}</h2>
              <p className="gh-sub">
                {installation.repository_selection === "all" ? "All repositories" : `${enabledCount} of ${repos.length} repos enabled for decisions`}
                {installation.installed_by ? ` · installed by ${installation.installed_by}` : ""}
              </p>
              {!installation.is_active ? (
                <p className="gh-warning">
                  <ExclamationCircleIcon />
                  {installation.revoked_at ? "Install was revoked on the GitHub side." : "Install is suspended."} Webhook events have stopped.
                </p>
              ) : null}
              {installation.is_active && installationMissingOnGitHub ? (
                <p className="gh-warning">
                  <ExclamationCircleIcon />
                  GitHub no longer reports this installation. New webhook events may have stopped; reconnect the App to restore the integration.
                </p>
              ) : null}
              {installation.is_active && installationCheckFailed ? (
                <p className="gh-warning">
                  <ExclamationCircleIcon />
                  Knoledgr could not complete the latest automatic GitHub installation check. The connection has not been verified.
                </p>
              ) : null}
              {installation.is_active && installationCheckStale ? (
                <p className="gh-warning">
                  <ExclamationCircleIcon />
                  The automatic GitHub installation check is overdue. Confirm the Celery beat process is running.
                </p>
              ) : null}
            </div>
          ) : (
            <div>
              <p className="gh-eyebrow">Not connected</p>
              <h2 className="gh-account">Install the Knoledgr GitHub App</h2>
              <p className="gh-sub">
                Pick the repos you want to share. You can change the selection at any time from GitHub settings.
              </p>
            </div>
          )}
        </div>
        <div className="gh-connection-actions">
          {installation ? (
            <>
              <Button
                onClick={handleResync}
                iconBefore={<ArrowPathIcon style={{ width: 14, height: 14 }} />}
                isDisabled={resyncing}
              >
                {resyncing ? "Syncing…" : "Resync repos"}
              </Button>
              <Button
                appearance="primary"
                onClick={() =>
                  window.open(`https://github.com/settings/installations`, "_blank", "noopener,noreferrer")
                }
                iconBefore={<ArrowTopRightOnSquareIcon style={{ width: 14, height: 14 }} />}
              >
                Manage on GitHub
              </Button>
              <Button
                appearance="subtle"
                onClick={handleDisconnect}
                iconBefore={<TrashIcon style={{ width: 14, height: 14 }} />}
              >
                Disconnect
              </Button>
            </>
          ) : (
            <Button
              appearance="primary"
              onClick={handleConnect}
              isDisabled={installing}
              iconBefore={<PuzzlePieceIcon style={{ width: 14, height: 14 }} />}
            >
              {installing ? "Opening GitHub…" : "Connect GitHub"}
            </Button>
          )}
        </div>
      </section>

      {installation ? (
        <section className="gh-card">
          <div className="gh-card-head">
            <div>
              <h3 className="gh-card-title">Connected repositories</h3>
              <p className="gh-card-sub">
                Toggle which repos count for decision linking. Disabling a repo stops the PR picker from showing it, but past links stay intact.
              </p>
            </div>
            <input
              className="gh-search"
              type="search"
              value={filter}
              placeholder="Filter by name"
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>

          {loading ? (
            <div className="gh-empty">Loading…</div>
          ) : repos.length === 0 ? (
            <div className="gh-empty">
              <p>No repositories have been shared with the App.</p>
              <p className="gh-empty-sub">
                Go to <a href="https://github.com/settings/installations" target="_blank" rel="noopener noreferrer">GitHub installation settings</a> and grant access to the repos you want to track. Then come back and click <strong>Resync repos</strong>.
              </p>
            </div>
          ) : (
            <ul className="gh-repo-list">
              {filteredRepos.map((repo) => (
                <li key={repo.id} className="gh-repo">
                  <div className="gh-repo-id">
                    <span className="gh-repo-name">{repo.full_name}</span>
                    <span className="gh-repo-meta">
                      {repo.private ? <span className="gh-chip">Private</span> : <span className="gh-chip is-public">Public</span>}
                      {repo.archived ? <span className="gh-chip is-archived">Archived</span> : null}
                      {repo.default_branch ? <span className="gh-branch">{repo.default_branch}</span> : null}
                      {repo.last_synced_at ? <span className="gh-relative">synced {relTime(repo.last_synced_at)}</span> : null}
                    </span>
                  </div>
                  {creatingFor === repo.id ? (
                    <span className="gh-project-new">
                      <input
                        className="gh-project-input"
                        value={newProjectName}
                        autoFocus
                        placeholder="What is this code for?"
                        aria-label={`New project for ${repo.full_name}`}
                        onChange={(e) => setNewProjectName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") createProject(repo);
                          if (e.key === "Escape") cancelCreate();
                        }}
                      />
                      <button
                        type="button"
                        className="gh-mini"
                        disabled={!newProjectName.trim()}
                        onClick={() => createProject(repo)}
                      >
                        Save
                      </button>
                      <button type="button" className="gh-mini gh-mini-quiet" onClick={cancelCreate}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <select
                      className="gh-project"
                      value={repo.project_id ?? ""}
                      aria-label={`Project for ${repo.full_name}`}
                      title="Which project is this repository the code for?"
                      onChange={(e) => setProject(repo, e.target.value)}
                    >
                      <option value="">No project</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                      <option value={NEW_PROJECT}>+ New project...</option>
                    </select>
                  )}
                  {workspaces.length ? (
                    <select
                      className="gh-move"
                      value=""
                      aria-label={`Move ${repo.full_name} to another workspace`}
                      title="Move this repository to another workspace"
                      onChange={(e) => moveRepo(repo, e.target.value)}
                    >
                      <option value="">Move to…</option>
                      {workspaces.map((w) => (
                        <option key={w.org_id} value={w.org_id}>{w.org_name}</option>
                      ))}
                    </select>
                  ) : null}
                  <label className="gh-toggle" title={repo.is_enabled_for_decisions ? "Enabled for decisions" : "Disabled"}>
                    <input
                      type="checkbox"
                      checked={repo.is_enabled_for_decisions}
                      onChange={(e) => toggleRepo(repo, e.target.checked)}
                    />
                    <span className="gh-toggle-track" />
                  </label>
                  {renderImport(repo)}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {installation ? (
        <section className="gh-card">
          <div className="gh-card-head">
            <h3 className="gh-card-title">What this connects</h3>
          </div>
          <ul className="gh-bullets">
            <li><LinkIcon /> Link decisions to specific pull requests from the decision detail page (the picker shows PRs across all enabled repos).</li>
            <li><CheckCircleIcon /> PR state, branch, and merged-at metadata sync into Knoledgr so decision pages stay current without re-fetching GitHub on every render.</li>
            <li><BoltIcon /> Webhook events (PR opened, push, installation changes) are recorded in the audit trail and trigger workspace activity entries.</li>
          </ul>
          <p className="gh-foot">
            Looking for the old personal-access-token integration?{" "}
            <Link to="/integrations">Switch back to the legacy view</Link> — it'll keep working until you reconnect via the App.
          </p>
        </section>
      ) : null}
    </div>
  );
}
