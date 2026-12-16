import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTheme } from "../utils/ThemeAndAccessibility";
import { getProjectPalette } from "../utils/projectUi";
import RichTextEditor from "../components/RichTextEditor";
import RecordPageHeader from "../components/RecordPageHeader";
import api from "../services/api";
import { useToast } from "../components/Toast";

const TYPE_OPTIONS = [
  { value: "question", label: "Question", helper: "Ask for input or unblock a decision." },
  { value: "discussion", label: "Discussion", helper: "Start a broad team conversation." },
  { value: "decision", label: "Decision", helper: "Document a decision proposal clearly." },
  { value: "blocker", label: "Blocker", helper: "Escalate something that is stuck." },
];

function CreateConversation() {
  const navigate = useNavigate();
  const { darkMode } = useTheme();
  const { addToast } = useToast();
  const [formData, setFormData] = useState({
    title: "",
    content: "",
    post_type: "discussion",
    tags: "",
  });
  const [loading, setLoading] = useState(false);

  const palette = useMemo(() => {
    const base = getProjectPalette(darkMode);
    return {
      page: base.bg,
      card: base.card,
      cardAlt: base.cardAlt,
      border: base.border,
      text: base.text,
      muted: base.muted,
      line: base.border,
      accent: base.accent,
      accentSoft: base.accentSoft,
      cool: base.success,
    };
  }, [darkMode]);


  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!formData.title.trim() || !formData.content.trim()) {
      addToast("Please fill in all required fields", "error");
      return;
    }

    setLoading(true);
    try {
      const payload = {
        ...formData,
        tags: formData.tags.split(",").map((t) => t.trim()).filter(Boolean),
      };
      const response = await api.post("/api/conversations/", payload);
      addToast("Conversation created successfully", "success");
      navigate(`/conversations/${response.data.id}`);
    } catch (error) {
      const errorMsg =
        error.response?.data?.error ||
        error.response?.data?.detail ||
        "Failed to create conversation";
      addToast(errorMsg, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="memory-page memory-page--conversations">
      <RecordPageHeader
        breadcrumb={[{ label: "Conversations", to: "/conversations" }, { label: "New" }]}
        title="New conversation"
      />
      <form
        onSubmit={handleSubmit}
        className="memory-compose"
      >
        <section style={{ ...mainCard, background: palette.card, border: `1px solid ${palette.border}` }}>
          <div style={field}>
            <label style={{ ...label, color: palette.muted }}>Type</label>
            <div style={typeGrid}>
              {TYPE_OPTIONS.map((type) => {
                const selected = formData.post_type === type.value;
                return (
                  <button
                    key={type.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setFormData((prev) => ({ ...prev, post_type: type.value }))}
                    style={{
                      ...typeCard,
                      border: selected ? `1px solid ${palette.accent}` : `1px solid ${palette.line}`,
                      background: selected ? palette.accentSoft : palette.cardAlt,
                      color: palette.text,
                    }}
                  >
                    <span style={typeLabel}>{type.label}</span>
                    <span style={{ ...typeHelper, color: palette.muted }}>{type.helper}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={field}>
            <label htmlFor="conversation-title" style={{ ...label, color: palette.muted }}>Title *</label>
            <input
              type="text"
              id="conversation-title"
              value={formData.title}
              onChange={(event) => setFormData((prev) => ({ ...prev, title: event.target.value }))}
              placeholder="What should the team understand first?"
              style={{ ...input, background: palette.cardAlt, border: `1px solid ${palette.line}`, color: palette.text }}
            />
          </div>

          <div style={field}>
            <label style={{ ...label, color: palette.muted }}>Description *</label>
            <RichTextEditor
              value={formData.content}
              onChange={(value) => setFormData((prev) => ({ ...prev, content: value }))}
              placeholder="Add context, constraints, and what input you need."
              darkMode={darkMode}
              enableMentions
            />
          </div>

          <div style={field}>
            <label htmlFor="conversation-tags" style={{ ...label, color: palette.muted }}>Tags</label>
            <input
              type="text"
              id="conversation-tags"
              value={formData.tags}
              onChange={(event) => setFormData((prev) => ({ ...prev, tags: event.target.value }))}
              placeholder="frontend, auth, urgent"
              style={{ ...input, background: palette.cardAlt, border: `1px solid ${palette.line}`, color: palette.text }}
            />
            <p style={{ ...helper, color: palette.muted }}>Comma-separated tags improve findability.</p>
          </div>

          <div style={actions}>
            <button
              type="button"
              onClick={() => navigate("/conversations")}
              disabled={loading}
              style={{ ...secondaryBtn, border: `1px solid ${palette.line}`, color: palette.text }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              style={{ ...primaryBtn, background: palette.accent, opacity: loading ? 0.65 : 1 }}
            >
              {loading ? "Creating..." : "Create Conversation"}
            </button>
          </div>
        </section>

      </form>
    </div>
  );
}

const mainCard = {
  borderRadius: 16,
  padding: "clamp(14px, 2.3vw, 22px)",
  display: "grid",
  gap: 14,
};


const field = { display: "grid", gap: 7 };
const label = { margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" };
const helper = { margin: 0, fontSize: 12 };

const typeGrid = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))",
  gap: 8,
};

const typeCard = {
  borderRadius: 12,
  padding: "11px 10px",
  textAlign: "left",
  cursor: "pointer",
  display: "grid",
  gap: 5,
};

const typeLabel = { fontSize: 13, fontWeight: 800, letterSpacing: "0.02em" };
const typeHelper = { fontSize: 11, lineHeight: 1.35 };

const input = {
  width: "100%",
  borderRadius: 10,
  padding: "12px 13px",
  fontSize: 14,
  outline: "none",
};

const actions = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 8,
  flexWrap: "wrap",
};

const secondaryBtn = {
  borderRadius: 10,
  background: "transparent",
  padding: "10px 13px",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const primaryBtn = {
  border: "none",
  borderRadius: 10,
  color: "var(--app-surface-alt)",
  padding: "10px 13px",
  fontSize: 13,
  fontWeight: 800,
  cursor: "pointer",
};


export default CreateConversation;
