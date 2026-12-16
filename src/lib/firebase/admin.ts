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
