/**
 * Validates that a user-supplied URL uses a safe HTTP/HTTPS protocol
 * before rendering it in <a href> or opening it in a new tab.
 * Blocks javascript:, data:, vbscript:, file:, and other non-HTTP(S) schemes.
 */
export function sanitizeHttpUrl(
  rawUrl?: string | null,
  fallback = "#"
): string {
  if (!rawUrl || typeof rawUrl !== "string") return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed) return fallback;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return fallback;
  } catch {
    // Allow protocol-less domain strings only if they don't contain a dangerous scheme
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
      return fallback;
    }
    if (trimmed.includes(".") && !trimmed.includes(" ") && !trimmed.startsWith("/")) {
      try {
        const normalized = new URL(`https://${trimmed}`);
        if (normalized.protocol === "https:") {
          return normalized.toString();
        }
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

/**
 * Checks whether a string uses a dangerous script/data URI scheme.
 */
export function isDangerousUriScheme(rawUrl: string): boolean {
  const normalized = rawUrl.replace(/[\u0000-\u0020\u007F]/g, "").toLowerCase();
  return (
    normalized.startsWith("javascript:") ||
    normalized.startsWith("vbscript:") ||
    normalized.startsWith("data:text/html") ||
    normalized.startsWith("data:application/xhtml+xml") ||
    normalized.startsWith("data:image/svg+xml")
  );
}
