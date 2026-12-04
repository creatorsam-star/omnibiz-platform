import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json"
};
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

// Public reviews are customer-written. Remove contact details before displaying
// excerpts on a public storefront, even after a moderator approves the review.
function redactReviewContactDetails(value: string): string {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email hidden]")
    .replace(/(?<!\w)\+?\d[\d\s().-]{5,}\d(?!\w)/g, (match) => {
      const digits = match.replace(/\D/g, "");
      return digits.length >= 7 && digits.length <= 15 ? "[phone hidden]" : match;
    })
    .replace(/\s{2,}/g, " ")
    .trim();
}


Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return respond({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return respond({ error: "Storefront service is not configured" }, 503);

  const slug = new URL(req.url).searchParams.get("slug")?.trim().toLowerCase() || "";
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) {
    return respond({ error: "Invalid store address" }, 400);
  }

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: business, error: businessError } = await db.from("businesses")
    .select("id,name,currency,storefront_delivery_fee,storefront_slug,storefront_enabled,storefront_tagline,storefront_announcement,storefront_theme_color,storefront_logo_url,storefront_contact_phone")
    .ilike("storefront_slug", slug).eq("storefront_enabled", true).maybeSingle();

  if (businessError) return respond({ error: "Could not load this store" }, 500);
  if (!business) return respond({ error: "Store not found or currently unavailable" }, 404);

  const { data: products, error: productError } = await db.from("products")
    .select("id,name,description,price,stock,category,image_url,image_urls,colors")
    .eq("business_id", business.id).eq("is_active", true).eq("is_published", true)
    .order("name").limit(500);

  if (productError) return respond({ error: "Could not load store products" }, 500);

  const productIds = (products || []).map((product) => product.id);
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  const connecting = req.headers.get("cf-connecting-ip") || "";
  const agent = req.headers.get("user-agent") || "";
  const day = new Date().toISOString().slice(0, 10);
  const visitorInput = [connecting || forwarded, agent, day].join("|");
  const visitorDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(visitorInput));
  const visitorHash = [...new Uint8Array(visitorDigest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (productIds.length) {
    await db.from("product_views").upsert(productIds.map((product_id) => ({
      product_id, viewer_hash: visitorHash, view_date: day
    })), { onConflict: "product_id,viewer_hash,view_date", ignoreDuplicates: true });
  }
  let productViewCounts = new Map<string, number>();
  if (productIds.length) {
    const { data: viewRows } = await db.from("product_views").select("product_id")
      .in("product_id", productIds).limit(100000);
    for (const row of viewRows || []) productViewCounts.set(row.product_id, (productViewCounts.get(row.product_id) || 0) + 1);
  }
  let approvedReviews: any[] = [];
  let recentReviews: any[] = [];

  if (productIds.length) {
    const [{ data: ratings, error: ratingError }, { data: details }] = await Promise.all([
      db.from("product_reviews").select("product_id,rating")
        .in("product_id", productIds).eq("business_id", business.id)
        .eq("moderation_status", "approved").limit(10000),
      db.from("product_reviews").select("product_id,rating,review_text,created_at")
        .in("product_id", productIds).eq("business_id", business.id)
        .eq("moderation_status", "approved").not("review_text", "is", null)
        .order("created_at", { ascending: false }).limit(150)
    ]);
    if (ratingError) return respond({ error: "Could not load product ratings" }, 500);
    approvedReviews = ratings || [];
    recentReviews = details || [];
  }

  const ratingMap = new Map<string, { sum: number; count: number }>();
  for (const review of approvedReviews) {
    const current = ratingMap.get(review.product_id) || { sum: 0, count: 0 };
    current.sum += Number(review.rating);
    current.count += 1;
    ratingMap.set(review.product_id, current);
  }

  const snippets = new Map<string, any[]>();
  for (const review of recentReviews) {
    const list = snippets.get(review.product_id) || [];
    if (list.length < 2) list.push({
      rating: Number(review.rating),
      text: redactReviewContactDetails(String(review.review_text || "").slice(0, 500)),
      created_at: review.created_at
    });
    snippets.set(review.product_id, list);
  }

  return respond({
    store: {
      name: business.name,
      slug: business.storefront_slug,
      currency: business.currency,
      delivery_fee: Number(business.storefront_delivery_fee || 0),
      tagline: business.storefront_tagline || "",
      announcement: business.storefront_announcement || "",
      theme_color: /^#[0-9a-fA-F]{6}$/.test(business.storefront_theme_color || "") ? business.storefront_theme_color : "#175cd3",
      logo_url: business.storefront_logo_url || "",
      contact_phone: business.storefront_contact_phone || ""
    },
    products: (products || []).map((product) => {
      const stats = ratingMap.get(product.id);
      return {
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
        average_rating: stats?.count ? Number((stats.sum / stats.count).toFixed(1)) : null,
        review_count: stats?.count || 0,
        recent_reviews: snippets.get(product.id) || []
      };
    })
  });
});