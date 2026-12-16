import { looksLikeHtml, toPlainExcerpt } from "../components/RichText";

const BLOCK_END = /<\/(?:h[1-6]|p|div|li|blockquote|section|article|tr)>|<br\s*\/?>/gi;
const SECTION_TYPES = {
  decision: "decisions",
  decisions: "decisions",
  resolution: "decisions",
  "what we decided": "decisions",
  "next step": "followUps",
  "next steps": "followUps",
  "follow-up": "followUps",
  "follow-ups": "followUps",
  "action items": "followUps",
};
const DECISION = /^(?:decisions?\s*[:—]|(?:we|the team)\s+(?:decided|agreed)\s+(?:to|that|on)\b)/i;
const FOLLOW_UP = /^(?:\[ \]|(?:action item|follow[- ]up|next step|todo|to do)\s*[:—])/i;

function extractLines(content) {
  if (!looksLikeHtml(content)) {
    return content.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ 	]*$|(?![\s\S]))/gm, "").split(/\r?\n/);
  }

  const template = document.createElement("template");
  template.innerHTML = content;
  template.content.querySelectorAll("script, style, pre").forEach((element) => element.remove());
  template.content.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((heading) => {
    heading.prepend(document.createTextNode("## "));
  });
  template.content.querySelectorAll("li").forEach((item) => {
    item.prepend(document.createTextNode("- "));
  });
  template.innerHTML = template.innerHTML.replace(BLOCK_END, "\n");
  return template.content.textContent.split(/\r?\n/);
}

export function getThreadHighlights(content) {
  const result = { highlights: [], decisions: [], followUps: [] };
  const seen = new Set();
  let section = null;

  for (const rawLine of extractLines(String(content || ""))) {
    const line = rawLine.trim();
    if (!line) continue;

    const isHeading = /^#{1,6}\s/.test(line);
    const text = toPlainExcerpt(line.replace(/^\s*(?:[-+*]\s+|\d+[.)]\s+)/, ""), 200);
    const heading = text.toLowerCase().replace(/:$/, "");
    if (isHeading || Object.prototype.hasOwnProperty.call(SECTION_TYPES, heading)) {
      section = SECTION_TYPES[heading] || null;
      continue;
    }
    if (!text || seen.has(text) || /^(?:captured from |this capture was shortened|@[^\s:]+\s*(?:on .+)?\s*:$|\|)/i.test(text)) {
      continue;
    }

    let category = section;
    if (FOLLOW_UP.test(text)) category = "followUps";
    else if (DECISION.test(text)) category = "decisions";
    else if (!category && text.length >= 22) category = "highlights";
    if (!category || result[category].length >= 2) continue;
    result[category].push(text);
    seen.add(text);
  }

  // Short discussions still have a useful line even without a decision or next step.
  if (!Object.values(result).some((items) => items.length)) {
    const excerpt = toPlainExcerpt(content, 200);
    if (excerpt) result.highlights.push(excerpt);
  }
  return result;
}
