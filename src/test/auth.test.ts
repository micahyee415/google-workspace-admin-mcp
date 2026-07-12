/**
 * Tests for the OAuth audience validation in verifyGoogleToken (security review M1).
 *
 * Google's tokeninfo endpoint is stubbed by replacing globalThis.fetch — no real
 * network calls. Each test uses a unique token so the in-memory token cache in
 * auth.ts never short-circuits a later test.
 */
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { verifyGoogleToken, AuthError } from "../auth.js";

const realFetch = globalThis.fetch;
const realClientId = process.env.GOOGLE_CLIENT_ID;

// Stub fetch to return a successful tokeninfo response with the given aud claim.
function stubTokeninfo(aud: string): void {
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        email: "admin@example.com",
        email_verified: "true",
        expires_in: "3600",
        aud,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )) as typeof fetch;
}

beforeEach(() => {
  delete process.env.GOOGLE_CLIENT_ID;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  if (realClientId === undefined) {
    delete process.env.GOOGLE_CLIENT_ID;
  } else {
    process.env.GOOGLE_CLIENT_ID = realClientId;
  }
});

test("audience check fails closed: missing GOOGLE_CLIENT_ID rejects with 500", async () => {
  stubTokeninfo("some-client-id.apps.googleusercontent.com");
  await assert.rejects(
    verifyGoogleToken("token-missing-client-id"),
    (err: unknown) =>
      err instanceof AuthError &&
      err.statusCode === 500 &&
      err.message === "Server misconfigured: missing OAuth client ID",
  );
});

test("audience check fails closed: empty GOOGLE_CLIENT_ID rejects with 500", async () => {
  process.env.GOOGLE_CLIENT_ID = "";
  stubTokeninfo("some-client-id.apps.googleusercontent.com");
  await assert.rejects(
    verifyGoogleToken("token-empty-client-id"),
    (err: unknown) => err instanceof AuthError && err.statusCode === 500,
  );
});

test("audience mismatch still rejects with 401", async () => {
  process.env.GOOGLE_CLIENT_ID = "expected-id.apps.googleusercontent.com";
  stubTokeninfo("other-id.apps.googleusercontent.com");
  await assert.rejects(
    verifyGoogleToken("token-aud-mismatch"),
    (err: unknown) =>
      err instanceof AuthError &&
      err.statusCode === 401 &&
      err.message === "OAuth token audience mismatch.",
  );
});

test("matching audience passes and returns the verified email", async () => {
  process.env.GOOGLE_CLIENT_ID = "expected-id.apps.googleusercontent.com";
  stubTokeninfo("expected-id.apps.googleusercontent.com");
  const result = await verifyGoogleToken("token-aud-match");
  assert.equal(result.email, "admin@example.com");
});
