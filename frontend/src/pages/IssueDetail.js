import React, { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  BoltIcon,
  ChevronDownIcon,
  EyeIcon,
  LinkIcon,
  PaperClipIcon,
  PencilIcon,
  PlusIcon,
  ShareIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";
import {
  Avatar,
  Button,
  Field,
  IconButton,
  Lozenge,
  SectionMessage,
} from "../components/atlas";
import { WorkDialog, WorkHeader } from "../components/ProjectWorkspace";
import RichText from "../components/RichText";
import "../styles/recordPages.css";
import { useAgentContextHint, useAgentDock } from "../components/AgentDock";

const STATUS_OPTIONS = [
  { value: "backlog", label: "Backlog" },
  { value: "todo", label: "To Do" },
  { value: "in_progress", label: "In Progress" },
  { value: "in_review", label: "In Review" },
  { value: "testing", label: "Testing" },
  { value: "done", label: "Done" },
];

const PRIORITIES = ["lowest", "low", "medium", "high", "highest"];

function formatLabel(value) {
  return value ? String(value).replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase()) : "—";
}

export default function IssueDetailPage() {
  const { issueId } = useParams();
  const agentDock = useAgentDock();
  const [issue, setIssue] = useState(null);
  // Hook must be called unconditionally — pass null until the issue loads.
  useAgentContextHint(
    issue
      ? {
          kind: "issue",
          label: `${issue.key || `#${issue.id}`} · ${issue.title || ""}`.trim(),
          goalPrefix: `Issue ${issue.key || `#${issue.id}`} "${issue.title || ""}" — `,
          profile_slug: "general",
        }
      : null
  );
  const [copyStatus, setCopyStatus] = useState("");
  const [watching, setWatching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [teamMembers, setTeamMembers] = useState([]);
  const [sprints, setSprints] = useState([]);
  const [projectIssues, setProjectIssues] = useState(null);
  const [transitionDraft, setTransitionDraft] = useState(null);
  const [savingTransition, setSavingTransition] = useState(false);
  const [savingParent, setSavingParent] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [editingDescription, setEditingDescription] = useState(false);
  const [descDraft, setDescDraft] = useState("");
  const [comment, setComment] = useState("");
  const [openSelect, setOpenSelect] = useState(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);
  const [showCreateChild, setShowCreateChild] = useState(false);
  const [childForm, setChildForm] = useState({ title: "", issue_type: "subtask" });
  const [creatingChild, setCreatingChild] = useState(false);
  const [showLinkIssue, setShowLinkIssue] = useState(false);
  const [linkInput, setLinkInput] = useState("");
  const [linking, setLinking] = useState(false);

  useEffect(() => {
    setLoading(true);
    setCopyStatus("");
    fetchIssue();
    fetchAttachments();
    api.get("/api/auth/team/")
      .then((r) => setTeamMembers(Array.isArray(r.data) ? r.data : r.data?.results || []))
      .catch(() => {});
  }, [issueId]);

  useEffect(() => {
    if (!issue?.project_id) return;
    const controller = new AbortController();
    const path = `/api/agile/projects/${issue.project_id}`;
    setProjectIssues(null);
    api.get(`${path}/sprints/`, { signal: controller.signal })
      .then((r) => setSprints(Array.isArray(r.data) ? r.data : r.data?.results || []))
      .catch(() => {});
    api.get(`${path}/issues/`, { signal: controller.signal })
      .then((r) => setProjectIssues(Array.isArray(r.data) ? r.data : r.data?.results || []))
      .catch(() => {});
    return () => controller.abort();
  }, [issue?.project_id]);

  const fetchIssue = async () => {
    setError("");
    try {
      const { data } = await api.get(`/api/agile/issues/${issueId}/`);
      setIssue(data);
      setTitleDraft(data?.title || "");
      setDescDraft(data?.description || "");
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || "Failed to load issue");
    } finally {
      setLoading(false);
    }
  };

  const patch = async (payload) => {
    setError("");
    try {
      await api.put(`/api/agile/issues/${issueId}/`, payload);
      await fetchIssue();
      setOpenSelect(null);
      return true;
    } catch (err) {
      setError(err.response?.data?.errors?.join(" ") || err.response?.data?.error || err.response?.data?.detail || "Update failed");
      return false;
    }
  };

  const changeParent = async (event) => {
    const id = event.target.value;
    setSavingParent(true);
    await patch({ parent_issue_id: id ? Number(id) : null });
    setSavingParent(false);
  };

  const changeStatus = (option) => {
    const rule = issue.allowed_transitions?.find((item) => item.status === option.value);
    if (rule?.requires_comment) {
      setError("");
      setOpenSelect(null);
      setTransitionDraft({ status: option.value, comment: "" });
    } else {
      patch({ status: option.value });
    }
  };

  const submitTransition = async (event) => {
    event.preventDefault();
    if (savingTransition || !transitionDraft.comment.trim()) return;
    setSavingTransition(true);
    if (await patch({ status: transitionDraft.status, transition_comment: transitionDraft.comment.trim() })) {
      setTransitionDraft(null);
    }
    setSavingTransition(false);
  };

  const toggleWatch = async () => {
    setWatching(true);
    setError("");
    try {
      const path = `/api/agile/issues/${issueId}`;
      const { data } = await (issue.is_watching ? api.delete(`${path}/unwatch/`) : api.post(`${path}/watch/`));
      setIssue((current) => ({ ...current, is_watching: data.watching }));
    } catch (err) {
      setError(err.response?.data?.error || "Could not update your watch preference.");
    } finally {
      setWatching(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(new URL(`/issues/${issueId}`, window.location.origin).href);
      setCopyStatus("Link copied");
    } catch {
      setCopyStatus("Could not copy the link.");
    }
  };

  const submitComment = async (e) => {
    e?.preventDefault();
    if (!comment.trim()) return;
    setSubmitting(true);
    try {
      await api.post(`/api/agile/issues/${issueId}/comments/`, { body: comment.trim() });
      setComment("");
      await fetchIssue();
    } catch (err) {
      setError(err?.response?.data?.detail || "Comment failed");
    } finally {
      setSubmitting(false);
    }
  };

  // ---- Attachments ----
  const fetchAttachments = async () => {
    try {
      const { data } = await api.get(`/api/agile/issues/${issueId}/attachments/list/`);
      setAttachments(Array.isArray(data) ? data : data?.results || []);
    } catch (_) {
      // optional surface; ignore failure silently
    }
  };

  const triggerAttachPicker = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      await api.post(`/api/agile/issues/${issueId}/attachments/`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      await fetchAttachments();
    } catch (err) {
      setError(
        err?.response?.data?.error || err?.response?.data?.detail || err?.message || "Upload failed"
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteAttachment = async (attachmentId) => {
    if (!window.confirm("Delete this attachment?")) return;
    try {
      await api.delete(`/api/agile/attachments/${attachmentId}/`);
      await fetchAttachments();
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || "Failed to delete");
    }
  };

  // ---- Child issue ----
  const handleCreateChild = async (e) => {
    e?.preventDefault();
    if (!childForm.title.trim() || !issue?.project_id) return;
    setCreatingChild(true);
    setError("");
    try {
      await api.post(`/api/agile/projects/${issue.project_id}/issues/`, {
        title: childForm.title.trim(),
        issue_type: childForm.issue_type || "subtask",
        priority: "medium",
        parent_issue_id: issue.id,
      });
      setShowCreateChild(false);
      setChildForm({ title: "", issue_type: "subtask" });
      await fetchIssue();
    } catch (err) {
      setError(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          err?.message ||
          "Could not create child issue"
      );
    } finally {
      setCreatingChild(false);
    }
  };

  // ---- Link issue ----
  // Backend has no native issue-to-issue link endpoint, so we fall through to a
  // structured comment that other surfaces can parse. Validate the target exists
  // first so we don't post broken links.
  const parseLinkTarget = (raw) => {
    const value = String(raw || "").trim();
    if (!value) return null;
    const urlMatch = value.match(/\/issues\/(\d+)/);
    if (urlMatch) return { kind: "id", value: urlMatch[1], display: `#${urlMatch[1]}` };
    if (/^https?:\/\//i.test(value)) return { kind: "url", value, display: value };
    if (/^\d+$/.test(value)) return { kind: "id", value, display: `#${value}` };
    return { kind: "key", value, display: value.toUpperCase() };
  };

  const handleLinkIssue = async (e) => {
    e?.preventDefault();
    const target = parseLinkTarget(linkInput);
    if (!target) return;
    setLinking(true);
    setError("");
    try {
      if (target.kind === "id") {
        // Validate by fetching the issue first so we don't post a phantom link
        await api.get(`/api/agile/issues/${target.value}/`);
      }
      const body =
        target.kind === "url"
          ? `Linked: ${target.value}`
          : `Linked to issue ${target.display}`;
      await api.post(`/api/agile/issues/${issueId}/comments/`, { body });
      setShowLinkIssue(false);
      setLinkInput("");
      await fetchIssue();
    } catch (err) {
      setError(
        err?.response?.data?.detail ||
          err?.response?.data?.error ||
          (err?.response?.status === 404
            ? "That issue couldn't be found in this workspace."
            : err?.message || "Could not link issue")
      );
    } finally {
      setLinking(false);
    }
  };

  if (loading) {
    return <div style={{ padding: 32, color: "var(--app-muted)" }}>Loading issue…</div>;
  }
  if (!issue) {
    return (
      <div style={{ padding: 32 }}>
        <SectionMessage tone="error" title="Issue not found">
          We couldn't find that issue.
        </SectionMessage>
      </div>
    );
  }

  const assigneeName = issue.assignee_name || issue.assignee || "Unassigned";
  const statuses = issue.allowed_transitions
    ? STATUS_OPTIONS.filter((opt) => issue.allowed_transitions.some((rule) => rule.status === opt.value))
    : STATUS_OPTIONS;
  const blockers = issue.blockers || [];
  const hasBlocker = blockers.some((blocker) => blocker.status !== "resolved");
  const deliveryPath = `/projects/${issue.project_id}/delivery`;

  return (
    <div className="pw-page">
      <WorkHeader
        title={issue.title || "Untitled issue"}
        breadcrumb={[
          { label: "Projects", to: "/projects" },
          { label: issue.project_name || issue.project_slug || "Project", to: issue.project_id ? `/projects/${issue.project_id}?tab=issues` : undefined },
        ]}
        meta={<>
          <span className="pw-key">{issue.key || `#${issue.id}`}</span>
          <Lozenge status={issue.status}>{formatLabel(issue.status)}</Lozenge>
          {hasBlocker && <Lozenge variant="removed">Blocked</Lozenge>}
          <span>{formatLabel(issue.priority)} priority</span>
        </>}
        actions={<>
          <Button appearance="subtle" onClick={() => setEditingTitle(true)} iconBefore={<PencilIcon width={15} />}>Edit title</Button>
          <Button appearance="subtle" iconBefore={<BoltIcon width={15} />} onClick={() => agentDock.open()}>Ask Agent</Button>
          <Button appearance="default" iconBefore={<EyeIcon width={15} />} isDisabled={watching}
            aria-pressed={Boolean(issue.is_watching)} onClick={toggleWatch}>{issue.is_watching ? "Unwatch" : "Watch"}</Button>
          <Button appearance="default" iconBefore={<ShareIcon width={15} />} onClick={copyLink}>Copy link</Button>
          <a className="atlas-btn atlas-btn--default pw-issue-details-link" href="#issue-properties">Details</a>
        </>}
      />
      {copyStatus && <p role="status" className="pw-empty">{copyStatus}</p>}
      {error && !showCreateChild && !showLinkIssue && !editingTitle && !transitionDraft && <SectionMessage tone="error" style={{ marginTop: 12 }}>{error}</SectionMessage>}

      {editingTitle && (
        <WorkDialog title="Edit issue title" onClose={() => { setEditingTitle(false); setTitleDraft(issue.title || ""); }}>
          <form className="pw-form" onSubmit={async (event) => {
            event.preventDefault();
            if (titleDraft.trim() && await patch({ title: titleDraft.trim() })) setEditingTitle(false);
          }}>
            {error && <SectionMessage tone="error">{error}</SectionMessage>}
            <Field label="Title" isRequired htmlFor="issuedetail-field-1">
              <input id="issuedetail-field-1" className="atlas-input" value={titleDraft} onChange={(event) => setTitleDraft(event.target.value)} required />
            </Field>
            <div className="pw-form-footer"><Button appearance="primary" type="submit" isDisabled={!titleDraft.trim()}>Save title</Button></div>
          </form>
        </WorkDialog>
      )}

      <div className="pw-split" style={{ marginTop: 14 }}>
        <section className="pw-panel pw-panel-pad" aria-label="Issue content">
          <div className="pw-actions">
            <input
              ref={fileInputRef}
              type="file"
              onChange={handleFileChange}
              style={{ display: "none" }}
            />
            <Button
              appearance="default"
              size="sm"
              iconBefore={<PaperClipIcon style={{ width: 14, height: 14 }} />}
              onClick={triggerAttachPicker}
              isDisabled={uploading}
            >
              {uploading ? "Uploading…" : "Attach"}
            </Button>
            <Button
              appearance="default"
              size="sm"
              iconBefore={<PlusIcon style={{ width: 14, height: 14 }} />}
              onClick={() => { setError(""); setShowCreateChild(true); }}
            >
              Add a child issue
            </Button>
            <Button
              appearance="default"
              size="sm"
              iconBefore={<LinkIcon style={{ width: 14, height: 14 }} />}
              onClick={() => { setError(""); setShowLinkIssue(true); }}
            >
              Link issue
            </Button>
          </div>

          <FieldBlock label="Description">
            {editingDescription ? (
              <>
                <textarea
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  className="atlas-input"
                  rows={8}
                  autoFocus
                />
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <Button appearance="primary" onClick={async () => { if (await patch({ description: descDraft })) setEditingDescription(false); }}>Save</Button>
                  <Button appearance="subtle" onClick={() => { setDescDraft(issue.description || ""); setEditingDescription(false); }}>Cancel</Button>
                </div>
              </>
            ) : issue.description ? (
              <div
                onClick={(event) => { if (!event.target.closest("a")) setEditingDescription(true); }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.target === e.currentTarget && ["Enter", " "].includes(e.key)) { e.preventDefault(); setEditingDescription(true); } }}
                className="pw-issue-description"
                style={descriptionFilledStyle}
              >
                <RichText record content={issue.description} />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditingDescription(true)}
                style={descriptionEmptyStyle}
              >
                <PencilIcon style={{ width: 14, height: 14, color: "var(--app-muted)" }} />
                <span>Add a description…</span>
              </button>
            )}
          </FieldBlock>

          {attachments.length > 0 ? (
            <FieldBlock label={`Attachments (${attachments.length})`}>
              <ul style={attachmentsList}>
                {attachments.map((a) => (
                  <li key={a.id} style={attachmentRow}>
                    <PaperClipIcon style={{ width: 14, height: 14, color: "var(--app-muted)", flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      {a.file_url || a.url ? (
                        <a
                          href={a.file_url || a.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={attachmentLink}
                        >
                          {a.file_name || a.name || "Attachment"}
                        </a>
                      ) : (
                        <span style={{ fontSize: 13, color: "var(--app-text)" }}>{a.file_name || "Attachment"}</span>
                      )}
                      <span style={attachmentMeta}>
                        {a.uploaded_by_name || a.uploader_name || ""}
                        {a.created_at ? ` · ${new Date(a.created_at).toLocaleDateString()}` : ""}
                        {a.file_size ? ` · ${formatBytes(a.file_size)}` : ""}
                      </span>
                    </div>
                    <IconButton
                      icon={<TrashIcon style={{ width: 14, height: 14 }} />}
                      label="Delete attachment"
                      size={24}
                      onClick={() => handleDeleteAttachment(a.id)}
                    />
                  </li>
                ))}
              </ul>
            </FieldBlock>
          ) : null}

          {Array.isArray(issue.subtasks) && issue.subtasks.length > 0 ? (
            <FieldBlock label={`Child issues (${issue.subtasks.length})`}>
              <ul style={subtaskList}>
                {issue.subtasks.map((s) => (
                  <li key={s.id} style={subtaskRow}>
                    <Link to={`/issues/${s.id}`} style={subtaskLink}>
                      <span style={issueKeyChip}>{s.key || `#${s.id}`}</span>
                      <span style={subtaskTitle}>{s.title || s.summary || "Untitled"}</span>
                    </Link>
                    {s.status ? <Lozenge status={s.status} /> : null}
                    {s.assignee_name ? (
                      <Avatar size="sm" name={s.assignee_name} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </FieldBlock>
          ) : null}

          {issue.project_id && (
            <FieldBlock label="Blockers">
              {blockers.length > 0 && <ul style={subtaskList}>
                {blockers.map((blocker) => (
                  <li key={blocker.id} style={subtaskRow}>
                    <span>{blocker.title}{blocker.resolution_notes ? ` · ${blocker.resolution_notes}` : ""}</span>
                    <Lozenge variant={blocker.status === "resolved" ? "success" : "removed"}>{formatLabel(blocker.status)}</Lozenge>
                  </li>
                ))}
              </ul>}
              <Link to={deliveryPath} state={{ blockedIssue: { id: issue.id, title: `${issue.key} · ${issue.title}` } }}>Report blocker</Link>
              {blockers.length > 0 && <> · <Link to={deliveryPath}>Manage blockers</Link></>}
            </FieldBlock>
          )}

          <FieldBlock label={`Comments (${(issue.comments || []).length})`}>
            <form onSubmit={submitComment} style={{ marginBottom: 16 }}>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                aria-label="Add a comment"
                placeholder="Add a comment…"
                className="atlas-input"
                rows={3}
              />
              <div className="pw-form-footer">
                <Button type="button" appearance="subtle" onClick={() => setComment("")}>Cancel</Button>
                <Button appearance="primary" type="submit" isDisabled={submitting || !comment.trim()}>
                  {submitting ? "Posting…" : "Post comment"}
                </Button>
              </div>
            </form>
            <div>
              {(issue.comments || []).map((c) => (
                <div key={c.id} style={commentItemStyle}>
                  <Avatar name={c.author_name || c.author || "User"} size="sm" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13 }}>
                      <strong>{c.author_name || c.author || "User"}</strong>
                      <span style={{ color: "var(--app-muted)", marginLeft: 8 }}>
                        {c.created_at ? new Date(c.created_at).toLocaleString() : ""}
                      </span>
                    </div>
                    <RichText record content={c.content ?? c.body ?? ""} />
                  </div>
                </div>
              ))}
              {!(issue.comments || []).length ? (
                <p style={{ color: "var(--app-muted)", fontSize: 13 }}>No comments yet.</p>
              ) : null}
            </div>
          </FieldBlock>
        </section>

        <aside className="pw-panel pw-panel-pad pw-issue-settings" id="issue-properties" aria-label="Issue details">
          <div className="pw-section-head"><h2>Details</h2></div>

          <DetailRow label="Status">
            <SelectButton
              label="Status"
              isOpen={openSelect === "status"}
              onToggle={() => setOpenSelect(openSelect === "status" ? null : "status")}
              renderValue={() => <Lozenge status={issue.status}>{formatLabel(issue.status)}</Lozenge>}
            >
              {statuses.length === 0 && <p style={{ padding: 8, margin: 0 }}>No available transitions</p>}
              {statuses.map((opt) => (
                <SelectOption key={opt.value} onSelect={() => changeStatus(opt)}>
                  <Lozenge status={opt.value}>{opt.label}</Lozenge>
                </SelectOption>
              ))}
            </SelectButton>
          </DetailRow>

          <DetailRow label="Assignee">
            <SelectButton
              label="Assignee"
              isOpen={openSelect === "assignee"}
              onToggle={() => setOpenSelect(openSelect === "assignee" ? null : "assignee")}
              renderValue={() => (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Avatar name={assigneeName} size="sm" />
                  <span style={{ fontSize: 13 }}>{assigneeName}</span>
                </span>
              )}
            >
              <SelectOption onSelect={() => patch({ assignee_id: null })}>Unassigned</SelectOption>
              {teamMembers.map((m) => (
                <SelectOption key={m.id} onSelect={() => patch({ assignee_id: m.id })}>
                  <Avatar name={m.full_name || m.email || ""} size="sm" />
                  <span>{m.full_name || m.email}</span>
                </SelectOption>
              ))}
            </SelectButton>
          </DetailRow>

          <DetailRow label="Reporter">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <Avatar name={issue.reporter_name || issue.reporter || "—"} size="sm" />
              {issue.reporter_name || issue.reporter || "—"}
            </span>
          </DetailRow>

          <DetailRow label="Priority">
            <SelectButton
              label="Priority"
              isOpen={openSelect === "priority"}
              onToggle={() => setOpenSelect(openSelect === "priority" ? null : "priority")}
              renderValue={() => <span style={{ fontSize: 13 }}>{formatLabel(issue.priority)}</span>}
            >
              {PRIORITIES.map((p) => (
                <SelectOption key={p} onSelect={() => patch({ priority: p })}>
                  {formatLabel(p)}
                </SelectOption>
              ))}
            </SelectButton>
          </DetailRow>

          <DetailRow label="Labels">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {(issue.labels || []).map((l) => (
                <Lozenge key={l}>{l}</Lozenge>
              ))}
              {!(issue.labels || []).length ? <span style={{ color: "var(--app-text-disabled)", fontSize: 13 }}>None</span> : null}
            </div>
          </DetailRow>

          <DetailRow label="Sprint">
            <SelectButton
              label="Sprint"
              isOpen={openSelect === "sprint"}
              onToggle={() => setOpenSelect(openSelect === "sprint" ? null : "sprint")}
              renderValue={() => <span style={{ fontSize: 13 }}>{issue.sprint_name || "None"}</span>}
            >
              <SelectOption onSelect={() => patch({ sprint_id: null })}>None</SelectOption>
              {sprints.filter((s) => s.status !== "completed" || s.id === issue.sprint_id).map((s) => (
                <SelectOption key={s.id} onSelect={() => patch({ sprint_id: s.id })}>
                  {s.name}
                </SelectOption>
              ))}
            </SelectButton>
          </DetailRow>

          <DetailRow label="Parent issue">
            {issue.parent_issue && <Link to={`/issues/${issue.parent_issue.id}`}>{issue.parent_issue.key}</Link>}
            <select aria-label="Parent issue" className="atlas-input" value={issue.parent_issue_id || ""}
              disabled={!projectIssues || savingParent} onChange={changeParent}>
              <option value="">No parent</option>
              {!projectIssues && issue.parent_issue && <option value={issue.parent_issue.id}>{issue.parent_issue.key}</option>}
              {projectIssues?.filter((candidate) => candidate.id !== issue.id).map((candidate) => (
                <option key={candidate.id} value={candidate.id}>{candidate.key} · {candidate.title}</option>
              ))}
            </select>
          </DetailRow>

          <DetailRow label="Story points">
            <input
              type="number"
              aria-label="Story points"
              defaultValue={issue.story_points ?? ""}
              onBlur={(e) => {
                const v = e.target.value === "" ? null : Number(e.target.value);
                if (v !== issue.story_points) patch({ story_points: v });
              }}
              className="atlas-input"
              style={{ width: 96 }}
            />
          </DetailRow>

          <DetailRow label="Due date">
            <input
              type="date"
              aria-label="Due date"
              defaultValue={issue.due_date ? String(issue.due_date).slice(0, 10) : ""}
              onChange={(e) => patch({ due_date: e.target.value || null })}
              className="atlas-input"
              style={{ width: 160 }}
            />
          </DetailRow>

          <div style={createdMeta}>
            <p>Created {issue.created_at ? new Date(issue.created_at).toLocaleString() : "—"}</p>
            <p>Updated {issue.updated_at ? new Date(issue.updated_at).toLocaleString() : "—"}</p>
          </div>
        </aside>
      </div>

      {transitionDraft && (
        <WorkDialog busy={savingTransition} title={`Move to ${formatLabel(transitionDraft.status)}`} onClose={() => setTransitionDraft(null)}>
          <form className="pw-form" onSubmit={submitTransition}>
            {error && <SectionMessage tone="error">{error}</SectionMessage>}
            <Field label="Transition comment" isRequired htmlFor="issue-transition-comment">
              <textarea id="issue-transition-comment" className="atlas-input" rows={3} required
                value={transitionDraft.comment} onChange={(e) => setTransitionDraft({ ...transitionDraft, comment: e.target.value })} />
            </Field>
            <div className="pw-form-footer">
              <Button type="button" onClick={() => setTransitionDraft(null)}>Cancel</Button>
              <Button appearance="primary" type="submit" isDisabled={savingTransition || !transitionDraft.comment.trim()}>Change status</Button>
            </div>
          </form>
        </WorkDialog>
      )}

      {showCreateChild ? (
        <WorkDialog busy={creatingChild} title="Add a child issue" onClose={() => setShowCreateChild(false)}>
          <form onSubmit={handleCreateChild} className="pw-form">
            {error && <SectionMessage tone="error">{error}</SectionMessage>}
            <Field label="Title" isRequired htmlFor="issuedetail-field-2">
              <input id="issuedetail-field-2"
                value={childForm.title}
                onChange={(e) => setChildForm({ ...childForm, title: e.target.value })}
                className="atlas-input"
                required
                autoFocus
              />
            </Field>
            <Field label="Type" htmlFor="issuedetail-field-3">
              <select id="issuedetail-field-3"
                value={childForm.issue_type}
                onChange={(e) => setChildForm({ ...childForm, issue_type: e.target.value })}
                className="atlas-input"
              >
                <option value="subtask">Subtask</option>
                <option value="task">Task</option>
                <option value="story">Story</option>
                <option value="bug">Bug</option>
              </select>
            </Field>
            <p style={{ margin: 0, fontSize: 12, color: "var(--app-muted)" }}>
              Will be created under <strong style={{ color: "var(--app-text)" }}>{issue.key || `#${issue.id}`}</strong>.
            </p>
            <div className="pw-form-footer">
              <Button type="button" appearance="subtle" onClick={() => setShowCreateChild(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                appearance="primary"
                isDisabled={creatingChild || !childForm.title.trim()}
              >
                {creatingChild ? "Creating…" : "Create"}
              </Button>
            </div>
          </form>
        </WorkDialog>
      ) : null}

      {showLinkIssue ? (
        <WorkDialog busy={linking} title="Link an issue or URL" onClose={() => setShowLinkIssue(false)}>
          <form onSubmit={handleLinkIssue} className="pw-form">
            {error && <SectionMessage tone="error">{error}</SectionMessage>}
            <Field
              label="Issue key, ID, or URL"
              isRequired
              helpText="Example: RECL-42, 128, or https://…"
             htmlFor="issuedetail-field-4">
              <input id="issuedetail-field-4"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                className="atlas-input"
                placeholder="RECL-42"
                autoFocus
                required
              />
            </Field>
            <div className="pw-form-footer">
              <Button type="button" appearance="subtle" onClick={() => setShowLinkIssue(false)}>
                Cancel
              </Button>
              <Button type="submit" appearance="primary" isDisabled={linking || !linkInput.trim()}>
                {linking ? "Linking…" : "Link"}
              </Button>
            </div>
          </form>
        </WorkDialog>
      ) : null}
    </div>
  );
}

function formatBytes(bytes) {
  if (!bytes || isNaN(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function FieldBlock({ label, children }) {
  return (
    <div style={{ marginTop: 24 }}>
      <h2 style={fieldLabelStyle}>{label}</h2>
      <div>{children}</div>
    </div>
  );
}

function DetailRow({ label, children }) {
  return (
    <div className="pw-detail-row">
      <p style={{ margin: 0, fontSize: 12, color: "var(--app-muted)", fontWeight: 500 }}>{label}</p>
      <div>{children}</div>
    </div>
  );
}

function SelectButton({ label, renderValue, isOpen, onToggle, children }) {
  return (
    <div style={{ position: "relative" }}>
      <button type="button" aria-label={label} aria-expanded={isOpen} onClick={onToggle} className="pw-property-control" style={selectButtonStyle}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          {renderValue ? renderValue() : null}
        </span>
        <ChevronDownIcon style={{ width: 12, height: 12, color: "var(--app-muted)", flexShrink: 0 }} />
      </button>
      {isOpen ? <div style={selectMenuStyle}>{children}</div> : null}
    </div>
  );
}

function SelectOption({ children, onSelect }) {
  return (
    <button type="button" onClick={onSelect} style={selectOptionStyle}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>{children}</span>
    </button>
  );
}

const issueKeyChip = {
  display: "inline-flex",
  alignItems: "center",
  height: 20,
  padding: "0 8px",
  borderRadius: 6,
  background: "var(--app-surface-alt)",
  border: "1px solid var(--app-border-subtle)",
  fontFamily: "var(--font-mono)",
  fontSize: 12,
  fontWeight: 600,
  color: "var(--app-text-subtle)",
};

const fieldLabelStyle = {
  margin: "0 0 4px",
  fontSize: 16,
  fontWeight: 700,
  color: "var(--app-text)",
};

const selectButtonStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 6,
  width: "100%",
  minHeight: 34,
  padding: "5px 8px",
  background: "transparent",
  border: "1px solid transparent",
  borderRadius: 8,
  color: "var(--app-text)",
  fontSize: 13,
  cursor: "pointer",
  fontFamily: "inherit",
  transition: "background 120ms ease, border-color 120ms ease",
};

const selectMenuStyle = {
  position: "absolute",
  top: "calc(100% + 4px)",
  left: 0,
  right: 0,
  background: "var(--app-surface-overlay)",
  border: "1px solid var(--app-border)",
  borderRadius: 10,
  boxShadow: "var(--ui-shadow-lg)",
  padding: 6,
  zIndex: 50,
  maxHeight: 240,
  overflowY: "auto",
};

const selectOptionStyle = {
  display: "block",
  width: "100%",
  textAlign: "left",
  padding: "7px 9px",
  background: "transparent",
  border: "none",
  cursor: "pointer",
  borderRadius: 7,
  fontSize: 13,
  color: "var(--app-text)",
  fontFamily: "inherit",
};

const commentItemStyle = {
  display: "flex",
  gap: 8,
  padding: "8px 0",
  borderBottom: "1px solid var(--app-border-subtle)",
};

const createdMeta = {
  marginTop: 16,
  paddingTop: 12,
  borderTop: "1px solid var(--app-border-subtle)",
  fontSize: 12,
  color: "var(--app-muted)",
};

const descriptionFilledStyle = {
  padding: "10px 12px",
  fontSize: 14,
  lineHeight: 1.55,
  color: "var(--app-text)",
  whiteSpace: "pre-wrap",
  cursor: "text",
  minHeight: 40,
  borderRadius: 8,
  border: "1px solid transparent",
  transition: "background 120ms ease, border-color 120ms ease",
};

const descriptionEmptyStyle = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  width: "100%",
  padding: "10px 12px",
  fontSize: 14,
  color: "var(--app-muted)",
  background: "transparent",
  border: "1px dashed var(--app-border)",
  borderRadius: 8,
  cursor: "pointer",
  fontFamily: "inherit",
  textAlign: "left",
  transition: "background 120ms ease, border-color 120ms ease, color 120ms ease",
};

const attachmentsList = {
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: 4,
};

const attachmentRow = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "8px 10px",
  borderRadius: 8,
  background: "var(--app-surface-alt)",
  border: "1px solid var(--app-border-subtle)",
};

const attachmentLink = {
  display: "block",
  fontSize: 13,
  fontWeight: 500,
  color: "var(--app-link)",
  textDecoration: "none",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const attachmentMeta = {
  display: "block",
  fontSize: 11,
  color: "var(--app-muted)",
  marginTop: 2,
};

const subtaskList = {
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: 4,
};

const subtaskRow = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "8px 10px",
  borderRadius: 8,
  background: "var(--app-surface-alt)",
  border: "1px solid var(--app-border-subtle)",
};

const subtaskLink = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  flex: 1,
  minWidth: 0,
  color: "inherit",
  textDecoration: "none",
};

const subtaskTitle = {
  fontSize: 13,
  color: "var(--app-text)",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  flex: 1,
};
