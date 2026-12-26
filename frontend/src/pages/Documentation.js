import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { MagnifyingGlassIcon, ArrowRightIcon, ArrowLeftIcon, BookOpenIcon, CommandLineIcon, LinkIcon } from "@heroicons/react/24/outline";
import PublicGuideHeader from "../components/PublicGuideHeader";
import {
  DOCUMENTATION_GROUPS,
  DOCUMENTATION_PAGES,
  findDocumentationPageBySlug,
} from "../content/documentationPages";
import { DOCS_DESCRIPTION } from "../content/seo.mjs";
import "./Documentation.css";

function docsSlugFromPathname(pathname) {
  if (pathname === "/docs" || pathname === "/docs/") return "";
  return pathname.replace(/^\/docs\/?/, "").replace(/\/+$/, "");
}

function sectionId(heading) {
  return String(heading || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function formatExamplePayload(value) {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  return JSON.stringify(value, null, 2);
}

const quickStart = [
  { slug: "getting-started/workspace-setup", label: "Set up a workspace", icon: BookOpenIcon },
  { slug: "integrations/github", label: "Connect GitHub", icon: LinkIcon },
  { slug: "reference/api-highlights", label: "Explore the API", icon: CommandLineIcon },
];

function GuideNavigation({ groups, currentSlug, className = "" }) {
  return (
    <nav className={`doc-nav ${className}`} aria-label="Documentation">
      {groups.map((group) => (
        <div key={group.id} className="doc-nav-group">
          <h2>{group.title}</h2>
          <ul>
            {group.pages.map((page) => (
              <li key={page.slug}>
                <Link to={`/docs/${page.slug}`} aria-current={page.slug === currentSlug ? "page" : undefined}>{page.title}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Contents({ items }) {
  return (
    <ol className="doc-contents">
      {items.map((item) => <li key={item.id}><a href={`#${item.id}`}>{item.label}</a></li>)}
    </ol>
  );
}

function CodeSample({ label, payload }) {
  const [copyStatus, setCopyStatus] = useState("");
  const value = formatExamplePayload(payload);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Copy unavailable. Select the code to copy it.");
    }
  }

  return (
    <div className="doc-code-card">
      <div className="doc-code-heading">
        <span>{label}</span>
        <button type="button" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}>Copy</button>
      </div>
      <pre tabIndex={0}><code>{value}</code></pre>
      {copyStatus && <span className="doc-code-status" role="status">{copyStatus}</span>}
    </div>
  );
}

function searchMatch(page, needle) {
  if (!needle) return true;
  const blob = [
    page.title,
    page.summary,
    page.audience,
    ...(page.routes || []),
    ...(page.workflow?.steps || []).flatMap((step) => [step.title, step.detail]),
    page.visual?.title || "",
    page.visual?.caption || "",
    ...(page.visual?.panels || []).flatMap((panel) => [panel.title, panel.value, panel.helper]),
    ...(page.examples || []).flatMap((example) => [
      example.title,
      example.description,
      example.method,
      example.endpoint,
      formatExamplePayload(example.request),
      formatExamplePayload(example.response),
    ]),
    ...(page.sections || []).flatMap((section) => [
      section.heading,
      ...(section.paragraphs || []),
      ...(section.bullets || []),
    ]),
  ]
    .join(" ")
    .toLowerCase();
  return blob.includes(needle.toLowerCase());
}

export default function Documentation() {
  const location = useLocation();
  const [query, setQuery] = useState("");
  const isSearching = Boolean(query.trim());

  const currentSlug = docsSlugFromPathname(location.pathname);
  const isDocsHome = currentSlug === "";
  const activePage = findDocumentationPageBySlug(currentSlug);
  const pageNotFound = !isDocsHome && !activePage;

  useEffect(() => {
    if (location.hash) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    } else {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [currentSlug, location.hash]);

  const filteredGroups = useMemo(() => {
    const needle = query.trim();
    if (!needle) return DOCUMENTATION_GROUPS;
    return DOCUMENTATION_GROUPS
      .map((group) => ({
        ...group,
        pages: group.pages.filter((page) => searchMatch(page, needle)),
      }))
      .filter((group) => group.pages.length > 0);
  }, [query]);

  const currentIndex = DOCUMENTATION_PAGES.findIndex((page) => page.slug === activePage?.slug);
  const previousPage = currentIndex > 0 ? DOCUMENTATION_PAGES[currentIndex - 1] : null;
  const nextPage =
    currentIndex >= 0 && currentIndex < DOCUMENTATION_PAGES.length - 1
      ? DOCUMENTATION_PAGES[currentIndex + 1]
      : null;
  const relatedPages = DOCUMENTATION_PAGES.filter(
    (page) => page.groupId === activePage?.groupId && page.slug !== activePage?.slug
  ).slice(0, 4);

  const onPageItems = [
    ...(activePage?.workflow ? [{ id: "workflow", label: activePage?.workflow.title || "Workflow" }] : []),
    ...(activePage?.visual ? [{ id: "surface-map", label: activePage?.visual.title || "Surface map" }] : []),
    ...((activePage?.sections || []).map((section) => ({ id: sectionId(section.heading), label: section.heading }))),
    ...((activePage?.examples || []).length ? [{ id: "api-examples", label: activePage?.examplesTitle || "API examples" }] : []),
  ];

  const matchCount = filteredGroups.reduce((count, group) => count + group.pages.length, 0);

  return (
    <div className="guide-page doc-guide">
      <PublicGuideHeader />
      <main className="guide-width">
        {(isDocsHome || pageNotFound) && <div className="doc-cover">
          <h1 className="guide-heading">{isDocsHome ? "Documentation" : "Page not found"}</h1>
          <p>{isDocsHome ? DOCS_DESCRIPTION : "Search the docs below to find the guide you need."}</p>
          {pageNotFound && <Link to="/docs">Browse all documentation</Link>}
        </div>}

        <div className="doc-search-row">
          <div className="doc-search">
            <MagnifyingGlassIcon width={19} aria-hidden="true" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search docs"
              placeholder="Search guides, workflows, and endpoints" />
            {query && <button className="guide-button" type="button" onClick={() => setQuery("")}>Clear</button>}
          </div>
        </div>

        {isSearching ? (
          <section className="doc-search-results" aria-label="Search results">
            <h2 role="status">{matchCount ? `${matchCount} ${matchCount === 1 ? "guide" : "guides"} found` : "No guides found"}</h2>
            {matchCount > 0 ? <DocsHome groups={filteredGroups} onSelect={() => setQuery("")} />
              : <p>Try a feature name, an endpoint, or a shorter phrase.</p>}
          </section>
        ) : isDocsHome ? <>
          <div className="doc-quick" aria-label="Common starting points">
            {quickStart.map(({ slug, label, icon: Icon }) => <Link key={slug} to={`/docs/${slug}`}>
              <Icon width={19} aria-hidden="true" /><strong>{label}</strong><ArrowRightIcon width={15} aria-hidden="true" />
            </Link>)}
          </div>
          <DocsHome groups={DOCUMENTATION_GROUPS} />
        </> : activePage && (
          <div className="doc-grid">
            <GuideNavigation groups={DOCUMENTATION_GROUPS} currentSlug={currentSlug} className="doc-desktop-nav" />
            <details className="doc-mobile-nav" key={currentSlug}>
              <summary>Browse guides</summary>
              <GuideNavigation groups={DOCUMENTATION_GROUPS} currentSlug={currentSlug} />
            </details>

            <article className="doc-content">
              <nav className="doc-breadcrumb" aria-label="Breadcrumb">
                <Link to="/docs">Docs</Link>
                <span aria-hidden="true">/</span>
                <span>{activePage.groupTitle}</span>
              </nav>

              <h1 className="doc-page-title">{activePage.title}</h1>
              {activePage.summary && <p className="doc-page-summary">{activePage.summary}</p>}
              <div className="doc-page-meta">
                {activePage.readTime && <span>{activePage.readTime}</span>}
                {activePage.audience && <span>{activePage.audience}</span>}
              </div>
              {activePage.routes?.length > 0 && <div className="doc-routes">
                {activePage.routes.map((route) => <code key={route}>{route}</code>)}
              </div>}
              {onPageItems.length > 0 && <details className="doc-mobile-toc">
                <summary>On this page</summary>
                <Contents items={onPageItems} />
              </details>}

              {activePage?.workflow ? (
                <section id="workflow" className="doc-callout">
                  <h2 className="doc-callout-title">{activePage?.workflow.title}</h2>
                  {activePage?.workflow.description ? (
                    <p className="doc-callout-sub">{activePage?.workflow.description}</p>
                  ) : null}
                  <div className="doc-card-grid">
                    {activePage?.workflow.steps.map((step, index) => (
                      <article key={`${step.title}-${index}`} className="doc-card">
                        <p className="doc-card-step">Step {index + 1}</p>
                        <p className="doc-card-title">{step.title}</p>
                        <p className="doc-card-helper">{step.detail}</p>
                      </article>
                    ))}
                  </div>
                </section>
              ) : null}

              {activePage?.visual ? (
                <section id="surface-map" className="doc-callout">
                  <h2 className="doc-callout-title">{activePage?.visual.title}</h2>
                  {activePage?.visual.caption ? (
                    <p className="doc-callout-sub">{activePage?.visual.caption}</p>
                  ) : null}
                  <div className="doc-card-grid">
                    {activePage?.visual.panels.map((panel) => (
                      <article key={panel.title} className={`doc-card${panel.emphasis ? " is-emphasis" : ""}`}>
                        <p className="doc-card-step">{panel.title}</p>
                        <p className="doc-card-value">{panel.value}</p>
                        {panel.helper ? <p className="doc-card-helper">{panel.helper}</p> : null}
                      </article>
                    ))}
                  </div>
                </section>
              ) : null}

              <div className="doc-prose">
                {(activePage?.sections || []).map((section) => (
                  <section key={section.heading} id={sectionId(section.heading)}>
                    <h2>{section.heading}</h2>
                    {(section.paragraphs || []).map((paragraph, idx) => (
                      <p key={idx}>{paragraph}</p>
                    ))}
                    {(section.bullets || []).length ? (
                      <ul>
                        {section.bullets.map((bullet, idx) => (
                          <li key={idx}>{bullet}</li>
                        ))}
                      </ul>
                    ) : null}
                  </section>
                ))}
              </div>

              {(activePage?.examples || []).length ? (
                <section id="api-examples" className="doc-callout">
                  <h2 className="doc-callout-title">
                    {activePage?.examplesTitle || "Implementation examples"}
                  </h2>
                  {activePage?.examplesDescription ? (
                    <p className="doc-callout-sub">{activePage?.examplesDescription}</p>
                  ) : null}
                  <div className="doc-examples">
                    {activePage?.examples.map((example) => (
                      <article
                        key={`${example.method}-${example.endpoint}-${example.title}`}
                        className="doc-example"
                      >
                        <div className="doc-example-head">
                          <span className="doc-method">{example.method}</span>
                          <code className="doc-endpoint">{example.endpoint}</code>
                        </div>
                        <p className="doc-example-title">{example.title}</p>
                        {example.description ? (
                          <p className="doc-example-desc">{example.description}</p>
                        ) : null}
                        {(example.request || example.response) ? (
                          <div className="doc-codepair">
                            {example.request && <CodeSample label="Request" payload={example.request} />}
                            {example.response && <CodeSample label="Response" payload={example.response} />}
                          </div>
                        ) : null}
                      </article>
                    ))}
                  </div>
                </section>
              ) : null}

              {(previousPage || nextPage) ? (
                <div className="doc-prevnext">
                  {previousPage ? (
                    <Link className="doc-prevnext-btn" to={`/docs/${previousPage.slug}`}>
                      <span className="doc-prevnext-eyebrow"><ArrowLeftIcon style={{ width: 12, height: 12, verticalAlign: "middle", marginRight: 4 }} />Previous</span>
                      <span className="doc-prevnext-title">{previousPage.title}</span>
                    </Link>
                  ) : <div />}
                  {nextPage ? (
                    <Link className="doc-prevnext-btn is-next" to={`/docs/${nextPage.slug}`}>
                      <span className="doc-prevnext-eyebrow">Next<ArrowRightIcon style={{ width: 12, height: 12, verticalAlign: "middle", marginLeft: 4 }} /></span>
                      <span className="doc-prevnext-title">{nextPage.title}</span>
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </article>

            <aside className="doc-onthispage" aria-label="Guide navigation">
              {onPageItems.length > 0 && <>
                <h2>On this page</h2>
                <Contents items={onPageItems} />
              </>}
              {relatedPages.length > 0 && <>
                <h2>Related guides</h2>
                <ul className="doc-related-list">
                  {relatedPages.map((page) => (
                    <li key={page.slug}><Link to={`/docs/${page.slug}`}>{page.title}</Link></li>
                  ))}
                </ul>
              </>}
            </aside>
          </div>
        )}
      </main>
      <footer className="guide-width doc-footer"><Link to="/">Knoledgr</Link><Link to="/partners">Partners</Link></footer>
    </div>
  );
}

function DocsHome({ groups, onSelect }) {
  return (
    <div className="doc-home">
      {groups.map((group) => (
        <section key={group.id}>
          <h2 className="doc-home-group-title">{group.title}</h2>
          <div className="doc-home-grid">
            {group.pages.map((page) => (
              <Link key={page.slug} className="doc-home-card" to={`/docs/${page.slug}`} onClick={onSelect}>
                <span className="doc-home-card-title">{page.title} <ArrowRightIcon width={15} aria-hidden="true" /></span>
                <span className="doc-home-card-summary">{page.summary}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
