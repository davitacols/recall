import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { findDocumentationPageBySlug } from "../content/documentationPages";

const BRAND = "Knoledgr";
const SITE_URL = "https://knoledgr.com";
const LOGO_IMAGE = `${SITE_URL}/logo/knoledgr-wordmark-192.png`;
// 1366x637 ≈ 1.91:1 — the right shape for summary_large_image social cards.
const DEFAULT_IMAGE = `${SITE_URL}/hero.png`;
const OG_IMAGE_WIDTH = "1366";
const OG_IMAGE_HEIGHT = "637";
const OG_IMAGE_ALT = "Knoledgr — decision memory for teams";
const DEFAULT_DESCRIPTION =
  "Knoledgr connects decisions to the pull requests, discussions, and evidence behind them so teams keep the why with the code.";

function webPageSchema(title, description, pathname) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    description,
    url: `${SITE_URL}${pathname}`,
    isPartOf: {
      "@type": "WebSite",
      name: BRAND,
      url: SITE_URL,
    },
  };
}

function docsSlugFromPathname(pathname) {
  if (pathname === "/docs" || pathname === "/docs/") return "";
  return pathname.replace(/^\/docs\/?/, "").replace(/\/+$/, "");
}

function resolveMeta(pathname) {
  if (pathname === "/") {
    return {
      title: `${BRAND} | Decision Memory for Engineering Teams`,
      description:
        "Knoledgr captures why engineering decisions were made, links them to GitHub, and brings the context back when the same tradeoff appears again.",
      robots: "index,follow",
      canonicalPath: "/",
      ogType: "website",
      structuredData: [
        {
          "@context": "https://schema.org",
          "@type": "Organization",
          name: BRAND,
          url: SITE_URL,
          logo: LOGO_IMAGE,
        },
        {
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: BRAND,
          url: SITE_URL,
          description:
            "Decision memory connected to GitHub.",
        },
        {
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: BRAND,
          applicationCategory: "BusinessApplication",
          operatingSystem: "Web",
          url: SITE_URL,
          description:
            "A decision-memory platform that keeps engineering reasoning connected to the code it shaped.",
        },
      ],
    };
  }

  if (pathname === "/docs" || pathname.startsWith("/docs/")) {
    const docsSlug = docsSlugFromPathname(pathname);
    const docsPage = docsSlug ? findDocumentationPageBySlug(docsSlug) : null;
    const title = docsPage ? `${docsPage.title} | Documentation | ${BRAND}` : `Documentation | ${BRAND}`;
    const description = docsPage
      ? docsPage.summary
      : "Explore Knoledgr documentation covering setup, workflows, AI, execution, integrations, enterprise controls, and reference guidance.";
    const canonicalPath = docsPage ? `/docs/${docsPage.slug}` : docsSlug ? "/docs" : "/docs";

    return {
      title,
      description,
      robots: "index,follow",
      canonicalPath,
      ogType: "article",
      structuredData: [
        webPageSchema(title, description, canonicalPath),
        {
          "@context": "https://schema.org",
          "@type": "TechArticle",
          headline: title,
          description,
          url: `${SITE_URL}${canonicalPath}`,
          author: {
            "@type": "Organization",
            name: BRAND,
          },
          publisher: {
            "@type": "Organization",
            name: BRAND,
            logo: {
              "@type": "ImageObject",
              url: LOGO_IMAGE,
            },
          },
        },
      ],
    };
  }

  if (pathname === "/partners") {
    const title = `Partners | ${BRAND}`;
    const description =
      "Partner with Knoledgr as an agency, consultant, operator, or ecosystem team helping clients keep decisions and execution context connected.";
    return {
      title,
      description,
      robots: "index,follow",
      canonicalPath: "/partners",
      ogType: "website",
      structuredData: [
        webPageSchema(title, description, "/partners"),
        {
          "@context": "https://schema.org",
          "@type": "Service",
          serviceType: "Partner Program",
          provider: {
            "@type": "Organization",
            name: BRAND,
            url: SITE_URL,
          },
          name: `${BRAND} Partner Program`,
          areaServed: "Global",
          url: `${SITE_URL}/partners`,
          description,
        },
      ],
    };
  }

  if (pathname === "/feedback") {
    const title = `Feedback | ${BRAND}`;
    const description =
      "Share product feedback, bug reports, feature requests, onboarding friction, and documentation gaps with the Knoledgr team.";
    return {
      title,
      description,
      robots: "index,follow",
      canonicalPath: "/feedback",
      ogType: "website",
      structuredData: [
        webPageSchema(title, description, "/feedback"),
        {
          "@context": "https://schema.org",
          "@type": "ContactPage",
          name: `${BRAND} Feedback`,
          url: `${SITE_URL}/feedback`,
          description,
        },
      ],
    };
  }

  if (pathname === "/github-data-handling") {
    const title = `GitHub Data Handling | ${BRAND}`;
    const description =
      "See what the Knoledgr GitHub App reads, stores, sends for AI processing, and how repository access, export, retention, and pilot deletion work.";
    return {
      title,
      description,
      robots: "index,follow",
      canonicalPath: "/github-data-handling",
      ogType: "article",
      structuredData: [webPageSchema(title, description, "/github-data-handling")],
    };
  }

  if (pathname === "/privacy") {
    const title = `Privacy Notice | ${BRAND}`;
    const description =
      "Read the Knoledgr privacy notice covering data categories, sources, uses, disclosures, transfers, retention, AI processing, security, and privacy rights.";
    return {
      title,
      description,
      robots: "index,follow",
      canonicalPath: "/privacy",
      ogType: "article",
      structuredData: [webPageSchema(title, description, "/privacy")],
    };
  }

  if (pathname === "/terms") {
    const title = `Terms of Service | ${BRAND}`;
    const description =
      "Review Knoledgr enterprise terms covering access, acceptable use, customer data, subscriptions, confidentiality, security cooperation, suspension, and termination.";
    return {
      title,
      description,
      robots: "index,follow",
      canonicalPath: "/terms",
      ogType: "article",
      structuredData: [webPageSchema(title, description, "/terms")],
    };
  }

  if (pathname === "/security-annex") {
    const title = `Security Annex | ${BRAND}`;
    const description =
      "Review the Knoledgr security annex covering program governance, access control, encryption, tenant isolation, secure delivery, monitoring, incident response, resilience, and shared responsibility.";
    return {
      title,
      description,
      robots: "index,follow",
      canonicalPath: "/security-annex",
      ogType: "article",
      structuredData: [webPageSchema(title, description, "/security-annex")],
    };
  }

  if (pathname.startsWith("/login")) {
    return {
      title: `Login | ${BRAND}`,
      description: `Sign in to ${BRAND} and continue your team's knowledge workflows.`,
      robots: "noindex,nofollow",
      canonicalPath: "/login",
      ogType: "website",
      structuredData: [],
    };
  }

  if (pathname.startsWith("/forgot-password")) {
    return {
      title: `Forgot Password | ${BRAND}`,
      description: `Request a password reset link for your ${BRAND} account.`,
      robots: "noindex,nofollow",
      canonicalPath: "/forgot-password",
      ogType: "website",
      structuredData: [],
    };
  }

  if (pathname.startsWith("/reset-password")) {
    return {
      title: `Reset Password | ${BRAND}`,
      description: `Set a new password for your ${BRAND} account.`,
      robots: "noindex,nofollow",
      canonicalPath: "/reset-password",
      ogType: "website",
      structuredData: [],
    };
  }

  if (pathname.startsWith("/invite/")) {
    return {
      title: `Workspace Invitation | ${BRAND}`,
      description: `Accept your ${BRAND} workspace invitation.`,
      robots: "noindex,nofollow",
      canonicalPath: "/login",
      ogType: "website",
      structuredData: [],
    };
  }

  return {
    title: `${BRAND} App`,
    description: DEFAULT_DESCRIPTION,
    robots: "noindex,nofollow",
    canonicalPath: pathname,
    ogType: "website",
    structuredData: [],
  };
}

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

