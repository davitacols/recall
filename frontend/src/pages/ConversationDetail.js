import CommentActions, { buildCommentTree } from "../components/CommentActions";
import { useEffect, useRef, useState } from "react";
import { Dialog, Menu } from "@headlessui/react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  ChatBubbleLeftIcon,
  ChatBubbleLeftRightIcon,
  CheckCircleIcon,
  EllipsisHorizontalIcon,
  LinkIcon,
  InboxArrowDownIcon,
  InformationCircleIcon,
  ExclamationTriangleIcon,
  HandThumbUpIcon,
  LightBulbIcon,
  MegaphoneIcon,
  PencilSquareIcon,
  QuestionMarkCircleIcon,
  SparklesIcon,
  StarIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { StarIcon as StarSolidIcon } from "@heroicons/react/24/solid";
import RecordDetailsToggle from "../components/RecordDetailsToggle";
import { useToast } from "../components/Toast";
import { Avatar } from "../components/atlas";
import api from "../services/api";
import MentionTagInput from "../components/MentionTagInput";
import RichText from "../components/RichText";
import CapturedDiscussion from "../components/CapturedDiscussion";
import RecordTextEditor from "../components/RecordTextEditor";
import { getAvatarUrl } from "../utils/avatarUtils";
import AIAssistant from "../components/AIAssistant";
import ContextPanel from "../components/ContextPanel";
import QuickLink from "../components/QuickLink";
import { buildAskRecallPath } from "../utils/askRecall";
import { useAgentContextHint } from "../components/AgentDock";
import "./ConversationDetail.css";
import "../components/RecordSidebar.css";
import "../styles/recordPages.css";

const COMPACT_DETAILS_QUERY = "(max-width: 1100px)";

const REACTIONS = [
  { type: "agree", Icon: HandThumbUpIcon, label: "Like" },
  { type: "unsure", Icon: QuestionMarkCircleIcon, label: "Unsure" },
  { type: "concern", Icon: ExclamationTriangleIcon, label: "Concern" },
];

function typeMeta(postType) {
  const t = String(postType || "discussion").toLowerCase().replace(/\s+/g, "_");
  const map = {
    discussion: { Icon: ChatBubbleLeftRightIcon },
    question: { Icon: QuestionMarkCircleIcon },
    proposal: { Icon: LightBulbIcon },
    decision: { Icon: CheckCircleIcon },
    update: { Icon: MegaphoneIcon },
  };
  return map[t] || { Icon: ChatBubbleLeftRightIcon };
}

