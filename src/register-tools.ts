/**
 * MCP tool registration for the three create-only tools.
 *
 * Registration idiom: server.tool(name, description,
 * rawZodShape, handler). Zod validates untrusted MCP args at the boundary;
 * the guards inside tools.ts (assertCompanyEmail, daily cap, etc.) remain the
 * authoritative enforcement.
 *
 * Tool errors surface as MCP tool errors ({ isError: true } + message) —
 * err.message only, never a stack trace or internal state.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { checkEmailAvailability, createUser, sendCredentialsEmail } from "./tools.js";
import {
  checkEmailAvailabilityShape,
  createUserShape,
  sendCredentialsEmailShape,
} from "./schemas.js";

// Errors return as MCP tool errors with the message only.
// Tool-layer guards throw Error("Refused: ...") — message is intentional and
// user-facing; .message never carries a stack trace.
function toolError(msg: string) {
  return { content: [{ type: "text" as const, text: `Error: ${msg}` }], isError: true };
}

export function registerTools(server: McpServer): void {
  // 1. check_email_availability — read-only collision check
  server.tool(
    "check_email_availability",
    "Check whether candidate company addresses are free in BOTH Google Workspace (users + aliases, incl. suspended) AND full Slack history (incl. deactivated members — addresses ever used are never reused). Read-only.",
    checkEmailAvailabilityShape,
    async ({ candidates }) => {
      try {
        const results = await checkEmailAvailability(candidates);
        return { content: [{ type: "text" as const, text: JSON.stringify(results, null, 2) }] };
      } catch (err) {
        return toolError(err instanceof Error ? err.message : String(err));
      }
    },
  );

  // 2. create_user — guarded account creation
  server.tool(
    "create_user",
    "Create a company Google Workspace account in the configured target OU with a server-generated temporary password (never revealed) and change-at-first-login forced. Guards: company domain only, refuses existing or previously-used addresses (GWS + Slack history, never-reuse), max 3 creates/day.",
    createUserShape,
    async ({ firstName, lastName, email, personalEmail, startDate }) => {
      try {
        const result = await createUser({ firstName, lastName, email, personalEmail, startDate });
        return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return toolError(err instanceof Error ? err.message : String(err));
      }
    },
  );

  // 3. send_credentials_email — T-1 password reset + welcome email
  server.tool(
    "send_credentials_email",
    "Reset the account to a fresh server-generated temporary password (change forced at first login) and email it to the hire's personal address from the configured IT sender address. Use at T-1 before start date.",
    sendCredentialsEmailShape,
    async ({ email, personalEmail }) => {
      try {
        const result = await sendCredentialsEmail({ email, personalEmail });
        return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return toolError(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
