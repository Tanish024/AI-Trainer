import emailjs from '@emailjs/browser';

const rawDelay = import.meta.env.VITE_WELCOME_EMAIL_DELAY_MS;
const parsedDelay = rawDelay !== undefined && rawDelay !== '' ? Number(rawDelay) : NaN;

// EmailJS Configuration (strictly sourced from Vite env vars)
const EMAILJS_CONFIG = {
  serviceId: import.meta.env.VITE_EMAILJS_SERVICE_ID || '',
  templateId: import.meta.env.VITE_EMAILJS_WELCOME_TEMPLATE_ID || '',
  orderTemplateId: import.meta.env.VITE_EMAILJS_ORDER_TEMPLATE_ID || '',
  publicKey: import.meta.env.VITE_EMAILJS_PUBLIC_KEY || '',
  delayMs: Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 30000, // 30 seconds default
};

/**
 * Validates EmailJS configuration for welcome emails
 * @returns true if configuration is complete, false otherwise
 */
export const validateEmailConfig = (): boolean => {
  if (!EMAILJS_CONFIG.serviceId || !EMAILJS_CONFIG.templateId || !EMAILJS_CONFIG.publicKey) {
    console.warn('EmailJS configuration incomplete. Welcome emails will not be sent.');
    return false;
  }
  return true;
};

export interface WelcomeEmailParams {
  to_email: string;
  user_name: string;
}

export interface OrderConfirmationEmailParams {
  to_email: string;
  to_name: string;
  order_id: string;
  items_list: string;
  subtotal: string;
  shipping: string;
  total: string;
  customer_address: string;
}

/**
 * Sends a delayed welcome email to a newly registered user
 * @param params - Email parameters including recipient email and user name
 * @param delayMs - Delay in milliseconds before sending (default: 30000ms / 30 seconds)
 */
export const sendDelayedWelcomeEmail = (
  params: WelcomeEmailParams,
  delayMs: number = EMAILJS_CONFIG.delayMs
): (() => void) => {
  if (!validateEmailConfig()) {
    return () => {};
  }

  const safeDelay = Number.isFinite(delayMs) && delayMs >= 0 ? delayMs : 30000;
  const timer = setTimeout(() => {
    emailjs
      .send(
        EMAILJS_CONFIG.serviceId,
        EMAILJS_CONFIG.templateId,
        {
          to_email: params.to_email,
          user_name: params.user_name,
        },
        EMAILJS_CONFIG.publicKey
      )
      .then((response) => {
        console.log('Welcome email sent successfully!', response.status, response.text);
      })
      .catch((error) => {
        console.error('Failed to send welcome email:', error);
      });
  }, safeDelay);

  return () => clearTimeout(timer);
};

/**
 * Optional EmailJS fallback for order confirmation emails when configured in env vars.
 * Returns true if sent, false if unconfigured or sending failed.
 */
export const sendOrderConfirmationEmail = async (
  params: OrderConfirmationEmailParams
): Promise<boolean> => {
  if (
    !EMAILJS_CONFIG.serviceId ||
    !EMAILJS_CONFIG.orderTemplateId ||
    !EMAILJS_CONFIG.publicKey
  ) {
    return false;
  }

  try {
    await emailjs.send(
      EMAILJS_CONFIG.serviceId,
      EMAILJS_CONFIG.orderTemplateId,
      {
        to_email: params.to_email,
        user_email: params.to_email,
        to_name: params.to_name,
        from_name: 'AI Fitness Coach',
        order_id: params.order_id,
        items_list: params.items_list,
        subtotal: params.subtotal,
        shipping: params.shipping,
        total: params.total,
        customer_address: params.customer_address,
        reply_to: params.to_email,
      },
      EMAILJS_CONFIG.publicKey
    );
    return true;
  } catch (error) {
    console.error('EmailJS order confirmation failed:', error);
    return false;
  }
};
