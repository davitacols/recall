import React from "react";
import { Link } from "react-router-dom";
import PublicGuideHeader from "../components/PublicGuideHeader";
import { ArrowRightIcon, HandRaisedIcon, WrenchScrewdriverIcon, SquaresPlusIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../hooks/useAuth";
import api from "../services/api";
import "./Partners.css";

const engagementModels = [
  { title: "Referral", icon: HandRaisedIcon, audience: "Advisors and ecosystem teams", detail: "Introduce a team and help us understand where it loses the context behind decisions." },
  { title: "Implementation", icon: WrenchScrewdriverIcon, audience: "Agencies and tooling consultants", detail: "Set up the workspace, connect existing tools, and help the team capture its first decision trail." },
  { title: "Embedded rollout", icon: SquaresPlusIcon, audience: "Fractional leaders and delivery teams", detail: "Build Knoledgr into a wider change programme and make decision reviews part of the team’s workflow." },
];

const pilotSteps = [
  ["Choose a live initiative", "Start with one client team and a decision it needs to make now."],
  ["Connect the work", "Link discussions, decisions, and the issues or pull requests they affect."],
  ["Review the outcome", "Check what happened and capture what the team should carry forward."],
];

const legalLink = "mailto:legal@knoledgr.com?subject=Knoledgr%20Partner%20Program";

const partnerTypeOptions = [
  { value: "agency", label: "Agency or studio" },
  { value: "fractional", label: "Fractional operator" },
  { value: "consultant", label: "Implementation consultant" },
  { value: "ecosystem", label: "Platform or ecosystem team" },
];

function buildInitialForm(user) {
  return {
    full_name: user?.full_name || user?.name || "",
    work_email: user?.email || "",
    company_name: user?.organization_name || "",
    role_title: "",
    partner_type: "agency",
    website: "",
    service_summary: "",
    consent_to_contact: false,
    fax_number: "",
  };
}

export default function Partners() {
  const { user } = useAuth();
  const appEntryHref = user ? "/dashboard" : "/login";
  const [formData, setFormData] = React.useState(() => buildInitialForm(user));
  const [submitState, setSubmitState] = React.useState("idle");
  const [submitMessage, setSubmitMessage] = React.useState("");

  React.useEffect(() => {
    if (!user) return;
    setFormData((current) => ({
      ...current,
      full_name: current.full_name || user.full_name || user.name || "",
      work_email: current.work_email || user.email || "",
      company_name: current.company_name || user.organization_name || "",
    }));
  }, [user]);

  const handleChange = (event) => {
    const { name, value, type, checked } = event.target;
    setFormData((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitState === "submitting") return;

    setSubmitState("submitting");
    setSubmitMessage("");

    try {
      const response = await api.post("/api/organizations/partner-inquiries/", formData, {
        skipAuthRedirect: true,
      });
      setSubmitState("success");
      setSubmitMessage(response.data?.message || "Partner inquiry received.");
      setFormData((current) => ({
        ...buildInitialForm(user),
        full_name: current.full_name,
        work_email: current.work_email,
        company_name: current.company_name,
      }));
    } catch (error) {
      setSubmitState("error");
      setSubmitMessage(error.response?.data?.error || "We could not submit your request right now.");
    }
  };

  return (
    <div className="guide-page partner-guide">
      <PublicGuideHeader appHref={appEntryHref} signedIn={Boolean(user)} />
      <main>
        <div className="guide-width partner-hero">
          <section>
            <p className="partner-label">Knoledgr partners</p>
            <h1 className="guide-heading">Help clients keep track of why decisions were made.</h1>
            <p className="partner-lead">
              Introduce Knoledgr to a client, lead their setup, or bring it into an existing engagement.
              Start with one team and a decision that matters.
            </p>
            <div className="partner-actions">
              <a className="guide-button guide-button-primary" href="#partner-inquiry">Send an inquiry <ArrowRightIcon width={16} aria-hidden="true" /></a>
              <a className="guide-button" href="#program">Compare partner roles</a>
            </div>
          </section>
          <aside className="partner-pilot" aria-label="How a pilot works">
            <h2>A first client pilot</h2>
            <ol>
              {pilotSteps.map(([title, description]) => <li key={title}><strong>{title}</strong><p>{description}</p></li>)}
            </ol>
            <Link to="/docs/getting-started/first-rollout">Read the rollout guide <ArrowRightIcon width={15} aria-hidden="true" /></Link>
          </aside>
        </div>

        <section className="guide-width partner-models" id="program" aria-labelledby="partner-models-title">
          <h2 id="partner-models-title">Ways to partner</h2>
          <div className="partner-model-grid">
            {engagementModels.map(({ title, icon: Icon, audience, detail }) => (
              <article key={title}>
                <span className="partner-model-icon"><Icon width={21} aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p className="partner-model-audience">{audience}</p>
                <p>{detail}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="partner-application" id="partner-inquiry" aria-labelledby="partner-inquiry-title">
          <div className="guide-width partner-application-layout">
            <div>
              <h2 id="partner-inquiry-title">Tell us how you work.</h2>
              <p>We’ll review your inquiry and follow up about fit and a possible pilot.</p>
              <div className="partner-legal">
                <strong>Commercial terms and vendor paperwork</strong>
                <a href={legalLink}>legal@knoledgr.com</a>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="partners-form">
              <div className="partners-form-grid">
                <label className="partners-field">
                  <span>Full name</span>
                  <input
                    type="text"
                    name="full_name"
                    value={formData.full_name}
                    onChange={handleChange}
                    autoComplete="name"
                    required
                  />
                </label>

                <label className="partners-field">
                  <span>Work email</span>
                  <input
                    type="email"
                    name="work_email"
                    value={formData.work_email}
                    onChange={handleChange}
                    autoComplete="email"
                    required
                  />
                </label>

                <label className="partners-field">
                  <span>Company</span>
                  <input
                    type="text"
                    name="company_name"
                    value={formData.company_name}
                    onChange={handleChange}
                    autoComplete="organization"
                    required
                  />
                </label>

                <label className="partners-field">
                  <span>Role</span>
                  <input
                    type="text"
                    name="role_title"
                    value={formData.role_title}
                    onChange={handleChange}
                    autoComplete="organization-title"
                    required
                  />
                </label>

                <label className="partners-field">
                  <span>Partner type</span>
                  <select name="partner_type" value={formData.partner_type} onChange={handleChange} required>
                    {partnerTypeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="partners-field">
                  <span>Website <small>Optional</small></span>
                  <input
                    type="url"
                    name="website"
                    value={formData.website}
                    onChange={handleChange}
                    autoComplete="url" placeholder="https://"
                  />
                </label>
              </div>

              <label className="partners-field">
                <span>How would you use Knoledgr with clients?</span>
                <textarea
                  name="service_summary"
                  value={formData.service_summary}
                  onChange={handleChange}
                  rows={5}
                  maxLength={4000}
                  placeholder="Describe the teams you support and a workflow you could start with."
                  required
                />
              </label>

              <label className="partners-checkbox">
                <input
                  type="checkbox"
                  name="consent_to_contact"
                  checked={formData.consent_to_contact}
                  onChange={handleChange}
                  required
                />
                <span>Knoledgr can contact me about the partner program and a potential pilot.</span>
              </label>

              <div className="partners-honeypot" aria-hidden="true">
                <label>
                  Fax number
                  <input
                    type="text"
                    name="fax_number"
                    value={formData.fax_number}
                    onChange={handleChange}
                    tabIndex="-1"
                    autoComplete="off"
                  />
                </label>
              </div>

              {submitMessage ? (
                <div
                  role={submitState === "success" ? "status" : "alert"}
                  className={`partners-form-status ${
                    submitState === "success" ? "partners-form-status-success" : "partners-form-status-error"
                  }`}
                >
                  {submitMessage}
                </div>
              ) : null}

              <button type="submit" className="guide-button guide-button-primary"
                aria-busy={submitState === "submitting"} disabled={submitState === "submitting"}>
                {submitState === "submitting" ? "Sending…" : "Send partner inquiry"}
                <ArrowRightIcon width={16} aria-hidden="true" />
              </button>
            </form>
          </div>
        </section>
      </main>

      <footer className="guide-width partner-footer">
        <Link to="/">Knoledgr</Link>
        <Link to="/docs">Docs</Link>
        <Link to="/feedback">Feedback</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
        <Link to="/security-annex">Security Annex</Link>
      </footer>
    </div>
  );
}
