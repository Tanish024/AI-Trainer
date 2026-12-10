// Supabase Edge Function: send-order-confirmation
// Runtime: Deno (Supabase Functions)
// Sends an order confirmation email using Resend HTTP API.
// Set secrets in your project: RESEND_API_KEY (and SUPABASE_SERVICE_ROLE_KEY for order verification)

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

interface OrderItem {
  id?: string;
  name: string;
  quantity: number;
  price: number; // per item
}

interface Payload {
  email: string;
  name?: string;
  orderId?: string;
  items?: OrderItem[];
  subtotal?: number;
  shipping?: number;
  total?: number;
}

interface VerifiedOrderRow {
  id: string;
  customer_email: string;
  customer_name: string | null;
  subtotal: number | string;
  shipping: number | string;
  total: number | string;
  confirmation_sent_at: string | null;
}

interface VerifiedOrderItemRow {
  product_id: string | null;
  name: string;
  quantity: number;
  price: number | string;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function sanitizeItems(rawItems: OrderItem[] | undefined): OrderItem[] {
  if (!Array.isArray(rawItems)) return [];
  const valid: OrderItem[] = [];
  for (const item of rawItems) {
    if (!item || typeof item.name !== "string") continue;
    const quantity = toFiniteNumber(item.quantity);
    const price = toFiniteNumber(item.price);
    if (quantity === undefined || price === undefined || quantity <= 0 || price < 0) {
      continue;
    }
    valid.push({
      id: typeof item.id === "string" ? item.id : undefined,
      name: item.name,
      quantity: Math.floor(quantity),
      price,
    });
  }
  return valid;
}

function renderHtml(payload: Payload) {
  const safeName = payload.name ? escapeHtml(payload.name.trim()) : "";
  const safeOrderId = payload.orderId ? escapeHtml(payload.orderId.trim()) : "";
  const safeItems = sanitizeItems(payload.items);

  const itemsHtml = safeItems
    .map((it) => {
      const lineTotal = (it.price * it.quantity).toFixed(2);
      return `<tr><td style="padding:6px 0">${escapeHtml(it.name)} x ${it.quantity}</td><td style="padding:6px 0; text-align:right">$${lineTotal}</td></tr>`;
    })
    .join("");

  const subtotal = toFiniteNumber(payload.subtotal);
  const shipping = toFiniteNumber(payload.shipping);
  const total = toFiniteNumber(payload.total);

  return `
  <div style="font-family: Inter, Arial, sans-serif;">
    <h2>Thanks for your purchase${safeName ? ", " + safeName : ""}!</h2>
    ${safeOrderId ? `<p>Order ID: <strong>${safeOrderId}</strong></p>` : ""}
    <table style="width:100%; border-collapse:collapse;">${itemsHtml}</table>
    ${subtotal !== undefined ? `<p style="margin-top:8px;">Subtotal: <strong>$${subtotal.toFixed(2)}</strong></p>` : ""}
    ${shipping !== undefined ? `<p style="margin-top:4px;">Shipping: <strong>${shipping === 0 ? "FREE" : "$" + shipping.toFixed(2)}</strong></p>` : ""}
    ${total !== undefined ? `<p style="margin-top:8px;">Total: <strong>$${total.toFixed(2)}</strong></p>` : ""}
    <p>We'll notify you when your order ships. If you have questions, just reply to this email.</p>
  </div>`;
}

async function verifyOrderInDatabase(
  supabaseUrl: string,
  serviceRoleKey: string,
  orderId: string,
  email: string,
): Promise<{
  ok: true;
  order: VerifiedOrderRow;
  items: OrderItem[];
} | {
  ok: false;
  status: number;
  error: string;
}> {
  const headers = {
    "apikey": serviceRoleKey,
    "Authorization": `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
  };

  const orderResp = await fetch(
    `${supabaseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}&select=id,customer_email,customer_name,subtotal,shipping,total,confirmation_sent_at&limit=1`,
    { headers },
  );

  if (!orderResp.ok) {
    console.error("Failed to verify order:", orderResp.status);
    return { ok: false, status: 500, error: "Unable to verify order" };
  }

  const orders = (await orderResp.json()) as VerifiedOrderRow[];
  const order = orders?.[0];
  if (!order) {
    return { ok: false, status: 404, error: "Order not found" };
  }

  if (order.customer_email.trim().toLowerCase() !== email.trim().toLowerCase()) {
    return { ok: false, status: 403, error: "Order email mismatch" };
  }

  const itemsResp = await fetch(
    `${supabaseUrl}/rest/v1/order_items?order_id=eq.${encodeURIComponent(orderId)}&select=product_id,name,quantity,price`,
    { headers },
  );

  if (!itemsResp.ok) {
    console.error("Failed to verify order items:", itemsResp.status);
    return { ok: false, status: 500, error: "Unable to verify order items" };
  }

  const dbItems = (await itemsResp.json()) as VerifiedOrderItemRow[];
  const mappedItems = sanitizeItems(
    dbItems.map((it) => ({
      id: it.product_id ?? undefined,
      name: it.name,
      quantity: it.quantity,
      price: Number(it.price),
    })),
  );

  if (mappedItems.length === 0) {
    return { ok: false, status: 422, error: "Order contains no verifiable items" };
  }

  return { ok: true, order, items: mappedItems };
}

async function claimConfirmationLock(
  supabaseUrl: string,
  serviceRoleKey: string,
  orderId: string,
  claimTimestamp: string,
): Promise<{ ok: true; claimed: boolean } | { ok: false }> {
  const claimResp = await fetch(
    `${supabaseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}&confirmation_sent_at=is.null`,
    {
      method: "PATCH",
      headers: {
        "apikey": serviceRoleKey,
        "Authorization": `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
        "Prefer": "return=representation",
      },
      body: JSON.stringify({ confirmation_sent_at: claimTimestamp }),
    },
  );

  if (!claimResp.ok) {
    console.error("Failed to claim confirmation lock:", claimResp.status);
    return { ok: false };
  }

  const updated = (await claimResp.json().catch(() => [])) as Array<{ id?: string }>;
  return { ok: true, claimed: Array.isArray(updated) && updated.length > 0 };
}

