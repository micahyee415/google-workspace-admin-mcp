/**
 * Welcome email for new hires, sent from the configured IT sender address to
 * the hire's personal address with their company login + temporary password.
 *
 * Returns the full RFC822 message base64url-encoded — the exact shape the
 * Gmail API `users.messages.send` `raw` field expects.
 *
 * Branding is env-driven (read lazily so deploy-time changes are honored):
 *   COMPANY_NAME     — display name used in the copy (default "Example Corp")
 *   CREDENTIALS_FROM — From: address (default it@<ALLOWED_DOMAIN>). If this is
 *                      a group alias rather than the impersonated mailbox, a
 *                      Gmail send-as alias must exist on GWS_ADMIN_SUBJECT —
 *                      see the README. Keep both values pure ASCII: headers
 *                      are not RFC 2047 encoded.
 */
import { allowedDomain } from "./guards.js";

// Both values are interpolated into RFC822 headers — refuse CR/LF outright
// (defense in depth; these are operator-set env, not request input).
function headerSafe(name: string, value: string): string {
  if (/[\r\n]/.test(value)) throw new Error(`Refused: ${name} contains CR/LF`);
  return value;
}

function companyName(): string {
  return headerSafe("COMPANY_NAME", process.env.COMPANY_NAME ?? "Example Corp");
}

function fromAddress(): string {
  return headerSafe("CREDENTIALS_FROM", process.env.CREDENTIALS_FROM ?? `it@${allowedDomain()}`);
}

export function buildWelcomeEmail(p: {
  to: string; companyEmail: string; firstName: string; password: string;
}): string {
  const company = companyName();
  const body = [
    `Hi ${p.firstName},`,
    ``,
    `Welcome to ${company}! Your company account is ready for your first day.`,
    ``,
    `  Sign in at: https://mail.google.com`,
    `  Email:      ${p.companyEmail}`,
    `  Temporary password: ${p.password}`,
    ``,
    `On first sign-in you will be required to choose a new password.`,
    `Please also enroll in 2-step verification when prompted.`,
    ``,
    `Questions? Just reply to this email and ${company} IT will help.`,
    ``,
    `— ${company} IT`,
  ].join("\r\n");
  const msg = [
    `From: ${company} IT <${fromAddress()}>`,
    `To: ${p.to}`,
    // Headers must stay pure ASCII (no RFC 2047 encoding here) — a literal
    // em-dash mojibakes in Gmail. The UTF-8 charset only covers the body.
    `Subject: Your ${company} account is ready - first-day login info`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset=utf-8`,
    ``,
    body,
  ].join("\r\n");
  return Buffer.from(msg).toString("base64url");
}
