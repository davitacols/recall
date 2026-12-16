import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BRAND, SOCIAL_IMAGE, HOME_ACCENT, HOME_DESCRIPTION, HOME_HEADING, DOCS_DESCRIPTION,
  getPublicPaths, resolveMeta, renderRobots, renderSitemap,
} from "../src/content/seo.mjs";
import { DOCUMENTATION_GROUPS, DOCUMENTATION_PAGES } from "../src/content/documentationPages.mjs";
import { FEATURED_GUIDES } from "../src/content/engineeringGuides.mjs";

const buildDir = path.resolve(fileURLToPath(new URL("..", import.meta.url)), process.env.BUILD_PATH || "build");
const templatePath = path.join(buildDir, "index.html");

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function upsertTag(html, regex, replacement) {
  if (regex.test(html)) {
    return html.replace(regex, () => replacement);
  }
  return html.replace("</head>", () => `    ${replacement}\n  </head>`);
}

function upsertMetaByName(html, name, content) {
  const tag = `<meta name="${name}" content="${escapeHtml(content)}" />`;
  const pattern = new RegExp(`<meta[^>]+name=["']${name}["'][^>]*>`, "i");
  return upsertTag(html, pattern, tag);
}

function upsertMetaByProperty(html, property, content) {
  const tag = `<meta property="${property}" content="${escapeHtml(content)}" />`;
  const pattern = new RegExp(`<meta[^>]+property=["']${property}["'][^>]*>`, "i");
  return upsertTag(html, pattern, tag);
}

