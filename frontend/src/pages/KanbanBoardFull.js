import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowPathIcon, PlusIcon, TrashIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import { ProjectNavigation, WorkDialog, WorkHeader, WorkSearch, matchesWorkQuery } from "../components/ProjectWorkspace";
import { Avatar, Button, EmptyState, Lozenge, SectionMessage } from "../components/atlas";
import "../styles/workspaceDetail.css";
import "./KanbanBoard.css";

const IN_FLIGHT = new Set(["in_progress", "in_review", "testing"]);

function allowedLane(issue, column) {
  return Boolean(issue && column.status && !column.issues?.some((card) => card.id === issue.id) &&
    (issue.status === column.status || issue.allowed_transitions?.some((rule) => rule.status === column.status)));
}

function formatIssueType(type) {
  return String(type || "task").replace(/_/g, " ");
}

function errorMessage(error, fallback) {
  const data = error?.response?.data;
  return data?.errors?.join(", ") || data?.error || data?.detail || fallback;
}

function priorityClass(priority) {
  const p = String(priority || "medium").toLowerCase();
  return `kb-pri-${["highest", "high", "medium", "low", "lowest"].includes(p) ? p : "medium"}`;
}

function moveIssueBetweenColumns(previousBoard, issueId, targetColumnId, nextStatus) {
  if (!previousBoard?.columns?.length) return previousBoard;
  let movedIssue = null;
  const strippedColumns = previousBoard.columns.map((column) => {
    const issues = Array.isArray(column.issues) ? column.issues : [];
    const nextIssues = issues.filter((issue) => {
      if (issue.id === issueId) { movedIssue = issue; return false; }
      return true;
    });
    return { ...column, issues: nextIssues, issue_count: nextIssues.length };
  });
  if (!movedIssue) return previousBoard;
  return {
    ...previousBoard,
    columns: strippedColumns.map((column) => {
      if (column.id !== targetColumnId) return column;
      const nextIssues = [{ ...movedIssue, status: nextStatus }, ...(column.issues || [])];
      return { ...column, issues: nextIssues, issue_count: nextIssues.length };
    }),
  };
}

