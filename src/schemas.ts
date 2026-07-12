/**
 * Zod input schemas for the three MCP tools — the runtime trust boundary.
 *
 * MCP arguments arrive from claude.ai untrusted; these schemas are the first
 * line of validation. The guards in guards.ts / tools.ts remain the
 * authoritative enforcement (defense in depth) — nothing here replaces them.
 *
 * Raw shapes (ZodRawShape) are what the MCP SDK's server.tool() registration
 * API expects; the z.object() wrappers exist so tests can exercise parse
 * behavior without instantiating a server.
 */
import { z } from "zod";

// check_email_availability — 1–10 candidate addresses per call
export const checkEmailAvailabilityShape = {
  candidates: z
    .array(z.string())
    .min(1)
    .max(10)
    .describe("Candidate company addresses to check (1-10), e.g. ['jdoe@example.com', 'jane.doe@example.com']"),
};

// create_user — new-hire account creation input
export const createUserShape = {
  firstName: z.string().min(1).max(60).describe("Hire's first name"),
  lastName: z.string().min(1).max(60).describe("Hire's last name"),
  email: z.string().email().describe("The company address to create"),
  personalEmail: z.string().email().describe("Hire's personal email (recovery address)"),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe("Hire's start date, YYYY-MM-DD"),
};

// send_credentials_email — T-1 credentials delivery input
export const sendCredentialsEmailShape = {
  email: z.string().email().describe("The hire's company address"),
  personalEmail: z.string().email().describe("Hire's personal email to send credentials to"),
};

// z.object() wrappers — used by tests to assert parse behavior directly.
export const checkEmailAvailabilitySchema = z.object(checkEmailAvailabilityShape);
export const createUserSchema = z.object(createUserShape);
export const sendCredentialsEmailSchema = z.object(sendCredentialsEmailShape);
