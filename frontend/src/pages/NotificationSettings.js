import React, { useEffect, useMemo, useState } from "react";
import { BellIcon } from "@heroicons/react/24/outline";
import { useTheme } from "../utils/ThemeAndAccessibility";
import { useToast } from "../components/Toast";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";

const DIGEST_OPTIONS = [
  { value: "realtime", label: "Instant", desc: "Send an email as each notification happens." },
  { value: "hourly", label: "Hourly", desc: "A compact summary every hour." },
  { value: "daily", label: "Daily", desc: "One summary each day." },
  { value: "weekly", label: "Weekly", desc: "A weekly roundup." },
  { value: "never", label: "Never", desc: "Turn off notification emails." },
];

const CHANNEL_TOGGLES = [
  { key: "email_notifications", title: "Enable Email Notifications", desc: "Receive updates in your inbox." },
  { key: "mention_notifications", title: "Mentions", desc: "When someone mentions you." },
  { key: "reply_notifications", title: "Replies", desc: "When someone replies to your threads." },
  { key: "decision_notifications", title: "Decisions", desc: "Changes to decisions involving you." },
  { key: "workspace_activity_notifications", title: "Workspace activity", desc: "New discussions and decisions, including when decisions are approved or implemented." },
  { key: "task_notifications", title: "Tasks", desc: "Task assignments and due date changes." },
  { key: "goal_notifications", title: "Goals", desc: "Goal assignments and status updates." },
  { key: "meeting_notifications", title: "Meetings", desc: "Meeting invites and schedule updates." },
];

