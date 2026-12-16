export function buildAskRecallPath(question) {
  const normalizedQuestion = String(question || "").trim();
  if (!normalizedQuestion) return "/ask";

  const params = new URLSearchParams({
    q: normalizedQuestion,
    autorun: "1",
  });

  return `/ask?${params.toString()}`;
}
