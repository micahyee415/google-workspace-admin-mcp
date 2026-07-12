/**
 * Keyless domain-wide delegation (DWD) client for Google Workspace Admin SDK.
 *
 * Keyless DWD token minting. The Cloud Run service account self-signs a
 * DWD JWT via IAM Credentials `signJwt` (no SA key on disk), exchanges it for
 * a scoped access token impersonating a limited admin, and builds Admin SDK
 * clients from that token.
 *
 * Adaptations from the donor:
 *   - `createKeylessMinter` takes an explicit `scopes` param so callers mint
 *     per-scope tokens (directory vs gmail) instead of one global scope set.
 *   - No dependency on a config module — scopes are passed in by the caller.
 *   - Reports client removed; a Gmail builder added (this server needs the
 *     Directory API for create/check and gmail.send for the welcome email).
 */

import { GoogleAuth, OAuth2Client } from "google-auth-library";
import { google, admin_directory_v1, gmail_v1 } from "googleapis";

export interface DwdClaims {
  iss: string;
  sub: string;
  scope: string;
  aud: string;
  iat: number;
  exp: number;
}

/** Pure: assemble the DWD JWT claim set the SA will self-sign. */
export function buildDwdClaims(
  saEmail: string,
  subject: string,
  nowSeconds: number,
  scopes: string[],
): DwdClaims {
  return {
    iss: saEmail,
    sub: subject,
    scope: scopes.join(" "),
    aud: "https://oauth2.googleapis.com/token",
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
}

export interface AdminClients {
  directory: admin_directory_v1.Admin;
}

/** Build Admin SDK clients from an already-minted DWD access token (no network here). */
export function buildAdminClientsWithToken(accessToken: string): AdminClients {
  const auth = new OAuth2Client();
  auth.setCredentials({ access_token: accessToken });
  return {
    directory: google.admin({ version: "directory_v1", auth }),
  };
}

/** Build a Gmail client from an already-minted DWD access token (no network here). */
export function buildGmailClientWithToken(accessToken: string): gmail_v1.Gmail {
  const auth = new OAuth2Client();
  auth.setCredentials({ access_token: accessToken });
  return google.gmail({ version: "v1", auth });
}

export type AccessTokenMinter = () => Promise<string>;

/**
 * Keyless minter: uses ADC (on Cloud Run = the SA itself) to call IAM Credentials
 * `signJwt` as the SA, then exchanges the signed JWT for a DWD-scoped access token.
 * No service-account key is ever held.
 */
export function createKeylessMinter(
  saEmail: string,
  subject: string,
  scopes: string[],
): AccessTokenMinter {
  const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  return async () => {
    const iam = google.iamcredentials({ version: "v1", auth });
    const claims = buildDwdClaims(saEmail, subject, Math.floor(Date.now() / 1000), scopes);
    const signed = await iam.projects.serviceAccounts.signJwt(
      {
        name: `projects/-/serviceAccounts/${saEmail}`,
        requestBody: { payload: JSON.stringify(claims) },
      },
      // gaxios request option — fail in 10s instead of hanging the MCP request
      { timeout: 10_000 },
    );
    const assertion = signed.data.signedJwt;
    if (!assertion) throw new Error("signJwt returned no signedJwt");
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
      // 10s timeout — never let a slow token exchange hang the MCP request
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // Truncate + strip newlines so a failed-exchange body can never propagate the
      // short-lived `assertion` JWT (replayable for ~60s) back to the MCP caller.
      const body = (await res.text()).slice(0, 200).replace(/[\r\n]+/g, " ");
      throw new Error(`DWD token exchange failed: ${res.status} — ${body}`);
    }
    const json = (await res.json()) as { access_token?: string };
    if (!json.access_token) throw new Error("DWD token exchange returned no access_token");
    return json.access_token;
  };
}
