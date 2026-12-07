import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSupplementById, SUPPLEMENTS } from "@/data/supplements";
import {
  addToCart,
  CART_STORAGE_KEY,
  clearCart,
  getCart,
  getValidatedCheckoutTotals,
  removeFromCart,
  updateQuantity,
} from "@/utils/cartStorage";

function installMockWindowStorage() {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };

  Object.defineProperty(globalThis, "window", {
    value: { localStorage: mockLocalStorage },
    configurable: true,
    writable: true,
  });

  return mockLocalStorage;
}

describe("supplements catalog & cartStorage", () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    installMockWindowStorage();
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, "window", {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it("exposes all 6 supplements with full product details and returns undefined for unknown IDs", () => {
    expect(SUPPLEMENTS).toHaveLength(6);
    for (const id of ["1", "2", "3", "4", "5", "6"]) {
      const product = getSupplementById(id);
      expect(product).toBeDefined();
      expect(product?.fullDescription.length).toBeGreaterThan(20);
      expect(product?.benefits.length).toBeGreaterThan(0);
      expect(Object.keys(product?.supplementFacts ?? {}).length).toBeGreaterThan(0);
      expect(product?.ingredients.length).toBeGreaterThan(0);
      expect(product?.usage.length).toBeGreaterThan(0);
    }
    expect(getSupplementById("unknown-id")).toBeUndefined();
  });

  it("persists add, update, remove, and clear operations under supp_cart", () => {
    const whey = getSupplementById("1")!;
    const creatine = getSupplementById("6")!;

    addToCart(whey, 2);
    addToCart(creatine, 1);
    expect(getCart().map((i) => [i.id, i.quantity])).toEqual([
      ["1", 2],
      ["6", 1],
    ]);

    updateQuantity("1", 3);
    expect(getCart().find((i) => i.id === "1")?.quantity).toBe(3);

    removeFromCart("6");
    expect(getCart().map((i) => i.id)).toEqual(["1"]);

    clearCart();
    expect(getCart()).toEqual([]);
    expect(globalThis.window.localStorage.getItem(CART_STORAGE_KEY)).toBeNull();
  });

  it("ignores tampered prices and unknown items during checkout total calculation", () => {
    globalThis.window.localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify([
        { id: "6", name: "Tampered Creatine", price: 0.01, quantity: 1 },
        { id: "999", name: "Fake Item", price: 1, quantity: 5 },
      ])
    );

    const summary = getValidatedCheckoutTotals();
    expect(summary.rejectedCount).toBe(1);
    expect(summary.items).toHaveLength(1);
    expect(summary.items[0].price).toBe(24.99);
    expect(summary.subtotal).toBe(24.99);
    expect(summary.shipping).toBe(5.99);
    expect(summary.total).toBe(30.98);
  });

  it("applies free shipping when validated subtotal exceeds $50", () => {
    const massGainer = getSupplementById("5")!;
    addToCart(massGainer, 1);

    const summary = getValidatedCheckoutTotals();
    expect(summary.subtotal).toBe(59.99);
    expect(summary.shipping).toBe(0);
    expect(summary.total).toBe(59.99);
  });
});
