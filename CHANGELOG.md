# Changelog

## [1.0.0] - 2026-07-12

### Added

- Initial public release: create-only Google Workspace admin MCP server for employee onboarding
- Three MCP tools: `check_email_availability`, `create_user`, `send_credentials_email`
- Never-reuse rule: availability requires an address to be free in both Google Workspace and full Slack member history (fail closed on any non-definitive Slack answer)
- Keyless domain-wide delegation — the runtime service account self-signs the DWD JWT via IAM Credentials `signJwt`; no service-account keys on disk or in the image
- Server-side temporary password generation; passwords never appear in tool results or logs
- Google OAuth per-user authentication with domain restriction, audience validation, and an optional per-user allowlist
- Guard rails: configurable target OU, daily creation cap, Zod validation at the MCP boundary, CRLF header-injection guard on personal emails
- Per-user rate limiting (60 req/min) on the MCP endpoint
- Structured audit logging on every tool call (GCP Cloud Logging compatible)
- Multi-stage Docker build; GCP Cloud Build + Cloud Run deployment via `service.yaml`
- Dependabot (weekly npm) and CodeQL scanning
