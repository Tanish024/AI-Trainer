import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSupplementById, SUPPLEMENTS, SUPPLEMENTS_BY_ID } from "@/data/supplements";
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

  it("applies shipping under $50 and free shipping at or above $50", () => {
    const whey = getSupplementById("1")!; // $49.99
    addToCart(whey, 1);

    const underThreshold = getValidatedCheckoutTotals();
    expect(underThreshold.subtotal).toBe(49.99);
    expect(underThreshold.shipping).toBe(5.99);
    expect(underThreshold.total).toBe(55.98);

    clearCart();
    const massGainer = getSupplementById("5")!; // $59.99
    addToCart(massGainer, 1);

    const summary = getValidatedCheckoutTotals();
    expect(summary.subtotal).toBe(59.99);
    expect(summary.shipping).toBe(0);
    expect(summary.total).toBe(59.99);
  });

  it("grants free shipping at exact $50.00 subtotal threshold", () => {
    const whey = getSupplementById("1")!;
    SUPPLEMENTS_BY_ID["test-exact-25"] = {
      ...whey,
      id: "test-exact-25",
      name: "Exact Threshold Pack",
      price: 25.0,
    };

    try {
      addToCart(SUPPLEMENTS_BY_ID["test-exact-25"], 2);
      const summary = getValidatedCheckoutTotals();
      expect(summary.subtotal).toBe(50.0);
      expect(summary.shipping).toBe(0);
      expect(summary.total).toBe(50.0);
    } finally {
      delete SUPPLEMENTS_BY_ID["test-exact-25"];
    }
  });

  it("recovers cleanly from malformed or non-array localStorage JSON and removes items when updateQuantity is 0", () => {
    globalThis.window.localStorage.setItem(CART_STORAGE_KEY, "{invalid-json");
    expect(getCart()).toEqual([]);

    globalThis.window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ not: "an-array" }));
    expect(getCart()).toEqual([]);

    const creatine = getSupplementById("6")!;
    addToCart(creatine, 2);
    expect(getCart()).toHaveLength(1);

    const updated = updateQuantity("6", 0);
    expect(updated).toEqual([]);
    expect(getCart()).toEqual([]);
  });
});
