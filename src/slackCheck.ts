/**
 * Slack never-reuse lookup.
 *
 * Slack is the source of truth for whether a company address has EVER been
 * used: deactivated members persist forever, while Google Workspace frees
 * addresses ~20 days after deletion. Verified live: `users.lookupByEmail`
 * with the workspace bot token returns deactivated members
 * (`ok:true, user.deleted:true`) and `users_not_found` for never-used
 * addresses. The claude.ai Slack connector cannot see deactivated members,
 * so this check must live server-side.
 *
 * FAIL CLOSED: any response other than a definitive active / deactivated /
 * users_not_found (e.g. missing_scope, ratelimited, HTTP 5xx) throws —
 * availability must never be vouched without a successful Slack answer.
 */
export type SlackEmailStatus = "active" | "deactivated" | "free";
export type SlackLookup = (email: string) => Promise<SlackEmailStatus>;

// users.lookupByEmail — requires users:read.email scope.
export function createSlackLookup(token: string, fetchImpl: typeof fetch = fetch): SlackLookup {
  return async (email: string) => {
    const res = await fetchImpl(
      `https://slack.com/api/users.lookupByEmail?email=${encodeURIComponent(email)}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) }
    );
    if (!res.ok) throw new Error(`Slack API HTTP ${res.status}`);
    const data = (await res.json()) as { ok: boolean; error?: string; user?: { deleted?: boolean } };
    if (data.ok) return data.user?.deleted ? "deactivated" : "active";
    if (data.error === "users_not_found") return "free";
    throw new Error(`Slack lookup failed: ${data.error}`); // fail closed on missing_scope, ratelimited, etc.
  };
}
