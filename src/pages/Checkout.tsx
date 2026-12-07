import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { sendOrderConfirmationEmail } from "@/utils/emailService";
import {
  clearCart,
  getValidatedCheckoutTotals,
} from "@/utils/cartStorage";

const Checkout = () => {
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [postal, setPostal] = useState("");
  const [processing, setProcessing] = useState(false);

  const [cartSummary] = useState(() => getValidatedCheckoutTotals());

  const isValid = useMemo(
    () => /.+@.+\..+/.test(email.trim()) && cartSummary.items.length > 0,
    [email, cartSummary.items.length]
  );

  const handlePay = async () => {
    const trimmedEmail = email.trim();
    if (!/.+@.+\..+/.test(trimmedEmail)) {
      toast.error("Please enter a valid email address.");
      return;
    }

    try {
      setProcessing(true);

      // 1) Recompute & validate all items, prices, and totals against the catalog
      const { items, rejectedCount, subtotal, shipping, total } =
        getValidatedCheckoutTotals();

      if (items.length === 0) {
        toast.error(
          rejectedCount > 0
            ? "Your cart contained invalid items. Please re-add your supplements."
            : "Your cart is empty."
        );
        setProcessing(false);
        return;
      }

      // 2) Attach signed-in user_id when available, or null for guest checkout
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id ?? null;

      // Generate UUID client-side so guest inserts do not require SELECT on orders
      const orderId = crypto.randomUUID();
      const trimmedName = name.trim();
      const trimmedAddress = address.trim();
      const trimmedCity = city.trim();
      const trimmedPostal = postal.trim();

      // 3) Persist order header and items in Supabase
      const { error: orderError } = await supabase.from("orders").insert({
        id: orderId,
        user_id: userId,
        customer_name: trimmedName || null,
        customer_email: trimmedEmail,
        address: trimmedAddress || null,
        city: trimmedCity || null,
        postal_code: trimmedPostal || null,
        subtotal,
        shipping,
        total,
        status: "created",
      });

      if (orderError) {
        console.error("Failed to create order:", orderError);
        toast.error("Unable to place order. Please try again.");
        setProcessing(false);
        return;
      }

      const { error: itemsError } = await supabase.from("order_items").insert(
        items.map((item) => ({
          order_id: orderId,
          product_id: item.id,
          name: item.name,
          quantity: item.quantity,
          price: item.price,
        }))
      );

      if (itemsError) {
        console.error("Failed to save order items:", itemsError);
        toast.error("Failed to save order items. Please try again.");
        setProcessing(false);
        return;
      }

      // 4) Send confirmation email via Supabase Edge Function (primary) or env-configured EmailJS (fallback)
      let emailSent = false;

      try {
        const { data: fnData, error: fnError } = await supabase.functions.invoke(
          "send-order-confirmation",
          {
            body: {
              email: trimmedEmail,
              name: trimmedName || undefined,
              orderId,
              items: items.map((item) => ({
                id: item.id,
                name: item.name,
                quantity: item.quantity,
                price: item.price,
              })),
              total,
            },
          }
        );

        if (!fnError && fnData?.ok) {
          emailSent = true;
        } else if (fnError) {
          console.warn("Edge function send-order-confirmation failed:", fnError);
        }
      } catch (edgeErr: unknown) {
        console.warn("Edge function send-order-confirmation unavailable:", edgeErr);
      }

      if (!emailSent) {
        const itemsList = items
          .map(
            (it) =>
              `${it.name} x ${it.quantity} - $${(it.price * it.quantity).toFixed(2)}`
          )
          .join("\n");

        const formattedAddress = [trimmedAddress, trimmedCity, trimmedPostal]
          .filter(Boolean)
          .join(", ");

        emailSent = await sendOrderConfirmationEmail({
          to_email: trimmedEmail,
          to_name: trimmedName || "Customer",
          order_id: orderId,
          items_list: itemsList,
          subtotal: subtotal.toFixed(2),
          shipping: shipping.toFixed(2),
          total: total.toFixed(2),
          customer_address: formattedAddress || "Not provided",
        });
      }

      // 5) Clear cart only after Supabase persistence succeeds
      clearCart();

      // 6) Navigate to home page with confirmation state
      navigate("/", {
        replace: true,
        state: {
          orderConfirmed: true,
          orderId,
          customerName: trimmedName || undefined,
          emailWarning: !emailSent,
        },
      });
    } catch (e: unknown) {
      console.error("Checkout failed:", e);
      toast.error("Payment failed. Please try again.");
      setProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card/50 backdrop-blur-lg">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <h1 className="text-2xl font-bold bg-gradient-to-r from-primary via-secondary to-accent bg-clip-text text-transparent">
            Checkout
          </h1>
          <Button variant="outline" onClick={() => navigate("/supplements")}>
            Back to Store
          </Button>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8 max-w-4xl">
        {cartSummary.items.length === 0 ? (
          <Card className="p-8 text-center space-y-4">
            <h2 className="text-xl font-semibold">Your cart is empty</h2>
            <p className="text-sm text-muted-foreground">
              Add supplements to your cart before checking out.
            </p>
            <Button
              onClick={() => navigate("/supplements")}
              className="bg-gradient-to-r from-primary to-secondary text-primary-foreground"
            >
              Browse Supplements
            </Button>
          </Card>
        ) : (
          <div className="grid gap-6 md:grid-cols-5">
            <Card className="p-6 space-y-6 md:col-span-3">
              <div>
                <h2 className="text-xl font-semibold">Contact Info</h2>
                <p className="text-sm text-muted-foreground">
                  We’ll email your receipt and order updates.
                </p>
              </div>
              <div className="grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="name">Full Name</Label>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="John Doe"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="email">Email Address</Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="john@example.com"
                  />
                </div>
              </div>

              <Separator />

              <div>
                <h2 className="text-xl font-semibold">Shipping</h2>
              </div>
              <div className="grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="address">Street Address</Label>
                  <Input
                    id="address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="123 Fitness St"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label htmlFor="city">City</Label>
                    <Input
                      id="city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Mumbai"
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="postal">Postal Code</Label>
                    <Input
                      id="postal"
                      value={postal}
                      onChange={(e) => setPostal(e.target.value)}
                      placeholder="400001"
                    />
                  </div>
                </div>
              </div>

              <Separator />

              <div className="flex justify-end">
                <Button
                  disabled={!isValid || processing}
                  onClick={handlePay}
                  className="bg-gradient-to-r from-primary to-secondary text-primary-foreground"
                >
                  {processing
                    ? "Processing…"
                    : `Place Order - $${cartSummary.total.toFixed(2)}`}
                </Button>
              </div>
            </Card>

            <Card className="p-6 space-y-4 md:col-span-2 h-fit">
              <h2 className="text-xl font-semibold">Order Summary</h2>
              <div className="space-y-3">
                {cartSummary.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 text-sm"
                  >
                    <div>
                      <p className="font-medium">{item.name}</p>
                      <p className="text-muted-foreground">Qty: {item.quantity}</p>
                    </div>
                    <span className="font-medium">
                      ${(item.price * item.quantity).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
              <Separator />
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>${cartSummary.subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Shipping</span>
                  <span>
                    {cartSummary.shipping === 0
                      ? "FREE"
                      : `$${cartSummary.shipping.toFixed(2)}`}
                  </span>
                </div>
                <Separator />
                <div className="flex justify-between text-base font-bold">
                  <span>Total</span>
                  <span>${cartSummary.total.toFixed(2)}</span>
                </div>
              </div>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
};

export default Checkout;