export default function NotificationSettings() {
  const { darkMode } = useTheme();
  const { success, error } = useToast();
  const { user } = useAuth();
  const [settings, setSettings] = useState({
    email_notifications: true,
    mention_notifications: true,
    reply_notifications: true,
    decision_notifications: true,
    task_notifications: true,
    goal_notifications: true,
    meeting_notifications: true,
    workspace_activity_notifications: false,
    digest_frequency: "realtime",
  });
  const [loading, setLoading] = useState(true);
  const [busyField, setBusyField] = useState("");
  const [busyDigest, setBusyDigest] = useState(false);
  const [sendingTest, setSendingTest] = useState("");

  const palette = useMemo(
    () =>
      darkMode
        ? {
            bg: "#0f0b0d",
            panel: "var(--app-surface)",
            panelSoft: "#1d171b",
            border: "var(--app-border)",
            text: "var(--app-text)",
            muted: "var(--app-muted)",
            accent: "var(--app-accent)",
            accentText: "#20120d",
            chipActive: "rgba(255,180,118,0.16)",
          }
        : {
            bg: "var(--app-bg)",
            panel: "var(--app-surface)",
            panelSoft: "var(--app-surface-alt)",
            border: "var(--app-border)",
            text: "var(--app-text)",
            muted: "var(--app-muted)",
            accent: "var(--app-accent)",
            accentText: "var(--app-surface-alt)7ee",
            chipActive: "rgba(217,105,46,0.11)",
          },
    [darkMode]
  );

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const res = await api.get("/api/organizations/settings/notifications/");
      setSettings((prev) => ({ ...prev, ...(res.data || {}) }));
    } catch (err) {
      error("Failed to load settings");
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = async (field) => {
    const prev = settings;
    const nextSettings = { ...settings, [field]: !settings[field] };
    setSettings(nextSettings);
    setBusyField(field);
    try {
      await api.put("/api/organizations/settings/notifications/", { [field]: nextSettings[field] });
      success("Settings updated");
    } catch (err) {
      error("Failed to update settings");
      setSettings(prev);
    } finally {
      setBusyField("");
    }
  };

  const enableInstantWorkspaceEmail = async () => {
    setBusyDigest(true);
    const updates = {
      email_notifications: true,
      workspace_activity_notifications: true,
      digest_frequency: "realtime",
    };
    try {
      await api.put("/api/organizations/settings/notifications/", updates);
      setSettings((current) => ({ ...current, ...updates }));
      success("Instant workspace emails enabled");
    } catch {
      error("Could not enable instant workspace emails.");
    } finally {
      setBusyDigest(false);
    }
  };

  const handleFrequencyChange = async (frequency) => {
    const prev = settings;
    const nextSettings = { ...settings, digest_frequency: frequency };
    setSettings(nextSettings);
    setBusyDigest(true);
    try {
      await api.put("/api/organizations/settings/notifications/", { digest_frequency: frequency });
      success("Digest frequency updated");
    } catch (err) {
      error("Failed to update digest frequency");
      setSettings(prev);
    } finally {
      setBusyDigest(false);
    }
  };

  const handleSendTestNotification = async () => {
    setSendingTest("inapp");
    try {
      await api.post("/api/notifications/test/");
      success("Test in-app notification sent");
    } catch (err) {
      error(err?.response?.data?.error || "Failed to send test notification");
    } finally {
      setSendingTest("");
    }
  };

  const handleSendTestEmail = async () => {
    setSendingTest("email");
    try {
      await api.post("/api/notifications/test-email/");
      success("Test email sent");
    } catch (err) {
      error(err?.response?.data?.error || "Failed to send test email");
    } finally {
      setSendingTest("");
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", padding: "20px" }}>
        <div style={{ color: palette.text }}>Loading notification settings...</div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh" }}>
      <div style={container}>
        <header style={{ ...hero, background: palette.panel, border: `1px solid ${palette.border}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <BellIcon style={{ width: 22, height: 22, color: palette.text }} />
            <div>
              <h1 style={{ margin: 0, color: palette.text, fontSize: "clamp(1rem,1.35vw,1.25rem)" }}>Notification Settings</h1>
              <p style={{ margin: "5px 0 0", color: palette.muted, fontSize: 13 }}>
                Manage channels, digest cadence, and diagnostics.
              </p>
            </div>
          </div>
        </header>

        {(!settings.workspace_activity_notifications || !settings.email_notifications || settings.digest_frequency !== "realtime") && (
          <section style={{ ...panel, background: palette.panel, border: `1px solid ${palette.border}` }}>
            <h2 style={{ ...panelTitle, color: palette.text }}>Instant workspace emails</h2>
            <p style={{ color: palette.muted }}>
              Receive new discussions and decision updates as they happen.
            </p>
            <button type="button" className="atlas-btn atlas-btn--primary"
              onClick={enableInstantWorkspaceEmail} disabled={busyDigest || Boolean(busyField)}>
              Enable instant workspace emails
            </button>
          </section>
        )}

        <section style={{ ...panel, background: palette.panel, border: `1px solid ${palette.border}` }}>
          <h2 style={{ ...panelTitle, color: palette.text }}>Channels</h2>
          <div style={{ display: "grid", gap: 10 }}>
            {CHANNEL_TOGGLES.map((item) => (
              <div key={item.key} style={{ ...settingRow, background: palette.panelSoft, border: `1px solid ${palette.border}` }}>
                <div style={{ minWidth: 0 }}>
                  <p style={{ margin: 0, color: palette.text, fontWeight: 700, fontSize: 14 }}>{item.title}</p>
                  <p style={{ margin: "4px 0 0", color: palette.muted, fontSize: 12 }}>{item.desc}</p>
                </div>
                <button
                  onClick={() => handleToggle(item.key)}
                  disabled={Boolean(busyField) || busyDigest}
                  className="ui-btn-polish ui-focus-ring"
                  style={{
                    ...toggleWrap,
                    background: settings[item.key] ? palette.accent : darkMode ? "#3f352f" : "#ddd2c3",
                    opacity: busyField === item.key ? 0.65 : 1,
                    cursor: busyField === item.key ? "not-allowed" : "pointer",
                  }}
                  aria-label={`Toggle ${item.title}`}
                  aria-pressed={settings[item.key]}
                >
                  <span style={{ ...toggleKnob, transform: settings[item.key] ? "translateX(18px)" : "translateX(0)" }} />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section style={{ ...panel, background: palette.panel, border: `1px solid ${palette.border}` }}>
          <h2 style={{ ...panelTitle, color: palette.text }}>Email delivery</h2>
          <p style={{ margin: "0 0 8px", color: palette.muted, fontSize: 12 }}>
            Choose when to receive your notification emails.
          </p>
          <div style={{ display: "grid", gap: 8 }}>
            {DIGEST_OPTIONS.map((option) => (
              <button
                key={option.value}
                onClick={() => handleFrequencyChange(option.value)}
                disabled={busyDigest || Boolean(busyField)}
                aria-pressed={settings.digest_frequency === option.value}
                className="ui-btn-polish ui-focus-ring"
                style={{
                  ...digestRow,
                  border: `1px solid ${palette.border}`,
                  background: settings.digest_frequency === option.value ? palette.chipActive : palette.panelSoft,
                  opacity: busyDigest ? 0.8 : 1,
                  cursor: busyDigest ? "not-allowed" : "pointer",
                }}
              >
                <p style={{ margin: 0, color: palette.text, fontSize: 14, fontWeight: 700 }}>{option.label}</p>
                <p style={{ margin: "4px 0 0", color: palette.muted, fontSize: 12 }}>{option.desc}</p>
              </button>
            ))}
          </div>
        </section>

        <section style={{ ...panel, background: palette.panel, border: `1px solid ${palette.border}` }}>
          <h2 style={{ ...panelTitle, color: palette.text }}>Diagnostics</h2>
          <p style={{ margin: "0 0 10px", color: palette.muted, fontSize: 12 }}>
            Validate delivery quickly from this workspace.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button
              onClick={handleSendTestNotification}
              disabled={sendingTest === "inapp"}
              className="ui-btn-polish ui-focus-ring"
              style={{
                ...diagButton,
                border: `1px solid ${palette.border}`,
                background: palette.panelSoft,
                color: palette.text,
                opacity: sendingTest === "inapp" ? 0.7 : 1,
              }}
            >
              {sendingTest === "inapp" ? "Sending..." : "Send Test In-App"}
            </button>
            {user?.role === "admin" ? (
              <button
                onClick={handleSendTestEmail}
                disabled={sendingTest === "email"}
                className="ui-btn-polish ui-focus-ring"
                style={{
                  ...diagButton,
                  border: `1px solid ${darkMode ? "rgba(255,180,118,0.5)" : "#b95322"}`,
                  background: palette.accent,
                  color: palette.accentText,
                  opacity: sendingTest === "email" ? 0.7 : 1,
                }}
              >
                {sendingTest === "email" ? "Sending..." : "Send Test Email"}
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}

const container = {
  width: "min(1100px, 100%)",
  margin: "0 auto",
  padding: "clamp(12px,2.2vw,24px)",
  display: "grid",
  gap: 12,
};

const hero = {
  borderRadius: 16,
  padding: "14px 16px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  flexWrap: "wrap",
};

const panel = {
  borderRadius: 14,
  padding: "14px",
  display: "grid",
  gap: 10,
};

const panelTitle = {
  margin: 0,
  fontSize: 18,
};

const settingRow = {
  borderRadius: 12,
  padding: "10px 12px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
};

const toggleWrap = {
  width: 42,
  height: 24,
  borderRadius: 999,
  border: "none",
  padding: 3,
  display: "flex",
  alignItems: "center",
  transition: "background-color 0.15s ease",
};

const toggleKnob = {
  width: 18,
  height: 18,
  borderRadius: "50%",
  background: "var(--app-surface-alt)",
  transition: "transform 0.15s ease",
};

const digestRow = {
  borderRadius: 11,
  padding: "10px 11px",
  textAlign: "left",
};

const diagButton = {
  borderRadius: 999,
  padding: "8px 12px",
  fontSize: 12,
  fontWeight: 700,
  cursor: "pointer",
};