function upsertCanonical(html, href) {
  const tag = `<link rel="canonical" href="${escapeHtml(href)}" />`;
  return upsertTag(html, /<link[^>]+rel=["']canonical["'][^>]*>/i, tag);
}

function upsertStructuredData(html, payload) {
  const tag = `<script id="seo-structured-data" type="application/ld+json">${escapeJson(payload)}</script>`;
  return upsertTag(
    html,
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i,
    tag
  );
}

function upsertSnapshotStyles(html) {
  const styles = [
    "#root [data-seo-snapshot] {",
    "  font-family: 'Manrope', 'Segoe UI', sans-serif;",
    "  color: #172033;",
    "  background: linear-gradient(180deg, #f6f1e8 0%, #fcfbf8 100%);",
    "  min-height: 100vh;",
    "}",
    "#root [data-seo-snapshot] .snapshot-shell {",
    "  max-width: 1040px;",
    "  margin: 0 auto;",
    "  padding: 56px 20px 72px;",
    "}",
    "#root [data-seo-snapshot] .snapshot-nav {",
    "  display: flex;",
    "  flex-wrap: wrap;",
    "  gap: 12px 18px;",
    "  margin-bottom: 24px;",
    "  font-size: 14px;",
    "}",
    "#root [data-seo-snapshot] .snapshot-nav a,",
    "#root [data-seo-snapshot] .snapshot-footer a,",
    "#root [data-seo-snapshot] .snapshot-card a {",
    "  color: #1f4b99;",
    "  text-decoration: none;",
    "}",
    "#root [data-seo-snapshot] .snapshot-nav a:hover,",
    "#root [data-seo-snapshot] .snapshot-footer a:hover,",
    "#root [data-seo-snapshot] .snapshot-card a:hover {",
    "  text-decoration: underline;",
    "}",
    "#root [data-seo-snapshot] .snapshot-eyebrow {",
    "  margin: 0 0 12px;",
    "  font-size: 12px;",
    "  letter-spacing: 0.18em;",
    "  text-transform: uppercase;",
    "  color: #7a6244;",
    "}",
    "#root [data-seo-snapshot] h1 {",
    "  margin: 0 0 16px;",
    "  font-size: clamp(2.2rem, 5vw, 4rem);",
    "  line-height: 1.04;",
    "  font-family: 'Space Grotesk', 'Manrope', sans-serif;",
    "}",
    "#root [data-seo-snapshot] .snapshot-lead {",
    "  max-width: 760px;",
    "  margin: 0 0 20px;",
    "  font-size: 18px;",
    "  line-height: 1.7;",
    "  color: #465066;",
    "}",
    "#root [data-seo-snapshot] .snapshot-actions {",
    "  display: flex;",
    "  flex-wrap: wrap;",
    "  gap: 12px;",
    "  margin-bottom: 28px;",
    "}",
    "#root [data-seo-snapshot] .snapshot-button {",
    "  display: inline-flex;",
    "  align-items: center;",
    "  justify-content: center;",
    "  min-height: 42px;",
    "  padding: 0 16px;",
    "  border-radius: 999px;",
    "  border: 1px solid #d8ceb7;",
    "  background: #ffffffcc;",
    "  color: #172033;",
    "  text-decoration: none;",
    "  font-weight: 600;",
    "}",
    "#root [data-seo-snapshot] .snapshot-button.snapshot-button-primary {",
    "  background: #172033;",
    "  color: #f8f4ec;",
    "  border-color: #172033;",
    "}",
    "#root [data-seo-snapshot] .snapshot-grid {",
    "  display: grid;",
    "  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));",
    "  gap: 16px;",
    "  margin: 24px 0;",
    "}",
    "#root [data-seo-snapshot] .snapshot-card {",
    "  border: 1px solid #e2d8c4;",
    "  background: rgba(255, 255, 255, 0.82);",
    "  border-radius: 22px;",
    "  padding: 22px;",
    "  box-shadow: 0 20px 50px rgba(23, 32, 51, 0.06);",
    "}",
    "#root [data-seo-snapshot] h2 {",
    "  margin: 0 0 12px;",
    "  font-size: 1.35rem;",
    "}",
    "#root [data-seo-snapshot] h3 {",
    "  margin: 0 0 10px;",
    "  font-size: 1.02rem;",
    "}",
    "#root [data-seo-snapshot] p {",
    "  margin: 0 0 14px;",
    "  line-height: 1.7;",
    "}",
    "#root [data-seo-snapshot] ul {",
    "  margin: 0;",
    "  padding-left: 18px;",
    "  color: #465066;",
    "  line-height: 1.7;",
    "}",
    "#root [data-seo-snapshot] li + li {",
    "  margin-top: 8px;",
    "}",
    "#root [data-seo-snapshot] .snapshot-footer {",
    "  display: flex;",
    "  flex-wrap: wrap;",
    "  gap: 12px 18px;",
    "  margin-top: 32px;",
    "  padding-top: 18px;",
    "  border-top: 1px solid #e2d8c4;",
    "  font-size: 14px;",
    "}",
    "#root [data-seo-snapshot] .snapshot-meta {",
    "  margin: 0 0 18px;",
    "  font-size: 14px;",
    "  color: #6a7487;",
    "}",
    "#root [data-seo-snapshot] .snapshot-notice {",
    "  border-left: 4px solid #172033;",
    "  padding-left: 14px;",
    "  color: #465066;",
    "}",
    "@media (max-width: 720px) {",
    "  #root [data-seo-snapshot] .snapshot-shell { padding: 36px 16px 52px; }",
    "  #root [data-seo-snapshot] .snapshot-grid { gap: 12px; }",
    "}",
  ].join("\n");

  const styleTag = `<style id="seo-snapshot-styles">\n${styles}\n    </style>`;
  return upsertTag(html, /<style[^>]+id=["']seo-snapshot-styles["'][^>]*>[\s\S]*?<\/style>/i, styleTag);
}

function injectSnapshotBody(html, bodyHtml) {
  return html.replace(
    /<div id="root">[\s\S]*?<\/div>/i,
    () => `<div id="root">\n${bodyHtml}\n    </div>`
  );
}

function renderLayout({ eyebrow, heading, lead, actions, sections, footerLinks, meta }) {
  const actionHtml = (actions || [])
    .map(
      (action) =>
        `<a class="snapshot-button${action.primary ? " snapshot-button-primary" : ""}" href="${escapeHtml(action.href)}">${escapeHtml(action.label)}</a>`
    )
    .join("");

  const sectionsHtml = (sections || [])
    .map(
      (section) => `
      <section class="snapshot-card">
        <h2>${escapeHtml(section.title)}</h2>
        ${section.copy ? `<p>${escapeHtml(section.copy)}</p>` : ""}
        ${(section.paragraphs || []).map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("")}
        ${section.links?.length ? `<ul>${section.links.map((link) =>
          `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></li>`).join("")}</ul>` : ""}
        ${
          section.bullets?.length
            ? `<ul>${section.bullets.map((bullet) => `<li>${escapeHtml(bullet)}</li>`).join("")}</ul>`
            : ""
        }
        ${section.link ? `<p><a href="${escapeHtml(section.link.href)}">${escapeHtml(section.link.label)}</a></p>` : ""}
      </section>`
    )
    .join("");

  const footerHtml = (footerLinks || [])
    .map((link) => `<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`)
    .join("");

  return `      <main data-seo-snapshot="true">
        <div class="snapshot-shell">
          <nav class="snapshot-nav">
            <a href="/">Home</a>
            <a href="/docs">Documentation</a>
            <a href="/feedback">Feedback</a>
            <a href="/partners">Partners</a>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="/security-annex">Security Annex</a>
            <a href="/login">Login</a>
          </nav>
          <p class="snapshot-eyebrow">${escapeHtml(eyebrow)}</p>
          <h1>${escapeHtml(heading)}</h1>
          ${meta ? `<p class="snapshot-meta">${escapeHtml(meta)}</p>` : ""}
          <p class="snapshot-lead">${escapeHtml(lead)}</p>
          ${actionHtml ? `<div class="snapshot-actions">${actionHtml}</div>` : ""}
          <div class="snapshot-grid">
${sectionsHtml}
          </div>
          ${footerHtml ? `<footer class="snapshot-footer">${footerHtml}</footer>` : ""}
        </div>
      </main>`;
}

function docLink(page) {
  return { href: `/docs/${page.slug}`, label: page.title || page.label };
}

const docsSnapshots = DOCUMENTATION_PAGES.map((page, index) => ({
  route: `/docs/${page.slug}`,
  body: renderLayout({
    eyebrow: page.groupTitle,
    heading: page.title,
    lead: page.summary,
    meta: [page.readTime, page.audience].filter(Boolean).join(" · "),
    sections: [
      ...(page.workflow ? [{
        title: page.workflow.title,
        copy: page.workflow.description,
        bullets: page.workflow.steps.map((step) => [step.title, step.detail].filter(Boolean).join(" — ")),
      }] : []),
      ...(page.sections || []).map(({ heading, paragraphs, bullets }) => ({ title: heading, paragraphs, bullets })),
    ],
    footerLinks: [
      { href: "/docs", label: "All documentation" },
      ...DOCUMENTATION_PAGES.slice(Math.max(index - 1, 0), index + 2)
        .filter((neighbor) => neighbor.slug !== page.slug).map(docLink),
    ],
  }),
}));

const pageConfigs = [
  {
    route: "/",
    body: renderLayout({
      eyebrow: "Decision memory for engineering teams",
      heading: `${HOME_HEADING} ${HOME_ACCENT}`,
      lead: HOME_DESCRIPTION,
      actions: [
        { href: "/login?mode=signup", label: "Start free", primary: true },
        { href: "/docs", label: "Read the documentation" },
      ],
      sections: [
        { title: "Connect decisions to GitHub", copy: "Link the rationale, alternatives, and tradeoffs behind a decision to the pull request that implemented it." },
        { title: "Find the reasoning behind the code", copy: "Ask Recall searches decisions, discussions, and documents and links back to the supporting records." },
        { title: "Review what happened", copy: "Record what you expect to happen, compare it with the outcome, and reuse what the team learned." },
        { title: "Engineering guides", links: FEATURED_GUIDES.map(docLink) },
      ],
    }),
  },
  {
    route: "/docs",
    body: renderLayout({
      eyebrow: "Knoledgr",
      heading: "Knoledgr documentation",
      lead: DOCS_DESCRIPTION,
      sections: DOCUMENTATION_GROUPS.map((group) => ({ title: group.title, links: group.pages.map(docLink) })),
    }),
  },
  ...docsSnapshots,
  {
    route: "/partners",
    body: renderLayout({
      eyebrow: "Partner Program",
      heading: "Bring decision memory into client teams",
      lead:
        "Knoledgr partners with agencies, consultants, fractional operators, and ecosystem teams that already help clients clean up execution, documentation, and decision sprawl.",
      actions: [
        { href: "/login", label: "Start a partner pilot", primary: true },
        {
          href: "mailto:legal@knoledgr.com?subject=Knoledgr%20Partner%20Program",
          label: "Request partner terms",
        },
      ],
      sections: [
        {
          title: "Best-fit partner types",
          bullets: [
            "Agencies and delivery studios running product, engineering, or transformation work.",
            "Fractional CTO, COO, and chief-of-staff operators shaping how teams make and keep decisions.",
            "Implementation consultants working across Jira, Notion, Confluence, knowledge operations, and workflow cleanup.",
            "Platform teams, accelerators, and ecosystem operators helping multiple client organizations scale their operating system.",
          ],
        },
        {
          title: "Where Knoledgr fits",
          bullets: [
            "Use Decisions to capture rationale, tradeoffs, approvals, and outcome reviews.",
            "Use Ask Recall to answer grounded questions from the client's actual history.",
            "Use the Knowledge Graph to show how conversations, documents, projects, issues, and decisions connect.",
            "Use projects, issues, sprints, and blockers to keep execution attached to the why behind the work.",
          ],
        },
        {
          title: "Engagement models",
          bullets: [
            "Referral partner for trusted advisors and ecosystem operators who influence tooling and process decisions.",
            "Implementation partner for agencies and consultants who handle rollout, workspace structure, and knowledge linking.",
            "Embedded rollout partner for broader operating-model, delivery, and transformation engagements.",
          ],
        },
      ],
      footerLinks: [
        { href: "/", label: "Homepage" },
        { href: "/docs", label: "Documentation" },
        { href: "/privacy", label: "Privacy Notice" },
        { href: "/terms", label: "Terms of Service" },
        { href: "mailto:legal@knoledgr.com", label: "legal@knoledgr.com" },
      ],
    }),
  },
  {
    route: "/feedback",
    body: renderLayout({
      eyebrow: "Feedback",
      heading: "Help shape what Knoledgr improves next",
      lead:
        "Use the Knoledgr feedback page to share product friction, bug reports, feature requests, documentation gaps, pricing concerns, onboarding blockers, or strong positive feedback from real use.",
      actions: [
        { href: "/feedback", label: "Open feedback form", primary: true },
        { href: "/docs", label: "Read documentation" },
      ],
      sections: [
        {
          title: "What to send",
          bullets: [
            "Bug reports tied to a specific page, route, or workflow.",
            "Feature requests that explain the workflow gap, not just the surface change.",
            "Documentation gaps where examples, screenshots, or clearer guidance would help.",
            "Positive feedback that highlights what is working well and why it matters.",
          ],
        },
        {
          title: "What helps the team act quickly",
          bullets: [
            "Name the product area, route, or project context involved.",
            "Describe what you expected to happen and what actually happened.",
            "Share why the issue matters to the team or the work in progress.",
          ],
        },
      ],
      footerLinks: [
        { href: "/", label: "Homepage" },
        { href: "/docs", label: "Documentation" },
        { href: "/partners", label: "Partners" },
        { href: "/privacy", label: "Privacy Notice" },
      ],
    }),
  },
  {
    route: "/privacy",
    body: renderLayout({
      eyebrow: "Legal",
      heading: "Knoledgr Privacy Notice",
      meta: "Effective Date: March 22, 2026",
      lead:
        "This privacy notice explains how Knoledgr handles personal data across the product, website, support channels, enterprise workflows, and AI-assisted features.",
      actions: [
        { href: "/privacy", label: "Open privacy page", primary: true },
        { href: "/security-annex", label: "Review security annex" },
      ],
      sections: [
        {
          title: "Scope and roles",
          bullets: [
            "Applies to Knoledgr's website, application, documentation, APIs, support channels, feedback and partner forms, and enterprise integrations.",
            "Knoledgr generally acts as processor or service provider for customer workspace content and as controller for account, billing, security, and commercial relationship data.",
          ],
        },
        {
          title: "Data categories and sources",
          bullets: [
            "May process account and profile data, workspace content, logs, support records, billing metadata, integration metadata, and AI interaction data.",
            "Data may come directly from users and customers, from administrators, from connected integrations, and from service providers supporting the platform.",
          ],
        },
        {
          title: "Use, disclosures, and transfers",
          bullets: [
            "Knoledgr uses personal data to provide the service, secure the platform, support users, operate AI features, and meet legal obligations.",
            "Disclosures may include subprocessors for infrastructure, communications, billing, monitoring, and AI or model providers where features require provider-side processing.",
            "Where cross-border transfers require safeguards, Knoledgr may offer contractual protections such as a DPA and Standard Contractual Clauses.",
          ],
        },
        {
          title: "Retention, security, and rights",
          bullets: [
            "Retention depends on customer instructions, contract terms, legal duties, backups, and security logging needs.",
            "Security controls may include encryption in transit, role-based access, logging, least privilege, and incident response safeguards.",
            "Individuals may have rights such as access, correction, deletion, portability, restriction, objection, withdrawal of consent, and certain state-law opt-out rights depending on context.",
          ],
        },
      ],
      footerLinks: [
        { href: "/partners", label: "Partners" },
        { href: "/terms", label: "Terms of Service" },
        { href: "/security-annex", label: "Security Annex" },
        { href: "mailto:privacy@knoledgr.com", label: "privacy@knoledgr.com" },
      ],
    }),
  },
  {
    route: "/terms",
    body: renderLayout({
      eyebrow: "Legal",
      heading: "Knoledgr Enterprise Terms of Service",
      meta: "Effective Date: March 22, 2026",
      lead:
        "These terms describe how enterprise and commercial customers use Knoledgr, how customer data and access are handled, and how billing, security, confidentiality, suspension, and termination fit together in the service relationship.",
      actions: [
        { href: "/terms", label: "Open terms page", primary: true },
        { href: "/privacy", label: "View privacy notice" },
      ],
      sections: [
        {
          title: "Scope, admins, and acceptable use",
          bullets: [
            "These terms govern commercial and enterprise use by customer organizations and their authorized users, while negotiated order forms and exhibits can supplement or control for that customer relationship.",
            "Customer administrators manage invites, roles, workspace settings, and internal access decisions inside their organization.",
            "Customers and users may not misuse the service, violate law, interfere with operations, or attempt unauthorized access to the platform or third-party systems.",
          ],
        },
        {
          title: "Customer data, subscriptions, and integrations",
          bullets: [
            "Customers retain rights in customer data, while Knoledgr processes workspace content to provide, secure, and support the service according to the applicable agreement and documented instructions.",
            "Plan type, billing cadence, seat limits, support levels, and other commercial terms are governed by the customer's subscription or order form.",
            "Third-party integrations and beta features may be used by the customer, but remain subject to their own availability, configuration, and third-party dependencies.",
          ],
        },
        {
          title: "Security, support, and service evolution",
          bullets: [
            "Security and confidentiality obligations are supported by the Security Annex, privacy documentation, and any negotiated customer-specific security exhibits.",
            "Support expectations, service levels, and service credits are defined by the applicable plan, support exhibit, or enterprise agreement.",
            "Knoledgr may improve or modify the service over time and aims to provide commercially reasonable notice where a contracted core capability is materially reduced.",
          ],
        },
        {
          title: "Exit, liability, and compliance",
          bullets: [
            "Knoledgr may suspend access where reasonably necessary for security, unlawful use, or material breach, especially where immediate action is needed to protect the service or customers.",
            "Termination, export, retention, deletion, liability caps, indemnities, and negotiated remedies are governed by the customer's subscription terms or signed enterprise agreement.",
            "Customers remain responsible for using Knoledgr in compliance with applicable law, export controls, sanctions, and their own internal governance obligations.",
          ],
        },
      ],
      footerLinks: [
        { href: "/partners", label: "Partners" },
        { href: "/privacy", label: "Privacy Notice" },
        { href: "/security-annex", label: "Security Annex" },
        { href: "mailto:legal@knoledgr.com", label: "legal@knoledgr.com" },
      ],
    }),
  },
  {
    route: "/security-annex",
    body: renderLayout({
      eyebrow: "Security",
      heading: "Knoledgr Security Annex",
      meta: "Effective Date: March 22, 2026",
      lead:
        "This annex summarizes the technical and organizational safeguards Knoledgr uses to support tenant isolation, secure delivery, operational resilience, and enterprise assurance across the platform.",
      actions: [
        { href: "/security-annex", label: "Open security annex", primary: true },
        { href: "/terms", label: "View terms" },
      ],
      sections: [
        {
          title: "Program, access, and transport protection",
          bullets: [
            "Knoledgr maintains a security program intended to support product reliability, organization isolation, controlled operations, and incident readiness.",
            "Administrative and production access is intended to follow role-based and least-privilege principles, with privileged actions limited to authorized personnel.",
            "The platform is designed to use TLS or equivalent protections for data transmitted over public networks, while sensitive credentials and tokens are expected to be handled through restricted operational workflows.",
          ],
        },
        {
          title: "Isolation, delivery, and remediation",
          bullets: [
            "Organization-scoped product and backend workflows are designed to keep customer records and operational reads isolated except for intentionally restricted platform-administration functions.",
            "Application and infrastructure changes are expected to move through controlled development and deployment workflows rather than unmanaged direct changes.",
            "Security issues are reviewed through remediation workflows that account for severity, exposure, exploitability, and customer impact.",
          ],
        },
        {
          title: "Monitoring, incident response, and resilience",
          bullets: [
            "Audit logging, monitoring, and alerting are used to support troubleshooting, access review, abuse investigation, and security-relevant detection where operationally appropriate.",
            "Incident response procedures are intended to support triage, containment, remediation, recovery, and customer communication when a confirmed incident affects customer data.",
            "Continuity and recovery approaches depend on the service component, hosting configuration, customer plan, and any negotiated enterprise commitments.",
          ],
        },
        {
          title: "Vendor oversight and shared responsibility",
          bullets: [
            "Third-party providers may support infrastructure, communications, monitoring, billing, storage, and AI or model functionality and are managed according to contractual and operational expectations appropriate to the service provided.",
            "Customers remain responsible for what data they place into the service, how they configure roles and integrations, and how their personnel use the platform.",
            "Enterprise security and assurance requests can be sent to the Knoledgr security team.",
          ],
        },
      ],
      footerLinks: [
        { href: "/partners", label: "Partners" },
        { href: "/privacy", label: "Privacy Notice" },
        { href: "/terms", label: "Terms of Service" },
        { href: "mailto:security@knoledgr.com", label: "security@knoledgr.com" },
      ],
    }),
  },
];

function buildPageHtml(template, pathname, body, doc) {
  const meta = resolveMeta(pathname, doc);
  let html = template.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(meta.title)}</title>`);
  html = upsertMetaByName(html, "description", meta.description);
  html = upsertMetaByName(html, "robots", meta.robots);

  if (meta.canonicalUrl) {
    html = upsertCanonical(html, meta.canonicalUrl);
    const social = [
      ["type", meta.ogType], ["site_name", BRAND], ["title", meta.title],
      ["description", meta.description], ["url", meta.canonicalUrl], ["image", SOCIAL_IMAGE.url],
      ["image:width", SOCIAL_IMAGE.width], ["image:height", SOCIAL_IMAGE.height], ["image:alt", SOCIAL_IMAGE.alt],
    ];
    for (const [key, value] of social) html = upsertMetaByProperty(html, `og:${key}`, value);
    const twitter = [
      ["card", "summary_large_image"], ["title", meta.title], ["description", meta.description],
      ["image", SOCIAL_IMAGE.url], ["image:alt", SOCIAL_IMAGE.alt],
    ];
    for (const [key, value] of twitter) html = upsertMetaByName(html, `twitter:${key}`, value);
    html = upsertStructuredData(html, meta.structuredData);
  }

  if (!body) return html;
  return injectSnapshotBody(upsertSnapshotStyles(html.replace(/<noscript>[\s\S]*?<\/noscript>/i, "")), body);
}

function main() {
  const shellPath = path.join(buildDir, "app-shell.html");
  const template = fs.readFileSync(fs.existsSync(shellPath) ? shellPath : templatePath, "utf8");
  const paths = pageConfigs.map((config) => config.route);
  const publicPaths = getPublicPaths(DOCUMENTATION_PAGES);
  if (new Set(paths).size !== publicPaths.length || publicPaths.some((route) => !paths.includes(route))) {
    throw new Error("Public page snapshots do not match the SEO route list.");
  }

  for (const { route, body } of pageConfigs) {
    const dir = path.join(buildDir, route.replace(/^\/+/, ""));
    fs.mkdirSync(dir, { recursive: true });
    const doc = DOCUMENTATION_PAGES.find((page) => route === `/docs/${page.slug}`);
    fs.writeFileSync(path.join(dir, "index.html"), buildPageHtml(template, route, body, doc), "utf8");
  }

  fs.writeFileSync(shellPath, buildPageHtml(template, "/workspace"), "utf8");
  fs.writeFileSync(path.join(buildDir, "robots.txt"), renderRobots(), "utf8");
  fs.writeFileSync(path.join(buildDir, "sitemap.xml"), renderSitemap(DOCUMENTATION_PAGES), "utf8");
  const notFound = renderLayout({
    eyebrow: "Knoledgr documentation",
    heading: "Documentation page not found",
    lead: "Browse the documentation to find the current guide.",
    actions: [{ href: "/docs", label: "Browse documentation", primary: true }],
  });
  fs.writeFileSync(path.join(buildDir, "seo-404.html"), buildPageHtml(template, "/docs/not-found", notFound), "utf8");
  console.log(`Generated SEO snapshots for ${pageConfigs.length} public routes.`);
}

main();
