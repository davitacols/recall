import React, { useMemo } from "react";
import DOMPurify from "dompurify";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * RichText — renders a body of user content that may be either HTML or markdown.
 *
 * The app stores both, in the same fields, and until now each surface picked
 * one format and rendered the other one wrongly. Conversations used
 * dangerouslySetInnerHTML, so a markdown body showed literal `**` and `>`.
 * Decisions used ReactMarkdown, so an HTML body showed its tags as text — and
 * because converting a conversation copies its content into the decision
 * verbatim, every decision converted from an editor-written thread displayed
 * raw markup. That was 7 of 23 decisions before this component existed.
 *
 * Guessing the format from the content is not elegant, but the alternative is
 * a migration that rewrites every stored body and an editor change, and it
 * would still have to guess for the existing rows. Detection keeps both
 * formats readable today and leaves that migration possible later.
 *
 * Sanitisation is not optional here. These fields hold text written by
 * workspace members and, since PR capture, by anyone who can comment on a
 * connected repository. Sanitising at the render boundary protects every
 * source at once, including the next integration that writes into them.
 */

// Add hard breaks to parsed text so Markdown syntax and code blocks keep
// their original whitespace.
function remarkSoftBreaks() {
  return function transform(root) {
    function visit(node) {
      if (!node.children) return;
      node.children = node.children.flatMap((child) => {
        if (child.type !== "text" || !child.value.includes("\n")) {
          visit(child);
          return [child];
        }
        return child.value.split("\n").flatMap((value, index) =>
          index ? [{ type: "break" }, { type: "text", value }] : [{ type: "text", value }]
        );
      });
    }
    visit(root);
  };
}

const REMARK_PLUGINS = [remarkGfm, remarkSoftBreaks];

// A tag we actually emit or that an editor produces. Deliberately not a
// general "does this contain angle brackets" test: prose about generics or a
// shell pipeline should stay markdown, not be reinterpreted as HTML.
const HTML_RE = /<(\/?)(p|div|br|strong|b|em|i|u|s|ul|ol|li|h[1-6]|blockquote|pre|code|a|img|span|table|caption|thead|tbody|tfoot|tr|td|th|hr)\b[^>]*>/i;

