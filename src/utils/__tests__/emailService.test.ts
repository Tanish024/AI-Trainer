import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockEmailSend } = vi.hoisted(() => ({
  mockEmailSend: vi.fn(),
}));

vi.mock("@emailjs/browser", () => ({
  default: {
    send: mockEmailSend,
  },
}));

describe("emailService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubEnv("VITE_EMAILJS_SERVICE_ID", "service_test");
    vi.stubEnv("VITE_EMAILJS_WELCOME_TEMPLATE_ID", "template_test");
    vi.stubEnv("VITE_EMAILJS_PUBLIC_KEY", "public_test");
    mockEmailSend.mockResolvedValue({ status: 200, text: "OK" });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("exits early without calling emailjs.send when recipient email is malformed or empty", async () => {
    const { sendDelayedWelcomeEmail } = await import("@/utils/emailService");

    sendDelayedWelcomeEmail({ to_email: "invalid-email", user_name: "Alex" }, 50);
    sendDelayedWelcomeEmail({ to_email: "   ", user_name: "Alex" }, 50);

    await vi.advanceTimersByTimeAsync(200);
    expect(mockEmailSend).not.toHaveBeenCalled();
  });

  it("sends delayed welcome email with trimmed address when valid and supports cancellation", async () => {
    const { sendDelayedWelcomeEmail } = await import("@/utils/emailService");

    const cancel = sendDelayedWelcomeEmail(
      { to_email: "  alex@example.com ", user_name: "Alex" },
      100
    );
    cancel();
    await vi.advanceTimersByTimeAsync(150);
    expect(mockEmailSend).not.toHaveBeenCalled();

    sendDelayedWelcomeEmail({ to_email: "  alex@example.com ", user_name: "Alex" }, 100);
    await vi.advanceTimersByTimeAsync(100);

    expect(mockEmailSend).toHaveBeenCalledTimes(1);
    expect(mockEmailSend).toHaveBeenCalledWith(
      "service_test",
      "template_test",
      {
        to_email: "alex@example.com",
        user_name: "Alex",
      },
      "public_test"
    );
  });
});
