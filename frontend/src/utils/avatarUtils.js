export const getAvatarUrl = (avatarPath) => {
  if (typeof avatarPath !== "string" || !avatarPath.trim()) return null;

  const path = avatarPath.trim();
  if (path.startsWith("data:image/")) return path;

  try {
    const base = process.env.REACT_APP_API_URL || window.location.origin;
    const url = new URL(path, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
};
