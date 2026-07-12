import { test } from "node:test";
import assert from "node:assert/strict";
import type { OAuth2Client } from "google-auth-library";
import { buildAdminClientsWithToken, buildGmailClientWithToken } from "../googleClient.js";
import { DIRECTORY_SCOPES, GMAIL_SCOPES } from "../clients.js";

test("buildGmailClientWithToken returns a gmail client wired with the token", () => {
  const gmail = buildGmailClientWithToken("test-token-abc");
  // The googleapis client carries its auth in context._options — same place the
  // directory builder puts it. Verify the OAuth2Client holds exactly our token.
  const auth = gmail.context._options.auth as OAuth2Client;
  assert.equal(auth.credentials.access_token, "test-token-abc");
  // And it is actually a Gmail surface (send endpoint present).
  assert.equal(typeof gmail.users.messages.send, "function");
});

test("directory builder wires the token the same way (parity check)", () => {
  const { directory } = buildAdminClientsWithToken("dir-token-xyz");
  const auth = directory.context._options.auth as OAuth2Client;
  assert.equal(auth.credentials.access_token, "dir-token-xyz");
  assert.equal(typeof directory.users.insert, "function");
});

test("scope constants are exactly admin.directory.user and gmail.send — nothing broader", () => {
  assert.deepEqual(DIRECTORY_SCOPES, ["https://www.googleapis.com/auth/admin.directory.user"]);
  assert.deepEqual(GMAIL_SCOPES, ["https://www.googleapis.com/auth/gmail.send"]);
});
