import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json",
};

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return respond({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return respond({ error: "Storefront service is not configured" }, 503);

  const slug = new URL(req.url).searchParams.get("slug")?.trim().toLowerCase() || "";
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return respond({ error: "Invalid store address" }, 400);

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: business, error: businessError } = await db
    .from("businesses")
    .select("id,name,currency,storefront_slug,storefront_enabled")
    .ilike("storefront_slug", slug)
    .eq("storefront_enabled", true)
    .maybeSingle();

  if (businessError) return respond({ error: "Could not load this store" }, 500);
  if (!business) return respond({ error: "Store not found or currently unavailable" }, 404);

  const { data: products, error: productsError } = await db
    .from("products")
    .select("id,name,description,price,stock")
    .eq("business_id", business.id)
    .eq("is_active", true)
    .eq("is_published", true)
    .order("name", { ascending: true });

  if (productsError) return respond({ error: "Could not load store products" }, 500);

  return respond({
    store: { name: business.name, slug: business.storefront_slug, currency: business.currency },
    products: (products || []).map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description || "",
      price: Number(p.price),
      in_stock: Number(p.stock) > 0,
    })),
  });
});