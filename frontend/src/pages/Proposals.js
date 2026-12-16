import React, { useEffect, useId, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTheme } from "../utils/ThemeAndAccessibility";
import { getProjectPalette, getProjectUi } from "../utils/projectUi";
import { Button, PageHeader } from "../components/atlas";
import api from "../services/api";

function Proposals() {
  const { darkMode } = useTheme();
  const [proposals, setProposals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [draftSettings, setDraftSettings] = useState(null);
  const [settingsError, setSettingsError] = useState("");
  const [proposalsError, setProposalsError] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const { hash } = useLocation();

  const palette = useMemo(() => getProjectPalette(darkMode), [darkMode]);
  const ui = useMemo(() => getProjectUi(palette), [palette]);

  useEffect(() => {
    fetchProposals();
    api.get("/api/decisions/decision-drafts/settings/")
      .then(({ data }) => setDraftSettings(data))
      .catch(() => setSettingsError("Could not load automatic drafting settings."));
  }, []);

  useEffect(() => {
    if (loading || !/^#draft-\d+$/.test(hash)) return;
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [hash, loading, proposals]);

  const fetchProposals = async () => {
    setProposalsError("");
    try {
      const response = await api.get("/api/decisions/proposals/");
      setProposals(response.data || []);
    } catch (error) {
      setProposalsError("Could not load proposals. Try refreshing the page.");
    } finally {
      setLoading(false);
    }
  };

  const toggleDrafting = async () => {
    setSavingSettings(true);
    setSettingsError("");
    try {
      const { data } = await api.patch("/api/decisions/decision-drafts/settings/", { enabled: !draftSettings.enabled });
      setDraftSettings(data);
    } catch (error) {
      setSettingsError(error.response?.data?.error || "Could not update automatic drafting settings.");
    } finally {
      setSavingSettings(false);
    }
  };

  if (loading) {
    return (
      <div style={{ ...ui.container, display: "grid", placeItems: "center", minHeight: 360 }}>
        <div style={{ width: 24, height: 24, borderRadius: "50%", border: `2px solid ${palette.border}`, borderTopColor: palette.accent }} />
      </div>
    );
  }

  const openProposals = proposals.filter((p) => p.status === "open" && !p.drafted_automatically);
  const openDrafts = proposals.filter((p) => p.status === "open" && p.drafted_automatically);
  const acceptedProposals = proposals.filter((p) => p.status === "accepted");
  const rejectedProposals = proposals.filter((p) => p.status === "rejected");

  return (
    <div style={{ ...ui.container, padding: "0 var(--page-x) 32px", display: "grid", gap: 12, fontFamily: 'var(--font-primary, "League Spartan"), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}>
      <PageHeader
        title="Proposals"
        subtitle="Shape a proposal together before turning it into a decision."
        style={{ padding: "24px 0" }}
        actions={<Button appearance="primary" onClick={() => setShowCreateModal(true)}>Create proposal</Button>}
      />

      {proposalsError && <p role="alert">{proposalsError}</p>}
      <Section title="Decision drafts" palette={palette}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <p style={{ margin: 0, color: palette.muted }}>
            {draftSettings && <strong>Automatic drafting {draftSettings.active ? "on" : draftSettings.enabled ? "paused (workspace AI is off)" : "off"}. </strong>}
            Knoledgr uses workspace AI to draft decisions from newly resolved conversations for review.
          </p>
          {draftSettings?.can_manage && (
            <Button onClick={toggleDrafting} disabled={savingSettings}>
              {savingSettings ? "Saving…" : draftSettings.enabled ? "Turn off drafting" : "Enable drafting"}
            </Button>
          )}
        </div>
        {settingsError && <p role="alert">{settingsError}</p>}
        {openDrafts.map((draft) => (
          <AutomaticDraftCard key={draft.id} draft={draft} onRefresh={fetchProposals} ui={ui} palette={palette} />
        ))}
        {!openDrafts.length && !proposalsError && <EmptyState text="No decision drafts awaiting review." palette={palette} />}
      </Section>

      <Section title="Open for Discussion" palette={palette}>
        {openProposals.length ? (
          <div style={{ display: "grid", gap: 8 }}>
            {openProposals.map((proposal) => (
              <ProposalCard key={proposal.id} proposal={proposal} onRefresh={fetchProposals} palette={palette} ui={ui} />
            ))}
          </div>
        ) : (
          <EmptyState text="No open proposals." palette={palette} />
        )}
      </Section>

      {acceptedProposals.length ? (
        <Section title="Accepted" palette={palette}>
          <div style={{ display: "grid", gap: 8 }}>
            {acceptedProposals.map((proposal) => (
              <StatusCard key={proposal.id} proposal={proposal} text={`Accepted on ${new Date(proposal.accepted_at).toLocaleDateString()}`} palette={palette} accent={palette.success} />
            ))}
          </div>
        </Section>
      ) : null}

      {rejectedProposals.length ? (
        <Section title="Rejected" palette={palette}>
          <div style={{ display: "grid", gap: 8 }}>
            {rejectedProposals.map((proposal) => (
              <StatusCard key={proposal.id} proposal={proposal} text={`${proposal.drafted_automatically ? "Dismissed" : "Rejected"} on ${new Date(proposal.accepted_at).toLocaleDateString()}`} palette={palette} accent={palette.muted} />
            ))}
          </div>
        </Section>
      ) : null}

      {showCreateModal ? <CreateProposalModal onClose={() => setShowCreateModal(false)} onSuccess={fetchProposals} palette={palette} ui={ui} /> : null}
    </div>
  );
}

function AutomaticDraftCard({ draft, onRefresh, palette, ui }) {
  const navigate = useNavigate();
  const [title, setTitle] = useState(draft.title);
  const [description, setDescription] = useState(draft.description);
  const [rationale, setRationale] = useState(draft.rationale);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const review = async (action) => {
    if (busy) return;
    setBusy(true);
    setErrorMessage("");
    try {
      const { data } = await api.post(
        `/api/decisions/proposals/${draft.id}/${action}/`,
        action === "accept" ? { title, description, rationale } : {},
      );
      if (action === "accept") navigate(`/decisions/${data.id}`);
      else await onRefresh();
    } catch (error) {
      const data = error.response?.data;
      setErrorMessage(data?.error || data?.title?.[0] || data?.description?.[0] || data?.rationale?.[0] || "Could not save your review. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article id={`draft-${draft.id}`} style={{ background: palette.card, border: `1px solid ${palette.border}`, borderRadius: 12, padding: 16, display: "grid", gap: 12 }}>
      <header>
        <h3 style={{ margin: 0, fontSize: 17, overflowWrap: "anywhere" }}>{draft.title}</h3>
        <p style={{ margin: "4px 0 0", color: palette.muted }}>
          Reviewer {draft.proposed_by}
          {draft.source_conversation_id && <><span aria-hidden="true"> · </span><Link to={`/conversations/${draft.source_conversation_id}`}>Source conversation</Link></>}
        </p>
      </header>
      {draft.can_review && draft.source_conversation_id ? (
        <form onSubmit={(event) => { event.preventDefault(); review("accept"); }} style={{ display: "grid", gap: 10 }}>
          <Field label="Decision title" value={title} onChange={setTitle} ui={ui} maxLength={255} required />
          <Field label="Decision" value={description} onChange={setDescription} ui={ui} maxLength={4000} multiline required />
          <Field label="Reasoning" value={rationale} onChange={setRationale} ui={ui} maxLength={4000} multiline placeholder="Add reasoning from the discussion if available." />
          {errorMessage && <p role="alert">{errorMessage}</p>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <Button type="submit" appearance="primary" disabled={busy || !title.trim() || !description.trim()}>Approve decision</Button>
            <Button type="button" disabled={busy} onClick={() => review("reject")}>Dismiss draft</Button>
          </div>
        </form>
      ) : (
        <>
          <KeyValue title="Decision" value={draft.description} palette={palette} />
          {draft.rationale && <KeyValue title="Reasoning" value={draft.rationale} palette={palette} />}
          {!draft.source_conversation_id && <p>The source conversation is unavailable.</p>}
          {draft.can_review && !draft.source_conversation_id && (
            <div>
              <Button disabled={busy} onClick={() => review("reject")}>Dismiss draft</Button>
              {errorMessage && <p role="alert">{errorMessage}</p>}
            </div>
          )}
        </>
      )}
    </article>
  );
}

function ProposalCard({ proposal, onRefresh, palette, ui }) {
  const [showDetails, setShowDetails] = useState(false);
  const [impactLevel, setImpactLevel] = useState("medium");
  const [accepting, setAccepting] = useState(false);
  const [rejecting, setRejecting] = useState(false);

  const handleAccept = async () => {
    setAccepting(true);
    try {
      await api.post(`/api/decisions/proposals/${proposal.id}/accept/`, { impact_level: impactLevel });
      window.alert("Proposal accepted and converted to decision.");
      onRefresh();
    } catch (error) {
      window.alert("Failed to accept proposal.");
    } finally {
      setAccepting(false);
    }
  };

  const handleReject = async () => {
    if (!window.confirm("Reject this proposal?")) return;
    setRejecting(true);
    try {
      await api.post(`/api/decisions/proposals/${proposal.id}/reject/`);
      window.alert("Proposal rejected.");
      onRefresh();
    } catch (error) {
      window.alert("Failed to reject proposal.");
    } finally {
      setRejecting(false);
    }
  };

  return (
    <article style={{ border: `1px solid ${palette.border}`, borderRadius: 12, padding: 12, background: palette.card }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 8 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 17, color: palette.text }}>{proposal.title}</h3>
          <p style={{ margin: "4px 0 0", fontSize: 12, color: palette.muted }}>
            Proposed by {proposal.proposed_by} on {new Date(proposal.created_at).toLocaleDateString()}
          </p>
        </div>
        <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: palette.accentSoft, color: palette.text }}>Open</span>
      </div>

      <p style={{ marginTop: 0, marginBottom: 8, fontSize: 13, color: palette.muted }}>{proposal.description}</p>

      {showDetails ? (
        <div style={{ background: palette.cardAlt, border: `1px solid ${palette.border}`, borderRadius: 8, padding: 10, marginBottom: 8, display: "grid", gap: 8 }}>
          {proposal.rationale ? <KeyValue title="Rationale" value={proposal.rationale} palette={palette} /> : null}
          {proposal.alternatives_considered ? <KeyValue title="Alternatives" value={proposal.alternatives_considered} palette={palette} /> : null}
          {proposal.risks ? <KeyValue title="Risks" value={proposal.risks} palette={palette} /> : null}
        </div>
      ) : null}

      <button onClick={() => setShowDetails((v) => !v)} style={{ ...ui.secondaryButton, padding: "6px 9px", fontSize: 12, marginBottom: 10 }}>
        {showDetails ? "- Hide details" : "+ Show details"}
      </button>

      <div style={{ display: "grid", gap: 8 }}>
        <div>
          <p style={{ margin: "0 0 6px", fontSize: 12, fontWeight: 700, color: palette.text }}>Impact Level</p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {["low", "medium", "high", "critical"].map((level) => {
              const selected = impactLevel === level;
              return (
                <button
                  key={level}
                  onClick={() => setImpactLevel(level)}
                  style={{
                    border: `1px solid ${selected ? palette.accent : palette.border}`,
                    background: selected ? palette.accentSoft : palette.cardAlt,
                    color: palette.text,
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "4px 8px",
                    textTransform: "capitalize",
                    cursor: "pointer",
                  }}
                >
                  {level}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 8 }}>
          <button onClick={handleAccept} disabled={accepting} style={{ ...ui.primaryButton, opacity: accepting ? 0.6 : 1 }}>
            {accepting ? "Accepting..." : "Accept & Create Decision"}
          </button>
          <button onClick={handleReject} disabled={rejecting} style={{ ...ui.secondaryButton, border: `1px solid ${palette.danger}`, color: palette.danger }}>
            {rejecting ? "Rejecting..." : "Reject"}
          </button>
        </div>
      </div>
    </article>
  );
}

function CreateProposalModal({ onClose, onSuccess, palette, ui }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [rationale, setRationale] = useState("");
  const [alternatives, setAlternatives] = useState("");
  const [risks, setRisks] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      await api.post("/api/decisions/proposals/", {
        title,
        description,
        rationale,
        alternatives_considered: alternatives,
        risks,
      });
      window.alert("Proposal created.");
      onSuccess();
      onClose();
    } catch (error) {
      window.alert("Failed to create proposal.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "grid", placeItems: "center", zIndex: 1000, padding: 10 }} onClick={onClose}>
      <div style={{ width: "min(720px, 100%)", maxHeight: "90vh", overflowY: "auto", borderRadius: 12, border: `1px solid ${palette.border}`, background: palette.card }} onClick={(event) => event.stopPropagation()}>
        <div style={{ padding: 14, borderBottom: `1px solid ${palette.border}` }}>
          <h2 style={{ margin: 0, fontSize: 20, color: palette.text }}>Create Proposal</h2>
        </div>
        <form onSubmit={handleSubmit} style={{ padding: 14, display: "grid", gap: 10 }}>
          <Field label="Title" value={title} onChange={setTitle} required ui={ui} />
          <Field label="Description" value={description} onChange={setDescription} required multiline ui={ui} />
          <Field label="Rationale" value={rationale} onChange={setRationale} multiline ui={ui} placeholder="Why are we considering this?" />
          <Field label="Alternatives Considered" value={alternatives} onChange={setAlternatives} multiline ui={ui} placeholder="What other options did we consider?" />
          <Field label="Risks" value={risks} onChange={setRisks} multiline ui={ui} placeholder="What could go wrong?" />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button type="button" onClick={onClose} style={ui.secondaryButton}>Cancel</button>
            <button type="submit" disabled={submitting} style={{ ...ui.primaryButton, opacity: submitting ? 0.6 : 1 }}>
              {submitting ? "Creating..." : "Create Proposal"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, ui, required = false, multiline = false, placeholder = "", maxLength }) {
  const id = useId();
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <label htmlFor={id} style={{ fontSize: 12, fontWeight: 700 }}>{label}</label>
      {multiline ? (
        <textarea id={id} value={value} onChange={(event) => onChange(event.target.value)} rows={3} style={{ ...ui.input, resize: "vertical" }} required={required} placeholder={placeholder} maxLength={maxLength} />
      ) : (
        <input id={id} type="text" value={value} onChange={(event) => onChange(event.target.value)} style={ui.input} required={required} placeholder={placeholder} maxLength={maxLength} />
      )}
    </div>
  );
}

function KeyValue({ title, value, palette }) {
  return (
    <div>
      <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: palette.text }}>{title}</p>
      <p style={{ margin: "3px 0 0", fontSize: 13, color: palette.muted }}>{value}</p>
    </div>
  );
}

function Section({ title, palette, children }) {
  return (
    <section style={{ display: "grid", gap: 8 }}>
      <h2 style={{ margin: 0, fontSize: 17, color: palette.text }}>{title}</h2>
      {children}
    </section>
  );
}

function EmptyState({ text, palette }) {
  return (
    <div style={{ border: `1px solid ${palette.border}`, borderRadius: 12, padding: 22, textAlign: "center", color: palette.muted, background: palette.card }}>
      {text}
    </div>
  );
}

function StatusCard({ proposal, text, palette, accent }) {
  return (
    <article id={proposal.drafted_automatically ? `draft-${proposal.id}` : undefined} style={{ border: `1px solid ${accent || palette.border}`, borderRadius: 12, padding: 12, background: palette.card }}>
      <p style={{ margin: "0 0 3px", fontSize: 14, fontWeight: 700, color: palette.text }}>{proposal.title}</p>
      <p style={{ margin: 0, fontSize: 12, color: palette.muted }}>{text}</p>
      {proposal.drafted_automatically && proposal.decision_id && <Link to={`/decisions/${proposal.decision_id}`}>View decision</Link>}
    </article>
  );
}

export default Proposals;
