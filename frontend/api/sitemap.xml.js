module.exports = async (req, res) => {
  const { renderSitemap } = await import("../src/content/seo.mjs");
  const { DOCUMENTATION_PAGES } = await import("../src/content/documentationPages.mjs");
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.status(200).send(renderSitemap(DOCUMENTATION_PAGES));
};
