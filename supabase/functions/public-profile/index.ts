import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json"
};
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return respond({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return respond({ error: "Public profile service is not configured" }, 503);

  const slug = new URL(req.url).searchParams.get("slug")?.trim().toLowerCase() || "";
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return respond({ error: "Invalid profile address" }, 400);

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileError } = await db.from("profiles")
    .select("id,full_name,bio,avatar_url,public_slug,created_at")
    .ilike("public_slug", slug).maybeSingle();
  if (profileError) return respond({ error: "Could not load this profile" }, 500);
  if (!profile) return respond({ error: "Profile not found" }, 404);

  // Store only a daily, one-way visitor hash; never persist raw IP addresses.
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  const connecting = req.headers.get("cf-connecting-ip") || "";
  const agent = req.headers.get("user-agent") || "";
  const day = new Date().toISOString().slice(0, 10);
  const visitorHash = await sha256([connecting || forwarded, agent, day].join("|"));
  await db.from("profile_views").upsert(
    { profile_id: profile.id, viewer_hash: visitorHash, view_date: day },
    { onConflict: "profile_id,viewer_hash,view_date", ignoreDuplicates: true }
  );

  const { data: business } = await db.from("businesses")
    .select("id,name,currency,storefront_slug,storefront_enabled")
    .eq("owner_id", profile.id).order("created_at", { ascending: true }).limit(1).maybeSingle();

  let products: any[] = [];
  // Only expose seller products when the storefront is explicitly public and enabled.
  if (business?.storefront_enabled && business.storefront_slug) {
    const { data, error } = await db.from("products")
      .select("id,name,description,price,stock,category,image_url,created_at")
      .eq("business_id", business.id).eq("is_active", true).eq("is_published", true)
      .order("created_at", { ascending: false }).limit(100);
    if (error) return respond({ error: "Could not load profile products" }, 500);
    products = data || [];
    if (products.length) {
      const records = products.map((p) => ({
        product_id: p.id, viewer_hash: visitorHash, view_date: day
      }));
      await db.from("product_views").upsert(records, {
        onConflict: "product_id,viewer_hash,view_date", ignoreDuplicates: true
      });
    }
  }

  const [{ count: profileViews }, { data: productViewRows }] = await Promise.all([
    db.from("profile_views").select("id", { count: "exact", head: true }).eq("profile_id", profile.id),
    products.length
      ? db.from("product_views").select("product_id").in("product_id", products.map((p) => p.id)).limit(100000)
      : Promise.resolve({ data: [] as any[] })
  ]);
  const counts = new Map<string, number>();
  for (const row of productViewRows || []) counts.set(row.product_id, (counts.get(row.product_id) || 0) + 1);

  return respond({
    profile: {
      full_name: profile.full_name || "OmniBiz member",
      bio: profile.bio || "",
      avatar_url: profile.avatar_url || "",
      slug: profile.public_slug,
      view_count: profileViews || 0
    },
    business: business ? {
      name: business.name, currency: business.currency || "NGN",
      storefront_slug: business.storefront_slug || "",
      storefront_enabled: !!business.storefront_enabled
    } : null,
    products: products.map((p) => ({
      id: p.id, name: p.name, description: p.description || "",
      price: Number(p.price), stock: Number(p.stock), category: p.category || "Other",
      image_url: p.image_url || "", view_count: counts.get(p.id) || 0
    }))
  });
});
