/**
 * Audit logger that can never leak a password.
 *
 * `auditEntry` is the pure layer: builds a structured entry and strips any
 * field whose key smells like a secret. `audit` emits the entry through the
 * shared Cloud Run logger (src/logger.ts) so the service has exactly one
 * logging pathway — Cloud Logging honors the embedded NOTICE severity.
 */
import { logger } from "./logger.js";

const SECRET_KEY = /password|secret|token|credential|api[._-]?key|private[._-]?key|pwd|auth|session|cookie/i;

export interface AuditEntry {
  severity: string;
  component: string;
  action: string;
  ts: string;
  [key: string]: unknown;
}

export function auditEntry(action: string, fields: Record<string, unknown>): AuditEntry {
  const safe = Object.fromEntries(
    Object.entries(fields).filter(([k]) => !SECRET_KEY.test(k))
  );
  // Spread caller fields FIRST so the hardcoded entry fields always win —
  // a caller-supplied `action`/`severity`/`component`/`ts` cannot spoof them.
  return { ...safe, severity: "NOTICE", component: "google-workspace-admin-mcp", action, ts: new Date().toISOString() };
}

export function audit(action: string, fields: Record<string, unknown>): void {
  // Drop the entry's own severity/ts — logger.write() supplies NOTICE + timestamp,
  // keeping the emitted JSON free of duplicate fields.
  const { severity: _severity, ts: _ts, ...entry } = auditEntry(action, fields);
  logger.notice(`audit: ${action}`, entry);
}
