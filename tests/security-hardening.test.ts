import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { sanitizeHttpUrl, isDangerousUriScheme } from "@/lib/security/url-sanitizer";
import { createItemSchema, isMimeTypeAllowed, MAX_FILE_SIZE_BYTES } from "@/lib/validation/item";
import { encryptShareToken } from "@/lib/shares/share-crypto";
import { getAppBaseUrl } from "@/lib/env";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import { POST as publicShareUpload } from "@/app/api/public/shares/[token]/upload/route";
import * as adminModule from "@/lib/firebase/admin";
import * as shareAuthModule from "@/lib/shares/share-auth";
import * as envModule from "@/lib/env";

describe("Security Hardening & Pentest Controls", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("blocks dangerous URI schemes (XSS) in sanitizeHttpUrl and item schemas", () => {
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBe("#");
    expect(sanitizeHttpUrl("  JaVaScRiPt:alert(document.cookie)")).toBe("#");
    expect(sanitizeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe("#");
    expect(sanitizeHttpUrl("vbscript:msgbox(1)")).toBe("#");
    expect(sanitizeHttpUrl("https://github.com/GeorgeShaijuu/syncshelf")).toBe(
      "https://github.com/GeorgeShaijuu/syncshelf"
    );

    expect(isDangerousUriScheme("javascript:alert(1)")).toBe(true);
    expect(isDangerousUriScheme("https://syncshelf.tech")).toBe(false);

    const xssLink = createItemSchema.safeParse({
      type: "link",
      title: "Trap",
      content: "javascript:alert(1)",
    });
    expect(xssLink.success).toBe(false);

    const safeLink = createItemSchema.safeParse({
      type: "link",
      title: "Repo",
      content: "https://github.com/GeorgeShaijuu/syncshelf",
    });
    expect(safeLink.success).toBe(true);
  });

  it("blocks scriptable HTML/JS MIME types in file uploads", () => {
    expect(isMimeTypeAllowed("file", "text/html")).toBe(false);
    expect(isMimeTypeAllowed("file", "application/xhtml+xml")).toBe(false);
    expect(isMimeTypeAllowed("file", "application/javascript")).toBe(false);
    expect(isMimeTypeAllowed("file", "text/javascript")).toBe(false);
    expect(isMimeTypeAllowed("file", "text/plain")).toBe(true);
    expect(isMimeTypeAllowed("file", "application/pdf")).toBe(true);
  });

  it("fails closed in production when canonical share encryption secret is missing", () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.SHARE_TOKEN_ENCRYPTION_KEY;
    delete process.env.FIREBASE_ADMIN_PRIVATE_KEY;

    expect(() => encryptShareToken("shr_abc_def")).toThrow(
      /Missing SHARE_TOKEN_ENCRYPTION_KEY or FIREBASE_ADMIN_PRIVATE_KEY/
    );
  });

  it("rejects poisoned x-forwarded-host headers in getAppBaseUrl", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_URL;

    const poisonedReq = {
      headers: new Headers({
        "x-forwarded-host": "evil.com/phish?x=1",
        "x-forwarded-proto": "https",
      }),
    };
    expect(getAppBaseUrl(poisonedReq)).toBe("http://localhost:3000");

    const validReq = {
      headers: new Headers({
        "x-forwarded-host": "www.syncshelf.tech",
        "x-forwarded-proto": "https",
      }),
    };
    expect(getAppBaseUrl(validReq)).toBe("https://www.syncshelf.tech");
  });

  it("strips unverified email claims from Firebase ID tokens when email_verified is false", async () => {
    vi.spyOn(adminModule, "getAdminAuth").mockReturnValue({
      verifyIdToken: vi.fn().mockResolvedValue({
        uid: "attacker_uid",
        email: "victim@example.com",
        email_verified: false,
        name: "Attacker",
      }),
    } as any);

    const user = await verifyAuthToken("Bearer fake_token");
    expect(user).not.toBeNull();
    expect(user?.uid).toBe("attacker_uid");
    expect(user?.email).toBeUndefined();
    expect(user?.emailVerified).toBe(false);
  });

  it("enforces 25 MB size limits and safe intent token errors on public share uploads", async () => {
    vi.spyOn(shareAuthModule, "verifyShareAccess").mockResolvedValue({
      authorized: true,
      workspaceId: "ws_1",
      shareId: "share_1",
      shareData: { scope: "workspace" } as any,
      workspaceData: { name: "Demo" },
      shareRef: {} as any,
      effectivePermission: "editor",
      isWorkspaceMember: false,
      memberRole: null,
    });
    vi.spyOn(envModule, "hasR2Config").mockReturnValue(true);

    // Oversized sign request
    const hugeReq = new NextRequest("http://localhost:3000/api/public/shares/tok/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "sign",
        fileName: "giant.zip",
        fileSizeBytes: MAX_FILE_SIZE_BYTES + 1024,
        mimeType: "application/zip",
        type: "file",
      }),
    });
    const hugeRes = await publicShareUpload(hugeReq, {
      params: Promise.resolve({ token: "tok" }),
    });
    expect(hugeRes.status).toBe(400);

    // Tampered finalize intentToken returns 400 (never 500)
    const tamperedReq = new NextRequest("http://localhost:3000/api/public/shares/tok/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "finalize",
        intentToken: "tampered.token",
      }),
    });
    const tamperedRes = await publicShareUpload(tamperedReq, {
      params: Promise.resolve({ token: "tok" }),
    });
    expect(tamperedRes.status).toBe(400);
  });
});
