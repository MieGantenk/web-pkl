import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";

const algorithm = "aes-256-gcm";

function getEncryptionKey() {
  const configured = process.env.ACCOUNT_PASSWORD_ENCRYPTION_KEY;

  if (configured) {
    if (/^[0-9a-fA-F]{64}$/.test(configured)) {
      return Buffer.from(configured, "hex");
    }

    const base64 = Buffer.from(configured, "base64");
    if (base64.length === 32) {
      return base64;
    }

    const raw = Buffer.from(configured, "utf8");
    if (raw.length === 32) {
      return raw;
    }
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (serviceRoleKey) {
    return createHash("sha256").update(serviceRoleKey).digest();
  }

  throw new Error("Kunci vault belum dapat dibuat.");
}

export function encryptAccountPassword(password: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(password, "utf8"),
    cipher.final(),
  ]);

  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptAccountPassword(value: {
  ciphertext: string;
  iv: string;
  auth_tag: string;
}) {
  const decipher = createDecipheriv(
    algorithm,
    getEncryptionKey(),
    Buffer.from(value.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(value.auth_tag, "base64"));

  return Buffer.concat([
    decipher.update(Buffer.from(value.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export async function saveAccountPassword(
  penggunaId: string,
  password: string,
) {
  const encrypted = encryptAccountPassword(password);
  const admin = createAdminClient();

  const { error } = await admin.from("pengguna_password").upsert(
    {
      pengguna_id: penggunaId,
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "pengguna_id" },
  );

  if (error) {
    throw new Error("Vault kata sandi belum dapat disimpan.");
  }
}

export async function getAccountPassword(penggunaId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("pengguna_password")
    .select("ciphertext, iv, auth_tag")
    .eq("pengguna_id", penggunaId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  try {
    return decryptAccountPassword(data);
  } catch {
    return null;
  }
}
