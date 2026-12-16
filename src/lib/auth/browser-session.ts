/**
 * Browser-Side Session Checkpoint, Cookie Checker & "Keep Me Signed In" Manager.
 *
 * - Stores session metadata and hashed session ID in browser `localStorage`
 *   plus a lightweight non-blocking browser cookie (`ss_sid`, `ss_keep`).
 * - Verifies cookies and session freshness locally every 10–15 minutes (12 min default)
 *   without firing server requests on every route change.
 * - Prioritizes retaining locally cached workspace data.
 */

import { computeClientHash } from "@/lib/cache/client-cache";

export const SESSION_CHECK_INTERVAL_MS = 12 * 60 * 1000; // 12 minutes (10-15 min cadence)
const SESSION_STORAGE_KEY = "syncshelf_session_v1";
const COOKIE_SID = "ss_sid";
const COOKIE_KEEP = "ss_keep";

const KEEP_SIGNED_IN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SHORT_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface BrowserSessionRecord {
  sessionIdHash: string;
  uidHash: string;
  keepMeSignedIn: boolean;
  issuedAt: number;
  lastCheckedAt: number;
  nextCheckAt: number;
  expiresAt: number;
}

export interface BrowserSessionCheckResult {
  valid: boolean;
  checkedNow: boolean;
  keepMeSignedIn: boolean;
  record: BrowserSessionRecord | null;
}

function generateSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ss_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function setBrowserCookie(name: string, value: string, maxAgeSeconds: number | null): void {
  if (typeof document === "undefined") return;
  const parts = [`${name}=${encodeURIComponent(value)}`, "path=/", "SameSite=Lax"];
  if (typeof window !== "undefined" && window.location.protocol === "https:") {
    parts.push("Secure");
  }
  if (maxAgeSeconds !== null && maxAgeSeconds >= 0) {
    parts.push(`max-age=${Math.floor(maxAgeSeconds)}`);
  }
  document.cookie = parts.join("; ");
}

function getBrowserCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const cookies = document.cookie ? document.cookie.split(";") : [];
  for (const rawCookie of cookies) {
    const idx = rawCookie.indexOf("=");
    if (idx === -1) continue;
    const k = rawCookie.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(rawCookie.slice(idx + 1).trim());
    }
  }
  return null;
}

function clearBrowserCookie(name: string): void {
  if (typeof document === "undefined") return;
  document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
}

export function getStoredBrowserSession(): BrowserSessionRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BrowserSessionRecord;
    if (
      parsed &&
      typeof parsed.sessionIdHash === "string" &&
      typeof parsed.expiresAt === "number"
    ) {
      return parsed;
    }
  } catch {}
  return null;
}

export function getKeepMeSignedInPreference(): boolean {
  const cookieVal = getBrowserCookie(COOKIE_KEEP);
  if (cookieVal === "0") return false;
  if (cookieVal === "1") return true;
  const stored = getStoredBrowserSession();
  return stored ? stored.keepMeSignedIn : true;
}

/**
 * Persists a hashed browser session checkpoint in localStorage + browser cookies.
 */
export function saveBrowserSessionCheckpoint(params: {
  uid: string;
  keepMeSignedIn: boolean;
}): BrowserSessionRecord | null {
  if (typeof window === "undefined") return null;

  const now = Date.now();
  const rawSid = getBrowserCookie(COOKIE_SID) || generateSessionId();
  const ttlMs = params.keepMeSignedIn ? KEEP_SIGNED_IN_TTL_MS : SHORT_SESSION_TTL_MS;

  const record: BrowserSessionRecord = {
    sessionIdHash: computeClientHash(rawSid),
    uidHash: computeClientHash(params.uid),
    keepMeSignedIn: params.keepMeSignedIn,
    issuedAt: now,
    lastCheckedAt: now,
    nextCheckAt: now + SESSION_CHECK_INTERVAL_MS,
    expiresAt: now + ttlMs,
  };

  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(record));
  } catch {}

  const cookieMaxAgeSec = params.keepMeSignedIn
    ? Math.floor(KEEP_SIGNED_IN_TTL_MS / 1000)
    : null;
  setBrowserCookie(COOKIE_SID, rawSid, cookieMaxAgeSec);
  setBrowserCookie(COOKIE_KEEP, params.keepMeSignedIn ? "1" : "0", cookieMaxAgeSec);

  return record;
}

/**
 * Checks local cookies + hashed localStorage session checkpoint at a 12-minute interval
 * without making any network/server call.
 */
export function checkBrowserSessionHealth(currentUid?: string | null): BrowserSessionCheckResult {
  if (typeof window === "undefined") {
    return { valid: true, checkedNow: false, keepMeSignedIn: true, record: null };
  }

  const now = Date.now();
  const stored = getStoredBrowserSession();
  const cookieSid = getBrowserCookie(COOKIE_SID);
  const keepMeSignedIn = getKeepMeSignedInPreference();

  // If Firebase already has an authenticated user and no checkpoint exists yet, initialize locally
  if (!stored && currentUid) {
    const initialized = saveBrowserSessionCheckpoint({
      uid: currentUid,
      keepMeSignedIn,
    });
    return {
      valid: true,
      checkedNow: true,
      keepMeSignedIn,
      record: initialized,
    };
  }

  if (!stored) {
    return { valid: false, checkedNow: true, keepMeSignedIn, record: null };
  }

  // Skip redundant work if the 10-15 min checkpoint window hasn't elapsed yet
  if (now < stored.nextCheckAt && (!currentUid || stored.uidHash === computeClientHash(currentUid))) {
    return {
      valid: now < stored.expiresAt,
      checkedNow: false,
      keepMeSignedIn: stored.keepMeSignedIn,
      record: stored,
    };
  }

  // Verify expiry & cookie hash match; auto-renew if keepMeSignedIn is enabled
  const sidMatches = !cookieSid || computeClientHash(cookieSid) === stored.sessionIdHash;
  const expired = now >= stored.expiresAt;

  if (expired && !stored.keepMeSignedIn) {
    clearBrowserSessionCheckpoint();
    return { valid: false, checkedNow: true, keepMeSignedIn: false, record: null };
  }

  // Refresh local checkpoint without hitting the server
  const refreshedSid = cookieSid || generateSessionId();
  const nextExpiry = stored.keepMeSignedIn ? now + KEEP_SIGNED_IN_TTL_MS : stored.expiresAt;
  const updated: BrowserSessionRecord = {
    ...stored,
    sessionIdHash: sidMatches ? stored.sessionIdHash : computeClientHash(refreshedSid),
    uidHash: currentUid ? computeClientHash(currentUid) : stored.uidHash,
    lastCheckedAt: now,
    nextCheckAt: now + SESSION_CHECK_INTERVAL_MS,
    expiresAt: nextExpiry,
  };

  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(updated));
  } catch {}

  if (stored.keepMeSignedIn) {
    setBrowserCookie(COOKIE_SID, refreshedSid, Math.floor(KEEP_SIGNED_IN_TTL_MS / 1000));
    setBrowserCookie(COOKIE_KEEP, "1", Math.floor(KEEP_SIGNED_IN_TTL_MS / 1000));
  }

  return {
    valid: true,
    checkedNow: true,
    keepMeSignedIn: updated.keepMeSignedIn,
    record: updated,
  };
}

/**
 * Clears session cookies and session checkpoint on explicit Sign Out while retaining
 * cached user data unless explicitly wiped.
 */
export function clearBrowserSessionCheckpoint(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {}
  clearBrowserCookie(COOKIE_SID);
  clearBrowserCookie(COOKIE_KEEP);
}
