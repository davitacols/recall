export const emptySprintForm = { name: "", start_date: "", end_date: "", goal: "" };

export function sprintError(error, fallback) {
  const data = error?.response?.data;
  if (typeof data?.error === "string") return data.error;
  if (typeof data?.detail === "string") return data.detail;
  if (data && typeof data === "object") {
    const fields = { name: "Name", start_date: "Start date", end_date: "End date", goal: "Goal", status: "Status" };
    for (const [field, label] of Object.entries(fields)) {
      if (Array.isArray(data[field]) && data[field].length) return `${label}: ${data[field].join(" ")}`;
    }
  }
  return fallback;
}
