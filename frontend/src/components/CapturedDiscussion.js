import { useMemo } from "react";
import RichText from "./RichText";

const DESCRIPTION_HEADING = "Pull request description";
const REVIEW_HEADING = "Review discussion";
const LIST_ITEM = /^(?:[-+*]|\d+[.)])\s+/;
const FENCE = /^(`{3,}|~{3,})/;

function isHeading(element, label) {
  return element.tagName === "H3" && element.textContent.trim() === label;
}

function restoreMarkdownLines(lines) {
  let fence = "";
  let inTable = false;
  return lines.map((line, index) => {
    const marker = line.match(FENCE)?.[1];
    if (fence) {
      if (marker?.[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) fence = "";
      return `\n${line}`;
    }
    if (marker) fence = marker;

    const previous = lines[index - 1] || "";
    const next = lines[index + 1] || "";
    const dividerCells = next.split("|").filter((cell) => cell.trim());
    const continuesTable = inTable && line.includes("|") && !marker;
    const startsTable = line.includes("|") && next.includes("|") && dividerCells.length > 0
      && dividerCells.every((cell) => /^\s*:?-+:?\s*$/.test(cell));
    inTable = startsTable || continuesTable;
    const connected = continuesTable || (LIST_ITEM.test(previous) && LIST_ITEM.test(line))
      || (previous.startsWith(">") && line.startsWith(">"));
    if (index === 0) return line;
    return `${connected ? "\n" : "\n\n"}${line}`;
  }).join("");
}

function readBody(elements, legacy) {
  if (legacy && elements.every((element) => element.tagName === "P" && !element.childElementCount)) {
    // Older captures stored one escaped paragraph per non-empty GitHub line.
    // Join adjacent lines so GFM list and table syntax can be parsed again.
    const content = restoreMarkdownLines(elements.map((element) => element.textContent));
    return { content, format: "markdown" };
  }
  return { content: elements.map((element) => element.outerHTML).join(""), format: "html" };
}

function parseCapture(content) {
  const template = document.createElement("template");
  template.innerHTML = content;
  // Edited captures with plain text outside the transcript stay in the regular reader.
  if (Array.from(template.content.childNodes).some((node) => node.nodeType === 3 && node.textContent.trim())) {
    return null;
  }

  const [intro, ...blocks] = Array.from(template.content.children);
  if (intro?.tagName !== "P" || !intro.textContent.startsWith("Captured from ")) return null;

  const reviewHeading = blocks.map((element) => isHeading(element, REVIEW_HEADING)).lastIndexOf(true);
  if (reviewHeading === -1 || (reviewHeading > 0 && !isHeading(blocks[0], DESCRIPTION_HEADING))) return null;

  const legacy = !intro.textContent.startsWith("Captured from GitHub");
  const description = readBody(blocks.slice(1, reviewHeading), legacy);
  const mergedDate = intro.textContent.match(/\bmerged (\d{4}-\d{2}-\d{2})\b/i)?.[1];
  const reviews = [];
  let index = reviewHeading + 1;
  while (index < blocks.length) {
    const byline = blocks[index];
    const quote = blocks[index + 1];
    const author = byline.firstElementChild;
    const name = author?.textContent.trim();
    if (byline.tagName !== "P" || author?.tagName !== "STRONG" || !name?.startsWith("@") || quote?.tagName !== "BLOCKQUOTE") {
      break;
    }
    const file = byline.querySelector("code")?.textContent;
    if (byline.textContent.trim() !== `${name}${file ? ` on ${file}` : ""}:`) break;
    const body = Array.from(quote.childNodes).some((node) => node.nodeType === 3 && node.textContent.trim())
      ? { content: quote.innerHTML, format: "html" }
      : readBody(Array.from(quote.children), legacy);
    reviews.push({ name, file, body });
    index += 2;
  }

  return { description, mergedDate, reviews, remainder: readBody(blocks.slice(index), false) };
}

export default function CapturedDiscussion({ content }) {
  const capture = useMemo(() => parseCapture(content), [content]);
  if (!capture) return <RichText record content={content} />;

  return (
    <div className="cd-capture">
      {capture.mergedDate && (
        <p className="cd-capture-merged">Merged <time dateTime={capture.mergedDate}>{capture.mergedDate}</time></p>
      )}
      {capture.description.content && (
        <section aria-labelledby="capture-description-title">
          <h2 id="capture-description-title" className="cd-capture-heading">{DESCRIPTION_HEADING}</h2>
          <RichText record {...capture.description} />
        </section>
      )}
      {(capture.reviews.length > 0 || capture.remainder.content) && (
        <section aria-labelledby="capture-reviews-title">
          <h2 id="capture-reviews-title" className="cd-capture-heading">{REVIEW_HEADING}</h2>
          {capture.reviews.length > 0 && (
            <ol className="cd-capture-reviews">
              {capture.reviews.map(({ name, file, body }, index) => (
                <li key={index} className="cd-capture-review">
                  <div className="cd-capture-byline">
                    <strong>{name}</strong>
                    {file && <code>{file}</code>}
                  </div>
                  <RichText record {...body} />
                </li>
              ))}
            </ol>
          )}
          <RichText record {...capture.remainder} />
        </section>
      )}
    </div>
  );
}
