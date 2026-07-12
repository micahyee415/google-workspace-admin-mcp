/**
 * The three create-only tools. Security invariants enforced here:
 *   - Passwords are generated server-side and NEVER appear in any return
 *     value or log line (audit() additionally strips secret-named keys).
 *   - OU is fixed to TARGET_OU (env-configurable, default /Employees) — callers cannot choose.
 *   - Only company-domain addresses (assertCompanyEmail) on every entry point.
 *   - DAILY_CREATE_CAP (3) enforced before any insert.
 *   - Never-reuse rule: availability requires the address to be free in BOTH
 *     Google Workspace AND full Slack history (Slack keeps deactivated
 *     members forever; GWS frees addresses ~20 days after deletion). The
 *     Slack check FAILS CLOSED — no token / any lookup error = refuse.
 *   - No suspend/delete/update surface beyond the password reset inside
 *     sendCredentialsEmail.
 *
 * Deps are injectable for tests; production callers omit them and the
 * env-wired factories in clients.ts mint fresh narrowly-scoped clients.
 */
import type { admin_directory_v1, gmail_v1 } from "googleapis";
import { directoryClient, gmailClient } from "./clients.js";
import { createSlackLookup, type SlackEmailStatus, type SlackLookup } from "./slackCheck.js";
import { generateTempPassword } from "./tempPassword.js";
import { buildWelcomeEmail } from "./email-template.js";
import { assertCompanyEmail, assertPersonalEmail, countCreatedToday, targetOu, DAILY_CREATE_CAP } from "./guards.js";
import { audit } from "./audit.js";

type Deps = { admin?: admin_directory_v1.Admin; gmail?: gmail_v1.Gmail; slackLookup?: SlackLookup };

async function adminOf(d: Deps) { return d.admin ?? (await directoryClient()); }
async function gmailOf(d: Deps) { return d.gmail ?? (await gmailClient()); }

// FAIL CLOSED: without a Slack token there is no way to verify whether an
// address was ever used (deactivated members) — refuse rather than vouch.
function slackLookupOf(d: Deps): SlackLookup {
  if (d.slackLookup) return d.slackLookup;
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) {
    throw new Error(
      "Refused: SLACK_BOT_TOKEN not configured — cannot verify Slack email history (never-reuse rule)"
    );
  }
  return createSlackLookup(token);
}

export interface EmailAvailability {
  email: string;
  available: boolean;
  gws: { taken: boolean; suspended?: boolean };
  slack: SlackEmailStatus;
}

export async function checkEmailAvailability(candidates: string[], deps: Deps = {}) {
  const admin = await adminOf(deps);
  const slackLookup = slackLookupOf(deps);
  const out: EmailAvailability[] = [];
  for (const email of candidates) {
    assertCompanyEmail(email);
    let gws: EmailAvailability["gws"];
    try {
      // users.get resolves primary addresses AND aliases — both block reuse.
      const { data } = await admin.users.get({ userKey: email });
      gws = { taken: true, suspended: data.suspended ?? false };
    } catch (e: any) {
      if (e?.code === 404 || e?.response?.status === 404) gws = { taken: false };
      else throw e;
    }
    // Slack history check — throws (fail closed) on any non-definitive answer.
    const slack = await slackLookup(email);
    out.push({ email, available: !gws.taken && slack === "free", gws, slack });
  }
  audit("check_email_availability", { candidates, results: out });
  return out;
}

export async function createUser(
  input: { firstName: string; lastName: string; email: string; personalEmail: string; startDate: string },
  deps: Deps = {}
) {
  assertCompanyEmail(input.email);
  assertPersonalEmail(input.personalEmail);
  const admin = await adminOf(deps);

  // Single-page maxResults:500 is fine at ~200 users; revisit (add pagination)
  // before the org approaches 500 — beyond that the cap count under-reads.
  const { data: list } = await admin.users.list({ customer: "my_customer", maxResults: 500 });
  if (countCreatedToday(list.users ?? []) >= DAILY_CREATE_CAP) {
    throw new Error(`Refused: daily create cap (${DAILY_CREATE_CAP}) reached — retry tomorrow or create manually`);
  }

  const [check] = await checkEmailAvailability([input.email], { admin, slackLookup: deps.slackLookup });
  if (!check.available) {
    // Distinguish the two refusal causes: a live GWS collision vs an address
    // burned in Slack history (never-reuse rule).
    if (check.gws.taken) throw new Error(`Refused: ${input.email} already exists in Google Workspace`);
    throw new Error(
      `Refused: ${input.email} was previously used (Slack: ${check.slack} member) — never reuse addresses`
    );
  }

  const password = generateTempPassword(); // local only — never returned, never logged
  const { data: created } = await admin.users.insert({
    requestBody: {
      primaryEmail: input.email,
      name: { givenName: input.firstName, familyName: input.lastName },
      password,
      changePasswordAtNextLogin: true,
      orgUnitPath: targetOu(),
      recoveryEmail: input.personalEmail,
    },
  });
  audit("create_user", { email: input.email, ou: created.orgUnitPath, startDate: input.startDate });
  return {
    created: true, email: created.primaryEmail, orgUnitPath: created.orgUnitPath,
    changePasswordAtNextLogin: true,
    note: "Temporary password was generated server-side and is not retrievable. Use send_credentials_email at T-1.",
  };
}

export async function sendCredentialsEmail(
  input: { email: string; personalEmail: string },
  deps: Deps = {}
) {
  assertCompanyEmail(input.email);
  assertPersonalEmail(input.personalEmail);
  const admin = await adminOf(deps);
  const { data: user } = await admin.users.get({ userKey: input.email }); // 404 → throws
  if (user.suspended) throw new Error(`Refused: ${input.email} is suspended`);

  const password = generateTempPassword();
  await admin.users.update({
    userKey: input.email,
    requestBody: { password, changePasswordAtNextLogin: true },
  });

  const gmail = await gmailOf(deps);
  try {
    await gmail.users.messages.send({
      userId: "me",
      requestBody: {
        raw: buildWelcomeEmail({
          to: input.personalEmail, companyEmail: input.email,
          firstName: user.name?.givenName ?? "there", password,
        }),
      },
    });
  } catch (e) {
    // Partial-failure state: the password update above already succeeded, so a
    // bare Gmail error would hide that the account now has an unknown password.
    throw new Error(
      `Credentials email FAILED to send to ${input.personalEmail}, but the password was already reset — ` +
      `${input.email} now has an unknown temp password. Re-run send_credentials_email to reset+resend, ` +
      `or set a temp password in the Admin console. Underlying error: ${String(e)}`
    );
  }
  audit("send_credentials_email", { email: input.email, personalEmail: input.personalEmail });
  return { sent: true, companyEmail: input.email, to: input.personalEmail };
}
