// View-only demo mode: when NEXT_PUBLIC_DEMO_MODE=1 the storefront reads these
// fixtures instead of calling the Express API, so it can be hosted without a backend.
// Mirrors scripts/demo-fixtures.mjs. Edit the products below to change what the demo shows.
export const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "1" || process.env.NEXT_PUBLIC_DEMO_MODE === "true";
export const demoBlockedMessage = "This is a view-only preview of the EKRAF Store. Sign-in, checkout and orders are closed for now.";

const created = "2026-10-01T00:00:00.000Z";
const day = 86400000;

function variant(id: string, size: string, color: string, type: string, price: number, onHand: number) {
  return { id, sku: id.toUpperCase(), size, color, type, price: price.toFixed(2), onHand, reserved: 0, active: true };
}

// Batch window is relative to "now" so the jacket batch always looks open.
function jacketBatch() {
  const now = Date.now();
  return {
    id: "demo-jacket-batch", productId: "demo-jacket", name: "Faculty Jacket Batch", status: "OPEN",
    opensAt: new Date(now - day).toISOString(), closesAt: new Date(now + 14 * day).toISOString(),
    productionWeeks: 4, announcement: "", createdAt: created, updatedAt: created,
  };
}

function products() {
  const base = { status: "PUBLISHED", createdAt: created, updatedAt: created, embroideryRequired: false, featured: false, batches: [] as unknown[] };
  const list = [
    {
      ...base, id: "demo-keychain", name: "EKRAF Acrylic Keychain", category: "Accessories", sellingType: "CONTINUOUS", featured: true,
      description: "Acrylic keychains featuring illustrated FMIPA department mascots. Choose your department.",
      imageKey: "/illustrations/hero-keychains.jpg", imageKeys: ["/illustrations/hero-keychains.jpg"],
      variants: ["PHYSICS", "COMPUTER SCIENCE", "CHEMISTRY"].map((type, i) => variant("demo-key-" + i, "STANDARD", "STANDARD", type, 7500, 50)),
    },
    {
      ...base, id: "demo-tote", name: "Campus Tote Bag", category: "Tote Bag", sellingType: "CONTINUOUS",
      description: "A reusable campus tote for books and everyday essentials.",
      imageKey: null, imageKeys: [],
      variants: ["BLACK", "NATURAL"].map((color, i) => variant("demo-tote-" + i, "STANDARD", color, "STANDARD", 55000, 20)),
    },
    {
      ...base, id: "demo-jacket", name: "Faculty Jacket", category: "Faculty Jacket", sellingType: "BATCH", embroideryRequired: true,
      description: "Made-to-order FMIPA faculty jacket in three sizes, with an embroidered name.",
      imageKey: "/illustrations/hero-faculty-jacket.png", imageKeys: ["/illustrations/hero-faculty-jacket.png"],
      variants: ["S", "M", "L"].map((size, i) => variant("demo-jacket-" + i, size, "STANDARD", "STANDARD", 265000, 0)),
      batches: [jacketBatch()],
    },
  ];
  return list.map(p => ({
    ...p,
    fromPrice: Math.min(...p.variants.map(v => Number(v.price))).toFixed(2),
    availableStock: p.variants.reduce((n, v) => n + v.onHand - v.reserved, 0),
  }));
}

function catalog(params: URLSearchParams) {
  let list = products();
  const search = (params.get("search") || params.get("q") || "").toLowerCase();
  if (search) list = list.filter(p => p.name.toLowerCase().includes(search));
  const category = params.get("category"), type = params.get("type");
  if (category) list = list.filter(p => p.category === category);
  if (type) list = list.filter(p => p.sellingType === type);
  const sort = params.get("sort") || "featured";
  const price = (p: { fromPrice: string }) => Number(p.fromPrice);
  list.sort(sort === "price_asc" ? (a, b) => price(a) - price(b)
    : sort === "price_desc" ? (a, b) => price(b) - price(a)
    : sort === "name" ? (a, b) => a.name.localeCompare(b.name)
    : (a, b) => Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name));
  const page = Math.max(1, Number(params.get("page")) || 1), pageSize = Math.max(1, Number(params.get("pageSize")) || 12);
  return {
    products: list.slice((page - 1) * pageSize, page * pageSize),
    categories: [...new Set(products().map(p => p.category))].sort(),
    pagination: { page, pageSize, total: list.length, pageCount: Math.ceil(list.length / pageSize) },
  };
}

function batchView() {
  const jacket = products().find(p => p.id === "demo-jacket")!;
  return { ...jacketBatch(), product: jacket, stats: { orders: 0, units: 0, value: "0" } };
}

const announcements = () => [{
  id: "demo-announcement", title: "View-only preview",
  body: "You can browse the EKRAF catalog here. Ordering and payments are paused for now.",
  published: true, startsAt: null, endsAt: null, createdAt: created, updatedAt: created,
}];

/** Returns { status, body } for a GET to the store API, or null when the path is not served in demo mode. */
export function demoResponse(url: string): { status: number; body: unknown } {
  const parsed = new URL(url, "http://demo.local");
  const path = parsed.pathname.replace(/\/$/, ""), params = parsed.searchParams;
  const found = (body: unknown) => ({ status: 200, body });
  const missing = { status: 404, body: { error: "Not found" } };
  if (path === "/api/csrf") return found({ token: "demo" });
  if (path === "/api/auth/me") return found({ user: null });
  if (path === "/api/announcements") return found({ announcements: announcements() });
  if (path === "/api/payment-methods") return found({ methods: [] });
  if (path === "/api/products") return found(catalog(params));
  if (path.startsWith("/api/products/")) {
    const product = products().find(p => p.id === decodeURIComponent(path.slice("/api/products/".length)));
    return product ? found({ product }) : missing;
  }
  if (path === "/api/batches") {
    const batches = [batchView()];
    return found({ batches, pagination: { page: 1, pageSize: 12, total: 1, pageCount: 1 }, summary: { total: 1, open: 1, closingSoon: 0, completed: 0 } });
  }
  if (path.startsWith("/api/batches/")) return path === "/api/batches/demo-jacket-batch" ? found({ batch: batchView() }) : missing;
  if (path === "/api/cart/variants") {
    const ids = (params.get("ids") || "").split(",");
    const variants = products().flatMap(p => p.variants.filter(v => ids.includes(v.id)).map(v => ({ ...v, productId: p.id, product: p })));
    return found({ variants });
  }
  if (path.startsWith("/api/admin")) return { status: 401, body: { error: demoBlockedMessage } };
  return { status: 401, body: { error: demoBlockedMessage } };
}
