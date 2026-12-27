import crypto from "node:crypto";

const TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

function getSigningSecret(): string {
  return process.env.SHOPIFY_API_SECRET?.trim() || "dev-render-fallback-secret";
}

function signPayload(shop: string, batchId: string, exp: number): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(`${shop}|${batchId}|${exp}`)
    .digest("hex");
}

export function createRenderToken(shop: string, batchId: string): string {
  const exp = Date.now() + TOKEN_TTL_MS;
  const sig = signPayload(shop, batchId, exp);
  return `${exp}.${sig}`;
}

export function verifyRenderToken(
  shop: string,
  batchId: string,
  token: string,
): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  const providedSig = parts[1];
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  if (!/^[a-f0-9]{64}$/.test(providedSig)) return false;

  const expectedSig = signPayload(shop, batchId, exp);
  const a = Buffer.from(providedSig, "hex");
  const b = Buffer.from(expectedSig, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
