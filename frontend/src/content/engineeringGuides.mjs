const ADR_GUIDE = {
  id: "architecture-decision-record-template",
  slug: "guides/architecture-decision-record-template",
  title: "Architecture decision record (ADR) template",
  summary: "Use this ADR template to document the context, alternatives, tradeoffs, and outcome of an engineering decision. Includes a worked example and a review checklist.",
  readTime: "5 min",
  audience: "Engineering teams",
  sections: [
    {
      heading: "When to write an ADR",
      paragraphs: [
        "An architecture decision record explains why a team chose a technical approach. Write one when the choice will affect multiple services, be expensive to reverse, or come up again after the original discussion is forgotten.",
        "Start the record while the decision is still being debated. Once the team commits, record the date and link the discussion, design proposal, or pull request that led to the decision.",
      ],
    },
    {
      heading: "ADR template",
      bullets: [
        "Title and status — name the decision as an action, such as “Use PostgreSQL as the event outbox.” Record the owner, date, and whether the decision is proposed, accepted, or superseded.",
        "Context — describe the problem, the constraints, and what evidence the team had at the time.",
        "Options considered — list the alternatives and the main reason each was accepted or rejected.",
        "Decision and rationale — state what the team will do and which tradeoffs made it the right choice.",
        "Consequences — capture the benefits, costs, risks, and any follow-up work created by the decision.",
        "Verification — predict an outcome you can measure, name who will check it, and set a review date.",
        "Links — attach the source discussion, the implementation pull request, and any record this decision supersedes.",
      ],
    },
    {
      heading: "Worked example: a database outbox",
      paragraphs: [
        "Context — order updates and their events are currently written separately. If the event broker is unavailable, the order can be saved without an event. The team already operates PostgreSQL and expects modest event volume.",
        "Decision — write the order update and its outbox entry in the same PostgreSQL transaction. A worker publishes pending entries to the broker. The team chose this over direct publishing because it keeps the order and the pending event together during broker outages.",
        "Consequences — delivery can lag, retries can produce duplicate events, and the outbox needs cleanup. Consumers must deduplicate by event ID. The team will alert on the age of the oldest pending event.",
        "Review — during a broker interruption in staging, confirm that every committed order update has an outbox entry and that the queue drains after recovery. Revisit the decision when sustained backlog begins delaying downstream work.",
      ],
    },
    {
      heading: "Keep the record useful after implementation",
      bullets: [
        "Link the merged pull request so a future reader can move from the code back to the decision.",
        "Record what happened at review time beside the original prediction so the team can compare the two.",
        "When a new decision replaces an old one, link both records and mark the old decision superseded.",
      ],
    },
  ],
};

const FEATURED_GUIDES = [
  { slug: ADR_GUIDE.slug, label: "Architecture decision record template" },
  { slug: "workflows/capture-from-pull-requests", label: "Capture decisions from GitHub pull requests" },
  { slug: "intelligence/decision-loop", label: "Review decision outcomes" },
];

export { ADR_GUIDE, FEATURED_GUIDES };
