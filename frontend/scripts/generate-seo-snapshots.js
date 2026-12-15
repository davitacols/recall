const fs = require("fs");
const path = require("path");

const SITE_URL = "https://knoledgr.com";
const BRAND = "Knoledgr";
// PNG, 1366x637 (~1.91:1). SVG is not a valid OG image for Twitter/Facebook/Slack,
// so social cards must point at a raster image.
const SOCIAL_IMAGE = `${SITE_URL}/hero.png`;
const SOCIAL_IMAGE_WIDTH = "1366";
const SOCIAL_IMAGE_HEIGHT = "637";
const SOCIAL_IMAGE_ALT = "Knoledgr — decision memory for teams";
const buildDir = path.join(__dirname, "..", "build");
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
    return html.replace(regex, replacement);
  }
  return html.replace("</head>", `    ${replacement}\n  </head>`);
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
    `<div id="root">\n${bodyHtml}\n    </div>`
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

function createDocsSnapshotConfig({ route, title, description, lead, bullets, meta }) {
  const fullTitle = `${title} | Documentation | ${BRAND}`;
  return {
    route,
    title: fullTitle,
    description,
    ogType: "article",
    structuredData: [
      webPageSchema(fullTitle, description, route),
      {
        "@context": "https://schema.org",
        "@type": "TechArticle",
        headline: fullTitle,
        description,
        url: `${SITE_URL}${route}`,
        author: { "@type": "Organization", name: BRAND },
        publisher: {
          "@type": "Organization",
          name: BRAND,
          logo: { "@type": "ImageObject", url: `${SITE_URL}/logo/knoledgr-wordmark-192.png` },
        },
      },
    ],
    body: renderLayout({
      eyebrow: "Knoledgr Documentation",
      heading: title,
      meta,
      lead,
      actions: [
        { href: route, label: "Open this doc", primary: true },
        { href: "/docs", label: "Documentation hub" },
      ],
      sections: [{ title: "What this page covers", bullets }],
      footerLinks: [
        { href: "/docs", label: "Documentation" },
        { href: "/partners", label: "Partners" },
        { href: "/privacy", label: "Privacy Notice" },
        { href: "/terms", label: "Terms of Service" },
      ],
    }),
  };
}

