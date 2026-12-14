import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";

/** The key for system access passwords (AES-256-GCM, server only). */
export const CREDENTIALS_KEY_ENV = "CREDENTIALS_ENCRYPTION_KEY";
/** Older name of the same key. Still read, so passwords saved under it keep opening. */
export const PROJECT_CREDENTIALS_KEY_ENV = "PROJECT_CREDENTIALS_ENCRYPTION_KEY";
export const PROJECT_CREDENTIALS_ALGO = "aes-256-gcm";
export const PROJECT_CREDENTIALS_KEY_VERSION = "v1";

export type EncryptedProjectSecret = {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: string;
  algorithm: typeof PROJECT_CREDENTIALS_ALGO;
};

function envValue(name: string) {
  return (process.env[name] ?? "").trim();
}

function readRawKey() {
  return envValue(CREDENTIALS_KEY_ENV) || envValue(PROJECT_CREDENTIALS_KEY_ENV);
}

/** Accepts base64 (32 bytes) or hex (64 chars). */
export function parseProjectCredentialsKey(raw = readRawKey()): Buffer | null {
  if (!raw) return null;
  try {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      const key = Buffer.from(raw, "hex");
      return key.length === 32 ? key : null;
    }
    const key = Buffer.from(raw, "base64");
    return key.length === 32 ? key : null;
  } catch {
    return null;
  }
}

/**
 * Keys to try, new name first. New secrets are always written with the first one;
 * reading tries each, so a password saved under the older variable still opens.
 */
export function credentialKeys(env: Record<string, string | undefined> = process.env): Buffer[] {
  const keys: Buffer[] = [];
  for (const name of [CREDENTIALS_KEY_ENV, PROJECT_CREDENTIALS_KEY_ENV]) {
    const key = parseProjectCredentialsKey((env[name] ?? "").trim());
    if (key && !keys.some((item) => item.equals(key))) keys.push(key);
  }
  return keys;
}

export function isProjectCredentialsEncryptionConfigured() {
  return credentialKeys().length > 0;
}

/** Binds the old single project password to its business and project. */
export function projectCredentialAad(businessId: string, projectId: string) {
  return Buffer.from(`wego:project-credential:v1:${businessId}:${projectId}`, "utf8");
}

/** Binds one access row's password to its business, project and row (cannot be moved elsewhere). */
export function accessRowAad(businessId: string, projectId: string, rowId: string) {
  return Buffer.from(`wego:project-access:v1:${businessId}:${projectId}:${rowId}`, "utf8");
}

export function encryptSecret(input: {
  plaintext: string;
  aad: Buffer;
  key?: Buffer | null;
}): EncryptedProjectSecret | { error: "ENCRYPTION_NOT_CONFIGURED" | "EMPTY_PASSWORD" } {
  if (!input.plaintext) return { error: "EMPTY_PASSWORD" };
  const key = input.key === undefined ? credentialKeys()[0] ?? null : input.key;
  if (!key) return { error: "ENCRYPTION_NOT_CONFIGURED" };

  const iv = randomBytes(12);
  const cipher = createCipheriv(PROJECT_CREDENTIALS_ALGO, key, iv);
  cipher.setAAD(input.aad);
  const encrypted = Buffer.concat([cipher.update(input.plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion: PROJECT_CREDENTIALS_KEY_VERSION,
    algorithm: PROJECT_CREDENTIALS_ALGO,
  };
}

export function decryptSecret(input: {
  record: EncryptedProjectSecret;
  aad: Buffer;
  /** Defaults to the configured keys (new name first). */
  keys?: Buffer[];
}): { ok: true; password: string } | { ok: false; error: "ENCRYPTION_NOT_CONFIGURED" | "DECRYPT_FAILED" } {
  const keys = input.keys ?? credentialKeys();
  if (!keys.length) return { ok: false, error: "ENCRYPTION_NOT_CONFIGURED" };
  for (const key of keys) {
    try {
      const decipher = createDecipheriv(PROJECT_CREDENTIALS_ALGO, key, Buffer.from(input.record.iv, "base64"));
      decipher.setAAD(input.aad);
      decipher.setAuthTag(Buffer.from(input.record.authTag, "base64"));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(input.record.ciphertext, "base64")),
        decipher.final(),
      ]).toString("utf8");
      return { ok: true, password: plain };
    } catch {
      // Wrong key or tampered data: try the next key.
    }
  }
  return { ok: false, error: "DECRYPT_FAILED" };
}

export function encryptProjectPassword(input: {
  plaintext: string;
  businessId: string;
  projectId: string;
  key?: Buffer | null;
}) {
  return encryptSecret({ plaintext: input.plaintext, aad: projectCredentialAad(input.businessId, input.projectId), key: input.key });
}

export function decryptProjectPassword(input: {
  record: EncryptedProjectSecret;
  businessId: string;
  projectId: string;
  key?: Buffer | null;
}) {
  const keys = input.key === undefined ? undefined : input.key ? [input.key] : [];
  return decryptSecret({ record: input.record, aad: projectCredentialAad(input.businessId, input.projectId), keys });
}

/** Rebuilds the stored record from a Firestore document (missing fields become empty strings). */
export function toEncryptedRecord(data: Record<string, unknown>): EncryptedProjectSecret {
  return {
    ciphertext: String(data.ciphertext ?? ""),
    iv: String(data.iv ?? ""),
    authTag: String(data.authTag ?? ""),
    keyVersion: String(data.keyVersion ?? PROJECT_CREDENTIALS_KEY_VERSION),
    algorithm: PROJECT_CREDENTIALS_ALGO,
  };
}

/** Constant-time-ish empty check helper for tests. */
export function secretsEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