export default function KanbanBoard() {
  const { boardId } = useParams();

  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [draggedIssue, setDraggedIssue] = useState(null);
  const [showCreateIssue, setShowCreateIssue] = useState(false);
  const [newIssueTitle, setNewIssueTitle] = useState("");
  const [moveError, setMoveError] = useState("");
  const [movingIssueId, setMovingIssueId] = useState(null);
  const [pendingMove, setPendingMove] = useState(null);
  const [query, setQuery] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [laneId, setLaneId] = useState("");
  const [dropLaneId, setDropLaneId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [deleteIssue, setDeleteIssue] = useState(null);

  function clearDrag() {
    setDraggedIssue(null);
    setDropLaneId(null);
  }

  useEffect(() => {
    setLoading(true);
    setLaneId("");
    fetchBoard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);

  const fetchBoard = async () => {
    setLoadError("");
    try {
      const response = await api.get(`/api/agile/boards/${boardId}/`);
      setBoard(response.data);
    } catch (error) {
      setLoadError(errorMessage(error, "The board could not be loaded."));
    } finally {
      setLoading(false);
    }
  };

  const moveIssue = async (issue, column, comment = "") => {
    if (!issue || !column || !board?.columns || movingIssueId !== null) return;
    clearDrag();
    const status = column.status;
    if (!status) {
      setMoveError(`Cannot move to "${column.name}": no status mapping configured.`);
      setDraggedIssue(null);
      return;
    }

    if (column.issues?.some((entry) => entry.id === issue.id)) return;
    const transition = issue.allowed_transitions?.find((rule) => rule.status === status);
    if (issue.status !== status && !transition) {
      setMoveError(`This issue cannot move to ${column.name} from its current status.`);
      return;
    }
    if (transition?.requires_comment && !comment.trim()) {
      setMoveError("");
      setPendingMove({ issue, column, comment: "" });
      return;
    }

    let previousBoard = null;
    try {
      setMoveError("");
      const issueId = issue.id;
      previousBoard = board;
      setMovingIssueId(issueId);
      setBoard((current) => moveIssueBetweenColumns(current, issueId, column.id, status));
      await api.post(`/api/agile/issues/${issueId}/move/`, { column_id: column.id, status, transition_comment: comment.trim() });
      setPendingMove(null);
      await fetchBoard();
    } catch (error) {
      if (previousBoard) setBoard(previousBoard);
      setMoveError(errorMessage(error, "The issue could not be moved."));
    } finally {
      setMovingIssueId(null);
    }
  };

  const handleCreateIssue = async (event) => {
    event.preventDefault();
    if (!newIssueTitle.trim() || !board?.project_id || saving) return;
    setSaving(true);
    setFormError("");
    try {
      await api.post(`/api/agile/projects/${board.project_id}/issues/`, { title: newIssueTitle.trim() });
      setShowCreateIssue(false);
      setNewIssueTitle("");
      await fetchBoard();
    } catch (error) {
      setFormError(errorMessage(error, "The issue could not be created."));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteIssue = async () => {
    if (!deleteIssue || saving) return;
    setSaving(true);
    setFormError("");
    try {
      await api.delete(`/api/agile/issues/${deleteIssue.id}/`);
      setDeleteIssue(null);
      await fetchBoard();
    } catch (error) {
      setFormError(errorMessage(error, "The issue could not be deleted."));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="pw-page" role="status">Loading board…</div>;
  if (!board) return <div className="pw-page">
    <SectionMessage tone="error">{loadError || "Board not found."} <Button onClick={fetchBoard}>Retry</Button></SectionMessage>
  </div>;

  const columns = board.columns || [];
  const allIssues = columns.flatMap((column) => column.issues || []);
  const assigneeNames = [...new Set(allIssues.map((issue) => issue.assignee).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const currentLane = columns.find((column) => String(column.id) === laneId) ||
    columns.find((column) => column.status === "in_progress" && column.issues?.length) ||
    columns.find((column) => column.issues?.length) || columns[0];
  const totalInFlight = allIssues.filter((issue) => IN_FLIGHT.has(issue.status)).length;
  const totalBlocked = allIssues.filter((issue) => issue.is_blocked).length;
  const visibleByLane = new Map(columns.map((column) => [column.id, (column.issues || []).filter((issue) => (
    matchesWorkQuery(issue, query) && (!assigneeFilter || (assigneeFilter === "unassigned" ? !issue.assignee : issue.assignee === assigneeFilter))
  ))]));
  const hasFilters = Boolean(query || assigneeFilter);

  return (
    <div className="pw-page kw-board">
      <WorkHeader title={board.name} breadcrumb={[
        { label: "Projects", to: "/projects" },
        ...(board.project_id ? [{ label: board.project_name || "Project", to: `/projects/${board.project_id}?tab=boards` }] : []),
      ]} meta={<span className="kw-board-totals">
        <span>{allIssues.length} issues</span><span>{totalInFlight} in progress</span>
        {totalBlocked > 0 && <span className="kw-board-alert">{totalBlocked} blocked</span>}
      </span>} actions={board.can_create !== false && <Button appearance="primary" iconBefore={<PlusIcon width={16} />}
        onClick={() => { setFormError(""); setShowCreateIssue(true); }}>New issue</Button>} />
      {board.project_id && <ProjectNavigation projectId={board.project_id} />}
      <div className="kb-tools">
        <WorkSearch label="Search board" value={query} onChange={setQuery} />
        <select aria-label="Filter by assignee" className="atlas-input" value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)}>
          <option value="">All assignees</option>
          <option value="unassigned">Unassigned</option>
          {assigneeNames.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        {hasFilters && <Button appearance="subtle" onClick={() => { setQuery(""); setAssigneeFilter(""); }}>Clear filters</Button>}
        <Button className="kb-refresh" appearance="subtle" iconBefore={<ArrowPathIcon width={16} />} onClick={fetchBoard}>Refresh</Button>
      </div>
      {currentLane && <div className="kb-lane-picker">
        <label htmlFor="board-stage">Stage</label>
        <select id="board-stage" className="atlas-input" value={currentLane.id} onChange={(event) => setLaneId(event.target.value)}>
          {columns.map((column) => <option key={column.id} value={column.id}>{column.name} ({visibleByLane.get(column.id).length})</option>)}
        </select>
      </div>}
      {(moveError || loadError) && <SectionMessage tone="error">{moveError || loadError}</SectionMessage>}

      {columns.length === 0 ? <EmptyState title="No stages on this board" /> : (
        <div className="kb-board" aria-label="Kanban board" tabIndex={0}>
          {columns.map((column) => {
            const cards = visibleByLane.get(column.id);
            const laneIsDropTarget = allowedLane(draggedIssue, column);
            return (
              <section key={column.id} aria-labelledby={`stage-${column.id}`}
                className="kb-col" data-status={column.status} data-mobile-active={currentLane?.id === column.id}
                data-drop-active={laneIsDropTarget && dropLaneId === column.id}
                onDragOver={(event) => {
                  if (!laneIsDropTarget) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setDropLaneId(column.id);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setDropLaneId(null);
                }}
                onDrop={(event) => { event.preventDefault(); if (laneIsDropTarget) moveIssue(draggedIssue, column); }}>
                <div className="kb-col-head">
                  <h2 id={`stage-${column.id}`}>{column.name}</h2>
                  <span className="kb-col-count">{cards.length}</span>
                </div>
                <div className="kb-col-body">
                  {!cards.length && <p className="kb-col-empty">{hasFilters ? "No matching issues" : "No issues in this stage"}</p>}
                  {cards.map((issue) => {
                    const destinations = columns.filter((lane) => allowedLane(issue, lane));
                    return (
                      <article key={issue.id} className={`kb-card${movingIssueId === issue.id ? " is-moving" : ""}`}
                        draggable={movingIssueId === null && destinations.length > 0}
                        onDragStart={(event) => {
                          event.dataTransfer.setData("text/plain", String(issue.id));
                          event.dataTransfer.effectAllowed = "move";
                          setDraggedIssue(issue);
                        }}
                        onDragEnd={clearDrag}>
                        <div className="kb-card-top">
                          <span className="kb-card-key">{issue.key || `ISS-${issue.id}`}</span>
                          <span className="kb-card-type">{formatIssueType(issue.issue_type)}</span>
                        </div>
                        <Link className="kb-card-title" to={`/issues/${issue.id}`}>{issue.title}</Link>
                        <div className="kb-card-meta">
                          {issue.is_blocked && <Lozenge variant="removed">Blocked</Lozenge>}
                          {issue.priority && <span className={`kb-pri ${priorityClass(issue.priority)}`}>{issue.priority}</span>}
                          {issue.story_points != null && <span>{issue.story_points} pts</span>}
                        </div>
                        <div className="kb-card-controls">
                          <span className="kb-assignee">
                            {issue.assignee ? <><Avatar size="sm" name={issue.assignee} /><span>{issue.assignee}</span></> : "Unassigned"}
                          </span>
                          {destinations.length > 0 && <select className="atlas-input kb-move" aria-label={`Move ${issue.key || issue.title}`} value=""
                            disabled={movingIssueId !== null}
                            onChange={(event) => moveIssue(issue, destinations.find((lane) => String(lane.id) === event.target.value))}>
                            <option value="">{movingIssueId === issue.id ? "Moving…" : "Move"}</option>
                            {destinations.map((lane) => <option key={lane.id} value={lane.id}>{lane.name}</option>)}
                          </select>}
                          {board.can_delete !== false && <button type="button" className="kb-del" aria-label={`Delete ${issue.key || issue.title}`}
                            onClick={() => { setFormError(""); setDeleteIssue(issue); }}><TrashIcon width={15} /></button>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {pendingMove && (
        <WorkDialog title={`Move to ${pendingMove.column.name}`} busy={movingIssueId !== null} onClose={() => setPendingMove(null)}>
          <form className="pw-form" onSubmit={(event) => {
            event.preventDefault();
            moveIssue(pendingMove.issue, pendingMove.column, pendingMove.comment);
          }}>
            <label>Transition comment
              <textarea className="atlas-input" value={pendingMove.comment}
                onChange={(event) => setPendingMove({ ...pendingMove, comment: event.target.value })} required />
            </label>
            {moveError && <p role="alert">{moveError}</p>}
            <button className="atlas-btn atlas-btn--primary" type="submit"
              disabled={movingIssueId !== null || !pendingMove.comment.trim()}>Move issue</button>
          </form>
        </WorkDialog>
      )}
      {deleteIssue && <WorkDialog title="Delete issue" busy={saving} onClose={() => setDeleteIssue(null)}>
        <p>{deleteIssue.key} · {deleteIssue.title}</p>
        {formError && <SectionMessage tone="error">{formError}</SectionMessage>}
        <div className="pw-form-footer">
          <Button isDisabled={saving} onClick={() => setDeleteIssue(null)}>Cancel</Button>
          <Button appearance="danger" isDisabled={saving} onClick={handleDeleteIssue}>{saving ? "Deleting…" : "Delete issue"}</Button>
        </div>
      </WorkDialog>}
      {showCreateIssue ? (
        <WorkDialog title="Create issue" busy={saving} onClose={() => setShowCreateIssue(false)}>
          <form className="pw-form" onSubmit={handleCreateIssue}>
            {formError && <SectionMessage tone="error">{formError}</SectionMessage>}
            <input className="atlas-input" aria-label="Issue title" value={newIssueTitle}
              onChange={(event) => setNewIssueTitle(event.target.value)} placeholder="Issue title" required />
            <div className="pw-form-footer">
              <button type="button" className="atlas-btn atlas-btn--default" onClick={() => setShowCreateIssue(false)}>Cancel</button>
              <button type="submit" className="atlas-btn atlas-btn--primary" disabled={saving || !newIssueTitle.trim()}>{saving ? "Creating…" : "Create"}</button>
            </div>
          </form>
        </WorkDialog>
      ) : null}
    </div>
  );
}
