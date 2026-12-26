import { Fragment } from "react";
import { Dialog } from "@headlessui/react";
import { ArrowTurnDownRightIcon, BugAntIcon, CheckCircleIcon, DocumentTextIcon, MagnifyingGlassIcon, RectangleGroupIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { Link, NavLink } from "react-router-dom";
import { Avatar, IconButton, Lozenge } from "./atlas";
import "../styles/projectWorkspace.css";

const PROJECT_SECTIONS = [
  ["Overview", ""], ["Delivery", "/delivery"], ["Backlog", "/backlog"],
  ["Roadmap", "/roadmap"], ["Releases", "/releases"],
];

export function ProjectNavigation({ projectId }) {
  return (
    <nav className="pw-nav" aria-label="Project sections">
      {PROJECT_SECTIONS.map(([label, path]) => (
        <NavLink key={label} end to={`/projects/${projectId}${path}`}>{label}</NavLink>
      ))}
    </nav>
  );
}

export function WorkHeader({ title, description, breadcrumb, actions, mark, meta }) {
  return (
    <header className="pw-header">
      {breadcrumb?.length > 0 && (
        <nav className="atlas-breadcrumb" aria-label="Breadcrumb">
          {breadcrumb.map(({ label, to }, index) => (
            <Fragment key={to || label}>
              {index > 0 && <span className="sep" aria-hidden="true">/</span>}
              {to ? <Link to={to}>{label}</Link> : <span>{label}</span>}
            </Fragment>
          ))}
        </nav>
      )}
      <div className="pw-header-row">
        <div className="pw-header-content">
          <div className="pw-title-row">
            {mark}
            <h1>{title}</h1>
          </div>
          {meta && <div className="pw-meta">{meta}</div>}
          {description && <p className="pw-description">{description}</p>}
        </div>
        {actions && <div className="pw-actions">{actions}</div>}
      </div>
    </header>
  );
}

export function WorkStats({ items }) {
  return (
    <div className="pw-stats">
      {items.map(([label, value]) => (
        <div key={label} className="pw-panel pw-stat"><span>{label}</span><strong>{value}</strong></div>
      ))}
    </div>
  );
}

export function WorkDialog({ children, onClose, title, busy = false }) {
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} className="pw-dialog">
      <div className="pw-dialog-backdrop" aria-hidden="true" />
      <div className="pw-dialog-position">
        <Dialog.Panel className="pw-dialog-panel">
          <div className="pw-dialog-heading">
            <Dialog.Title>{title}</Dialog.Title>
            <IconButton icon={<XMarkIcon width={18} height={18} />} label="Close" onClick={onClose} disabled={busy} />
          </div>
          <div className="pw-dialog-content">{children}</div>
        </Dialog.Panel>
      </div>
    </Dialog>
  );
}

export function WorkSearch({ label, value, onChange }) {
  return (
    <label className="pw-search">
      <MagnifyingGlassIcon aria-hidden="true" />
      <input aria-label={label} className="atlas-input" type="search" placeholder={label} value={value}
        onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function matchesWorkQuery(issue, query) {
  const term = query.trim().toLowerCase();
  return [issue.key, issue.title || issue.summary, issue.assignee_name || issue.assignee]
    .some((value) => String(value || "").toLowerCase().includes(term));
}

const issueTypes = {
  bug: ["Bug", BugAntIcon],
  epic: ["Epic", RectangleGroupIcon],
  story: ["Story", DocumentTextIcon],
  subtask: ["Subtask", ArrowTurnDownRightIcon],
  task: ["Task", CheckCircleIcon],
};

function orderIssueRows(issues) {
  const byId = new Map(issues.map((issue) => [String(issue.id), issue]));
  const children = new Map();
  const roots = [];
  for (const issue of issues) {
    const parentId = String(issue.parent_issue_id);
    if (byId.has(parentId) && parentId !== String(issue.id)) {
      if (!children.has(parentId)) children.set(parentId, []);
      children.get(parentId).push(issue);
    } else {
      roots.push(issue);
    }
  }

  const rows = [];
  const seen = new Set();
  for (const root of [...roots, ...issues]) {
    const branch = [[root, 0]];
    while (branch.length) {
      const [issue, depth] = branch.pop();
      const id = String(issue.id);
      if (seen.has(id)) continue;
      seen.add(id);
      rows.push({ issue, depth });
      const next = children.get(id) || [];
      for (let index = next.length - 1; index >= 0; index -= 1) {
        branch.push([next[index], depth + 1]);
      }
    }
  }
  return rows;
}

export function WorkIssueList({ issues, empty = "No issues yet.", renderAction, onDragStart, onDragEnd }) {
  if (!issues.length) return <p className="pw-empty">{empty}</p>;
  return (
    <ul className="pw-issues">
      {orderIssueRows(issues).map(({ issue, depth }) => {
        const assignee = issue.assignee_name || issue.assignee || "Unassigned";
        const [type, TypeIcon] = issueTypes[issue.issue_type] || issueTypes.task;
        return (
          <li className="pw-issue-row" key={issue.id} draggable={onDragStart ? true : undefined}
            onDragStart={onDragStart ? (event) => onDragStart(event, issue) : undefined} onDragEnd={onDragEnd}>
            <Link className="pw-issue-link" to={`/issues/${issue.id}`} style={{ "--pw-issue-depth": Math.min(depth, 3) }}>
              <span className="pw-issue-type" data-type={issue.issue_type || "task"} role="img" aria-label={type}>
                <TypeIcon width={15} aria-hidden="true" />
              </span>
              <span className="pw-issue-identity">
                <span className="pw-key">{issue.key || `#${issue.id}`}</span>
                <span>{issue.title || issue.summary || "Untitled issue"}</span>
              </span>
            </Link>
            <div className="pw-issue-meta">
              {issue.status && <Lozenge status={issue.status}>{String(issue.status).replaceAll("_", " ")}</Lozenge>}
              {issue.priority && <span className="pw-priority">{issue.priority} priority</span>}
              {issue.story_points != null && <span aria-label={`${issue.story_points} story points`}>{issue.story_points} pts</span>}
              <span className="pw-assignee"><Avatar size="sm" name={assignee} src={issue.assignee_avatar} /><span>{assignee}</span></span>
            </div>
            {renderAction && <div className="pw-issue-action">{renderAction(issue)}</div>}
          </li>
        );
      })}
    </ul>
  );
}
