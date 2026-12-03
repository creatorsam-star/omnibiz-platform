import { verifyPaystackSignature, verifyLegacyPaystackSignature } from "./signature.ts";

const secret = "whsec_test_only_do_not_use";
const body = '{"event":"charge.success","data":{"reference":"ob_test","amount":125000}}';
async function signedHeader(payload: string, timestamp: number, signingSecret = secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(signingSecret),
    { name: "HMAC", hash: "SHA-512" }, false, ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(timestamp + "." + payload),
  );
  const signature = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return "t=" + timestamp + ",v1=whk_test:" + signature;
}

Deno.test("accepts a genuine Paystack timestamped signature", async () => {
  const now = 1_800_000_000;
  const header = await signedHeader(body, now);
  if (!await verifyPaystackSignature(body, header, secret, now)) {
    throw new Error("Expected valid signature to pass");
  }
});

Deno.test("rejects a body changed after signing", async () => {
  const now = 1_800_000_000;
  const header = await signedHeader(body, now);
  if (await verifyPaystackSignature(body + " ", header, secret, now)) {
    throw new Error("Tampered body must fail");
  }
});

Deno.test("rejects signatures outside the five-minute replay window", async () => {
  const signedAt = 1_800_000_000;
  const header = await signedHeader(body, signedAt);
  if (await verifyPaystackSignature(body, header, secret, signedAt + 301)) {
    throw new Error("Stale signature must fail");
  }
});

Deno.test("accepts any matching v1 during signing-secret rotation", async () => {
  const now = 1_800_000_000;
  const oldHeader = await signedHeader(body, now, "old-secret");
  const currentHeader = await signedHeader(body, now, secret);
  const oldSignature = oldHeader.split("v1=")[1];
  const currentSignature = currentHeader.split("v1=")[1];
  const combined = "t=" + now + ",v1=" + oldSignature + ", v1=" + currentSignature;
  if (!await verifyPaystackSignature(body, combined, secret, now)) {
    throw new Error("A matching signature in a rotation header should pass");
  }
});

Deno.test("rejects duplicate timestamps and malformed headers", async () => {
  const now = 1_800_000_000;
  const header = await signedHeader(body, now);
  const signature = header.split("v1=")[1];
  if (await verifyPaystackSignature(body, "t=" + now + ",t=" + now + ",v1=" + signature, secret, now)) {
    throw new Error("Duplicate timestamp must fail");
  }
  if (await verifyPaystackSignature(body, "not-a-signature", secret, now)) {
    throw new Error("Malformed header must fail");
  }
});


Deno.test("accepts genuine legacy X-Paystack-Signature while secret key is active", async () => {
  const secretKey = "sk_test_signature_only";
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secretKey),
    { name: "HMAC", hash: "SHA-512" }, false, ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const signature = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (!await verifyLegacyPaystackSignature(body, signature, secretKey)) {
    throw new Error("Expected valid legacy signature to pass");
  }
  if (await verifyLegacyPaystackSignature(body + " ", signature, secretKey)) {
    throw new Error("Tampered legacy payload must fail");
  }
});
