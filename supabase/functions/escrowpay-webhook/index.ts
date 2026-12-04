import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const encoder = new TextEncoder();
const MAX_BODY_BYTES = 1_000_000;
const MAX_CLOCK_SKEW_SECONDS = 300;

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function parseSignature(header: string | null): { timestamp: number; signatures: string[] } | null {
  if (!header) return null;
  const fields = new Map<string, string[]>();
  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    const values = fields.get(key) ?? [];
    values.push(value);
    fields.set(key, values);
  }
  const timestampText = fields.get("t")?.[0];
  const timestamp = timestampText ? Number(timestampText) : NaN;
  const signatures = (fields.get("v1") ?? []).filter((value) => /^[a-f0-9]{64}$/i.test(value));
  if (!Number.isSafeInteger(timestamp) || signatures.length === 0) return null;
  return { timestamp, signatures };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const signingSecret = Deno.env.get("ESCROW_PAY_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!signingSecret || !supabaseUrl || !serviceRoleKey) return json({ error: "webhook_not_configured" }, 503);

  const signature = parseSignature(req.headers.get("EscrowPay-Signature"));
  if (!signature) return json({ error: "invalid_signature_header" }, 401);
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - signature.timestamp) > MAX_CLOCK_SKEW_SECONDS) return json({ error: "signature_timestamp_out_of_range" }, 401);

  const rawBody = await req.text();
  if (encoder.encode(rawBody).byteLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
  const expected = await hmacHex(signingSecret, `${signature.timestamp}.${rawBody}`);
  if (!signature.signatures.some((candidate) => constantTimeEqual(expected, candidate.toLowerCase()))) {
    return json({ error: "signature_verification_failed" }, 401);
  }

  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "invalid_event_payload" }, 400);
    payload = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const eventType = typeof payload.type === "string" ? payload.type : "";
  const objectType = typeof payload.object === "string" ? payload.object : null;
  const objectId = typeof payload.object_id === "string" ? payload.object_id : null;
  const data = payload.data && typeof payload.data === "object" ? payload.data as Record<string, unknown> : {};
  const transactionId = typeof data.transaction_id === "string" ? data.transaction_id : (objectType === "transaction" ? objectId : null);
  if (!eventType) return json({ error: "missing_event_type" }, 400);

  const eventHash = await sha256Hex(rawBody);
  const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/escrowpay_webhook_events`, {
    method: "POST",
    headers: {
      "apikey": serviceRoleKey,
      "Authorization": `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      "Prefer": "resolution=ignore-duplicates,return=minimal",
    },
    body: JSON.stringify({
      event_hash: eventHash,
      event_type: eventType,
      object_type: objectType,
      object_id: objectId,
      transaction_id: transactionId,
      signature_timestamp: signature.timestamp,
      payload,
    }),
  });
  if (!response.ok) return json({ error: "event_persistence_failed" }, 500);
  return json({ received: true, event_type: eventType, duplicate_safe: true }, 202);
});
