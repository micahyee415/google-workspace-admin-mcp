import { test } from "node:test";
import assert from "node:assert/strict";
import { checkEmailAvailability, createUser, sendCredentialsEmail } from "../tools.js";

// Captured once at module load — removes intra-test clock skew in the cap fake
// (a midnight-UTC rollover between list() calls could otherwise flake the count).
const FAKE_NOW_ISO = new Date().toISOString();

// Default Slack stub: every address reads "free" so GWS-only scenarios are
// unaffected. Override per-test to simulate active/deactivated members.
function fakeSlack(statuses: Record<string, "active" | "deactivated" | "free"> = {}) {
  const looked: string[] = [];
  const slackLookup = async (email: string) => {
    looked.push(email);
    return statuses[email] ?? ("free" as const);
  };
  return { slackLookup, looked };
}

function fakeAdmin(existing: Record<string, { suspended?: boolean }>, createdToday = 0) {
  const inserted: any[] = [];
  const updated: any[] = [];
  const users = {
    async get({ userKey }: any) {
      if (existing[userKey]) return { data: { primaryEmail: userKey, ...existing[userKey], name: { givenName: "Jane" } } };
      const err: any = new Error("Not found"); err.code = 404; throw err;
    },
    async list() {
      return { data: { users: Array.from({ length: createdToday }, () => ({ creationTime: FAKE_NOW_ISO })) } };
    },
    async insert({ requestBody }: any) { inserted.push(requestBody); return { data: { primaryEmail: requestBody.primaryEmail, orgUnitPath: requestBody.orgUnitPath } }; },
    async update({ userKey, requestBody }: any) { updated.push({ userKey, requestBody }); return { data: {} }; },
  };
  return { admin: { users } as any, inserted, updated };
}
function fakeGmail() {
  const sent: any[] = [];
  return { gmail: { users: { messages: { async send(m: any) { sent.push(m); return { data: { id: "m1" } }; } } } } as any, sent };
}

test("reports taken vs available with gws + slack detail", async () => {
  const { admin } = fakeAdmin({ "user5@example.com": {} });
  const { slackLookup } = fakeSlack();
  const r = await checkEmailAvailability(["user5@example.com", "jdoe@example.com"], { admin, slackLookup });
  assert.deepEqual(r, [
    { email: "user5@example.com", available: false, gws: { taken: true, suspended: false }, slack: "free" },
    { email: "jdoe@example.com", available: true, gws: { taken: false }, slack: "free" },
  ]);
});

test("rejects non-company-domain candidates", async () => {
  const { admin } = fakeAdmin({});
  const { slackLookup } = fakeSlack();
  await assert.rejects(checkEmailAvailability(["jane@gmail.com"], { admin, slackLookup }), /Refused/);
});

test("GWS-free but Slack-deactivated address is NOT available (never-reuse)", async () => {
  const { admin } = fakeAdmin({});
  const { slackLookup } = fakeSlack({ "user5@example.com": "deactivated" });
  const [r] = await checkEmailAvailability(["user5@example.com"], { admin, slackLookup });
  assert.deepEqual(r, {
    email: "user5@example.com", available: false, gws: { taken: false }, slack: "deactivated",
  });
});

test("fails closed when the Slack lookup throws", async () => {
  const { admin } = fakeAdmin({});
  const slackLookup = async () => { throw new Error("Slack lookup failed: ratelimited"); };
  await assert.rejects(
    checkEmailAvailability(["user5@example.com"], { admin, slackLookup }),
    /Slack lookup failed/
  );
});

test("fails closed when SLACK_BOT_TOKEN is unset and no slackLookup dep is injected", async () => {
  const saved = process.env.SLACK_BOT_TOKEN;
  delete process.env.SLACK_BOT_TOKEN;
  try {
    const { admin } = fakeAdmin({});
    await assert.rejects(checkEmailAvailability(["user5@example.com"], { admin }), /SLACK_BOT_TOKEN/);
  } finally {
    if (saved !== undefined) process.env.SLACK_BOT_TOKEN = saved;
  }
});

