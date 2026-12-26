import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { PlusIcon, TrashIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import { ProjectNavigation, WorkDialog, WorkHeader, WorkStats } from "../components/ProjectWorkspace";
import "./KanbanBoard.css";

const IN_FLIGHT = ["in progress", "in review", "review", "testing"];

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

  useEffect(() => { fetchBoard(); }, [boardId]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchBoard = async () => {
    try {
      const response = await api.get(`/api/agile/boards/${boardId}/`);
      setBoard(response.data);
    } catch (error) {
      console.error("Failed to fetch board:", error);
      setBoard(null);
    } finally {
      setLoading(false);
    }
  };

  const moveIssue = async (issue, column, comment = "") => {
    if (!issue || !column || !board?.columns || movingIssueId !== null) return;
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
      setDraggedIssue(null);
      await api.post(`/api/agile/issues/${issueId}/move/`, { column_id: column.id, status, transition_comment: comment.trim() });
      setPendingMove(null);
      await fetchBoard();
    } catch (error) {
      if (previousBoard) setBoard(previousBoard);
      const responseData = error?.response?.data;
      setMoveError(responseData?.errors?.join(", ") || responseData?.error || responseData?.message || "Failed to move issue.");
      setDraggedIssue(null);
    } finally {
      setMovingIssueId(null);
    }
  };

  const handleCreateIssue = async () => {
    if (!newIssueTitle.trim() || !board?.project_id) return;
    try {
      await api.post(`/api/agile/projects/${board.project_id}/issues/`, { title: newIssueTitle.trim() });
      setShowCreateIssue(false);
      setNewIssueTitle("");
      fetchBoard();
    } catch (error) {
      console.error("Failed to create issue:", error);
    }
  };

  const handleDeleteIssue = async (issueId) => {
    if (!window.confirm("Delete this issue?")) return;
    try {
      await api.delete(`/api/agile/issues/${issueId}/`);
      fetchBoard();
    } catch (error) {
      console.error("Failed to delete issue:", error);
    }
  };

  if (loading) {
    return <div className="kb"><div className="kb-loading"><div className="kb-spinner" /></div></div>;
  }
  if (!board) {
    return <div className="kb"><div className="kb-missing">Board not found.</div></div>;
  }

  const columns = board.columns || [];
  const colCount = (c) => c.issue_count || (c.issues || []).length || 0;
  const totalIssues = columns.reduce((sum, c) => sum + colCount(c), 0);
  const inFlight = columns.reduce(
    (sum, c) => (IN_FLIGHT.includes(String(c.name || "").toLowerCase()) ? sum + colCount(c) : sum),
    0
  );

  return (
    <div className="pw-page">
      <WorkHeader title={board.name} breadcrumb={[
        { label: "Projects", to: "/projects" },
        ...(board.project_id ? [{ label: board.project_name || "Project", to: `/projects/${board.project_id}?tab=boards` }] : []),
      ]} actions={<button type="button" className="atlas-btn atlas-btn--primary" onClick={() => setShowCreateIssue(true)}><PlusIcon width={16} /> New issue</button>} />
      {board.project_id && <ProjectNavigation projectId={board.project_id} />}
      <div style={{ marginTop: 12 }}><WorkStats items={[["Lanes", columns.length], ["Issues", totalIssues], ["In flight", inFlight]]} /></div>
      {moveError ? <div className="kb-error">{moveError}</div> : null}

      {columns.length === 0 ? (
        <div className="kb-missing">No columns on this board yet.</div>
      ) : (
        <div className="kb-board">
          {columns.map((column) => (
            <section
              key={column.id}
              className="kb-col"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(event) => { event.preventDefault(); moveIssue(draggedIssue, column); }}
            >
              <div className="kb-col-head">
                <span className="kb-col-name">{column.name}</span>
                <span className="kb-col-count">{colCount(column)}</span>
              </div>
              <div className="kb-col-body">
                {(column.issues || []).length === 0 ? (
                  <div className="kb-col-empty">Drop issues here</div>
                ) : (
                  (column.issues || []).map((issue) => {
                    const assignee = issue.assignee_name || issue.assignee || "";
                    return (
                      <article
                        key={issue.id}
                        className={`kb-card ${movingIssueId === issue.id ? "is-moving" : ""}`}
                        draggable={movingIssueId === null}
                        onDragStart={(event) => { event.dataTransfer.setData("text/plain", String(issue.id)); setDraggedIssue(issue); }}
                        onDragEnd={() => setDraggedIssue(null)}
                      >
                        <div className="kb-card-top">
                          <span className="kb-card-key">{issue.key || `ISS-${issue.id}`}</span>
                          <button
                            type="button"
                            className="kb-del"
                            aria-label="Delete issue"
                            onClick={() => handleDeleteIssue(issue.id)}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                        <Link className="kb-card-title" to={`/issues/${issue.id}`}>{issue.title}</Link>
                        <div className="kb-card-meta">
                          <span className={`kb-pri ${priorityClass(issue.priority)}`}>{issue.priority || "medium"}</span>
                          {assignee ? (
                            <span className="kb-assignee">
                              <span className="kb-assignee-mark">{assignee.charAt(0).toUpperCase()}</span>
                              {assignee}
                            </span>
                          ) : null}
                        </div>
                        <select className="atlas-input kb-move" aria-label={`Move ${issue.key || issue.title}`} value=""
                          disabled={movingIssueId !== null}
                          onChange={(event) => moveIssue(issue, columns.find((lane) => String(lane.id) === event.target.value))}>
                          <option value="">{movingIssueId === issue.id ? "Moving…" : "Move to…"}</option>
                          {columns.filter((lane) => lane.id !== column.id && (issue.status === lane.status || issue.allowed_transitions?.some((rule) => rule.status === lane.status)))
                            .map((lane) => <option key={lane.id} value={lane.id}>{lane.name}</option>)}
                        </select>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          ))}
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
      {showCreateIssue ? (
        <WorkDialog title="Create issue" onClose={() => setShowCreateIssue(false)}>
          <form className="pw-form" onSubmit={(event) => { event.preventDefault(); handleCreateIssue(); }}>
            <input className="atlas-input" aria-label="Issue title" value={newIssueTitle}
              onChange={(event) => setNewIssueTitle(event.target.value)} placeholder="Issue title" required />
            <div className="pw-form-footer">
              <button type="button" className="atlas-btn atlas-btn--default" onClick={() => setShowCreateIssue(false)}>Cancel</button>
              <button type="submit" className="atlas-btn atlas-btn--primary" disabled={!newIssueTitle.trim()}>Create</button>
            </div>
          </form>
        </WorkDialog>
      ) : null}
    </div>
  );
}
