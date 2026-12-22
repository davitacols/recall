import { useEffect, useRef, useState } from "react";
import { ArrowUturnLeftIcon, HandThumbUpIcon } from "@heroicons/react/24/outline";
import api from "../services/api";
import MentionTagInput from "./MentionTagInput";

export function buildCommentTree(items, parentField) {
  const nodes = new Map(items.map((item) => [item.id, { ...item, children: [] }]));
  const roots = [];
  for (const node of nodes.values()) {
    const parent = nodes.get(node[parentField]);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

export default function CommentActions({ comment, authorName, likeUrl, onLike, onReply }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [liking, setLiking] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState("");
  const input = useRef(null);
  const replyButton = useRef(null);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const like = async () => {
    setLiking(true);
    setError("");
    try {
      const { data } = await (comment.liked ? api.delete(likeUrl) : api.put(likeUrl));
      onLike(comment.id, data);
    } catch {
      setError("Could not update your like. Try again.");
    } finally {
      setLiking(false);
    }
  };

  const closeReply = () => {
    setOpen(false);
    replyButton.current?.focus();
  };

  const submit = async (event) => {
    event.preventDefault();
    if (posting || !draft.trim()) return;
    setPosting(true);
    setError("");
    try {
      await onReply(comment.id, draft.trim());
      setDraft("");
      closeReply();
    } catch {
      setError("Could not send your reply. Try again.");
    } finally {
      setPosting(false);
    }
  };

  return (
    <>
      <div className="record-comment-actions">
        <button type="button" aria-pressed={Boolean(comment.liked)} disabled={liking} onClick={like}>
          <HandThumbUpIcon aria-hidden="true" /> Like{comment.like_count > 0 && <span>{comment.like_count}</span>}
        </button>
        <button type="button" ref={replyButton} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          <ArrowUturnLeftIcon aria-hidden="true" /> Reply
        </button>
      </div>
      {open && (
        <form className="record-inline-reply" onSubmit={submit}>
          <MentionTagInput inputRef={input} aria-label={`Reply to ${authorName}`} placeholder={`Reply to ${authorName}`}
            value={draft} onChange={(event) => setDraft(event.target.value)} className="atlas-input" rows={2} />
          <div className="record-comment-actions">
            <button type="button" disabled={posting} onClick={closeReply}>Cancel</button>
            <button type="submit" className="record-send-reply" disabled={posting || !draft.trim()}>
              {posting ? "Sending…" : "Send reply"}
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="record-note">{error}</p>}
    </>
  );
}