async function releaseConfirmationLock(
  supabaseUrl: string,
  serviceRoleKey: string,
  orderId: string,
  claimTimestamp: string,
): Promise<void> {
  try {
    await fetch(
      `${supabaseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}&confirmation_sent_at=eq.${encodeURIComponent(claimTimestamp)}`,
      {
        method: "PATCH",
        headers: {
          "apikey": serviceRoleKey,
          "Authorization": `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ confirmation_sent_at: null }),
      },
    );
  } catch (rollbackErr) {
    console.error("Failed to release confirmation lock:", rollbackErr);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get("RESEND_API_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!apiKey || !supabaseUrl || !serviceRoleKey) {
      console.error("Server configuration error: missing required Edge Function environment variables");
      return new Response(JSON.stringify({ error: "Server configuration error" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const payload: Payload = await req.json().catch(() => ({} as Payload));
    const trimmedEmail = typeof payload.email === "string" ? payload.email.trim() : "";
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      return new Response(JSON.stringify({ error: "Valid email is required in body" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const orderId = typeof payload.orderId === "string" ? payload.orderId.trim() : "";
    if (!orderId || !UUID_REGEX.test(orderId)) {
      return new Response(JSON.stringify({ error: "Valid orderId UUID is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const verification = await verifyOrderInDatabase(
      supabaseUrl,
      serviceRoleKey,
      orderId,
      trimmedEmail,
    );

    if (!verification.ok) {
      return new Response(JSON.stringify({ error: verification.error }), {
        status: verification.status,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    if (verification.order.confirmation_sent_at) {
      return new Response(JSON.stringify({ ok: true, alreadySent: true }), {
        status: 200,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const claimTimestamp = new Date().toISOString();
    const lockClaim = await claimConfirmationLock(
      supabaseUrl,
      serviceRoleKey,
      verification.order.id,
      claimTimestamp,
    );

    if (!lockClaim.ok) {
      return new Response(JSON.stringify({ error: "Unable to process order confirmation" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    if (!lockClaim.claimed) {
      return new Response(JSON.stringify({ ok: true, alreadySent: true }), {
        status: 200,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const verifiedPayload: Payload = {
      email: verification.order.customer_email,
      name: verification.order.customer_name?.trim() || undefined,
      orderId: verification.order.id,
      items: verification.items,
      subtotal: toFiniteNumber(verification.order.subtotal),
      shipping: toFiniteNumber(verification.order.shipping),
      total: toFiniteNumber(verification.order.total),
    };

    const html = renderHtml(verifiedPayload);
    const safeSubjectOrderId = verifiedPayload.orderId
      ? verifiedPayload.orderId.replace(/[\r\n]/g, "")
      : "";

    let resendResp: Response;
    try {
      resendResp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "FitSupps Store <orders@fitapps.dev>",
          to: [verifiedPayload.email],
          subject: `Order Confirmation${safeSubjectOrderId ? ` #${safeSubjectOrderId}` : ""}`,
          html,
        }),
      });
    } catch (resendNetworkErr) {
      console.error("Resend network error:", resendNetworkErr);
      await releaseConfirmationLock(supabaseUrl, serviceRoleKey, verification.order.id, claimTimestamp);
      return new Response(JSON.stringify({ error: "Failed to send email" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const data = await resendResp.json().catch(() => null);
    if (!resendResp.ok) {
      console.error("Resend error:", resendResp.status, data);
      await releaseConfirmationLock(supabaseUrl, serviceRoleKey, verification.order.id, claimTimestamp);
      return new Response(JSON.stringify({ error: "Failed to send email" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    return new Response(JSON.stringify({ ok: true, id: data?.id }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: "Unexpected error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }
});
