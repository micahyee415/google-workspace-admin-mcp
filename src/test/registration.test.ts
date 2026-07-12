/**
 * Tests for MCP tool registration + the zod input schemas.
 *
 * Registration is asserted end-to-end: a real McpServer with registerTools()
 * applied, connected to a real MCP Client over the SDK's in-memory transport,
 * then tools/list compared against the exact expected set. No Google clients
 * are constructed — registration is lazy; handlers never run here.
 *
 * Schema tests exercise parse behavior directly from src/schemas.ts (the
 * MCP boundary validation), independent of the server.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerTools } from "../register-tools.js";
import {
  checkEmailAvailabilitySchema,
  createUserSchema,
  sendCredentialsEmailSchema,
} from "../schemas.js";

// ─── Registration ─────────────────────────────────────────────────────────────

test("registers exactly the three create-only tools", async () => {
  const server = new McpServer({ name: "google-workspace-admin-mcp-test", version: "0.0.0" });
  registerTools(server);

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    ["check_email_availability", "create_user", "send_credentials_email"],
  );

  // Every tool must carry a description and an input schema (zod boundary).
  for (const tool of tools) {
    assert.ok(tool.description && tool.description.length > 0, `${tool.name} missing description`);
    assert.equal(tool.inputSchema.type, "object", `${tool.name} missing object input schema`);
  }

  await client.close();
  await server.close();
});

// ─── check_email_availability schema ──────────────────────────────────────────

test("check_email_availability: accepts 1-10 candidates", () => {
  assert.ok(checkEmailAvailabilitySchema.safeParse({ candidates: ["jdoe@example.com"] }).success);
  assert.ok(
    checkEmailAvailabilitySchema.safeParse({
      candidates: Array.from({ length: 10 }, (_, i) => `u${i}@example.com`),
    }).success,
  );
});

test("check_email_availability: rejects empty candidates array", () => {
  assert.equal(checkEmailAvailabilitySchema.safeParse({ candidates: [] }).success, false);
});

test("check_email_availability: rejects 11 candidates", () => {
  assert.equal(
    checkEmailAvailabilitySchema.safeParse({
      candidates: Array.from({ length: 11 }, (_, i) => `u${i}@example.com`),
    }).success,
    false,
  );
});

// ─── create_user schema ───────────────────────────────────────────────────────

const validCreate = {
  firstName: "Jane",
  lastName: "Doe",
  email: "jane.doe@example.com",
  personalEmail: "jane@gmail.com",
  startDate: "2026-07-01",
};

test("create_user: accepts a valid input", () => {
  assert.ok(createUserSchema.safeParse(validCreate).success);
});

test("create_user: rejects a malformed email", () => {
  assert.equal(createUserSchema.safeParse({ ...validCreate, email: "not-an-email" }).success, false);
});

test("create_user: rejects CRLF header-injection in personalEmail", () => {
  assert.equal(
    createUserSchema.safeParse({
      ...validCreate,
      personalEmail: "jane@gmail.com\r\nBcc: attacker@evil.com",
    }).success,
    false,
  );
});

test("create_user: rejects a bad startDate", () => {
  for (const bad of ["07/01/2026", "2026-7-1", "tomorrow", ""]) {
    assert.equal(createUserSchema.safeParse({ ...validCreate, startDate: bad }).success, false);
  }
});

test("create_user: rejects empty and oversized names", () => {
  assert.equal(createUserSchema.safeParse({ ...validCreate, firstName: "" }).success, false);
  assert.equal(createUserSchema.safeParse({ ...validCreate, lastName: "x".repeat(61) }).success, false);
});

// ─── send_credentials_email schema ────────────────────────────────────────────

test("send_credentials_email: accepts a valid input", () => {
  assert.ok(
    sendCredentialsEmailSchema.safeParse({
      email: "jane.doe@example.com",
      personalEmail: "jane@gmail.com",
    }).success,
  );
});

test("send_credentials_email: rejects bad email and CRLF personalEmail", () => {
  assert.equal(
    sendCredentialsEmailSchema.safeParse({ email: "junk", personalEmail: "jane@gmail.com" }).success,
    false,
  );
  assert.equal(
    sendCredentialsEmailSchema.safeParse({
      email: "jane.doe@example.com",
      personalEmail: "jane@gmail.com\r\nBcc: attacker@evil.com",
    }).success,
    false,
  );
});
