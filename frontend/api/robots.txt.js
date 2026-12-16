module.exports = async (req, res) => {
  const { renderRobots } = await import("../src/content/seo.mjs");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.status(200).send(renderRobots());
};
