import React, { useEffect, useRef, useState } from "react";
import { Dialog } from "@headlessui/react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  ArrowDownRight, ArrowUpRight, Check, ChevronDown, CircleDot, Flag, GitPullRequest,
  Lightbulb, MessageSquare, Plus, Search, X,
} from "lucide-react";
import { Avatar, Breadcrumb, Button, SectionMessage } from "../components/atlas";
import { useAgentContextHint } from "../components/AgentDock";
import { useToast } from "../components/Toast";
import api from "../services/api";
import { createPlainTextPreview } from "../utils/textPreview";
import "./ProjectDelivery.css";

const BLOCKER_TYPES = [
  ["technical", "Technical"],
  ["decision", "Decision needed"],
  ["dependency", "Dependency"],
  ["resource", "Resource"],
  ["external", "External"],
];

const SECTION_IDS = {
  attention: "delivery-attention",
  progress: "delivery-progress",
  shipped: "delivery-shipped",
};

function errorMessage(error, fallback) {
  const problem = error?.response?.data;
  if (typeof problem?.detail === "string") return problem.detail;
  if (typeof problem?.error === "string") return problem.error;
  if (problem && typeof problem === "object") {
    const first = Object.values(problem).flat().find((value) => typeof value === "string");
    if (first) return first;
  }
  return fallback;
}

function friendlyDate(timestamp) {
  if (!timestamp) return "";
  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function safeSource(value) {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol)) return null;
    const isGitHub = url.hostname === "github.com" && !url.username && !url.password;
    const label = isGitHub ? (/\/pull\/\d+/.test(url.pathname) ? "GitHub pull request" : "GitHub") : "Work link";
    return { url: url.href, label };
  } catch {
    return null;
  }
}

