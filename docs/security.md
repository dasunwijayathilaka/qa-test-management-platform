# Security Notes - QA Test Management Platform

Reviewed: 2026-10-12. Local development scope (HTTP); see Limitations.

## Secrets & configuration

- `.env` is git-ignored (project and workspace level); `.env.example` contains
  placeholders only (`REPLACE_WITH_LOCAL_VALUE`).
- Database credentials are read from environment variables at startup; missing
  or invalid configuration fails fast with a clear, non-sensitive message.
- Nothing secrets is logged: logs contain request method/path and error names
  only - no bodies, cookies, tokens, passwords or connection strings.
- Session tokens are 32 random bytes; only their SHA-256 hash is stored, so a
  database dump cannot be replayed as a session.
- No third-party services or API keys are used.

## Authentication

- Password hashing: scrypt (N=16384, r=8, p=1, 64-byte key, 16-byte random
  salt) from the Node.js standard library (RFC 7914), constant-time comparison.
  No custom cryptography.
- Sessions: server-side rows with expiry (7 days), revocation on logout and on
  account deactivation; session cookie is httpOnly, SameSite=Lax, Path=/,
  Secure in production.
- Login responses are indistinguishable for unknown-user vs wrong-password, and
  a dummy scrypt verification runs for unknown users to reduce timing signals.
- Login is rate-limited (10 attempts / 15 min per IP+email; 429 response).

## Authorization

- Every protected route resolves the user from the session server-side; client
  supplied ids/roles are never trusted (IDOR check SEC-08/SEC-11).
- Roles: admin (user administration + deletions), qa_lead (project/case/defect
  management), tester (execute tests, report defects). Checked per route with
  `requireRole`.

## Input handling & data access

- zod validation (types, lengths, enums, UUIDs, pagination bounds) on every
  body/query/params; unknown fields are ignored (mass-assignment protection).
- All SQL uses parameterised queries; identifiers are never interpolated from
  input; sort columns come from a whitelist (verified by CASE-08).
- JSON body limited to 100 kB (413), malformed JSON returns a clean 400.

## Browser-side protections

- CSRF: custom `X-Requested-With` header required on all mutations + Origin
  must match the request host; CORS allowlist with credentials for the app
  origin only (foreign origins receive no CORS headers).
- helmet: CSP (`script-src 'self'` in production), `frame-ancestors 'none'`,
  `object-src 'none'`, `no-referrer`, same-origin resource policy,
  `x-powered-by` disabled, HSTS in production.

## Database integrity (security-relevant)

- Constraint-level guarantees: unique emails (case-insensitive), unique
  project keys, per-project unique defect keys, status/resolved_at consistency.
- Trigger-level guarantee: defect links only for failed, same-project
  executions - enforced even against direct SQL access (EXEC-07).
- Delete rules prevent silently destroying history (case/defect/project/user
  deletions return 409 while references exist).

## Error handling

- Consistent JSON error envelope; unexpected errors return a generic 500 with
  no stack, SQL details, paths or internals; details are logged server-side only
  (verified by SEC-02/SEC-03).

## Dependency security

- `npm audit` (all dependencies and `--omit=dev`): **0 vulnerabilities** at the
  time of the run recorded in `test-results.md`.
- Dependency set is minimal and well-known: express, pg, zod, helmet, cors,
  cookie-parser, express-rate-limit (+ dev toolchain). Every package is pinned
  via `package-lock.json`. No install scripts were enabled beyond npm defaults
  (esbuild's standard postinstall ships with Vite).

## Verified limitations / residual risk

- Rate-limit counters are in-memory (single process). For multi-instance
  deployments move to a shared store.
- No account lockout or MFA (portfolio scope).
- Local development runs over HTTP; `Secure` cookies and HSTS activate in
  production behind HTTPS. `COOKIE_SECURE=false` exists only for local
  verification of the production build.
- This review is not a penetration test; a clean audit does not prove the
  absence of vulnerabilities.