const docsSnapshotConfigs = [
  createDocsSnapshotConfig({
    route: "/docs/getting-started/overview",
    title: "Platform Overview",
    description: "Learn how Knoledgr connects conversations, decisions, documents, and execution into one searchable team memory system.",
    lead: "This guide explains the core Knoledgr model: capture the why behind work, link it to execution, and keep that context reusable over time.",
    bullets: [
      "How conversations, decisions, documents, projects, issues, and sprints work together.",
      "Why Knoledgr focuses on institutional memory instead of disconnected workflow records.",
      "What teams should expect from Ask Recall and the Knowledge Graph in day-to-day use.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/getting-started/workspace-setup",
    title: "Workspace Setup",
    description: "Set up your Knoledgr workspace, invite the right people, and establish a clean operating structure from the start.",
    lead: "Use this page to structure a new workspace around real teams, active work, and durable knowledge habits.",
    bullets: [
      "How to seed projects, decisions, and documents without overbuilding the workspace.",
      "How to invite admins and managers first so ownership is clear.",
      "What setup choices improve future search, AI answers, and graph quality.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/workflows/decisions",
    title: "Decisions",
    description: "Track decisions in Knoledgr with rationale, alternatives, confidence, implementation notes, and outcome review.",
    lead: "Decision records are where Knoledgr turns discussion into committed direction that teams can revisit later.",
    bullets: [
      "What belongs in a strong decision record.",
      "How to link decisions to conversations, documents, and execution work.",
      "Why outcome review and drift tracking matter after implementation.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/intelligence/ask-recall",
    title: "Ask Recall",
    description: "Use Ask Recall to get grounded answers about your organization from the evidence already stored in Knoledgr.",
    lead: "Ask Recall works best when teams keep real work linked and named clearly enough to be retrieved with confidence.",
    bullets: [
      "What kinds of organization questions Ask Recall can answer well.",
      "How evidence coverage and confidence shape the output.",
      "How to ask better questions about projects, decisions, documents, and sprint work.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/intelligence/knowledge-graph",
    title: "Knowledge Graph",
    description: "Explore the Knoledgr Knowledge Graph to see how conversations, decisions, documents, and execution work connect.",
    lead: "The Knowledge Graph helps teams recover surrounding context, not just one isolated record.",
    bullets: [
      "What the graph is for and when to use it during investigation or planning.",
      "How graph quality depends on real links between work artifacts.",
      "How the graph complements Ask Recall for historical understanding.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/execution/sprints-and-autopilot",
    title: "Sprints and Autopilot",
    description: "Understand sprint management, blockers, and decision-coupled Autopilot workflows in Knoledgr.",
    lead: "Sprint execution in Knoledgr stays attached to blockers, unresolved decisions, and delivery risk instead of treating board state as the whole story.",
    bullets: [
      "What sprint detail, blockers, and retrospectives cover.",
      "What Autopilot evaluates when recommending scope changes.",
      "How decision dependencies shape sprint confidence and intervention planning.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/integrations/github",
    title: "GitHub Advanced Sync",
    description: "Connect GitHub pull requests, commits, and release signals back to Knoledgr decisions and delivery history.",
    lead: "GitHub Advanced Sync helps engineering teams keep code movement attached to issue, project, and decision context.",
    bullets: [
      "How PR and commit metadata support issue and project workflows.",
      "When GitHub signals are useful as evidence and when human review still matters.",
      "Why consistent naming and linkage improve code-to-context traceability.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/integrations/jira",
    title: "Jira Portfolio Bridge",
    description: "Use the Jira Portfolio Bridge to connect portfolio reporting and dependencies back to Knoledgr execution context.",
    lead: "This integration is useful for organizations that need formal portfolio views without losing the why behind delivery movement.",
    bullets: [
      "Where the bridge helps most across multi-project initiatives.",
      "How dependency visibility becomes more useful when paired with decision context.",
      "How to reduce duplicate storytelling across Jira and Knoledgr.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/enterprise/compliance",
    title: "Enterprise Compliance",
    description: "Configure enterprise compliance controls in Knoledgr for SSO, MFA, residency, retention, and app governance.",
    lead: "Enterprise compliance settings let customers enforce policy-level controls inside the operational product surface.",
    bullets: [
      "What the compliance policy controls in product.",
      "How to roll policy changes out safely across an organization.",
      "When to combine product controls with legal and security review artifacts.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/enterprise/incident-ops",
    title: "Incident Ops",
    description: "Use Knoledgr enterprise incident automation and escalation rules to turn risk signals into actionable response workflows.",
    lead: "Incident Ops is designed for teams that need operational response to be as traceable as the delivery work that created the risk.",
    bullets: [
      "What the incident center and automation workflows cover.",
      "How stale blockers and SLA risk can create incidents automatically.",
      "How escalation rules create tasks, blockers, and notifications with ownership attached.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/reference/api-highlights",
    title: "API Highlights",
    description: "Review the major Knoledgr API surfaces for decisions, knowledge, execution, notifications, enterprise, and partner workflows.",
    lead: "This page orients developers and technical admins to the most important API families behind Knoledgr.",
    bullets: [
      "Which endpoint families power decisions, knowledge, agile, and enterprise surfaces.",
      "How public routes differ from authenticated organization-scoped product APIs.",
      "Why UI behavior should be the source of truth before automating against private workflows.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/workspace/dashboard-and-activity",
    title: "Dashboard and Activity Feed",
    description: "Use the Knoledgr dashboard and activity feed to monitor current signals, execution movement, and workspace momentum.",
    lead: "This guide explains how Knoledgr uses dashboard and activity surfaces for orientation before a user dives into detailed work pages.",
    bullets: [
      "What the dashboard summarizes and what it should not replace.",
      "How activity helps teams validate recent change without manual retelling.",
      "Why these surfaces work best as briefing layers rather than permanent control centers.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/workspace/notifications",
    title: "Notifications and Alert Settings",
    description: "Manage notification flow in Knoledgr with alert preferences, digest behavior, and workflow-specific signal control.",
    lead: "Notifications should help teams act faster, not create another source of noise. This page covers how Knoledgr handles that balance.",
    bullets: [
      "What notification categories and settings exist in product.",
      "How digest and direct-notification behavior differ.",
      "How to tune alerts without losing important execution or decision signals.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/knowledge/search-workspace",
    title: "Knowledge Search Workspace",
    description: "Search across the Knoledgr workspace for conversations, decisions, tasks, meetings, documents, and execution context from one place.",
    lead: "The knowledge search workspace is the fastest way to investigate a topic when you know the problem but not the exact record name yet.",
    bullets: [
      "What the unified search surface covers.",
      "How source filters and graph handoff improve investigation.",
      "How better naming and linking improve future retrieval quality.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/delivery/projects-and-planning",
    title: "Projects and Planning",
    description: "Use Knoledgr project surfaces for delivery planning, roadmap context, project detail, and execution alignment.",
    lead: "Project documentation in Knoledgr is about keeping roadmap and delivery movement connected to the reasoning behind it.",
    bullets: [
      "What project list, detail, management, and roadmap views do.",
      "How to use projects as execution containers rather than disconnected tracking records.",
      "Why linking decisions into projects early improves delivery clarity later.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/delivery/boards-issues-and-filters",
    title: "Boards, Issues, and Filters",
    description: "Run board flow and issue detail work in Knoledgr with reusable templates and saved filters for repeatable execution.",
    lead: "This page explains how issue flow, board movement, and reusable views work together inside Knoledgr.",
    bullets: [
      "What board and issue detail surfaces are responsible for.",
      "How templates and saved filters reduce repetitive setup work.",
      "How issue flow stays more trustworthy when linked to real context.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/business/document-workspace",
    title: "Document Workspace",
    description: "Use the Knoledgr document workspace to manage the library, detail view, comments, snapshots, and linked written context.",
    lead: "Documents in Knoledgr are meant to stay close to active work and durable memory, not drift into a disconnected archive.",
    bullets: [
      "What the document library and detail pages cover.",
      "How comments and snapshots support live review and long-term recordkeeping.",
      "Why document quality has direct impact on search and Ask Recall quality.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/admin/settings-security-and-admin-tools",
    title: "Settings, Security, and Admin Tools",
    description: "Review Knoledgr admin controls for settings, security, API keys, audit logs, exports, and import workflows.",
    lead: "Administrative tools in Knoledgr are designed to support governance and operational clarity without splitting admin work into a separate product.",
    bullets: [
      "What settings and security surfaces are responsible for.",
      "How audit, API, and export tools should be used safely.",
      "Why admin behavior should be documented and reviewed as the workspace grows.",
    ],
  }),
  createDocsSnapshotConfig({
    route: "/docs/admin/subscription-and-enterprise",
    title: "Subscription and Enterprise Console",
    description: "Manage pricing, seats, enterprise governance, marketplace controls, and escalation workflows in Knoledgr.",
    lead: "This page explains when to use subscription and enterprise surfaces as Knoledgr usage becomes more governed and operationally complex.",
    bullets: [
      "What subscription and upgrade surfaces handle.",
      "What the enterprise console adds beyond standard admin controls.",
      "How to think about plan fit, governance needs, and operational maturity together.",
    ],
  }),
];

const pageConfigs = [
  {
    route: "/",
    title: `${BRAND} | Decision Intelligence for Teams`,
    description:
      "Knoledgr records why teams make decisions, checks predicted outcomes against reality, and carries each lesson into the next decision.",
    ogType: "website",
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: BRAND,
        url: SITE_URL,
        logo: `${SITE_URL}/logo/knoledgr-wordmark-192.png`,
      },
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: BRAND,
        url: SITE_URL,
        description: "Decision intelligence that checks predicted outcomes against reality.",
      },
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: BRAND,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        url: SITE_URL,
        description:
          "A decision intelligence platform that turns outcomes and retrospectives into reusable lessons.",
      },
    ],
    body: renderLayout({
      eyebrow: "Knoledgr",
      heading: "Decisions your team will remember",
      lead:
        "Knoledgr records why a choice was made, checks the predicted outcome against reality, and carries the lesson into the next similar decision.",
      actions: [
        { href: "/login?mode=signup", label: "Start free", primary: true },
        { href: "/docs", label: "Read documentation" },
      ],
      sections: [
        {
          title: "Capture the full decision trail",
          copy:
            "Turn discussion into decisions with rationale, alternatives, confidence, implementation notes, and outcome reviews in one place.",
          bullets: [
            "Link decisions directly to conversations and execution work.",
            "Keep review history, drift alerts, and lessons learned searchable.",
            "Use a shared operating layer instead of scattered notes and threads.",
          ],
        },
        {
          title: "Run execution with context attached",
          copy:
            "Projects, issues, sprints, and blockers inherit the decision context behind the work so teams understand why delivery changed.",
          bullets: [
            "Track sprint flow, blockers, and delivery signals together.",
            "Connect issues and projects to decisions, documents, and meetings.",
            "Reduce context loss across planning, implementation, and review.",
          ],
        },
        {
          title: "Build reusable institutional memory",
          copy:
            "A linked memory layer keeps high-signal work accessible across product, engineering, operations, and leadership teams.",
          bullets: [
            "Search across conversations, decisions, documents, and execution history.",
            "Surface related experts, artifacts, and outcome patterns.",
            "Keep knowledge alive after meetings, releases, and org changes.",
          ],
        },
      ],
      footerLinks: [
        { href: "/partners", label: "Partners" },
        { href: "/privacy", label: "Privacy Notice" },
        { href: "/terms", label: "Terms of Service" },
        { href: "/security-annex", label: "Security Annex" },
      ],
    }),
  },
  {
    route: "/docs",
    title: `Documentation | ${BRAND}`,
    description:
      "Explore Knoledgr documentation covering setup, workflows, AI, execution, integrations, enterprise controls, and technical reference.",
    ogType: "article",
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: `Documentation | ${BRAND}`,
        description:
          "Explore Knoledgr documentation covering setup, workflows, AI, execution, integrations, enterprise controls, and technical reference.",
        url: `${SITE_URL}/docs`,
        isPartOf: {
          "@type": "WebSite",
          name: BRAND,
          url: SITE_URL,
        },
      },
      {
        "@context": "https://schema.org",
        "@type": "TechArticle",
        headline: `Documentation | ${BRAND}`,
        description:
          "Explore Knoledgr documentation covering setup, workflows, AI, execution, integrations, enterprise controls, and technical reference.",
        url: `${SITE_URL}/docs`,
        author: {
          "@type": "Organization",
          name: BRAND,
        },
        publisher: {
          "@type": "Organization",
          name: BRAND,
          logo: {
            "@type": "ImageObject",
            url: `${SITE_URL}/logo/knoledgr-wordmark-192.png`,
          },
        },
      },
    ],
    body: renderLayout({
      eyebrow: "Knoledgr Manual",
      heading: "Documentation",
      lead:
        "Browse setup, workflows, Ask Recall, the Knowledge Graph, execution systems, integrations, enterprise controls, and technical reference behind Knoledgr.",
      actions: [
        { href: "/docs", label: "Open interactive docs", primary: true },
        { href: "/", label: "Visit homepage" },
      ],
      sections: [
        { title: "Getting started", bullets: ["Platform overview, workspace setup, and first-rollout guidance for new teams."] },
        { title: "Core workflows", bullets: ["Conversations, decisions, and documents with durable context and outcome discipline."] },
        { title: "Knowledge and AI", bullets: ["Ask Recall and the Knowledge Graph for grounded retrieval and connected exploration."] },
        { title: "Execution", bullets: ["Projects, issues, sprints, blockers, and sprint autopilot guidance."] },
        { title: "Integrations and enterprise", bullets: ["GitHub, Jira, compliance, marketplace apps, and incident operations documentation."] },
        { title: "Reference", bullets: ["API highlights and troubleshooting guidance for admins and technical teams."] },
      ],
      footerLinks: [
        { href: "/partners", label: "Partners" },
        { href: "/privacy", label: "Privacy Notice" },
        { href: "/terms", label: "Terms of Service" },
        { href: "/security-annex", label: "Security Annex" },
      ],
    }),
  },
  ...docsSnapshotConfigs,
  {
    route: "/partners",
    title: `Partners | ${BRAND}`,
    description:
      "Partner with Knoledgr as an agency, consultant, operator, or ecosystem team helping clients keep decisions and execution context connected.",
    ogType: "website",
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: `Partners | ${BRAND}`,
        description:
          "Partner with Knoledgr as an agency, consultant, operator, or ecosystem team helping clients keep decisions and execution context connected.",
        url: `${SITE_URL}/partners`,
        isPartOf: {
          "@type": "WebSite",
          name: BRAND,
          url: SITE_URL,
        },
      },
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
        description:
          "Knoledgr works with agencies, consultants, operators, and ecosystem teams to bring decision memory and execution context into client delivery.",
      },
    ],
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
    title: `Feedback | ${BRAND}`,
    description:
      "Share product feedback, bug reports, feature requests, onboarding friction, and documentation gaps with the Knoledgr team.",
    ogType: "website",
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: `Feedback | ${BRAND}`,
        description:
          "Share product feedback, bug reports, feature requests, onboarding friction, and documentation gaps with the Knoledgr team.",
        url: `${SITE_URL}/feedback`,
        isPartOf: {
          "@type": "WebSite",
          name: BRAND,
          url: SITE_URL,
        },
      },
      {
        "@context": "https://schema.org",
        "@type": "ContactPage",
        name: `${BRAND} Feedback`,
        url: `${SITE_URL}/feedback`,
        description:
          "Submit actionable feedback to the Knoledgr team about product quality, friction, bugs, feature requests, docs gaps, and onboarding.",
      },
    ],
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
    title: `Privacy Notice | ${BRAND}`,
    description:
      "Read the Knoledgr privacy notice covering data categories, sources, uses, disclosures, transfers, retention, AI processing, security, and privacy rights.",
    ogType: "article",
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: `Privacy Notice | ${BRAND}`,
        description:
          "Read the Knoledgr privacy notice covering data categories, sources, uses, disclosures, transfers, retention, AI processing, security, and privacy rights.",
        url: `${SITE_URL}/privacy`,
        isPartOf: {
          "@type": "WebSite",
          name: BRAND,
          url: SITE_URL,
        },
      },
    ],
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
    title: `Terms of Service | ${BRAND}`,
    description:
      "Review Knoledgr enterprise terms covering access, acceptable use, customer data, subscriptions, confidentiality, security cooperation, suspension, and termination.",
    ogType: "article",
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: `Terms of Service | ${BRAND}`,
        description:
          "Review Knoledgr enterprise terms covering access, acceptable use, customer data, subscriptions, confidentiality, security cooperation, suspension, and termination.",
        url: `${SITE_URL}/terms`,
        isPartOf: {
          "@type": "WebSite",
          name: BRAND,
          url: SITE_URL,
        },
      },
    ],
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
    title: `Security Annex | ${BRAND}`,
    description:
      "Review the Knoledgr security annex covering program governance, access control, encryption, tenant isolation, secure delivery, monitoring, incident response, resilience, and shared responsibility.",
    ogType: "article",
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: `Security Annex | ${BRAND}`,
        description:
          "Review the Knoledgr security annex covering program governance, access control, encryption, tenant isolation, secure delivery, monitoring, incident response, resilience, and shared responsibility.",
        url: `${SITE_URL}/security-annex`,
        isPartOf: {
          "@type": "WebSite",
          name: BRAND,
          url: SITE_URL,
        },
      },
    ],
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

const redirectConfigs = [];

function buildPageHtml(template, config) {
  const canonicalUrl = `${SITE_URL}${config.route}`;
  let html = template;

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(config.title)}</title>`);
  html = upsertMetaByName(html, "description", config.description);
  html = upsertMetaByName(html, "robots", "index,follow");
  html = upsertMetaByName(html, "googlebot", "index,follow");
  html = upsertMetaByProperty(html, "og:type", config.ogType);
  html = upsertMetaByProperty(html, "og:site_name", BRAND);
  html = upsertMetaByProperty(html, "og:title", config.title);
  html = upsertMetaByProperty(html, "og:description", config.description);
  html = upsertMetaByProperty(html, "og:url", canonicalUrl);
  html = upsertMetaByProperty(html, "og:image", SOCIAL_IMAGE);
  html = upsertMetaByProperty(html, "og:image:width", SOCIAL_IMAGE_WIDTH);
  html = upsertMetaByProperty(html, "og:image:height", SOCIAL_IMAGE_HEIGHT);
  html = upsertMetaByProperty(html, "og:image:alt", SOCIAL_IMAGE_ALT);
  html = upsertMetaByName(html, "twitter:card", "summary_large_image");
  html = upsertMetaByName(html, "twitter:title", config.title);
  html = upsertMetaByName(html, "twitter:description", config.description);
  html = upsertMetaByName(html, "twitter:image", SOCIAL_IMAGE);
  html = upsertMetaByName(html, "twitter:image:alt", SOCIAL_IMAGE_ALT);
  html = upsertCanonical(html, canonicalUrl);
  html = upsertStructuredData(html, config.structuredData);
  html = upsertSnapshotStyles(html);
  html = injectSnapshotBody(html, config.body);

  return html;
}

function buildRedirectHtml(template, config) {
  const canonicalUrl = `${SITE_URL}${config.target}`;
  const redirectBody = `      <main data-seo-snapshot="true">
        <div class="snapshot-shell">
          <p class="snapshot-eyebrow">Redirecting</p>
          <h1>${escapeHtml(BRAND)} homepage moved here</h1>
          <p class="snapshot-lead">This page now lives at <a href="${escapeHtml(config.target)}">${escapeHtml(canonicalUrl)}</a>. If you are not redirected automatically, use the link below.</p>
          <div class="snapshot-actions">
            <a class="snapshot-button snapshot-button-primary" href="${escapeHtml(config.target)}">Go to homepage</a>
          </div>
        </div>
      </main>`;

  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(config.title)}</title>`);
  html = upsertMetaByName(html, "description", config.description);
  html = upsertMetaByName(html, "robots", "noindex,follow");
  html = upsertMetaByName(html, "googlebot", "noindex,follow");
  html = upsertCanonical(html, canonicalUrl);
  html = upsertTag(
    html,
    /<meta[^>]+http-equiv=["']refresh["'][^>]*>/i,
    `<meta http-equiv="refresh" content="0; url=${escapeHtml(config.target)}" />`
  );
  html = upsertStructuredData(html, []);
  html = upsertSnapshotStyles(html);
  html = injectSnapshotBody(html, redirectBody);
  return html;
}

function writeRouteFile(route, html) {
  const routeDir = route === "/" ? buildDir : path.join(buildDir, route.replace(/^\/+/, ""));
  fs.mkdirSync(routeDir, { recursive: true });
  const outputPath = route === "/" ? templatePath : path.join(routeDir, "index.html");
  fs.writeFileSync(outputPath, html, "utf8");
}

function main() {
  if (!fs.existsSync(templatePath)) {
    throw new Error(`Missing build template at ${templatePath}`);
  }

  const template = fs.readFileSync(templatePath, "utf8");
  // Keep build/index.html as the neutral SPA shell. Overwriting the root entrypoint
  // makes the deployed app boot path too fragile, so snapshots stay on secondary public routes.
  const snapshotConfigs = pageConfigs.filter((config) => config.route !== "/");

  snapshotConfigs.forEach((config) => {
    writeRouteFile(config.route, buildPageHtml(template, config));
  });

  redirectConfigs.forEach((config) => {
    writeRouteFile(config.route, buildRedirectHtml(template, config));
  });

  console.log(`Generated SEO snapshots for ${snapshotConfigs.length + redirectConfigs.length} routes.`);
}

main();
