# Verification and release status

**Status:** local release candidate, not publicly hosted. Node 24.24.0 on Linux. No live Supabase account, public Netlify site, or GitHub repository was used. Native Windows instructions are provided but were not independently run on Windows.

| Boundary | Result |
|---|---|
| Rollout engine and SDK | 10 tests passed. Includes deterministic bucketing, boundary and priority behavior, typed values, fallback/error/timeout handling, and real loopback SDK requests. |
| REST integration | One passing Node HTTP integration suite. The API is real; PostgREST is a test double. Verifies scoped key issuance/lookup, safe output, validation, batch responses, revocation and rate limits. |
| Data model and authorization | Migration and isolation assertions passed in PGlite 0.6.3 with Supabase roles and `auth.uid()` simulated. Asserts two-tenant isolation, no anonymous table grants, environment keys and lifecycle, rate counters, config versions and production confirmation. |
| Production browser layouts | Local build exercised in genuine Chromium at 375, 768, 1024, and 1440 pixels. Seven routes at each width passed overflow and unexpected console/asset checks. All 8 distinct Playwright cases passed across two runs: the first was 7/8 because of a test selector timeout; the corrected simulator and keyboard tests passed 2/2 on retry. Offline 0%, 35%, and 100% rollouts, role targeting, keyboard/reduced motion, 404, clipboard, and unconfigured sign-in were exercised. |
| Dependency scan | The npm registry audit returned zero known findings for this lockfile when checked. This is not a security guarantee. |
| Authenticated hosted workflows | Not verified. Require a separate Supabase project, production callback URLs and a working email delivery option. No live user accounts were created. |
| Production Netlify | Not deployed. A separate verified free hosting target must not share a quota that can pause the existing portfolio or academic projects. |

## Reproduce the SQL-only check without Docker

Optional disposable setup: install PGlite 0.6.3 using `npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3`, then run `node scripts/test-db-pglite.mjs`. This does not launch Supabase, issue JWTs, or confirm PostgREST relationships. For real local Supabase setup, follow [Windows](WINDOWS.md).

## Security design and limitations

- Supabase is the identity provider; RLS and database rules make project-scoped data access decisions. Administrative requests do not accept evaluation keys.
- Evaluation keys are generated using 32 random bytes, exposed in the issuance response only, and stored by SHA-256 hash. Evaluation uses a database-enforced per-key request budget. This is not global abuse or DDoS protection. Browser-facing demos contain no credentials.
- The server API validates structure and caps request size. Errors are intentionally generic. Feature flags must never enforce user access or carry sensitive data. Logs contain no raw keys, tokens or request bodies.
- Browser writes use a Supabase bearer token rather than a session cookie. Authenticated API-key operations validate browser origin; transport must be HTTPS on a deployed host. Standard CSS inline styles are permitted by the static CSP; inline scripts are not.
- Netlify-specific header delivery, TLS, host routing, quota changes and production OAuth/SMTP are not proven by a local check. Password recovery for arbitrary public email addresses is not ready until mail delivery is configured and verified.
- The MVP has one owner per new project. Roles are modeled and enforced, but team invitations/member administration and evaluation history analytics are not shipped. Destructive operations use UI confirmation; database authorization remains the security boundary. Additional hardening and an independent authenticated review are appropriate before exposing the admin workspace publicly.

## Lighthouse (local production bundle)

Lighthouse 13.9.0 with actual headless Chromium 158 against the locally served homepage. These are lab measurements, not hosted Netlify results or field performance. Both runs used the production assets and locally simulated static headers, excluding HSTS and insecure-request upgrades on HTTP loopback.

| Profile | Performance | Accessibility | Best Practices | SEO | LCP | Total blocking time | CLS |
|---|---:|---:|---:|---:|---:|---:|---:|
| Desktop | 99 | 100 | 100 | 100 | 0.3 s | 100 ms | 0 |
| Mobile | 81 | 100 | 100 | 100 | 0.9 s | 820 ms | 0 |

Public initial JavaScript was 98.24 kB gzip after lazy-loading auth; the Supabase client was a separate 60.80 kB gzip chunk. Mobile main-thread blocking remains a performance improvement area. Re-measure on the deployed site and a real phone. The automated accessibility score does not replace assistive-technology testing.
