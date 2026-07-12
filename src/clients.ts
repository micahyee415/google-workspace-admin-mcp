/**
 * Env-wired DWD client factories — the only place tool code gets Google clients.
 *
 * Each factory mints a fresh, narrowly-scoped access token per call:
 *   - directoryClient() → admin.directory.user only
 *   - gmailClient()     → gmail.send only
 *
 * Env is read lazily inside each factory (not at module load) so test-time or
 * deploy-time env changes are honored without re-importing the module. Tokens
 * are short-lived (1h) and never cached here — Cloud Run instances are
 * ephemeral and the per-call signJwt round-trip is cheap relative to the
 * human-paced create/send workflow. If call volume ever grows beyond
 * human-paced, the ceiling is the IAM Credentials signJwt quota
 * (~3000 req/min/project) — add token caching before approaching it.
 */
import {
  createKeylessMinter,
  buildAdminClientsWithToken,
  buildGmailClientWithToken,
} from "./googleClient.js";
import type { admin_directory_v1, gmail_v1 } from "googleapis";

// Exactly these two scopes — nothing broader. The DWD grant in the Admin
// console must match this list verbatim (least privilege).
export const DIRECTORY_SCOPES = ["https://www.googleapis.com/auth/admin.directory.user"];
export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.send"];

function dwdSa(): string {
  return (
    process.env.DWD_SERVICE_ACCOUNT ??
    "dwd-sa@your-gcp-project.iam.gserviceaccount.com"
  );
}

function adminSubject(): string {
  return process.env.GWS_ADMIN_SUBJECT ?? "admin@example.com";
}

export async function directoryClient(): Promise<admin_directory_v1.Admin> {
  const mint = createKeylessMinter(dwdSa(), adminSubject(), DIRECTORY_SCOPES);
  return buildAdminClientsWithToken(await mint()).directory;
}

// SEND-AS DEPENDENCY — do not "fix" this by impersonating the IT group
// address: a Google GROUP is not a mailbox, and DWD cannot impersonate a
// group. The design is: impersonate GWS_ADMIN_SUBJECT and rely on a
// "Send mail as" alias for CREDENTIALS_FROM registered on that mailbox
// (provisioned via GAM or Gmail settings — see README). Without the send-as
// alias, Gmail silently rewrites From: back to the impersonated subject.
export async function gmailClient(): Promise<gmail_v1.Gmail> {
  const mint = createKeylessMinter(dwdSa(), adminSubject(), GMAIL_SCOPES);
  return buildGmailClientWithToken(await mint());
}
