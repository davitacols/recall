const SITE_URL = "https://www.knoledgr.com";
const BRAND = "Knoledgr";
const LOGO_URL = `${SITE_URL}/logo/knoledgr-wordmark-192.png`;
const SOCIAL_IMAGE = {
  url: `${SITE_URL}/hero.png`,
  width: "1366",
  height: "637",
  alt: "Knoledgr decision memory for engineering teams",
};
const HOME_DESCRIPTION = "Knoledgr is decision memory for engineering teams. Link decisions to GitHub pull requests, find the reasoning behind the code, and review what actually happened.";
const HOME_HEADING = "Great teams remember";
const HOME_ACCENT = "why.";
const DOCS_DESCRIPTION = "Learn how to record decisions, connect GitHub pull requests, find past reasoning with Ask Recall, and review outcomes in Knoledgr.";
const INDEX_ROBOTS = "index,follow,max-image-preview:large";
const APP_ROBOTS = "noindex,nofollow";

const paths = {
  "/": [`${BRAND} | Decision Memory for Engineering Teams`, HOME_DESCRIPTION],
  "/docs": [`Documentation | ${BRAND}`, DOCS_DESCRIPTION],
  "/partners": [`Partner Program | ${BRAND}`, "Explore the Knoledgr partner program for agencies, consultants, and teams helping clients connect decisions to delivery."],
  "/feedback": [`Feedback | ${BRAND}`, "Send product feedback, report an issue, or suggest an improvement to the Knoledgr team."],
  "/privacy": [`Privacy Notice | ${BRAND}`, "Read how Knoledgr collects, uses, and protects personal data and how to exercise your privacy rights."],
  "/terms": [`Terms of Service | ${BRAND}`, "Read Knoledgr’s terms for access, acceptable use, subscriptions, customer data, and confidentiality."],
  "/security-annex": [`Security Annex | ${BRAND}`, "Review Knoledgr’s security annex for access controls, tenant isolation, data protection, incident response, and shared responsibilities."],
};
function getPublicPaths(documentationPages) {
  return [...Object.keys(paths), ...documentationPages.map((page) => `/docs/${page.slug}`)];
}

function schema(type, fields) {
  return { "@context": "https://schema.org", "@type": type, ...fields };
}

function resolveMeta(pathname, doc) {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (!Object.prototype.hasOwnProperty.call(paths, path) && !doc) {
    const title = path.startsWith("/docs/") ? "Documentation page not found" : ({
      "/login": "Sign in",
      "/signup": "Create an account",
      "/forgot-password": "Forgot password",
      "/reset-password": "Reset password",
    })[path] || (path.startsWith("/invite/") ? "Workspace invitation" : "Workspace");
    return { title: `${title} | ${BRAND}`, description: HOME_DESCRIPTION, robots: APP_ROBOTS, canonicalUrl: null, ogType: "website", structuredData: [] };
  }

  const [title, description] = doc
    ? [`${doc.title} | ${BRAND} Docs`, doc.summary]
    : paths[path];
  const canonicalUrl = `${SITE_URL}${path}`;
  const organizationId = `${SITE_URL}/#organization`;
  const websiteId = `${SITE_URL}/#website`;
  const structuredData = path === "/" ? [
    schema("Organization", { "@id": organizationId, name: BRAND, url: canonicalUrl, logo: LOGO_URL }),
    schema("WebSite", { "@id": websiteId, name: BRAND, url: canonicalUrl, description, publisher: { "@id": organizationId } }),
  ] : [
    schema(doc ? "TechArticle" : path === "/docs" ? "CollectionPage" : "WebPage", {
      ...(doc ? { headline: doc.title } : { name: title }),
      description,
      url: canonicalUrl,
      isPartOf: { "@id": websiteId },
      ...(doc ? { publisher: { "@id": organizationId, name: BRAND } } : {}),
    }),
  ];
  if (doc) {
    structuredData.push(schema("BreadcrumbList", {
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Documentation", item: `${SITE_URL}/docs` },
        { "@type": "ListItem", position: 2, name: doc.title, item: canonicalUrl },
      ],
    }));
  }

  return {
    title, description, canonicalUrl,
    robots: path === "/feedback" ? "noindex,follow" : INDEX_ROBOTS,
    ogType: doc ? "article" : "website",
    structuredData,
  };
}

function renderRobots() {
  return `User-agent: *\nDisallow: /api/\nDisallow: /admin/\nDisallow: /ws/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
}

function renderSitemap(documentationPages) {
  const urls = getPublicPaths(documentationPages)
    .filter((pathname) => pathname !== "/feedback")
    .map((pathname) => `  <url><loc>${SITE_URL}${pathname}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export {
  BRAND, SITE_URL, SOCIAL_IMAGE, HOME_DESCRIPTION, HOME_HEADING, HOME_ACCENT, DOCS_DESCRIPTION,
  getPublicPaths, resolveMeta, renderRobots, renderSitemap,
};
