// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Checkout from "@/pages/Checkout";
import { getSupplementById } from "@/data/supplements";
import { addToCart, CART_STORAGE_KEY, clearCart, getCart } from "@/utils/cartStorage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const {
  mockNavigate,
  mockRpc,
  mockInvoke,
  mockSendFallbackEmail,
  mockToastError,
  mockToastSuccess,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockRpc: vi.fn(),
  mockInvoke: vi.fn(),
  mockSendFallbackEmail: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
    success: mockToastSuccess,
    info: vi.fn(),
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mockRpc,
    functions: {
      invoke: mockInvoke,
    },
  },
}));

vi.mock("@/utils/emailService", () => ({
  sendOrderConfirmationEmail: mockSendFallbackEmail,
}));

function setInputValue(container: HTMLElement, id: string, value: string) {
  const input = container.querySelector(`#${id}`) as HTMLInputElement | null;
  if (!input) throw new Error(`Input #${id} not found`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function fillValidShippingForm(container: HTMLElement) {
  setInputValue(container, "name", "Jane Doe");
  setInputValue(container, "email", "jane@example.com");
  setInputValue(container, "address", "42 Barbell Rd");
  setInputValue(container, "city", "Mumbai");
  setInputValue(container, "postal", "400001");
}

describe("Checkout page", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    clearCart();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function renderCheckout() {
    await act(async () => {
      root.render(createElement(Checkout));
      await Promise.resolve();
    });
  }

  it("renders empty cart fallback when no supplements are in storage", async () => {
    await renderCheckout();
    expect(container.textContent).toContain("Your cart is empty");

    const browseBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Browse Supplements")
    );
    expect(browseBtn).toBeDefined();

    await act(async () => {
      browseBtn!.click();
    });
    expect(mockNavigate).toHaveBeenCalledWith("/supplements");
  });

  it("keeps the cart intact and shows an error toast when create_supplement_order RPC fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const whey = getSupplementById("1")!;
    addToCart(whey, 2);

    mockRpc.mockResolvedValue({ data: null, error: { message: "RPC insert rejected" } });

    await renderCheckout();

    await act(async () => {
      fillValidShippingForm(container);
    });

    const form = container.querySelector("form");
    expect(form).not.toBeNull();

    await act(async () => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(errSpy).toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith(
      "create_supplement_order",
      expect.objectContaining({
        p_customer_email: "jane@example.com",
        p_items: [{ product_id: "1", quantity: 2 }],
      })
    );
    expect(mockToastError).toHaveBeenCalledWith("Unable to place order. Please try again.");
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(getCart()).toHaveLength(1);
    expect(window.localStorage.getItem(CART_STORAGE_KEY)).not.toBeNull();
  });

  it("invokes send-order-confirmation, clears cart, and navigates on RPC success", async () => {
    const whey = getSupplementById("1")!;
    addToCart(whey, 2);

    mockRpc.mockResolvedValue({
      data: [
        {
          order_id: "ord-123",
          subtotal: whey.price * 2,
          shipping: 0,
          total: whey.price * 2,
          items: [{ id: whey.id, name: whey.name, quantity: 2, price: whey.price }],
        },
      ],
      error: null,
    });
    mockInvoke.mockResolvedValue({ data: { ok: true }, error: null });

    await renderCheckout();

    await act(async () => {
      fillValidShippingForm(container);
    });

    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockInvoke).toHaveBeenCalledWith(
      "send-order-confirmation",
      expect.objectContaining({
        body: expect.objectContaining({
          orderId: "ord-123",
          email: "jane@example.com",
        }),
      })
    );
    expect(mockSendFallbackEmail).not.toHaveBeenCalled();
    expect(getCart()).toEqual([]);
    expect(mockNavigate).toHaveBeenCalledWith("/", {
      replace: true,
      state: {
        orderConfirmed: true,
        orderId: "ord-123",
        customerName: "Jane Doe",
        emailWarning: false,
      },
    });
  });

  it("falls back to sendOrderConfirmationEmail when Edge Function fails and sets emailWarning on failure", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const whey = getSupplementById("1")!;
    addToCart(whey, 1);

    mockRpc.mockResolvedValue({
      data: [
        {
          order_id: "ord-456",
          subtotal: whey.price,
          shipping: 5.99,
          total: whey.price + 5.99,
          items: [{ id: whey.id, name: whey.name, quantity: 1, price: whey.price }],
        },
      ],
      error: null,
    });
    mockInvoke.mockResolvedValue({ data: null, error: { message: "Function error" } });
    mockSendFallbackEmail.mockResolvedValue(false);

    await renderCheckout();

    await act(async () => {
      fillValidShippingForm(container);
    });

    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(warnSpy).toHaveBeenCalled();
    expect(mockSendFallbackEmail).toHaveBeenCalledTimes(1);
    expect(getCart()).toEqual([]);
    expect(mockNavigate).toHaveBeenCalledWith("/", {
      replace: true,
      state: {
        orderConfirmed: true,
        orderId: "ord-456",
        customerName: "Jane Doe",
        emailWarning: true,
      },
    });
  });
});
