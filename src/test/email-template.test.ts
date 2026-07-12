import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWelcomeEmail } from "../email-template.js";

function decode(raw: string): string {
  return Buffer.from(raw, "base64url").toString("utf8");
}

test("builds an RFC822 message from the IT sender with creds and forced-change notice", () => {
  const msg = decode(buildWelcomeEmail({
    to: "jane.personal@gmail.com", companyEmail: "jane@example.com",
    firstName: "Jane", password: "Xy3!example#pass^men",
  }));
  assert.match(msg, /^From: Example Corp IT <it@example\.com>\r\n/);
  assert.match(msg, /To: jane\.personal@gmail\.com/);
  assert.match(msg, /Subject: Your Example Corp account is ready - first-day login info/);
  // Headers (everything before the blank line) must be pure ASCII.
  const headers = msg.split("\r\n\r\n")[0];
  for (const ch of headers) assert.ok(ch.charCodeAt(0) < 128, `non-ASCII header char: ${ch}`);
  assert.match(msg, /jane@example\.com/);
  assert.match(msg, /Xy3!example#pass\^men/);
  assert.match(msg, /required to choose a new password/i);
});

test("honors COMPANY_NAME and CREDENTIALS_FROM overrides", () => {
  process.env.COMPANY_NAME = "Acme";
  process.env.CREDENTIALS_FROM = "helpdesk@acme.io";
  try {
    const msg = decode(buildWelcomeEmail({
      to: "j@gmail.com", companyEmail: "jane@acme.io", firstName: "Jane", password: "p",
    }));
    assert.match(msg, /^From: Acme IT <helpdesk@acme\.io>\r\n/);
    assert.match(msg, /Welcome to Acme!/);
    assert.match(msg, /Subject: Your Acme account is ready - first-day login info/);
  } finally {
    delete process.env.COMPANY_NAME;
    delete process.env.CREDENTIALS_FROM;
  }
});
