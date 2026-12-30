# FeatureFlow REST API

Use Node.js 24. From the repository root, install dependencies with `npm ci`,
copy `.env.example` to `.env` and configure Supabase. Apply migrations first:

```powershell
Copy-Item .env.example .env
npm run api
Invoke-RestMethod http://127.0.0.1:8787/api/v1/health
```

`npm run api` listens only on 127.0.0.1. Vite can proxy `/api/v1/*` to port 8787;
Netlify uses the same handler at `/api/v1/*`. If overriding the Vite origin, use
`APP_ORIGIN` (or `FEATUREFLOW_ALLOWED_ORIGIN`). Health checks API liveness only.

## Evaluation

- `POST /api/v1/evaluate` with an `X-API-Key` header (or `Authorization: Bearer`)
  and `Content-Type: application/json`.
- Body: `{"flagKey":"new-dashboard","context":{"userId":"local-user","role":"member"},"fallback":false}`.
- Response: `{"flagKey":"new-dashboard","value":true,"reason":"ROLLOUT_MATCH","version":2}`.
- A missing flag is HTTP 404 without a fallback. An explicitly supplied fallback
  (including null) returns HTTP 200 with reason `FLAG_NOT_FOUND` and null version.
- `POST /api/v1/evaluate/batch` accepts `{"requests":[...]}` with at most 25 items,
  and returns `{"results":[...]}` in the same order. Missing flags are per-item
  results with reason `FLAG_NOT_FOUND`, not failed batches.
- Optional context includes `userId`, `role`, `version` or `appVersion`, and
  `attributes` for custom fields. Values are booleans, strings, numbers, null or
  scalar arrays. Avoid sensitive personal data in evaluation contexts.
- Disabled returns configured default; otherwise first matching rule wins
  (ascending priority), followed by deterministic percentage rollout, then
  configured default. Fallback is for a missing flag or unavailable/type-mismatched
  evaluation, not an override for the flag's configured default.
- The database applies a shared fixed-window limit of 120 accepted requests per
  evaluation key per minute across API instances; a batch counts as one request.
  A fixed-window boundary permits a burst spanning two windows. Rate-limited
  clients receive HTTP 429 and should wait on `Retry-After`.
- Keep evaluation keys server-side. This API does not enable cross-origin browser
  CORS; the public client preview uses separate, intentionally public demo data.

## Key management

Use the signed-in user's Supabase access token as `Authorization: Bearer …`.
Membership and owner authorization are enforced by the database functions using
that identity, not by trusting an identity or environment in the browser body.

- `POST /api/v1/api-keys` with `{"projectId":"…","environmentId":"…","name":"Local integration"}`
  returns HTTP 201 and `{"key":"ff_…","record":{…}}`. The plaintext secret
  is returned only here. Adding `"rotateId":"…"` atomically revokes the active
  key and creates a new one for the same environment.
- `DELETE /api/v1/api-keys/:keyId` returns HTTP 204 for an authorized, existing key.
- All errors use `{"error":{"code":"…","message":"…"}}`. Responses are not cached.
  The API body size cap is 32 KiB. Admin session credentials, evaluation keys,
  and hashes are never logged by the application handler.
- Server evaluation uses Supabase's privileged key only from server-side environment.
  Do not set a `VITE_` alias for it. Locally use an isolated Supabase database.
- `npm run test:api` runs through real loopback HTTP with a simulated PostgREST
  adapter. That test does not establish real database behavior, account delivery,
  Netlify binding, or hosted rate-limit behavior.
