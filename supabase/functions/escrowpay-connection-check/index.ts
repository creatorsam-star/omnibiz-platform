import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  // Supabase gateway JWT verification is enabled for this function.
  const apiKey = Deno.env.get("ESCROW_PAY_SECRET_KEY");
  if (!apiKey) return reply({ connected: false, error: "EscrowPay test key is not configured in Supabase." }, 503);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    // Read-only credential check. This does not create a transaction or move funds.
    const upstream = await fetch(
      "https://production-business-api.escrowpay.app/api/v1/credential-context",
      {
        method: "GET",
        headers: { "X-API-Key": apiKey, "Accept": "application/json" },
        signal: controller.signal,
      },
    );
    const raw = await upstream.text();
    let data: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
    } catch {
      // Do not return arbitrary provider response content.
    }

    if (!upstream.ok) {
      // Return only a safe diagnostic. Never echo the API key or raw provider body.
      const code = typeof data.code === "string" ? data.code.slice(0, 80) : undefined;
      return reply({
        connected: false,
        provider_http_status: upstream.status,
        ...(code ? { provider_code: code } : {}),
        error: "EscrowPay did not accept the credential-context request. Check the key mode and API host.",
      }, 502);
    }

    return reply({
      connected: true,
      provider: "EscrowPay",
      check: "credential-context",
      provider_http_status: upstream.status,
      message: "Test API authentication succeeded. No transaction was created and no money moved.",
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "AbortError";
    return reply({
      connected: false,
      error: timedOut
        ? "EscrowPay connection timed out."
        : "Could not reach EscrowPay. Check provider availability and API host.",
    }, 502);
  } finally {
    clearTimeout(timeout);
  }
});
