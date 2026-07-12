import { test } from "node:test";
import assert from "node:assert/strict";
import { isUserAllowed } from "../auth.js";

// Mirrors how index.ts builds ALLOWED_USERS from the env var:
// comma-split, trimmed, lowercased entries.
function buildAllowlist(raw: string): Set<string> {
  return new Set(raw.split(",").map((e) => e.trim().toLowerCase()));
}

test("isUserAllowed: null allowlist (unset ALLOWED_USERS) allows any user — domain check only", () => {
  assert.equal(isUserAllowed("admin@example.com", null), true);
  assert.equal(isUserAllowed("anyone@example.com", null), true);
});

test("isUserAllowed: member of the allowlist is allowed", () => {
  const allowed = buildAllowlist("admin@example.com");
  assert.equal(isUserAllowed("admin@example.com", allowed), true);
});

test("isUserAllowed: matching is case-insensitive and whitespace-tolerant", () => {
  const allowed = buildAllowlist(" Admin@EXAMPLE.com , user1@example.com ");
  assert.equal(isUserAllowed("ADMIN@example.com", allowed), true);
  assert.equal(isUserAllowed("  admin@Example.Com  ", allowed), true);
  assert.equal(isUserAllowed("user1@example.com", allowed), true);
});

test("isUserAllowed: non-member is rejected even with a valid @example.com domain", () => {
  const allowed = buildAllowlist("admin@example.com");
  assert.equal(isUserAllowed("user7@example.com", allowed), false);
  assert.equal(isUserAllowed("attacker@example.com", allowed), false);
});

test("isUserAllowed: empty-string email is rejected when an allowlist is set", () => {
  const allowed = buildAllowlist("admin@example.com");
  assert.equal(isUserAllowed("", allowed), false);
});