function EvidenceLinks({ item }) {
  const source = safeSource(item.source_url);
  return (
    <div className="delivery-evidence">
      {item.discussion && (
        <Link to={`/conversations/${item.discussion.id}`} title={item.discussion.title}>
          <MessageSquare aria-hidden="true" /> Discussion
        </Link>
      )}
      {item.decision && (
        <Link to={`/decisions/${item.decision.id}`} title={item.decision.title}>
          <Lightbulb aria-hidden="true" /> Decision
        </Link>
      )}
      {item.issue && (
        <Link to={`/issues/${item.issue.id}`} title={item.issue.title}>
          <CircleDot aria-hidden="true" /> {item.issue.title}
        </Link>
      )}
      {source && (
        <a href={source.url} target="_blank" rel="noreferrer">
          <GitPullRequest aria-hidden="true" /> {source.label} <ArrowUpRight aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

function DeliveryItem({ item, onEdit, onResolve, decisionPath }) {
  const isBlocker = item.kind === "blocker";
  const actionable = isBlocker && item.status !== "resolved" && item.can_edit !== false;
  const needsDecision = isBlocker && item.type === "decision" && item.status !== "resolved";
  const titlePath = { decision: "decisions", issue: "issues" }[item.kind];
  const description = createPlainTextPreview(item.description, "", 260);
  const rationale = createPlainTextPreview(item.rationale, "", 220);
  const outcome = createPlainTextPreview(item.outcome, "", 260);

  return (
    <li className="delivery-item">
      <div className="delivery-item__tagline">
        <span className="delivery-item__status" data-kind={needsDecision ? "decision" : item.kind}>
          {item.issue_key || (needsDecision ? "Decision needed" : item.status_label)}
        </span>
        <time dateTime={item.date || undefined}>{friendlyDate(item.date)}</time>
      </div>
      <h3>
        {titlePath ? <Link to={`/${titlePath}/${item.id}`}>{item.title}</Link> : item.title}
      </h3>
      {description && <p>{description}</p>}
      {rationale && <p><strong>Rationale</strong> {rationale}</p>}
      {outcome && <p className="delivery-item__outcome"><strong>Outcome</strong> {outcome}</p>}
      <EvidenceLinks item={item} />
      <div className="delivery-item__footer">
        <span className="delivery-owner">
          {item.owner && <Avatar size="xs" name={item.owner.name} />}
          {item.owner?.name || (item.kind === "pull_request" ? "GitHub" : "Unassigned")}
        </span>
        {actionable && (
          <div className="delivery-item__actions">
            {needsDecision && item.discussion && decisionPath && (
              <Link className="delivery-decision-link" to={`${decisionPath}&conversation=${item.discussion.id}`}>
                Record decision
              </Link>
            )}
            <Button size="sm" appearance="subtle" onClick={() => onEdit(item)} aria-label={`Edit ${item.title}`}>Edit</Button>
            <Button size="sm" onClick={() => onResolve(item)} aria-label={`Resolve ${item.title}`}>Resolve</Button>
          </div>
        )}
      </div>
    </li>
  );
}

function DeliverySection({ id, icon: Icon, title, items, empty, action, ...itemActions }) {
  return (
    <section className="delivery-section" id={id} aria-labelledby={`${id}-heading`}>
      <header className="delivery-section__head">
        <span className="delivery-section__icon"><Icon aria-hidden="true" /></span>
        <h2 id={`${id}-heading`}>{title}</h2>
        <span className="delivery-section__count">{items.length}</span>
      </header>
      {items.length ? (
        <ul className="delivery-section__list">
          {items.map((item) => <DeliveryItem key={`${item.kind}-${item.id}`} item={item} {...itemActions} />)}
        </ul>
      ) : (
        <div className="delivery-section__empty">
          <p>{empty}</p>
          {action}
        </div>
      )}
    </section>
  );
}

function RecordPicker({ endpoint, kind, label, value, onChange }) {
  const details = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get(`${endpoint}options/`, {
          params: { kind, q: query }, signal: controller.signal,
        });
        if (!controller.signal.aborted) setRecords(data);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, query ? 230 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [endpoint, kind, open, query]);

  function select(record) {
    onChange(record);
    setQuery("");
    details.current.open = false;
    details.current.querySelector("summary")?.focus();
  }

  return (
    <details
      className="delivery-picker" ref={details}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (event.currentTarget.open) input.current?.focus();
      }}
    >
      <summary><span>{label}{value ? ` · ${value.title}` : ""}</span><ChevronDown aria-hidden="true" /></summary>
      <div className="delivery-picker__body">
        <div className="delivery-picker__search">
          <Search aria-hidden="true" />
          <input
            ref={input}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${label.toLowerCase()}`}
            aria-label={`Search ${label.toLowerCase()}`}
          />
        </div>
        <div className="delivery-picker__results" aria-busy={loading}>
          {value && <button type="button" onClick={() => select(null)}>Clear selection</button>}
          {loading ? <p role="status">Searching…</p> : error ? <p role="alert">Unable to load records.</p> :
            records.length ? records.map((record) => (
              <button type="button" key={record.id} onClick={() => select(record)}>{record.title}</button>
            )) : <p>No matches.</p>}
        </div>
      </div>
    </details>
  );
}

function BlockerDialog({ mode, item, initialIssue, endpoint, onClose, onSaved }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState(mode === "edit" ? item.description : "");
  const [type, setType] = useState("technical");
  const [owner, setOwner] = useState(item?.owner ? { id: item.owner.id, title: item.owner.name } : null);
  const [discussion, setDiscussion] = useState(null);
  const [issue, setIssue] = useState(initialIssue || null);
  const [decision, setDecision] = useState(null);
  const [ticketUrl, setTicketUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const firstField = useRef(null);
  const creating = mode === "report";
  const resolving = mode === "resolve";
  const dialogTitle = { report: "Raise a blocker", edit: "Edit blocker", resolve: "Resolve blocker" }[mode];

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFailure("");
    try {
      if (creating) {
        await api.post(endpoint, {
          title: title.trim(), description: description.trim(), type,
          assigned_to_id: owner?.id ?? null, conversation_id: discussion?.id ?? null,
          issue_id: issue?.id ?? null, ticket_url: ticketUrl.trim(),
        });
      } else {
        const changes = resolving
          ? { resolution_notes: notes.trim(), resolution_decision_id: decision?.id ?? null }
          : {
            assigned_to_id: owner?.id ?? null,
            ...(description !== item.description ? { description: description.trim() } : {}),
          };
        await api.patch(`${endpoint}blockers/${item.id}/`, changes);
      }
      onSaved();
    } catch (error) {
      setFailure(errorMessage(error, "The blocker could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={saving ? () => {} : onClose} initialFocus={firstField} className="delivery-dialog">
      <div className="delivery-dialog__backdrop" aria-hidden="true" />
      <div className="delivery-dialog__wrap">
        <Dialog.Panel className="delivery-dialog__panel">
          <div className="delivery-dialog__head">
            <Dialog.Title>{dialogTitle}</Dialog.Title>
            <button type="button" aria-label="Close" className="delivery-dialog__close" onClick={onClose} disabled={saving}>
              <X aria-hidden="true" />
            </button>
          </div>
          {item && <Dialog.Description>{item.title}</Dialog.Description>}
          <form className="delivery-form" onSubmit={submit}>
            {creating && (
              <>
                <label>Title
                  <input ref={firstField} required maxLength={255} value={title} onChange={(event) => setTitle(event.target.value)} />
                </label>
                <label>Type
                  <select value={type} onChange={(event) => setType(event.target.value)}>
                    {BLOCKER_TYPES.map(([value, text]) => <option value={value} key={value}>{text}</option>)}
                  </select>
                </label>
              </>
            )}
            {resolving ? (
              <>
                <label>What resolved it?
                  <textarea ref={firstField} required maxLength={4000} rows={4} value={notes} onChange={(event) => setNotes(event.target.value)} />
                </label>
                <RecordPicker endpoint={endpoint} kind="decision" label="Link a decision" value={decision} onChange={setDecision} />
              </>
            ) : (
              <>
                <label>What needs to happen next?
                  <textarea ref={creating ? undefined : firstField} required={creating} maxLength={4000} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} />
                </label>
                <RecordPicker endpoint={endpoint} kind="owner" label="Owner" value={owner} onChange={setOwner} />
              </>
            )}
            {creating && (
              <>
                <RecordPicker endpoint={endpoint} kind="discussion" label="Link a discussion" value={discussion} onChange={setDiscussion} />
                <RecordPicker endpoint={endpoint} kind="issue" label="Link a project issue" value={issue} onChange={setIssue} />
                <label>GitHub issue or pull request <span>Optional</span>
                  <input type="url" maxLength={200} value={ticketUrl} onChange={(event) => setTicketUrl(event.target.value)} placeholder="https://github.com/…" />
                </label>
              </>
            )}
            {failure && <SectionMessage tone="error" role="alert">{failure}</SectionMessage>}
            <div className="delivery-form__actions">
              <Button appearance="subtle" onClick={onClose} isDisabled={saving}>Cancel</Button>
              <Button
                type="submit" appearance="primary" isLoading={saving}
                isDisabled={resolving ? !notes.trim() : creating && (!description.trim() || !title.trim())}
              >
                {saving ? "Saving…" : mode === "edit" ? "Save changes" : dialogTitle}
              </Button>
            </div>
          </form>
        </Dialog.Panel>
      </div>
    </Dialog>
  );
}

function DeliveryView({ projectId }) {
  const { state } = useLocation();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState("");
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState(() => state?.blockedIssue ? { mode: "report", initialIssue: state.blockedIssue } : null);
  const endpoint = `/api/agile/projects/${projectId}/delivery/`;
  const project = data?.project;
  useAgentContextHint(project ? {
    kind: "project",
    label: `Delivery · ${project.name}`,
    goalPrefix: `For project "${project.name}", `,
    profile_slug: "general",
  } : null);

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal })
      .then(({ data: result }) => { if (!controller.signal.aborted) setData(result); })
      .catch((error) => {
        if (!controller.signal.aborted) setFailure(errorMessage(error, "Delivery could not be loaded."));
      });
    return () => controller.abort();
  }, [endpoint, version]);

  function reload() {
    setFailure("");
    setVersion((current) => current + 1);
  }

  function saved() {
    toast?.success?.({ report: "Blocker reported.", edit: "Blocker updated.", resolve: "Blocker resolved." }[dialog.mode]);
    setDialog(null);
    reload();
  }

  const report = () => setDialog({ mode: "report" });
  const recordDecision = `/decisions/new?project=${encodeURIComponent(projectId)}`;
  const attention = data ? [...data.blockers, ...data.pending_decisions] : [];

  return (
    <div className="delivery-page">
      <Breadcrumb items={[
        { label: "Projects", to: "/projects" },
        { label: project?.name || "Project", to: `/projects/${projectId}` },
        { label: "Delivery" },
      ]} />
      <header className="delivery-header">
        <h1>Delivery</h1>
        {project && <div className="delivery-header__actions">
          <Link className="atlas-btn atlas-btn--default" to={recordDecision}>Record decision</Link>
          {data.can_report !== false && (
            <Button appearance="primary" iconBefore={<Plus aria-hidden="true" />} onClick={report}>Raise a blocker</Button>
          )}
        </div>}
      </header>
      {failure && <SectionMessage tone="error" title="Couldn't load Delivery">
        {failure} <Button appearance="link" onClick={reload}>Try again</Button>
      </SectionMessage>}
      {!data && !failure && <p role="status" className="delivery-loading">Loading delivery…</p>}
      {data && (
        <>
          <nav className="delivery-index" aria-label="Delivery sections">
            <a href={`#${SECTION_IDS.attention}`}><Flag aria-hidden="true" /> Needs attention <strong>{attention.length}</strong><ArrowDownRight aria-hidden="true" /></a>
            <a href={`#${SECTION_IDS.progress}`}><CircleDot aria-hidden="true" /> In progress <strong>{data.in_progress.length}</strong><ArrowDownRight aria-hidden="true" /></a>
            <a href={`#${SECTION_IDS.shipped}`}><Check aria-hidden="true" /> Recently shipped <strong>{data.shipped.length}</strong><ArrowDownRight aria-hidden="true" /></a>
          </nav>
          <div className="delivery-grid">
            <div className="delivery-grid__column">
              <DeliverySection
                id={SECTION_IDS.attention} icon={Flag} title="Needs attention" items={attention}
                empty="There are no open blockers or decisions waiting for review."
                action={data.can_report !== false && <Button appearance="link" onClick={report}>Raise a blocker</Button>}
                decisionPath={recordDecision}
                onEdit={(item) => setDialog({ mode: "edit", item })}
                onResolve={(item) => setDialog({ mode: "resolve", item })}
              />
              {data.resolved_blockers.length > 0 && (
                <details className="delivery-history">
                  <summary><span>Recently resolved blockers</span><span>{data.resolved_blockers.length} <ChevronDown aria-hidden="true" /></span></summary>
                  <ul>{data.resolved_blockers.map((item) => <DeliveryItem key={item.id} item={item} />)}</ul>
                </details>
              )}
            </div>
            <div className="delivery-grid__column">
              <DeliverySection
                id={SECTION_IDS.progress} icon={CircleDot} title="In progress" items={data.in_progress}
                empty="No active issues or linked open pull requests."
                action={<Link to={`/projects/${projectId}/backlog`}>Open project backlog</Link>}
              />
              <DeliverySection
                id={SECTION_IDS.shipped} icon={Check} title="Recently shipped" items={data.shipped}
                empty="Completed issues, merged pull requests, and implemented decisions will appear here."
              />
            </div>
          </div>
        </>
      )}
      {dialog && data && (dialog.mode !== "report" || data.can_report !== false) && <BlockerDialog {...dialog} endpoint={endpoint} onClose={() => setDialog(null)} onSaved={saved} />}
    </div>
  );
}

export default function ProjectDelivery() {
  const { projectId } = useParams();
  return <DeliveryView key={projectId} projectId={projectId} />;
}