export function looksLikeHtml(value) {
  const content = String(value || "");
  if (!HTML_RE.test(content)) return false;

  // Literal HTML in fenced or inline code belongs to the Markdown renderer.
  let fence = "";
  const prose = content.split(/\r?\n/).map((line) => {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (marker?.[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) {
        fence = "";
      }
      return "";
    }
    if (marker) {
      fence = marker;
      return "";
    }
    return /^(?: {4}|\t)/.test(line) ? "" : line;
  }).join("\n").replace(/(^|[^`])(`+)(?!`)[\s\S]*?\2(?!`)/g, "$1");

  return HTML_RE.test(prose);
}

/**
 * Plain-text excerpt for headers, cards, previews and anywhere else a body is
 * shown outside a renderer.
 *
 * Slicing a stored body directly is what put `<p>Captured from <a href=…` in a
 * page subtitle: the content is HTML or markdown, but the destination is a
 * plain string, so the markup is displayed as prose. Cutting at a fixed offset
 * also truncates mid-tag and mid-word.
 */
export function toPlainExcerpt(value, maxLength = 220) {
  let text = String(value || "");

  // Block-level tags carry a sentence break; without this, "…tenacity.</p><p>My
  // first instinct…" becomes "…tenacity.My first instinct…".
  text = text.replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, " ");
  text = text.replace(/<br\s*\/?>/gi, " ");
  text = text.replace(/<[^>]*>/g, "");

  // Entities, since the text came out of an HTML context.
  const entities = {
    "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">",
    "&quot;": '"', "&#x27;": "'", "&#39;": "'", "&mdash;": "—", "&ndash;": "–",
  };
  text = text.replace(/&(nbsp|amp|lt|gt|quot|#x27|#39|mdash|ndash);/g, (m) => entities[m] || m);

  // Markdown syntax, for bodies that were never HTML in the first place.
  text = text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|\W)[*_]([^*_]+)[*_](\W|$)/g, "$1$2$3")
    .replace(/`{1,3}([^`]*)`{1,3}/g, "$1");

  text = text.replace(/\s+/g, " ").trim();

  if (text.length <= maxLength) return text;
  // Cut on a word boundary so the excerpt does not end mid-word.
  const cut = text.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

const SANITIZE_CONFIG = {
  ALLOWED_TAGS: [
    "p", "br", "hr", "div", "span",
    "strong", "b", "em", "i", "u", "s", "del", "mark",
    "ul", "ol", "li",
    "h1", "h2", "h3", "h4", "h5", "h6",
    "blockquote", "pre", "code",
    "a", "img",
    "table", "caption", "thead", "tbody", "tfoot", "tr", "td", "th",
  ],
  ALLOWED_ATTR: ["href", "title", "target", "rel", "src", "alt", "class", "start", "value", "reversed", "colspan", "rowspan", "scope", "align"],
  // javascript: and data: URIs are how a sanitiser gets bypassed by an href.
  ADD_URI_SAFE_ATTR: ["start", "reversed", "colspan", "rowspan", "scope", "align"],
  ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|#|\/)/i,
  FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "input"],
  FORBID_ATTR: ["style", "onerror", "onload", "onclick"],
};


const TABLE_REGION_PROPS = { tabIndex: 0, role: "region", "aria-label": "Scrollable table" };

function renderRecordHtml(value) {
  const content = document.createElement("template");
  content.content.appendChild(DOMPurify.sanitize(value, {
    ...SANITIZE_CONFIG,
    ADD_URI_SAFE_ATTR: [...SANITIZE_CONFIG.ADD_URI_SAFE_ATTR, "target"],
    RETURN_DOM_FRAGMENT: true,
  }));
  content.content.querySelectorAll("table").forEach((table) => {
    const wrapper = document.createElement("div");
    wrapper.className = "record-table";
    wrapper.tabIndex = TABLE_REGION_PROPS.tabIndex;
    wrapper.setAttribute("role", TABLE_REGION_PROPS.role);
    wrapper.setAttribute("aria-label", TABLE_REGION_PROPS["aria-label"]);
    table.before(wrapper);
    wrapper.appendChild(table);
  });
  content.content.querySelectorAll("a[target]").forEach((link) => {
    if (link.target === "_blank") link.rel = "noopener noreferrer";
    else link.removeAttribute("target");
  });
  return content.innerHTML;
}

const MARKDOWN_COMPONENTS = {
  a: ({ node, children, href, ...props }) => (
    <a {...props} href={href} target={href?.startsWith("#") ? undefined : "_blank"} rel="noreferrer noopener">
      {children}
    </a>
  ),
};

const RECORD_MARKDOWN_COMPONENTS = {
  ...MARKDOWN_COMPONENTS,
  table: ({ node, children, ...props }) => (
    <div className="record-table" {...TABLE_REGION_PROPS}>
      <table {...props}>{children}</table>
    </div>
  ),
};

export default function RichText({ content, className = "", record = false, format }) {
  const value = String(content || "");
  const isHtml = useMemo(() => format ? format === "html" : looksLikeHtml(value), [format, value]);
  const clean = useMemo(() => {
    if (!isHtml) return "";
    return record ? renderRecordHtml(value) : DOMPurify.sanitize(value, SANITIZE_CONFIG);
  }, [value, isHtml, record]);
  const classes = ["rich-text", record && "record-prose", className].filter(Boolean).join(" ");

  if (!value.trim()) return null;
  if (isHtml) {
    return <div className={classes} dangerouslySetInnerHTML={{ __html: clean }} />;
  }

  return (
    <div className={classes}>
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        components={record ? RECORD_MARKDOWN_COMPONENTS : MARKDOWN_COMPONENTS}
      >
        {value}
      </ReactMarkdown>
    </div>
  );
}
