import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, initializeFirestore, type Firestore } from "firebase-admin/firestore";
import { getServerEnv, hasFirebaseAdminConfig, getClientEnv, sanitizePrivateKey } from "@/lib/env";

if (typeof window !== "undefined") {
  throw new Error("Firebase Admin SDK can only be executed in server runtime.");
}

let adminApp: App | null = null;
let adminDb: Firestore | null = null;

export function getAdminApp(): App {
  if (getApps().length > 0) {
    return getApps()[0]!;
  }

  const serverEnv = getServerEnv();
  const clientEnv = getClientEnv();
  const projectId = (
    serverEnv.FIREBASE_ADMIN_PROJECT_ID ||
    clientEnv.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    ""
  ).trim();

  if (!projectId) {
    if (serverEnv.NODE_ENV === "production") {
      throw new Error(
        "[SyncShelf] FIREBASE_ADMIN_CONFIG_MISSING: Missing Project ID. Set FIREBASE_ADMIN_PROJECT_ID or NEXT_PUBLIC_FIREBASE_PROJECT_ID."
      );
    }
  }

  const resolvedProjectId = projectId || "syncshelf-dev";
  const clientEmail = serverEnv.FIREBASE_ADMIN_CLIENT_EMAIL?.trim();
  const privateKey = sanitizePrivateKey(serverEnv.FIREBASE_ADMIN_PRIVATE_KEY);

  // Case 1: Service Account Credentials provided in env
  if (hasFirebaseAdminConfig() && clientEmail && privateKey) {
    adminApp = initializeApp({
      credential: cert({
        projectId: resolvedProjectId,
        clientEmail,
        privateKey,
      }),
    });
    return adminApp;
  }

  // Do NOT fall back to GCP Metadata Server (169.254.169.254) on Vercel/non-GCP serverless
  // because metadata lookup hangs for ~10s before failing with opaque timeouts.
  if (process.env.VERCEL || serverEnv.NODE_ENV === "production") {
    throw new Error(
      "[SyncShelf] FIREBASE_ADMIN_CONFIG_MISSING: Set FIREBASE_ADMIN_PROJECT_ID, FIREBASE_ADMIN_CLIENT_EMAIL, and FIREBASE_ADMIN_PRIVATE_KEY in deployment environment variables."
    );
  }

  // Case 2: Application Default Credentials (ADC) for local gcloud / Firebase emulator dev
  try {
    adminApp = initializeApp({
      projectId: resolvedProjectId,
    });
    return adminApp;
  } catch (error) {
    console.error("[SyncShelf] Firebase Admin initialization failed:", error);
    throw new Error(
      "[SyncShelf] Firebase Admin credentials are missing. Please provide service account credentials in environment variables or authenticate via Google Application Default Credentials."
    );
  }
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminDb(): Firestore {
  if (adminDb) {
    return adminDb;
  }
  const app = getAdminApp();
  try {
    // Use HTTP/1.1 REST transport in serverless runtimes to prevent gRPC connection stalls
    adminDb = initializeFirestore(app, { preferRest: true });
  } catch {
    adminDb = getFirestore(app);
  }
  return adminDb;
}

/**
 * Classifies server Firebase/network exceptions into non-sensitive error codes
 * for diagnostics without exposing secrets or stack traces.
 */
export function classifyServerError(error: unknown): string {
  const errObj = error as { code?: string | number; message?: string; name?: string } | null;
  const rawCode =
    errObj && (typeof errObj.code === "string" || typeof errObj.code === "number")
      ? String(errObj.code)
      : "";
  const msg = error instanceof Error ? error.message : String(error || "");
  const lower = msg.toLowerCase();

  if (msg.includes("FIREBASE_ADMIN_CONFIG_MISSING")) return "ADMIN_CONFIG_MISSING";
  if (lower.includes("could not load the default credentials") || lower.includes("metadata")) {
    return "GCP_METADATA_TIMEOUT";
  }
  if (lower.includes("invalid_grant") || lower.includes("invalid jwt")) return "ADMIN_INVALID_GRANT";
  if (lower.includes("decoder") || lower.includes("pem") || lower.includes("private key")) {
    return "ADMIN_KEY_FORMAT_ERROR";
  }
  if (msg.includes("DEADLINE_EXCEEDED") || rawCode === "4") return "FIRESTORE_DEADLINE_EXCEEDED";
  if (
    msg.includes("RESOURCE_EXHAUSTED") ||
    lower.includes("quota exceeded") ||
    rawCode === "8"
  ) {
    return "FIRESTORE_QUOTA_EXCEEDED";
  }
  if (msg.includes("UNAVAILABLE") || rawCode === "14") return "FIRESTORE_UNAVAILABLE";
  if (msg.includes("PERMISSION_DENIED") || rawCode === "7") return "FIRESTORE_PERMISSION_DENIED";
  if (msg.includes("UNAUTHENTICATED") || rawCode === "16") return "FIRESTORE_UNAUTHENTICATED";
  if (msg.includes("NOT_FOUND") || rawCode === "5") return "FIRESTORE_NOT_FOUND";
  if (msg.includes("FAILED_PRECONDITION") || rawCode === "9") return "FIRESTORE_FAILED_PRECONDITION";
  if (lower.includes("fetch failed") || lower.includes("etimedout") || lower.includes("enotfound")) {
    return "NETWORK_FETCH_ERROR";
  }
  return rawCode
    ? `ERR_${rawCode.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 32)}`
    : "UNKNOWN_SERVER_ERROR";
}
