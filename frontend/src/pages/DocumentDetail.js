import CommentActions, { buildCommentTree } from "../components/CommentActions";
import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowDownTrayIcon,
  PencilIcon,
  ShareIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { useToast } from "../components/Toast";
import RecordPageHeader from "../components/RecordPageHeader";
import RecordDetailsToggle from "../components/RecordDetailsToggle";
import ContextPanel from "../components/ContextPanel";
import QuickLink from "../components/QuickLink";
import "../components/RecordSidebar.css";
import RichText from "../components/RichText";
import RecordTextEditor from "../components/RecordTextEditor";
import MentionTagInput from "../components/MentionTagInput";
import {
  Avatar,
  Button,
  Field,
  Lozenge,
  SectionMessage,
} from "../components/atlas";
import { useAgentContextHint } from "../components/AgentDock";

const DOC_TYPES = [
  { id: "policy", label: "Policy" },
  { id: "procedure", label: "Procedure" },
  { id: "guide", label: "Guide" },
  { id: "report", label: "Report" },
  { id: "other", label: "Other" },
];

function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function PageComment({ comment, documentId, onLike, onReply }) {
  const name = comment.user?.full_name || comment.author_name || comment.user_name || "User";
  return (
    <div id={`document-comment-${comment.id}`} className="record-notification-target record-page-comment">
      <div className="record-page-comment-main">
        <Avatar size="sm" name={name} />
        <div className="record-page-comment-content">
          <div><strong>{name}</strong><time dateTime={comment.created_at}>{formatDate(comment.created_at)}</time></div>
          <div className="record-comment-body"><RichText record content={comment.content || comment.body} /></div>
          <CommentActions comment={comment} authorName={name} onLike={onLike} onReply={onReply}
            likeUrl={`/api/business/documents/${documentId}/comments/${comment.id}/like/`} />
        </div>
      </div>
      {comment.children.length > 0 && (
        <div className="record-page-comment-children">
          {comment.children.map((child) => (
            <PageComment key={child.id} comment={child} documentId={documentId} onLike={onLike} onReply={onReply} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function DocumentDetail() {
  const { id } = useParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const toast = useToast?.() || { success: () => {}, error: () => {} };
  const apiBase = process.env.REACT_APP_API_URL || "";

  const [doc, setDoc] = useState(null);
  const [comments, setComments] = useState([]);
  const [postingComment, setPostingComment] = useState(false);
  const [commentError, setCommentError] = useState("");
  const [newComment, setNewComment] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [contextRefresh, setContextRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", document_type: "other", content: "" });
  const [fileUrl, setFileUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [headings, setHeadings] = useState([]);
  const bodyRef = useRef(null);

  useEffect(() => {
    if (!/^#document-comment-\d+$/.test(hash) || !comments.length || loading) return;
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [comments, hash, loading]);

  // Frame the agent dock around this page. Doc Drafter is the natural
  // specialist — summarize, draft follow-ups, generate updates.
  useAgentContextHint(
    doc
      ? {
          kind: "document",
          label: `Page · ${doc.title || `#${id}`}`,
          goalPrefix: `Page "${doc.title || `#${id}`}" — `,
          profile_slug: "doc-drafter",
        }
      : null
  );

  const authHeaders = () => {
    const token = localStorage.getItem("access_token") || localStorage.getItem("token");
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  useEffect(() => {
    fetchDocument();
    fetchComments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => () => {
    if (fileUrl) URL.revokeObjectURL(fileUrl);
  }, [fileUrl]);

  const fetchDocument = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${apiBase}/api/business/documents/${id}/`, { headers: authHeaders() });
      if (!res.ok) throw new Error("Failed to load document");
      const data = await res.json();
      setDoc(data);
      setForm({
        title: data.title || "",
        description: data.description || "",
        document_type: data.document_type || "other",
        content: data.content || "",
      });
      if (data.has_file) {
        const fileRes = await fetch(`${apiBase}/api/business/documents/${id}/file/`, { headers: authHeaders() });
        if (fileRes.ok) {
          const blob = await fileRes.blob();
          if (fileUrl) URL.revokeObjectURL(fileUrl);
          setFileUrl(URL.createObjectURL(blob));
        }
      }
    } catch (err) {
      setError(err.message || "Failed to load document");
      setDoc(null);
    } finally {
      setLoading(false);
    }
  };

  const fetchComments = async () => {
    try {
      const res = await fetch(`${apiBase}/api/business/documents/${id}/comments/`, { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      setComments(Array.isArray(data) ? data : []);
    } catch (_) {}
  };

  const postComment = async (parentId, content) => {
    const res = await fetch(`${apiBase}/api/business/documents/${id}/comments/`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ content, ...(parentId ? { parent_reply_id: parentId } : {}) }),
    });
    if (!res.ok) throw new Error("Could not post your comment. Try again.");
    const data = await res.json();
    setComments((items) => [...items.filter((item) => item.id !== data.id), data]);
  };

  const updateCommentLike = (commentId, state) => {
    setComments((items) => items.map((item) => item.id === commentId ? { ...item, ...state } : item));
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (postingComment || !newComment.trim()) return;
    setPostingComment(true);
    setCommentError("");
    try {
      await postComment(null, newComment);
      setNewComment("");
      toast.success?.("Comment added");
    } catch (err) {
      setCommentError(err.message);
    } finally {
      setPostingComment(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`${apiBase}/api/business/documents/${id}/`, {
        method: "PUT",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error("Failed to update document");
      setEditing(false);
      await fetchDocument();
      toast.success?.("Page updated");
    } catch (err) {
      toast.error?.(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm("Delete this page?")) return;
    try {
      const res = await fetch(`${apiBase}/api/business/documents/${id}/`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error("Failed to delete");
      toast.success?.("Page deleted");
      navigate("/business/documents");
    } catch (err) {
      toast.error?.(err.message);
    }
  };

  const handleExportPDF = async () => {
    try {
      const res = await fetch(`${apiBase}/api/organizations/pdf/document/${id}/`, { headers: authHeaders() });
      if (!res.ok) throw new Error("Failed to export PDF");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = `${doc?.title || "document"}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success?.("PDF downloaded");
    } catch (err) {
      toast.error?.(err.message);
    }
  };

  useEffect(() => {
    const elements = bodyRef.current?.querySelectorAll("h1, h2, h3") || [];
    const outline = Array.from(elements).flatMap((heading, index) => {
      const text = heading.textContent.trim();
      if (!text) return [];
      const id = `page-heading-${index + 1}`;
      heading.id = id;
      return [{ id, text, level: Number(heading.tagName[1]) }];
    });
    setHeadings(outline);
    const target = outline.find(({ id }) => window.location.hash === `#${id}`);
    if (!target) return undefined;
    const frame = window.requestAnimationFrame(() => document.getElementById(target.id)?.scrollIntoView());
    return () => window.cancelAnimationFrame(frame);
  }, [doc?.content, editing, loading]);

  const sharePage = async () => {
    try {
      const url = new URL(window.location.href);
      if (!/^#page-heading-\d+$/.test(url.hash)) url.hash = "";
      await navigator.clipboard.writeText(url.href);
      toast.success?.(url.hash ? "Section link copied" : "Page link copied");
    } catch {
      toast.error?.("Couldn't copy the page link. You can copy it from the address bar.");
    }
  };

  if (loading) {
    return <div style={{ padding: 32, color: "var(--app-muted)" }}>Loading page…</div>;
  }
  if (!doc) {
    return (
      <div style={{ padding: 32 }}>
        <SectionMessage tone="error" title="Page not found">
          {error || "We couldn't find that page."}
        </SectionMessage>
      </div>
    );
  }

  return (
    <div className="memory-page memory-page--documents">
      <RecordPageHeader
        breadcrumb={[
          { label: "Pages", to: "/business/documents" },
          { label: DOC_TYPES.find((type) => type.id === doc.document_type)?.label || "Page" },
        ]}
        title={doc.title || "Untitled"}
        subtitle={
          <span className="memory-byline">
            <Avatar size="sm" name={doc.created_by_name || doc.owner || "User"} />
            <span>{doc.created_by_name || doc.owner || "Unknown"}</span>
            <span style={{ color: "var(--app-text-disabled)" }}>·</span>
            <span>Last updated {formatDate(doc.updated_at || doc.created_at)}</span>
          </span>
        }
        actions={
          <>
            {editing ? (
              <>
                <Button appearance="subtle" onClick={() => setEditing(false)}>Cancel</Button>
                <Button appearance="primary" onClick={handleSave} isDisabled={busy}>{busy ? "Saving…" : "Save"}</Button>
              </>
            ) : (
              <>
                {detailsOpen && headings.length > 0 && <a className="atlas-btn atlas-btn--subtle memory-open-context" href="#page-outline">On this page</a>}
                <Button appearance="subtle" onClick={sharePage} iconBefore={<ShareIcon style={{ width: 14, height: 14 }} />}>Copy link</Button>
                <Button appearance="subtle" iconBefore={<ArrowDownTrayIcon style={{ width: 14, height: 14 }} />} onClick={handleExportPDF}>
                  Export PDF
                </Button>
                <Button appearance="primary" iconBefore={<PencilIcon style={{ width: 14, height: 14 }} />} onClick={() => setEditing(true)}>
                  Edit
                </Button>
              </>
            )}
            <RecordDetailsToggle open={detailsOpen} onToggle={() => setDetailsOpen((open) => !open)} controls="page-context" />
          </>
        }
      />

      {error ? <SectionMessage tone="error" style={{ marginTop: 16 }}>{error}</SectionMessage> : null}

      <div className={detailsOpen ? "memory-grid" : "memory-grid memory-grid--collapsed"}>
        <article className="memory-reader">
          {editing ? (
            <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <Field label="Title" htmlFor="edit-page-title" isRequired>
                <input id="edit-page-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="atlas-input" required />
              </Field>
              <Field label="Description" htmlFor="edit-page-description">
                <input id="edit-page-description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="atlas-input" />
              </Field>
              <Field label="Type" htmlFor="edit-page-document_type">
                <select id="edit-page-document_type" value={form.document_type} onChange={(e) => setForm({ ...form, document_type: e.target.value })} className="atlas-input">
                  {DOC_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </Field>
              <Field label="Content" htmlFor="edit-page-content" helpText="Plain text, Markdown, or HTML.">
                <RecordTextEditor label="Content" id="edit-page-content" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} className="atlas-input" rows={18} />
              </Field>
            </form>
          ) : (
            <>
              {doc.description ? (
                <p className="memory-doc-lead">{doc.description}</p>
              ) : null}
              {doc.has_file && fileUrl ? (
                <div style={{ marginBottom: 24, border: "1px solid var(--app-border)", borderRadius: 4, overflow: "hidden" }}>
                  {doc.file_type?.includes("pdf") ? (
                    <iframe src={fileUrl} title={doc.file_name || "Attached file"} style={{ width: "100%", height: 480, border: "none", background: "var(--n10)" }} />
                  ) : (
                    <div style={{ padding: 16, display: "flex", alignItems: "center", gap: 12 }}>
                      <span style={{ fontWeight: 600 }}>{doc.file_name}</span>
                      <Button appearance="subtle" size="sm" onClick={() => window.open(fileUrl)}>Open</Button>
                    </div>
                  )}
                </div>
              ) : null}
              {doc.content ? (
                <div ref={bodyRef}><RichText record content={doc.content} /></div>
              ) : (
                <p style={{ color: "var(--app-text-disabled)", fontSize: 14 }}>This page has no content yet.</p>
              )}
            </>
          )}

          <section className="memory-comments" id="page-comments">
            <h2 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 600 }}>
              Comments
              <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: "var(--app-muted)" }}>{comments.length}</span>
            </h2>
            <form onSubmit={handleAddComment} style={{ marginBottom: 16 }}>
              <MentionTagInput
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Leave a comment. Type @ to mention someone."
                aria-label="Comment"
                className="atlas-input"
                rows={3}
              />
              {commentError && <p role="alert">{commentError}</p>}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                <Button appearance="primary" type="submit" isDisabled={postingComment || !newComment.trim()}>
                  {postingComment ? "Posting…" : "Post comment"}
                </Button>
              </div>
            </form>
            <div>
              {buildCommentTree(comments, "parent_comment").map((comment) => (
                <PageComment key={comment.id} comment={comment} documentId={id}
                  onLike={updateCommentLike} onReply={postComment} />
              ))}
              {comments.length === 0 ? <p style={{ fontSize: 13, color: "var(--app-muted)" }}>No comments yet.</p> : null}
            </div>
          </section>
        </article>

        <aside id="page-context" hidden={!detailsOpen} className="memory-rail" aria-label="Page context">
          {headings.length > 0 && (
            <section id="page-outline">
              <h2>On this page</h2>
              <nav className="memory-outline" aria-label="On this page">
                {headings.map((heading) => (
                  <a key={heading.id} href={`#${heading.id}`} style={{ paddingInlineStart: Math.min(heading.level - 1, 3) * 10 }}>
                    {heading.text}
                  </a>
                ))}
                <a href="#page-comments">Comments</a>
              </nav>
            </section>
          )}
          <section>
            <h2>Page details</h2>
            <dl className="record-metadata">
              <div><dt>Type</dt><dd><Lozenge>{doc.document_type || "other"}</Lozenge></dd></div>
              <div><dt>Created</dt><dd>{formatDate(doc.created_at)}</dd></div>
              <div><dt>Activity</dt><dd><a href="#page-comments">Comments ({comments.length})</a></dd></div>
              {Array.isArray(doc.tags) && doc.tags.length > 0 && (
                <div><dt>Tags</dt><dd className="record-tags">{doc.tags.map((tag) => <span key={tag}>{tag}</span>)}</dd></div>
              )}
            </dl>
          </section>
          <QuickLink sourceType="business.document" sourceId={id} onLinked={() => setContextRefresh((value) => value + 1)} />
          <ContextPanel key={id} contentType="business.document" objectId={id} refreshKey={contextRefresh} />
          <details className="memory-article-tools">
            <summary>Page actions</summary>
            <Button appearance="danger" size="sm" iconBefore={<TrashIcon style={{ width: 12, height: 12 }} />} onClick={handleDelete}>
              Delete page
            </Button>
          </details>
        </aside>
      </div>
    </div>
  );
}