function ReplyItem({ reply, onEdit, onDelete, onReply, onLike, currentUserId }) {
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(reply.content);
  const [saving, setSaving] = useState(false);

  const authorName = typeof reply.author === "string" ? reply.author : reply.author?.username || "Unknown";
  const avatarUrl = getAvatarUrl(reply.author?.avatar || reply.author_avatar);
  const fallbackAvatar = getAvatarUrl(reply.author?.avatar_url);
  const isOwner = Number(reply.author?.id || reply.author_id) === Number(currentUserId);

  const save = async () => {
    if (saving || !editContent.trim()) return;
    setSaving(true);
    try {
      if (await onEdit(reply.id, editContent)) setIsEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div id={`reply-${reply.id}`} className="cd-reply record-notification-target">
      <div className="cd-reply-inner">
        <div className="cd-reply-head">
          <div className="cd-reply-author">
            <Avatar name={authorName} src={avatarUrl} fallbackSrc={fallbackAvatar} size="sm" />
            <div>
              <div className="cd-reply-name">{authorName}</div>
              <div className="cd-reply-date">{new Date(reply.created_at).toLocaleDateString()}</div>
            </div>
          </div>
          <div className="cd-reply-actions">
            {isOwner && (<>
              <button type="button" className="cd-reply-act" onClick={() => setIsEditing((v) => !v)}>
                {isEditing ? "Cancel" : "Edit"}
              </button>
              <button type="button" className="cd-reply-act danger" onClick={() => onDelete(reply.id)}>
                Delete
              </button>
            </>)}
          </div>
        </div>

        {isEditing ? (
          <>
            <RecordTextEditor
              label="Reply"
              inputComponent={MentionTagInput}
              className="cd-edit-area"
              style={{ minHeight: 90 }}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              rows={3}
            />
            <div className="cd-edit-actions">
              <button type="button" className="cd-btn cd-btn-primary" disabled={saving || !editContent.trim()} onClick={save}>
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </>
        ) : (
          <div className="cd-reply-body">
            <RichText record content={reply.content} />
            <CommentActions comment={reply} authorName={authorName} onReply={onReply} onLike={onLike}
              likeUrl={`/api/conversations/replies/${reply.id}/like/`} />
          </div>
        )}
      </div>

      {reply.children?.length ? (
        <div className="cd-reply-children">
          {reply.children.map((child) => (
            <ReplyItem
              key={child.id}
              reply={child}
              onReply={onReply}
              onLike={onLike}
              onEdit={onEdit}
              onDelete={onDelete}
              currentUserId={currentUserId}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function ConversationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { addToast } = useToast();

  const [conversation, setConversation] = useState(null);
  const [resolutionOpen, setResolutionOpen] = useState(false);
  const [resolutionSummary, setResolutionSummary] = useState("");
  const [recordDecision, setRecordDecision] = useState(false);
  const [decisionRationale, setDecisionRationale] = useState("");
  const [decisionOwner, setDecisionOwner] = useState("");
  const [workspaceMembers, setWorkspaceMembers] = useState([]);
  const [resolving, setResolving] = useState(false);
  const [resolutionError, setResolutionError] = useState("");
  const [contextRefresh, setContextRefresh] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [compactDetails, setCompactDetails] = useState(() => window.matchMedia(COMPACT_DETAILS_QUERY).matches);
  const [detailsSheetOpen, setDetailsSheetOpen] = useState(false);
  const detailsButton = useRef(null);

  const closeDetailsSheet = () => {
    setDetailsSheetOpen(false);
    requestAnimationFrame(() => detailsButton.current?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    const query = window.matchMedia(COMPACT_DETAILS_QUERY);
    const update = () => {
      setCompactDetails(query.matches);
      setDetailsSheetOpen(false);
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => setDetailsSheetOpen(false), [id]);
  const [replies, setReplies] = useState([]);
  const [loading, setLoading] = useState(true);
  const hasLinkedReply = replies.some((reply) => `#reply-${reply.id}` === hash);
  useEffect(() => {
    if (!hasLinkedReply || loading) return;
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [id, hash, hasLinkedReply, loading]);

  // Frame the agent dock around this conversation thread.
  useAgentContextHint(
    conversation
      ? {
          kind: "conversation",
          label: `Conversation · ${conversation.title || `#${id}`}`,
          goalPrefix: `Conversation "${conversation.title || `#${id}`}" — summarize the thread and pull out follow-ups, decisions, or open questions. `,
          profile_slug: "general",
        }
      : null
  );
  const [reactions, setReactions] = useState({ reactions: [], user_reaction: null });
  const [newReply, setNewReply] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [currentUserId, setCurrentUserId] = useState(null);

  const [isEditingPost, setIsEditingPost] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [savingPost, setSavingPost] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);
  const [reactionLoading, setReactionLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [bookmark, setBookmark] = useState({ on: false, id: null, loading: false });

  useEffect(() => {
    setNewReply("");
    const localUser = JSON.parse(localStorage.getItem("user") || "{}");
    setCurrentUserId(localUser.id);
    fetchConversation();
    fetchReplies();
    fetchReactions();
    fetchBookmark();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchConversation = async () => {
    try {
      const res = await api.get(`/api/recall/conversations/${id}/`);
      setConversation(res.data);
      setEditTitle(res.data.title || "");
      setEditContent(res.data.content || "");
    } catch (e) {
      console.error("Failed to fetch conversation:", e);
    } finally {
      setLoading(false);
    }
  };

  const fetchReplies = async () => {
    try {
      const res = await api.get(`/api/recall/conversations/${id}/replies/`);
      setReplies(Array.isArray(res.data) ? res.data : res.data?.results || []);
    } catch (e) {
      console.error("Failed to fetch replies:", e);
    }
  };

  const fetchReactions = async () => {
    try {
      const res = await api.get(`/api/recall/conversations/${id}/reactions/`);
      setReactions(res.data || { reactions: [], user_reaction: null });
    } catch (e) {
      console.error("Failed to fetch reactions:", e);
    }
  };

  const fetchBookmark = async () => {
    try {
      const res = await api.get("/api/recall/bookmarks/");
      const list = Array.isArray(res.data) ? res.data : res.data?.results || [];
      const match = list.find((b) => Number(b.conversation?.id) === Number(id));
      setBookmark({ on: Boolean(match), id: match?.id || null, loading: false });
    } catch (e) {
      setBookmark((p) => ({ ...p, loading: false }));
    }
  };

  const postReply = async (parentId, content) => {
    const { data } = await api.post(`/api/recall/conversations/${id}/replies/`, {
      content, ...(parentId ? { parent_reply_id: parentId } : {}),
    });
    setReplies((items) => [...items.filter((item) => item.id !== data.id), data]);
  };

  const updateReplyLike = (replyId, state) => {
    setReplies((items) => items.map((item) => item.id === replyId ? { ...item, ...state } : item));
  };

  const startReply = () => {
    const composer = document.getElementById("conversation-compose");
    composer?.scrollIntoView({ block: "start" });
    const input = composer?.querySelector("textarea");
    (input?.getClientRects().length ? input : composer)?.focus({ preventScroll: true });
  };

  const handleSubmitReply = async (e) => {
    e.preventDefault();
    if (submitting || !newReply.trim()) return;
    setSubmitting(true);
    try {
      await postReply(null, newReply);
      setNewReply("");
    } catch (err) {
      addToast(err.response?.data?.content?.[0] || "Could not post your reply. Try again.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditReply = async (replyId, content) => {
    try {
      await api.put(`/api/conversations/replies/${replyId}/`, { content });
      fetchReplies();
      return true;
    } catch (e) {
      addToast(e.response?.data?.content?.[0] || "Could not save your reply. Try again.", "error");
      return false;
    }
  };

  const handleDeleteReply = async (replyId) => {
    try {
      await api.delete(`/api/conversations/replies/${replyId}/`);
      addToast("Reply deleted", "success");
      fetchReplies();
    } catch (e) {
      addToast("Failed to delete reply", "error");
    }
  };

  const handleReaction = async (type) => {
    if (reactionLoading) return;
    const previous = reactions;
    const selected = previous.user_reaction === type;
    const counts = new Map(previous.reactions.map(({ reaction_type, count }) => [reaction_type, count]));
    if (previous.user_reaction) {
      const current = previous.user_reaction;
      counts.set(current, Math.max(0, (counts.get(current) || 0) - 1));
    }
    if (!selected) counts.set(type, (counts.get(type) || 0) + 1);
    setReactions({
      reactions: Array.from(counts, ([reaction_type, count]) => ({ reaction_type, count })),
      user_reaction: selected ? null : type,
    });
    setReactionLoading(true);
    try {
      if (selected) await api.delete(`/api/conversations/${id}/reactions/remove/`);
      else await api.post(`/api/recall/conversations/${id}/reactions/add/`, { reaction_type: type });
      await fetchReactions();
    } catch (error) {
      setReactions(previous);
      addToast("Could not update your reaction. Try again.", "error");
    } finally {
      setReactionLoading(false);
    }
  };

  const copyConversationLink = async () => {
    try {
      await navigator.clipboard.writeText(new URL(`/conversations/${id}`, window.location.origin).href);
      addToast("Conversation link copied", "success");
    } catch {
      addToast("Could not copy the link. You can copy it from the address bar.", "error");
    }
  };

  const handleToggleBookmark = async () => {
    setBookmark((p) => ({ ...p, loading: true }));
    try {
      if (bookmark.on && bookmark.id) {
        await api.delete(`/api/recall/bookmarks/${bookmark.id}/`);
        setBookmark({ on: false, id: null, loading: false });
        addToast("Removed from favorites", "success");
      } else {
        const res = await api.post(`/api/recall/conversations/${id}/bookmark/`, { note: "" });
        setBookmark({ on: true, id: res.data?.id || null, loading: false });
        addToast("Added to favorites", "success");
      }
    } catch (e) {
      addToast("Failed to update favorites", "error");
      setBookmark((p) => ({ ...p, loading: false }));
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await api.get("/api/recall/export/conversation-pdf/", { params: { id }, responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `conversation_${id}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      addToast("Conversation exported", "success");
    } catch (e) {
      addToast("Failed to export conversation", "error");
    } finally {
      setExporting(false);
    }
  };

  const handleEditPost = async () => {
    setSavingPost(true);
    try {
      await api.put(`/api/recall/conversations/${id}/`, { title: editTitle, content: editContent });
      setIsEditingPost(false);
      fetchConversation();
    } catch (e) {
      console.error("Failed to update:", e);
    } finally {
      setSavingPost(false);
    }
  };

  const handleDeletePost = async () => {
    if (!window.confirm("Delete this conversation? This cannot be undone.")) return;
    setDeletingPost(true);
    try {
      await api.delete(`/api/recall/conversations/${id}/`);
      addToast("Conversation deleted", "success");
      navigate("/conversations");
    } catch (e) {
      addToast("Failed to delete conversation", "error");
      setDeletingPost(false);
    }
  };

  const openResolution = (asDecision) => {
    setRecordDecision(asDecision);
    setResolutionSummary(conversation.closure_summary || "");
    setDecisionRationale("");
    setDecisionOwner(String(conversation.owner?.id || conversation.owner_id || ""));
    setResolutionError("");
    setResolutionOpen(true);
  };

  useEffect(() => {
    if (!resolutionOpen) return;
    let active = true;
    api.get("/api/auth/team/").then(({ data }) => {
      if (active) setWorkspaceMembers(Array.isArray(data) ? data : data?.results || []);
    }).catch(() => {
      if (active) setWorkspaceMembers([]);
    });
    return () => { active = false; };
  }, [resolutionOpen]);

  const handleResolve = async (event) => {
    event.preventDefault();
    const summary = resolutionSummary.trim();
    const rationale = decisionRationale.trim();
    if (!summary || resolving || (recordDecision && !rationale)) return;
    setResolving(true);
    setResolutionError("");
    try {
      if (recordDecision) {
        const { data } = await api.post(`/api/decisions/convert/${id}/`, {
          summary, rationale, ...(decisionOwner ? { owner_id: Number(decisionOwner) } : {}),
        });
        addToast(data.status === "proposed" ? "Decision recorded for review" : "Decision recorded", "success");
        navigate(`/decisions/${data.id}${conversation.source === "github_pr" ? "?first=1" : ""}`);
        return;
      }
      const { data } = await api.post(`/api/recall/conversations/${id}/close/`, { summary, next_steps: conversation.next_steps || "" });
      setConversation((current) => ({ ...current, ...data }));
      setResolutionOpen(false);
      addToast("Conversation resolved", "success");
    } catch (error) {
      const data = error.response?.data;
      if (data?.decision_id) {
        navigate(`/decisions/${data.decision_id}`);
        return;
      }
      if (data?.draft_id) {
        navigate(`/proposals#draft-${data.draft_id}`);
        return;
      }
      setResolutionError(data?.summary?.[0] || data?.rationale?.[0] || data?.owner_id?.[0] || data?.error || "Could not save the outcome. Try again.");
    } finally {
      setResolving(false);
    }
  };

  const handleApplyAI = ({ kind, summary, actionItems }) => {
    const base = conversation?.content || "";
    const block =
      kind === "summary" && summary
        ? `\n\nAI summary:\n${summary}`
        : kind === "actions" && Array.isArray(actionItems) && actionItems.length
          ? `\n\nAI suggested next actions:\n${actionItems.map((i) => `- ${i}`).join("\n")}`
          : "";
    if (!block) return;
    setEditTitle(conversation?.title || "");
    setEditContent(`${base}${block}`);
    setDetailsSheetOpen(false);
    setIsEditingPost(true);
    addToast("AI draft added to the editor", "success");
  };

  if (loading) {
    return <div className="conversation-detail memory-page"><div className="cd-loading"><div className="cd-spinner" /></div></div>;
  }

  if (!conversation) {
    return (
      <div className="conversation-detail memory-page">
        <Link to="/conversations" className="cd-back"><ArrowLeftIcon /> All conversations</Link>
        <div className="cd-card">
          <h1 className="cd-title" style={{ fontSize: 20 }}>Conversation not found</h1>
          <p style={{ color: "var(--app-muted)", marginTop: 8 }}>
            The thread may have been deleted or is no longer available.
          </p>
        </div>
      </div>
    );
  }

  const authorName = typeof conversation.author === "string" ? conversation.author : conversation.author?.username || "Unknown";
  const avatarUrl = getAvatarUrl(conversation.author?.avatar || conversation.author_avatar);
  const fallbackAvatar = getAvatarUrl(conversation.author?.avatar_url);
  const replyCount = replies.length;
  const type = (conversation.post_type || "discussion").replace("_", " ");
  const { Icon: TypeIcon } = typeMeta(conversation.post_type);
  const createdLabel = new Date(conversation.created_at).toLocaleDateString();
  const updatedLabel = conversation.updated_at ? new Date(conversation.updated_at).toLocaleDateString() : createdLabel;
  const isOwner = Number(conversation.author?.id || conversation.author_id) === Number(currentUserId);
  // A captured conversation was written by people who are usually not
  // Knoledgr users. The byline names whoever the workspace attributed it to,
  // so without saying where it came from the page implies they wrote it.
  const captured = conversation.source === "github_pr";
  const prNumber = String(conversation.source_url || "").match(/\/pull\/(\d+)/)?.[1];
  const decisionId = conversation.decision_id || null;
  const openDraft = !decisionId && conversation.decision_draft?.status === "open";

  const askQuestion = `For the conversation titled "${conversation.title || "Untitled conversation"}", what needs a response, decision, or follow-up next?`;

  const contextSections = (
    <>
      <section className="record-section">
        <h2 className="record-heading"><InformationCircleIcon aria-hidden="true" />Dates</h2>
        <dl className="record-metadata">
          <div><dt>Created</dt><dd>{createdLabel}</dd></div>
          {updatedLabel !== createdLabel && <div><dt>Updated</dt><dd>{updatedLabel}</dd></div>}
        </dl>
        <QuickLink
          sourceType="conversations.conversation"
          sourceId={id}
          onLinked={() => setContextRefresh((current) => current + 1)}
        />
      </section>

      <AIAssistant key={id} content={conversation?.content} contentType="conversation" onApply={handleApplyAI} />
      <ContextPanel key={id} contentType="conversations.conversation" objectId={id} refreshKey={contextRefresh} />
    </>
  );

  return (
    <div className="conversation-detail memory-page memory-page--conversations">
      <div className="cd-toolbar">
        <Link to="/conversations" className="cd-back"><ArrowLeftIcon aria-hidden="true" /> Conversations</Link>
        <div className="cd-toolbar-actions">
          {compactDetails ? (
            <button type="button" className="cd-btn" ref={detailsButton} aria-haspopup="dialog" onClick={() => setDetailsSheetOpen(true)}>
              <InformationCircleIcon aria-hidden="true" /> Details
            </button>
          ) : (
            <RecordDetailsToggle open={detailsOpen} onToggle={() => setDetailsOpen((open) => !open)}
              controls="conversation-context" className="cd-btn" />
          )}
          <Menu as="div" className="cd-more">
            <Menu.Button className="cd-btn cd-more-toggle" aria-label="More conversation actions">
              <EllipsisHorizontalIcon aria-hidden="true" />
            </Menu.Button>
            <Menu.Items className="cd-more-items">
              {[
                { label: "Ask Recall", Icon: SparklesIcon, action: () => navigate(buildAskRecallPath(askQuestion)) },
                { label: bookmark.on ? "Remove from favorites" : "Add to favorites", Icon: bookmark.on ? StarSolidIcon : StarIcon, action: handleToggleBookmark, disabled: bookmark.loading },
                { label: "Copy link", Icon: LinkIcon, action: copyConversationLink },
                { label: exporting ? "Exporting…" : "Export", Icon: ArrowDownTrayIcon, action: handleExport, disabled: exporting },
                ...(isOwner && !isEditingPost ? [
                  { label: "Edit", Icon: PencilSquareIcon, action: () => setIsEditingPost(true) },
                  { label: "Delete", Icon: TrashIcon, action: handleDeletePost, disabled: deletingPost },
                ] : []),
              ].map(({ label, Icon, action, disabled }) => (
                <Menu.Item key={label} disabled={disabled}>
                  {({ active }) => (
                    <button type="button" className={active ? "is-active" : undefined} disabled={disabled} onClick={action}>
                      <Icon aria-hidden="true" /> {label}
                    </button>
                  )}
                </Menu.Item>
              ))}
            </Menu.Items>
          </Menu>
        </div>
      </div>

      <header className="cd-head">
        {captured ? (
          <div className="cd-origin">
            <InboxArrowDownIcon />
            <span>
              Captured from a merged pull request.
            </span>
            {conversation.source_url ? (
              <a href={conversation.source_url} target="_blank" rel="noreferrer noopener">
                {prNumber ? `View PR #${prNumber}` : "View on GitHub"}
              </a>
            ) : null}
          </div>
        ) : null}

        <div className="cd-head-meta">
          <span className="cd-type-badge">
            <TypeIcon aria-hidden="true" /> {type}
          </span>
          {conversation.is_closed && <span className="cd-type-badge"><CheckCircleIcon aria-hidden="true" /> Resolved</span>}
          <a className="cd-reply-count" href="#conversation-replies">
            {replyCount} {captured && "workspace "}{replyCount === 1 ? "reply" : "replies"}
          </a>
        </div>

        {isEditingPost ? (
          <input className="cd-title-input" aria-label="Conversation title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
        ) : (
          <h1 className="cd-title">{conversation.title}</h1>
        )}

        <div className="cd-header-footer">
          <div className="cd-byline">
            <Avatar name={authorName} src={avatarUrl} fallbackSrc={fallbackAvatar} />
            <div>
              <div className="cd-byline-name">{authorName}</div>
              <div className="cd-byline-meta">
                {captured ? "Recorded for the workspace · " : "Created "}
                {createdLabel}
                {updatedLabel !== createdLabel && ` · Updated ${updatedLabel}`}
              </div>
            </div>
          </div>

          <div className="cd-outcome-actions">
            {decisionId ? (
              <Link to={`/decisions/${decisionId}`} className="cd-btn cd-btn-primary">
                <CheckCircleIcon /> Recorded as DEC-{decisionId}
              </Link>
            ) : openDraft ? (
              <Link to={`/proposals#draft-${conversation.decision_draft.id}`} className="cd-btn cd-btn-primary">
                <CheckCircleIcon /> Review decision draft
              </Link>
            ) : (
              <button type="button" className="cd-btn cd-btn-primary" onClick={() => openResolution(true)}>
                <CheckCircleIcon /> Record decision
              </button>
            )}
            {!conversation.is_closed && !conversation.is_archived && !conversation.is_draft && !isEditingPost && (
              <button type="button" className="cd-btn" onClick={() => openResolution(false)}>
                Resolve conversation
              </button>
            )}
            {isEditingPost && (
              <>
                <button type="button" className="cd-btn cd-btn-primary" onClick={handleEditPost} disabled={savingPost}>
                  {savingPost ? "Saving…" : "Save changes"}
                </button>
                <button type="button" className="cd-btn" onClick={() => { setIsEditingPost(false); setEditTitle(conversation.title || ""); setEditContent(conversation.content || ""); }}>
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <Dialog open={resolutionOpen} onClose={() => { if (!resolving) setResolutionOpen(false); }} className="record-dialog">
        <div className="record-dialog-backdrop" aria-hidden="true" />
        <div className="record-dialog-position">
          <Dialog.Panel className="record-dialog-panel">
            <div className="record-dialog-header">
              <div>
                <Dialog.Title>{recordDecision ? "Record decision" : "Resolve conversation"}</Dialog.Title>
                <Dialog.Description>
                  {recordDecision ? "Confirm what was decided and why. The decision will link back to this discussion."
                    : conversation.decision_drafting_enabled && !decisionId
                    ? "Knoledgr will look for an agreed decision in the resolution and draft it for review."
                    : "Record the outcome of this discussion."}
                </Dialog.Description>
              </div>
            </div>
            <form onSubmit={handleResolve}>
              <div className="record-dialog-fields">
                <label>
                  {recordDecision ? "Outcome" : "Resolution"}
                  <textarea className="atlas-input" rows={5} required maxLength={5000} disabled={resolving}
                    value={resolutionSummary} onChange={(event) => setResolutionSummary(event.target.value)} />
                </label>
                {!decisionId && !openDraft && (
                  <label>
                    <span><input type="checkbox" checked={recordDecision} disabled={resolving}
                      onChange={(event) => setRecordDecision(event.target.checked)} /> Record as a decision</span>
                  </label>
                )}
                {recordDecision && (
                  <>
                    <label>
                      Rationale
                      <textarea className="atlas-input" rows={3} required maxLength={5000} disabled={resolving}
                        value={decisionRationale} onChange={(event) => setDecisionRationale(event.target.value)} />
                    </label>
                    <label>
                      Owner
                      <select className="atlas-input" value={decisionOwner} disabled={resolving}
                        onChange={(event) => setDecisionOwner(event.target.value)}>
                        <option value="">Me</option>
                        {workspaceMembers.filter((member) => (member.id || member.user_id) && member.is_active !== false)
                          .map((member) => (
                            <option key={member.id || member.user_id} value={member.id || member.user_id}>
                              {member.full_name || member.name || member.username || member.email}
                            </option>
                          ))}
                      </select>
                    </label>
                  </>
                )}
                {resolutionError && <p role="alert">{resolutionError}</p>}
              </div>
              <div className="record-dialog-footer">
                <button type="button" className="cd-btn" disabled={resolving} onClick={() => setResolutionOpen(false)}>Cancel</button>
                <button type="submit" className="cd-btn cd-btn-primary" disabled={resolving || !resolutionSummary.trim() || (recordDecision && !decisionRationale.trim())}>
                  {resolving ? "Saving…" : recordDecision ? "Record decision" : "Save resolution"}
                </button>
              </div>
            </form>
          </Dialog.Panel>
        </div>
      </Dialog>

      <div className={compactDetails || !detailsOpen ? "cd-layout cd-layout--collapsed" : "cd-layout"}>
        <div className="cd-thread">
          {conversation.is_closed && conversation.closure_summary && (
            <section className="cd-card cd-resolution" aria-labelledby="conversation-resolution-heading">
              <h2 id="conversation-resolution-heading">Resolution</h2>
              <RichText record content={conversation.closure_summary} />
            </section>
          )}
          {/* Original post */}
          <article className="cd-card cd-original">
            {isEditingPost ? (
              <RecordTextEditor label="Conversation body" inputComponent={MentionTagInput} className="cd-edit-area" value={editContent} onChange={(e) => setEditContent(e.target.value)} rows={10} />
            ) : (
              <div className="cd-content">
                {captured ? <CapturedDiscussion content={conversation.content} /> : <RichText record content={conversation.content} />}
              </div>
            )}

            <div className="cd-post-footer">
              <div className="cd-reactions" role="group" aria-label="Conversation reactions">
                {REACTIONS.map(({ type: rt, Icon, label }) => {
                  const count = (reactions.reactions || []).find((r) => r.reaction_type === rt)?.count || 0;
                  const on = reactions.user_reaction === rt;
                  return (
                    <button
                      key={rt}
                      type="button"
                      className={`cd-react ${rt} ${on ? "is-on" : ""}`}
                      aria-pressed={on}
                      onClick={() => handleReaction(rt)}
                      disabled={reactionLoading}
                    >
                      <Icon aria-hidden="true" /> {label} <span className="cd-react-count">{count}</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="cd-btn" onClick={startReply}>
                <ChatBubbleLeftIcon aria-hidden="true" /> Reply
              </button>
            </div>
          </article>

          {/* Replies */}
          <section className="cd-card" id="conversation-replies">
            <div className="cd-thread-heading">
              <h2 className="cd-replies-head"><ChatBubbleLeftIcon aria-hidden="true" /> {captured ? "Workspace replies" : "Replies"} ({replyCount})</h2>
            </div>

            {replyCount === 0 ? (
              <div className="cd-replies-empty">No replies yet. Be the first to respond.</div>
            ) : (
              buildCommentTree(replies, "parent_reply").map((reply) => (
                <ReplyItem
                  key={reply.id}
                  reply={reply}
                  onEdit={handleEditReply}
                  onDelete={handleDeleteReply}
                  onReply={postReply}
                  onLike={updateReplyLike}
                  currentUserId={currentUserId}
                />
              ))
            )}

            <div className="cd-composer" id="conversation-compose" tabIndex={-1}>
              <p className="cd-composer-label">Add a reply</p>
              <form onSubmit={handleSubmitReply}>
                <RecordTextEditor
                  label="New reply"
                  inputComponent={MentionTagInput}
                  value={newReply}
                  onChange={(e) => setNewReply(e.target.value)}
                  placeholder="Share your thoughts. Type @ to mention someone."
                  rows={4}
                />
                <div className="cd-edit-actions">
                  <button type="submit" className="cd-btn cd-btn-primary" disabled={submitting || !newReply.trim()}>
                    {submitting ? "Posting…" : "Reply"}
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>

        {!compactDetails && (
          <aside className="cd-rail" id="conversation-context" aria-label="Conversation details" hidden={!detailsOpen}>
            {contextSections}
          </aside>
        )}
      </div>
      {compactDetails && (
        <Dialog open={detailsSheetOpen} onClose={closeDetailsSheet} unmount={false} className="record-dialog">
          <div className="record-dialog-backdrop" aria-hidden="true" />
          <div className="cd-sheet-position">
            <Dialog.Panel className="cd-sheet-panel">
              <div className="cd-sheet-header">
                <Dialog.Title>Conversation details</Dialog.Title>
                <button type="button" className="cd-btn" aria-label="Close details" onClick={closeDetailsSheet}>
                  <XMarkIcon aria-hidden="true" />
                </button>
              </div>
              <div className="cd-sheet-content">{contextSections}</div>
            </Dialog.Panel>
          </div>
        </Dialog>
      )}
    </div>
  );
}