const HIRE = { firstName: "Jane", lastName: "Doe", email: "user5@example.com", personalEmail: "j@gmail.com", startDate: "2026-07-21" };

test("creates with forced OU, change-at-next-login, recovery email; never returns password", async () => {
  const { admin, inserted } = fakeAdmin({});
  const { slackLookup } = fakeSlack();
  const r = await createUser(HIRE, { admin, slackLookup });
  assert.equal(inserted[0].orgUnitPath, "/Employees");
  assert.equal(inserted[0].changePasswordAtNextLogin, true);
  assert.equal(inserted[0].recoveryEmail, "j@gmail.com");
  assert.equal(inserted[0].password.length, 20);
  assert.equal(JSON.stringify(r).includes(inserted[0].password), false);
});

test("refuses existing address and daily cap", async () => {
  const { slackLookup } = fakeSlack();
  const taken = fakeAdmin({ "user5@example.com": {} });
  await assert.rejects(createUser(HIRE, { admin: taken.admin, slackLookup }), /already exists/);
  const capped = fakeAdmin({}, 3);
  await assert.rejects(createUser(HIRE, { admin: capped.admin, slackLookup }), /daily create cap/);
});

test("refuses a GWS-free address previously used in Slack; nothing inserted", async () => {
  const { admin, inserted } = fakeAdmin({});
  const { slackLookup } = fakeSlack({ "user5@example.com": "deactivated" });
  await assert.rejects(createUser(HIRE, { admin, slackLookup }), /previously used/);
  assert.equal(inserted.length, 0);
});

test("resets password then emails personal address; password absent from result", async () => {
  const { admin, updated } = fakeAdmin({ "user5@example.com": {} });
  const { gmail, sent } = fakeGmail();
  const r = await sendCredentialsEmail({ email: "user5@example.com", personalEmail: "j@gmail.com" }, { admin, gmail });
  assert.equal(updated[0].requestBody.changePasswordAtNextLogin, true);
  const rfc = Buffer.from(sent[0].requestBody.raw, "base64url").toString("utf8");
  assert.ok(rfc.includes(updated[0].requestBody.password));
  assert.equal(JSON.stringify(r).includes(updated[0].requestBody.password), false);
});

test("rejects CRLF personal email before any password update happens", async () => {
  const { admin, updated } = fakeAdmin({ "user5@example.com": {} });
  const { gmail } = fakeGmail();
  await assert.rejects(
    sendCredentialsEmail(
      { email: "user5@example.com", personalEmail: "real@gmail.com\r\nBcc: attacker@evil.com" },
      { admin, gmail }
    ),
    /Refused/
  );
  // The guard must fire before the password reset — no update may have run.
  assert.equal(updated.length, 0);
});

test("send failure surfaces the already-reset partial-failure state", async () => {
  const { admin } = fakeAdmin({ "user5@example.com": {} });
  const gmail = { users: { messages: { async send() { throw new Error("boom 500"); } } } } as any;
  await assert.rejects(
    sendCredentialsEmail({ email: "user5@example.com", personalEmail: "j@gmail.com" }, { admin, gmail }),
    (e: any) => /already reset/.test(e.message) && e.message.includes("user5@example.com")
  );
});

test("refuses missing or suspended accounts", async () => {
  const none = fakeAdmin({});
  const { gmail } = fakeGmail();
  await assert.rejects(sendCredentialsEmail({ email: "ghost@example.com", personalEmail: "x@y.com" }, { admin: none.admin, gmail }));
  const susp = fakeAdmin({ "user5@example.com": { suspended: true } });
  await assert.rejects(sendCredentialsEmail({ email: "user5@example.com", personalEmail: "x@y.com" }, { admin: susp.admin, gmail }), /suspended/);
});
