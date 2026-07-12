/**
 * Tests for the Slack never-reuse lookup (src/slackCheck.ts).
 *
 * Slack is the source of truth for whether a company address has EVER been
 * used — deactivated members persist forever, while GWS frees addresses ~20
 * days after deletion. These tests stub fetch entirely; no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSlackLookup } from "../slackCheck.js";

const TOKEN = "xoxb-test-token";

/** fetch stub returning a fixed Slack API JSON body; captures the request. */
function fakeFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const impl = (async (url: any, init?: any) => {
    calls.push({ url: String(url), init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as Response;
  }) as typeof fetch;
  return { impl, calls };
}

test("active member → 'active'", async () => {
  const { impl } = fakeFetch({ ok: true, user: { deleted: false } });
  const lookup = createSlackLookup(TOKEN, impl);
  assert.equal(await lookup("user5@example.com"), "active");
});

test("deactivated member (deleted:true) → 'deactivated'", async () => {
  const { impl } = fakeFetch({ ok: true, user: { deleted: true } });
  const lookup = createSlackLookup(TOKEN, impl);
  assert.equal(await lookup("gone@example.com"), "deactivated");
});

test("users_not_found → 'free'", async () => {
  const { impl } = fakeFetch({ ok: false, error: "users_not_found" });
  const lookup = createSlackLookup(TOKEN, impl);
  assert.equal(await lookup("user6@example.com"), "free");
});

test("fails closed on other Slack errors (missing_scope)", async () => {
  const { impl } = fakeFetch({ ok: false, error: "missing_scope" });
  const lookup = createSlackLookup(TOKEN, impl);
  await assert.rejects(lookup("user5@example.com"), /missing_scope/);
});

test("fails closed on HTTP errors (500)", async () => {
  const { impl } = fakeFetch({}, 500);
  const lookup = createSlackLookup(TOKEN, impl);
  await assert.rejects(lookup("user5@example.com"), /HTTP 500/);
});

test("sends bearer token and the URL-encoded email", async () => {
  const { impl, calls } = fakeFetch({ ok: true, user: { deleted: false } });
  const lookup = createSlackLookup(TOKEN, impl);
  await lookup("user4@example.com");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.startsWith("https://slack.com/api/users.lookupByEmail?email="));
  assert.ok(calls[0].url.includes(encodeURIComponent("user4@example.com")));
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Bearer ${TOKEN}`);
});