export default function SeoManager() {
  const { pathname } = useLocation();

  useEffect(() => {
    const meta = resolveMeta(pathname);
    const canonicalUrl = `${SITE_URL}${meta.canonicalPath}`;

    document.title = meta.title;
    setOrCreateMeta('meta[name="description"]', { name: "description", content: meta.description });
    setOrCreateMeta('meta[name="robots"]', { name: "robots", content: meta.robots });
    setOrCreateMeta('meta[name="googlebot"]', { name: "googlebot", content: meta.robots });
    setOrCreateMeta('meta[property="og:type"]', { property: "og:type", content: meta.ogType });
    setOrCreateMeta('meta[property="og:site_name"]', { property: "og:site_name", content: BRAND });
    setOrCreateMeta('meta[property="og:title"]', { property: "og:title", content: meta.title });
    setOrCreateMeta('meta[property="og:description"]', { property: "og:description", content: meta.description });
    setOrCreateMeta('meta[property="og:url"]', { property: "og:url", content: canonicalUrl });
    setOrCreateMeta('meta[property="og:image"]', { property: "og:image", content: DEFAULT_IMAGE });
    setOrCreateMeta('meta[property="og:image:width"]', { property: "og:image:width", content: OG_IMAGE_WIDTH });
    setOrCreateMeta('meta[property="og:image:height"]', { property: "og:image:height", content: OG_IMAGE_HEIGHT });
    setOrCreateMeta('meta[property="og:image:alt"]', { property: "og:image:alt", content: OG_IMAGE_ALT });
    setOrCreateMeta('meta[name="twitter:card"]', { name: "twitter:card", content: "summary_large_image" });
    setOrCreateMeta('meta[name="twitter:title"]', { name: "twitter:title", content: meta.title });
    setOrCreateMeta('meta[name="twitter:description"]', { name: "twitter:description", content: meta.description });
    setOrCreateMeta('meta[name="twitter:image"]', { name: "twitter:image", content: DEFAULT_IMAGE });
    setOrCreateMeta('meta[name="twitter:image:alt"]', { name: "twitter:image:alt", content: OG_IMAGE_ALT });
    setOrCreateLink('link[rel="canonical"]', { rel: "canonical", href: canonicalUrl });
    setStructuredData(meta.structuredData);
  }, [pathname]);

  return null;
}
