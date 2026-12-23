import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptToken,
  encryptToken,
  isTokenEncryptionConfigured,
  parseEncryptionKey,
  TokenDecryptionError,
  TokenEncryptionConfigError,
} from "@/lib/crypto/token-encryption";

const VALID_KEY = randomBytes(32).toString("base64");
const OTHER_KEY = randomBytes(32).toString("base64");

describe("AES-256-GCM token encryption", () => {
  it("validates a base64-encoded 32-byte key and rejects missing or malformed keys", () => {
    expect(parseEncryptionKey(VALID_KEY)).toHaveLength(32);
    expect(isTokenEncryptionConfigured(VALID_KEY)).toBe(true);

    expect(isTokenEncryptionConfigured(undefined)).toBe(false);
    expect(isTokenEncryptionConfigured("")).toBe(false);
    expect(isTokenEncryptionConfigured("not-valid-base64!!!")).toBe(false);
    expect(isTokenEncryptionConfigured(randomBytes(16).toString("base64"))).toBe(false);

    expect(() => parseEncryptionKey(undefined)).toThrow(TokenEncryptionConfigError);
    expect(() => parseEncryptionKey(randomBytes(16).toString("base64"))).toThrow(
      TokenEncryptionConfigError,
    );
  });

  it("encrypts with a unique random IV per call and decrypts cleanly with matching AAD", () => {
    const token = "EAAG_sample_meta_page_token_123456";
    const aad = "org_a:FACEBOOK";

    const first = encryptToken(token, aad, VALID_KEY);
    const second = encryptToken(token, aad, VALID_KEY);

    expect(first.keyVersion).toBe(1);
    expect(first.ciphertext).toMatch(/^v1:/);
    expect(first.ciphertext).not.toContain(token);
    expect(first.ciphertext).not.toBe(second.ciphertext);

    expect(decryptToken(first.ciphertext, aad, VALID_KEY)).toBe(token);
    expect(decryptToken(second.ciphertext, aad, VALID_KEY)).toBe(token);
  });

  it("rejects wrong key, mismatched AAD, tampered ciphertext, and malformed envelopes", () => {
    const token = "IGQ_sample_instagram_token_987654";
    const aad = "org_a:INSTAGRAM";
    const { ciphertext } = encryptToken(token, aad, VALID_KEY);

    expect(() => decryptToken(ciphertext, aad, OTHER_KEY)).toThrow(TokenDecryptionError);
    expect(() => decryptToken(ciphertext, "org_b:INSTAGRAM", VALID_KEY)).toThrow(TokenDecryptionError);

    const parts = ciphertext.split(":");
    const tampered = [parts[0], parts[1], parts[2], parts[3].slice(0, -2) + "AA"].join(":");
    expect(() => decryptToken(tampered, aad, VALID_KEY)).toThrow(TokenDecryptionError);

    expect(() => decryptToken("plaintext-token", aad, VALID_KEY)).toThrow(TokenDecryptionError);
    expect(() => decryptToken("v2:a:b:c", aad, VALID_KEY)).toThrow(TokenDecryptionError);
  });

  it("refuses to encrypt an empty credential", () => {
    expect(() => encryptToken("", "org_a:FACEBOOK", VALID_KEY)).toThrow(TokenEncryptionConfigError);
  });
});
