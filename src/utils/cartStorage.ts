import {
  FREE_SHIPPING_THRESHOLD,
  STANDARD_SHIPPING_FEE,
  SUPPLEMENTS_BY_ID,
  type Product,
} from "@/data/supplements";

export const CART_STORAGE_KEY = "supp_cart";

export interface CartItem extends Product {
  quantity: number;
}

export interface CartTotals {
  items: CartItem[];
  rejectedCount: number;
  subtotal: number;
  shipping: number;
  total: number;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function sanitizeStoredItems(raw: unknown): { items: CartItem[]; rejectedCount: number } {
  if (!Array.isArray(raw)) {
    return { items: [], rejectedCount: 0 };
  }

  const byId = new Map<string, CartItem>();
  let rejectedCount = 0;

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") {
      rejectedCount += 1;
      continue;
    }

    const candidate = entry as { id?: unknown; quantity?: unknown };
    const id = typeof candidate.id === "string" ? candidate.id : "";
    const catalogProduct = SUPPLEMENTS_BY_ID[id];
    const parsedQuantity = Number(candidate.quantity);

    if (!catalogProduct || !Number.isFinite(parsedQuantity) || parsedQuantity < 1) {
      rejectedCount += 1;
      continue;
    }

    const safeQty = Math.floor(parsedQuantity);
    const existing = byId.get(id);
    if (existing) {
      byId.set(id, { ...catalogProduct, quantity: existing.quantity + safeQty });
    } else {
      byId.set(id, { ...catalogProduct, quantity: safeQty });
    }
  }

  return { items: Array.from(byId.values()), rejectedCount };
}

export function getCart(): CartItem[] {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return sanitizeStoredItems(parsed).items;
  } catch {
    return [];
  }
}

export function saveCart(items: CartItem[]): void {
  if (typeof window === "undefined") return;

  try {
    const { items: sanitized } = sanitizeStoredItems(items);
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or private-browsing write errors
  }
}

export function addToCart(product: Product, quantity = 1): CartItem[] {
  const catalogProduct = SUPPLEMENTS_BY_ID[product.id] ?? product;
  const safeQty = Number.isFinite(quantity) ? Math.max(1, Math.floor(quantity)) : 1;
  const current = getCart();
  const existing = current.find((item) => item.id === catalogProduct.id);

  const next = existing
    ? current.map((item) =>
        item.id === catalogProduct.id
          ? { ...catalogProduct, quantity: item.quantity + safeQty }
          : item
      )
    : [...current, { ...catalogProduct, quantity: safeQty }];

  saveCart(next);
  return next;
}

export function updateQuantity(id: string, quantity: number): CartItem[] {
  const current = getCart();
  const safeQty = Number.isFinite(quantity) ? Math.floor(quantity) : 0;

  const next =
    safeQty < 1
      ? current.filter((item) => item.id !== id)
      : current.map((item) => (item.id === id ? { ...item, quantity: safeQty } : item));

  saveCart(next);
  return next;
}

export function removeFromCart(id: string): CartItem[] {
  const next = getCart().filter((item) => item.id !== id);
  saveCart(next);
  return next;
}

export function clearCart(): void {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.removeItem(CART_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function getValidatedCheckoutTotals(): CartTotals {
  let rawParsed: unknown = [];
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(CART_STORAGE_KEY);
      rawParsed = raw ? JSON.parse(raw) : [];
    } catch {
      rawParsed = [];
    }
  }

  const { items, rejectedCount } = sanitizeStoredItems(rawParsed);
  const subtotal = roundCurrency(
    items.reduce((sum, item) => sum + item.price * item.quantity, 0)
  );
  const shipping =
    items.length === 0 || subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
  const total = roundCurrency(subtotal + shipping);

  return { items, rejectedCount, subtotal, shipping, total };
}
