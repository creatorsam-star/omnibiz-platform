import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json"
};
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "GET") return respond({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return respond({ error: "Marketplace is not configured" }, 503);

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: businesses, error: businessError } = await db.from("businesses")
    .select("id,owner_id,name,currency,storefront_slug,storefront_enabled")
    .eq("storefront_enabled", true)
    .not("storefront_slug", "is", null)
    .limit(500);
  if (businessError) return respond({ error: "Could not load marketplace sellers" }, 500);
  if (!businesses?.length) return respond({ products: [], categories: [] });

  const { data: profiles } = await db.from("profiles").select("id,public_slug,avatar_url").in("id", businesses.map((seller) => seller.owner_id));
  const profileByOwner = new Map((profiles || []).map((profile) => [profile.id, profile]));
  const sellerById = new Map(businesses.map((seller) => [seller.id, seller]));
  const { data: products, error: productError } = await db.from("products")
    .select("id,business_id,name,description,price,stock,category,image_url,image_urls,colors")
    .in("business_id", businesses.map((seller) => seller.id))
    .eq("is_active", true).eq("is_published", true)
    .order("created_at", { ascending: false }).limit(300);
  if (productError) return respond({ error: "Could not load marketplace products" }, 500);

  const items = (products || []).flatMap((product) => {
    const seller = sellerById.get(product.business_id);
    if (!seller?.storefront_slug) return [];
    return [{
      id: product.id,
      name: product.name,
      description: product.description || "",
      price: Number(product.price),
      stock: Number(product.stock),
      in_stock: Number(product.stock) > 0,
      category: product.category || "Other",
      image_url: product.image_url || "",
      image_urls: Array.isArray(product.image_urls) ? product.image_urls : [],
      colors: Array.isArray(product.colors) ? product.colors : [],
      seller_name: seller.name,
      seller_slug: seller.storefront_slug,
      currency: seller.currency || "NGN"
    }];
  });
  const categories = [...new Set(items.map((item) => item.category))].sort((a,b) => a.localeCompare(b));
  return respond({ products: items, categories });
});
