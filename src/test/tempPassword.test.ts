import { test } from "node:test";
import assert from "node:assert/strict";
import { generateTempPassword } from "../tempPassword.js";

test("generateTempPassword meets complexity (exactly 20 chars, mixed classes)", () => {
  for (let i = 0; i < 50; i++) {
    const p = generateTempPassword();
    assert.equal(p.length, 20, "length");
    assert.match(p, /[a-z]/); assert.match(p, /[A-Z]/);
    assert.match(p, /[0-9]/); assert.match(p, /[^A-Za-z0-9]/);
  }
});

test("generateTempPassword is non-deterministic", () => {
  assert.notEqual(generateTempPassword(), generateTempPassword());
});
