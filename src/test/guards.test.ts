import { test } from "node:test";
import assert from "node:assert/strict";
import { assertCompanyEmail, assertPersonalEmail, countCreatedToday, targetOu, DAILY_CREATE_CAP } from "../guards.js";

test("accepts example.com addresses incl. dotted contractor form", () => {
  assertCompanyEmail("jdoe@example.com");
  assertCompanyEmail("jane.doe@example.com");
});

test("rejects other domains, subdomains, and junk", () => {
  for (const bad of ["jdoe@gmail.com", "jdoe@sales.example.com", "j doe@example.com", "jdoe@example.com.evil.co", ""]) {
    assert.throws(() => assertCompanyEmail(bad), /Refused/);
  }
});

test("accepts a normal personal email", () => {
  assertPersonalEmail("real@gmail.com");
});

test("rejects CRLF header-injection attempts in personal email", () => {
  assert.throws(
    () => assertPersonalEmail("real@gmail.com\r\nBcc: attacker@evil.com"),
    /Refused/
  );
});

test("rejects junk personal email without an @", () => {
  assert.throws(() => assertPersonalEmail("no-at-sign"), /Refused/);
});

test("constants match the spec", () => {
  assert.equal(targetOu(), "/Employees");
  assert.equal(DAILY_CREATE_CAP, 3);
});

test("TARGET_OU env override is honored", () => {
  process.env.TARGET_OU = "/Staff/New Hires";
  try {
    assert.equal(targetOu(), "/Staff/New Hires");
  } finally {
    delete process.env.TARGET_OU;
  }
});

test("ALLOWED_DOMAIN env override is honored (case-insensitive)", () => {
  process.env.ALLOWED_DOMAIN = "Acme.IO";
  try {
    assertCompanyEmail("jdoe@acme.io");
    assert.throws(() => assertCompanyEmail("jdoe@example.com"), /Refused/);
  } finally {
    delete process.env.ALLOWED_DOMAIN;
  }
});

test("regex metacharacters in ALLOWED_DOMAIN never broaden the match", () => {
  process.env.ALLOWED_DOMAIN = "example.com|evil.co";
  try {
    // The whole value is treated as one literal (invalid) domain — nothing matches,
    // and in particular the alternation must not admit either half.
    assert.throws(() => assertCompanyEmail("jdoe@example.com"), /Refused/);
    assert.throws(() => assertCompanyEmail("jdoe@evil.co"), /Refused/);
    assert.throws(() => assertCompanyEmail("attacker@evil.comevil.co"), /Refused/);
  } finally {
    delete process.env.ALLOWED_DOMAIN;
  }
});

test("counts only users created today (UTC)", () => {
  const now = new Date("2026-06-10T18:00:00Z");
  const users = [
    { creationTime: "2026-06-10T01:02:03.000Z" },
    { creationTime: "2026-06-10T17:59:00.000Z" },
    { creationTime: "2026-06-09T23:59:59.000Z" },
    { creationTime: null },
  ];
  assert.equal(countCreatedToday(users, now), 2);
});
