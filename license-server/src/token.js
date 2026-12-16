// RSA-2048 / SHA-256 token, the same wire format the client verifies:
//   v1.<b64url(v1|key_id|product|hwid|plan|exp|iat|jti)>.<b64url(sig)>
import crypto from "node:crypto";

const ALG = "sha256";

export const TOKEN_TTL_SEC = 1800;
export const LIFETIME = 9999999999;

export const b64url = (buf) =>
  Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function claimsString(c) {
  return ["v1", c.key_id, c.product, c.hwid, c.plan, String(c.exp), String(c.iat), c.jti].join("|");
}

export function issueToken(privateKey, c) {
  const body = b64url(Buffer.from(claimsString(c), "utf8"));
  const signed = `v1.${body}`;
  const sig = crypto.sign(ALG, Buffer.from(signed, "utf8"), privateKey);
  return `${signed}.${b64url(sig)}`;
}

export function verifyToken(publicKey, token, now) {
  if (typeof token !== "string" || token.length > 1024) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const [, body, sigB64] = parts;
  const sig = Buffer.from(sigB64.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (sig.length !== 256) return null;
  const ok = crypto.verify(ALG, Buffer.from(`v1.${body}`, "utf8"), publicKey, sig);
  if (!ok) return null;
  const payload = Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  const p = payload.split("|");
  if (p.length !== 8 || p[0] !== "v1") return null;
  const [, key_id, product, hwid, plan, exp, iat, jti] = p;
  // Store keys carry their Mongo ObjectId (24 hex); legacy keys used 32 hex.
  if (!/^[0-9a-f]{24}$/.test(key_id) && !/^[0-9a-f]{32}$/.test(key_id)) return null;
  if (!product || product.length > 32) return null;
  if (!hwid || hwid.length !== 64) return null;
  if (!plan || plan.length > 8) return null;
  const expN = Number(exp);
  const iatN = Number(iat);
  if (!Number.isFinite(expN) || !Number.isFinite(iatN) || expN <= 0 || iatN <= 0) return null;
  if (expN < now) return null;
  if (iatN > now + 300) return null;
  return { key_id, product, hwid, plan, exp: expN, iat: iatN, jti };
}
