import { test } from "node:test";
import assert from "node:assert/strict";
import { auditEntry } from "../audit.js";

test("builds structured entries with action + component", () => {
  const e = auditEntry("create_user", { email: "jdoe@example.com" });
  assert.equal(e.action, "create_user");
  assert.equal(e.component, "google-workspace-admin-mcp");
  assert.equal(e.email, "jdoe@example.com");
  assert.ok(e.ts);
});

test("caller fields cannot spoof the hardcoded entry fields", () => {
  const e = auditEntry("real", { action: "spoofed" });
  assert.equal(e.action, "real");
});

test("strips any field whose key smells like a secret", () => {
  const e = auditEntry("create_user", { email: "x@example.com", password: "p", tempPassword: "p2", token: "t" });
  assert.equal("password" in e, false);
  assert.equal("tempPassword" in e, false);
  assert.equal("token" in e, false);
});
