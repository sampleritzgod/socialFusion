import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const CURRENT_KEY_VERSION = 1;
const ENVELOPE_PREFIX = "v1";

export class TokenEncryptionConfigError extends Error {
  constructor(message = "TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.") {
    super(message);
    this.name = "TokenEncryptionConfigError";
  }
}

export class TokenDecryptionError extends Error {
  constructor(message = "Encrypted credential could not be decrypted.") {
    super(message);
    this.name = "TokenDecryptionError";
  }
}

/**
 * Validates and decodes the 32-byte AES-256 key from base64.
 * Never logs or echoes the key value in errors.
 */
export function parseEncryptionKey(raw: string | undefined = process.env.TOKEN_ENCRYPTION_KEY): Buffer {
  const trimmed = raw?.trim();
  if (!trimmed) {
    throw new TokenEncryptionConfigError("TOKEN_ENCRYPTION_KEY is not configured.");
  }
  if (!/^[A-Za-z0-9+/]+=*$/.test(trimmed)) {
    throw new TokenEncryptionConfigError("TOKEN_ENCRYPTION_KEY must be valid base64.");
  }
  const key = Buffer.from(trimmed, "base64");
  if (key.length !== 32) {
    throw new TokenEncryptionConfigError(
      "TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes (256 bits).",
    );
  }
  return key;
}

export function isTokenEncryptionConfigured(
  raw: string | undefined = process.env.TOKEN_ENCRYPTION_KEY,
): boolean {
  try {
    parseEncryptionKey(raw);
    return true;
  } catch {
    return false;
  }
}

/**
 * Encrypts a credential using AES-256-GCM with a fresh random 12-byte IV.
 * Envelope format: `v1:<base64url(iv)>:<base64url(authTag)>:<base64url(ciphertext)>`.
 * Optional AAD binds ciphertext to tenant/provider context so copied blobs cannot
 * be replayed across organizations or platforms.
 */
export function encryptToken(
  plaintext: string,
  aad?: string,
  rawKey?: string,
): { ciphertext: string; keyVersion: number } {
  if (!plaintext || plaintext.length === 0) {
    throw new TokenEncryptionConfigError("Cannot encrypt an empty credential.");
  }
  const key = parseEncryptionKey(rawKey);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH_BYTES });

  if (aad) {
    cipher.setAAD(Buffer.from(aad, "utf8"));
  }

  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: [
      ENVELOPE_PREFIX,
      iv.toString("base64url"),
      authTag.toString("base64url"),
      encrypted.toString("base64url"),
    ].join(":"),
    keyVersion: CURRENT_KEY_VERSION,
  };
}

/**
 * Decrypts and authenticates an AES-256-GCM envelope.
 * Rejects malformed envelopes, wrong keys, mismatched AAD, and tampered ciphertext.
 */
export function decryptToken(payload: string, aad?: string, rawKey?: string): string {
  const key = parseEncryptionKey(rawKey);
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== ENVELOPE_PREFIX) {
    throw new TokenDecryptionError("Unsupported or malformed encrypted credential envelope.");
  }

  let iv: Buffer;
  let authTag: Buffer;
  let encrypted: Buffer;
  try {
    iv = Buffer.from(parts[1], "base64url");
    authTag = Buffer.from(parts[2], "base64url");
    encrypted = Buffer.from(parts[3], "base64url");
  } catch {
    throw new TokenDecryptionError("Malformed base64 segments in encrypted credential.");
  }

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new TokenDecryptionError("Invalid IV or authentication tag length.");
  }

  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH_BYTES });
    if (aad) {
      decipher.setAAD(Buffer.from(aad, "utf8"));
    }
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    throw new TokenDecryptionError("Credential authentication or decryption failed.");
  }
}
