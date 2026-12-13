import emailjs from '@emailjs/browser';

const rawDelay = import.meta.env.VITE_WELCOME_EMAIL_DELAY_MS;
const parsedDelay = rawDelay !== undefined && rawDelay !== '' ? Number(rawDelay) : NaN;

// EmailJS Configuration (strictly sourced from Vite env vars)
const EMAILJS_CONFIG = {
  serviceId: import.meta.env.VITE_EMAILJS_SERVICE_ID || '',
  templateId: import.meta.env.VITE_EMAILJS_WELCOME_TEMPLATE_ID || '',
  publicKey: import.meta.env.VITE_EMAILJS_PUBLIC_KEY || '',
  delayMs: Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 30000, // 30 seconds default
};

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validates EmailJS configuration for welcome emails
 * @returns true if configuration is complete, false otherwise
 */
export const validateEmailConfig = (): boolean => {
  if (!EMAILJS_CONFIG.serviceId || !EMAILJS_CONFIG.templateId || !EMAILJS_CONFIG.publicKey) {
    if (import.meta.env.DEV) {
      console.warn('EmailJS configuration incomplete. Welcome emails will not be sent.');
    }
    return false;
  }
  return true;
};

export interface WelcomeEmailParams {
  to_email: string;
  user_name: string;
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
  const trimmedEmail = params.to_email?.trim() ?? '';
  if (!SIMPLE_EMAIL_REGEX.test(trimmedEmail)) {
    return () => {};
  }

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
          to_email: trimmedEmail,
          user_name: params.user_name,
        },
        EMAILJS_CONFIG.publicKey
      )
      .then((response) => {
        if (import.meta.env.DEV) {
          console.log('Welcome email sent successfully!', response.status, response.text);
        }
      })
      .catch((error) => {
        console.error('Failed to send welcome email:', error);
      });
  }, safeDelay);

  return () => clearTimeout(timer);
};
