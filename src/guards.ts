/**
 * Pure guard layer for the create-only tools:
 *  - assertCompanyEmail: hard domain check — exact @<ALLOWED_DOMAIN>, lowercase
 *    dotted local parts only (firstname / first.last contractor form). Rejects
 *    subdomains and lookalike domains (e.g. example.com.evil.co).
 *  - assertPersonalEmail: shape + CRLF check on the hire's personal address
 *    before it can reach an RFC822 header (header-injection guard).
 *  - countCreatedToday: counts directory users created today (UTC) so the
 *    DAILY_CREATE_CAP can be enforced before any create call.
 *
 * Env is read lazily so test-time or deploy-time changes are honored.
 */

export const DAILY_CREATE_CAP = 3;

export function targetOu(): string {
  return process.env.TARGET_OU ?? "/Employees";
}

export function allowedDomain(): string {
  return (process.env.ALLOWED_DOMAIN ?? "example.com").toLowerCase();
}

// Escape ALL regex metacharacters, not just dots — an ALLOWED_DOMAIN containing
// `|`, `(`, `*`, etc. (typo or misguided multi-domain attempt) must never
// broaden the pattern beyond the exact literal domain.
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function assertCompanyEmail(email: string): void {
  const domain = escapeRegExp(allowedDomain());
  if (!new RegExp(`^[a-z0-9]+(\\.[a-z0-9]+)*@${domain}$`).test(email)) {
    throw new Error(`Refused: "${email}" is not a valid @${allowedDomain()} address`);
  }
}

// Reject CRLF (header injection) and junk before an address reaches an RFC822 header.
export function assertPersonalEmail(email: string): void {
  if (/[\r\n]/.test(email)) throw new Error("Refused: invalid characters in personal email");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(`Refused: "${email}" is not a valid email address`);
  }
}

export function countCreatedToday(
  users: Array<{ creationTime?: string | null }>,
  now = new Date()
): number {
  const today = now.toISOString().slice(0, 10);
  return users.filter((u) => (u.creationTime ?? "").startsWith(today)).length;
}
