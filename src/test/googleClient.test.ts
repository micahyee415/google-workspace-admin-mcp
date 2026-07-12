import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDwdClaims } from "../googleClient.js";

// Scopes are now passed explicitly by callers (per-scope minting: directory vs gmail) —
// the donor's global SCOPES constant from config.ts no longer exists.
const SCOPES = ["https://www.googleapis.com/auth/admin.directory.user"];

test("buildDwdClaims assembles iss/sub/scope/aud and a 1-hour expiry window", () => {
  const now = 1_700_000_000;
  const claims = buildDwdClaims(
    "run-sa@your-gcp-project.iam.gserviceaccount.com",
    "user2@example.com",
    now,
    SCOPES,
  );
  assert.equal(claims.iss, "run-sa@your-gcp-project.iam.gserviceaccount.com");
  assert.equal(claims.sub, "user2@example.com");
  assert.equal(claims.scope, SCOPES.join(" "));
  assert.equal(claims.aud, "https://oauth2.googleapis.com/token");
  assert.equal(claims.iat, now);
  assert.equal(claims.exp, now + 3600);
});

test("buildDwdClaims joins multiple scopes with spaces", () => {
  const scopes = [
    "https://www.googleapis.com/auth/admin.directory.user",
    "https://www.googleapis.com/auth/gmail.send",
  ];
  const claims = buildDwdClaims("sa@p.iam.gserviceaccount.com", "admin@example.com", 0, scopes);
  assert.equal(claims.scope, scopes.join(" "));
});
