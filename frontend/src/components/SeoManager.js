import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { BRAND, SOCIAL_IMAGE, resolveMeta } from "../content/seo.mjs";

function setOrCreateMeta(selector, attrs) {
  let node = document.head.querySelector(selector);
  if (!node) {
    node = document.createElement("meta");
    document.head.appendChild(node);
  }
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
}

function setOrCreateLink(selector, attrs) {
  let node = document.head.querySelector(selector);
  if (!node) {
    node = document.createElement("link");
    document.head.appendChild(node);
  }
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
}

function setStructuredData(payload) {
  const scriptId = "seo-structured-data";
  let node = document.head.querySelector(`#${scriptId}`);

  if (!payload?.length) {
    if (node) node.remove();
    return;
  }

  if (!node) {
    node = document.createElement("script");
    node.id = scriptId;
    node.type = "application/ld+json";
    document.head.appendChild(node);
  }

  node.textContent = JSON.stringify(payload);
}

function applyMeta(meta) {
  const { canonicalUrl } = meta;

  document.title = meta.title;
  setOrCreateMeta('meta[name="description"]', { name: "description", content: meta.description });
  setOrCreateMeta('meta[name="robots"]', { name: "robots", content: meta.robots });
  if (!canonicalUrl) {
    document.head.querySelectorAll('link[rel="canonical"], meta[property^="og:"], meta[name^="twitter:"]').forEach((node) => node.remove());
    setStructuredData([]);
    return;
  }

  setOrCreateMeta('meta[property="og:type"]', { property: "og:type", content: meta.ogType });
  setOrCreateMeta('meta[property="og:site_name"]', { property: "og:site_name", content: BRAND });
  setOrCreateMeta('meta[property="og:title"]', { property: "og:title", content: meta.title });
  setOrCreateMeta('meta[property="og:description"]', { property: "og:description", content: meta.description });
  setOrCreateMeta('meta[property="og:url"]', { property: "og:url", content: canonicalUrl });
  setOrCreateMeta('meta[property="og:image"]', { property: "og:image", content: SOCIAL_IMAGE.url });
  setOrCreateMeta('meta[property="og:image:width"]', { property: "og:image:width", content: SOCIAL_IMAGE.width });
  setOrCreateMeta('meta[property="og:image:height"]', { property: "og:image:height", content: SOCIAL_IMAGE.height });
  setOrCreateMeta('meta[property="og:image:alt"]', { property: "og:image:alt", content: SOCIAL_IMAGE.alt });
  setOrCreateMeta('meta[name="twitter:card"]', { name: "twitter:card", content: "summary_large_image" });
  setOrCreateMeta('meta[name="twitter:title"]', { name: "twitter:title", content: meta.title });
  setOrCreateMeta('meta[name="twitter:description"]', { name: "twitter:description", content: meta.description });
  setOrCreateMeta('meta[name="twitter:image"]', { name: "twitter:image", content: SOCIAL_IMAGE.url });
  setOrCreateMeta('meta[name="twitter:image:alt"]', { name: "twitter:image:alt", content: SOCIAL_IMAGE.alt });
  setOrCreateLink('link[rel="canonical"]', { rel: "canonical", href: canonicalUrl });
  setStructuredData(meta.structuredData);
}

export default function SeoManager() {
  const { pathname } = useLocation();

  useEffect(() => {
    const slug = pathname.match(/^\/docs\/(.+?)\/?$/)?.[1];
    if (!slug) {
      applyMeta(resolveMeta(pathname));
      return;
    }

    let current = true;
    import("../content/documentationPages").then(
      ({ findDocumentationPageBySlug }) => {
        if (current) applyMeta(resolveMeta(pathname, findDocumentationPageBySlug(slug)));
      },
      () => {
        if (current && !document.head.querySelector('link[rel="canonical"]')) {
          applyMeta(resolveMeta(pathname));
        }
      },
    );
    return () => { current = false; };
  }, [pathname]);

  return null;
}
