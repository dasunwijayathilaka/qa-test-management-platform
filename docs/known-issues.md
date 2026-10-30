# Known Issues & Limitations

| # | Area | Description | Impact | Workaround / plan |
| --- | --- | --- | --- | --- |
| 1 | Rate limiting | Counters are per-process (in-memory) | Limits reset on restart; not shared across instances | Use a shared store (Redis) in a real deployment |
| 2 | Executions | Deliberately immutable (no edit/delete) | Correcting a mis-click requires a new execution | By design for auditability; add a "void" annotation later |
| 3 | E2E coverage | Playwright covers UI login + page render; deeper journeys are covered by API integration tests instead | Some UI-only regressions (e.g. modal focus traps) may slip | Extend scripts/shoot.mjs with interaction steps |
| 4 | Membership | Shared workspace: any authenticated user can read all projects | Not suitable for multi-tenant confidentiality | Add per-project membership + row-level checks |
| 5 | WebSocket updates | Dashboards refresh on load/filter change only | Metrics can look stale in long-lived tabs | Add polling/SSE |
| 6 | Timezones | All timestamps are UTC (stored and displayed after browser conversion) | Users in other timezones see local times; day bucketing uses UTC | Documented policy; add per-org timezone later |
| 7 | Browser environment | Headless Chromium runs with user-space libs in this VM | Screenshot/E2E scripts need `tools/browser-env.sh` sourced | Documented in workspace tooling |
| 8 | HTTPS | Local dev is HTTP-only | Cookies not Secure locally | Production config enables Secure + HSTS |
