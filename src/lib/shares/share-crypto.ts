import crypto from "crypto";

export interface GeneratedShareToken {
  shareId: string;
  tokenSecret: string;
  token: string;
  tokenHash: string;
}

export interface ParsedShareToken {
  shareId: string;
  tokenSecret: string;
}

/**
 * Token format: shr_<shareId32hex>_<tokenSecret64hex>
 * Total length: 4 + 32 + 1 + 64 = 101 characters.
 * Total cryptographic entropy: 16 bytes (shareId) + 32 bytes (tokenSecret) = 48 bytes (384 bits).
 */
const TOKEN_PREFIX = "shr_";
const SHARE_ID_HEX_LENGTH = 32; // 16 bytes in hex
const TOKEN_SECRET_HEX_LENGTH = 64; // 32 bytes in hex

/**
 * Generates a high-entropy public share bearer token and its SHA-256 hash.
 * Only the SHA-256 hash and shareId should ever be stored in Firestore.
 */
export function generateShareToken(customShareId?: string): GeneratedShareToken {
  const shareId = customShareId || crypto.randomBytes(16).toString("hex");
  const tokenSecret = crypto.randomBytes(32).toString("hex");
  const token = `${TOKEN_PREFIX}${shareId}_${tokenSecret}`;
  const tokenHash = hashShareSecret(tokenSecret);

  return {
    shareId,
    tokenSecret,
    token,
    tokenHash,
  };
}

/**
 * Parses and validates the structural format of a public share token.
 * Returns null if the token does not strictly adhere to the expected format.
 */
export function parseShareToken(token: string): ParsedShareToken | null {
  if (typeof token !== "string" || !token.startsWith(TOKEN_PREFIX)) {
    return null;
  }

  const remainder = token.slice(TOKEN_PREFIX.length);
  const parts = remainder.split("_");

  if (parts.length !== 2) {
    return null;
  }

  const [shareId, tokenSecret] = parts;

  // Validate hex characters and lengths
  const hexRegex = /^[0-9a-f]+$/i;
  if (
    shareId.length !== SHARE_ID_HEX_LENGTH ||
    tokenSecret.length !== TOKEN_SECRET_HEX_LENGTH ||
    !hexRegex.test(shareId) ||
    !hexRegex.test(tokenSecret)
  ) {
    return null;
  }

  return {
    shareId: shareId.toLowerCase(),
    tokenSecret: tokenSecret.toLowerCase(),
  };
}

/**
 * Computes the SHA-256 hash of the token secret.
 */
export function hashShareSecret(tokenSecret: string): string {
  return crypto.createHash("sha256").update(tokenSecret).digest("hex");
}

/**
 * Constant-time comparison between the provided token secret and the stored token hash.
 * Mitigates timing-attack side channels.
 */
export function verifyShareSecret(providedSecret: string, storedHash: string): boolean {
  if (typeof providedSecret !== "string" || typeof storedHash !== "string") {
    return false;
  }

  const computedHash = hashShareSecret(providedSecret);

  const computedBuf = Buffer.from(computedHash, "utf8");
  const storedBuf = Buffer.from(storedHash, "utf8");

  if (computedBuf.length !== storedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuf, storedBuf);
}

/**
 * Derives a deterministic 32-byte AES-256 encryption key from server configuration.
 * Used exclusively to store recoverable canonical share URLs on the server (admin-only).
 */
function getShareEncryptionKey(): Buffer {
  const rawSecret =
    process.env.SHARE_TOKEN_ENCRYPTION_KEY ||
    process.env.FIREBASE_ADMIN_PRIVATE_KEY;

  if (!rawSecret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "[SyncShelf Security] Missing SHARE_TOKEN_ENCRYPTION_KEY or FIREBASE_ADMIN_PRIVATE_KEY in production."
      );
    }
    return crypto
      .createHash("sha256")
      .update("syncshelf-dev-only-canonical-share-key")
      .digest();
  }

  // Domain-separated SHA-256 key derivation
  return crypto
    .createHash("sha256")
    .update(`syncshelf-share-enc-v1:${rawSecret}`)
    .digest();
}

function getCandidateShareDecryptionKeys(): Buffer[] {
  const keys: Buffer[] = [];
  keys.push(getShareEncryptionKey());

  const rawPrivateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;
  if (!process.env.SHARE_TOKEN_ENCRYPTION_KEY && rawPrivateKey) {
    const trimmed = rawPrivateKey.trim().replace(/^['"]|['"]$/g, "").replace(/\\n/g, "\n");
    if (trimmed !== rawPrivateKey) {
      keys.push(
        crypto
          .createHash("sha256")
          .update(`syncshelf-share-enc-v1:${trimmed}`)
          .digest()
      );
    }
  }

  return keys;
}

const ENC_PREFIX = "enc_v1:";

/**
 * Encrypts a raw canonical share token with AES-256-GCM so the workspace owner
 * can always view and copy the same canonical link in the Share dialog.
 */
export function encryptShareToken(rawToken: string): string {
  const key = getShareEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(rawToken, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Decrypts a stored AES-256-GCM encrypted canonical share token.
 * Returns null if invalid or tampered.
 */
export function decryptShareToken(ciphertext?: string | null): string | null {
  if (!ciphertext || typeof ciphertext !== "string" || !ciphertext.startsWith(ENC_PREFIX)) {
    return null;
  }
  const remainder = ciphertext.slice(ENC_PREFIX.length);
  const parts = remainder.split(":");
  if (parts.length !== 3) return null;
  const [ivHex, authTagHex, dataHex] = parts;

  for (const key of getCandidateShareDecryptionKeys()) {
    try {
      const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(ivHex, "hex")
      );
      decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(dataHex, "hex")),
        decipher.final(),
      ]);
      return decrypted.toString("utf8");
    } catch {
      // Try next candidate key if env newline formatting differed
    }
  }

  return null;
}
