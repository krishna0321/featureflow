# FeatureFlow API and SDK

The evaluating application's **server** calls these endpoints. Keep environment evaluation keys in private runtime variables, never in browser bundles, links, logs, screenshots or client-side scripts. The public playground does not need a real key.

| Method / path | Credential | Behavior |
| --- | --- | --- |
| `GET /api/v1/health` | None | API liveness; does not check the database. |
| `POST /api/v1/evaluate` | Evaluation key | Evaluate one flag against the key's environment. |
| `POST /api/v1/evaluate/batch` | Evaluation key | Evaluate up to 25 inputs in request order; body is `{"requests":[...]}`. |
| `POST /api/v1/api-keys` | Supabase user session | Create an environment key using `projectId`, `environmentId`, `name`; optional `rotateId` rotates an existing key. Store the returned secret safely; it is returned once. |
| `DELETE /api/v1/api-keys/{id}` | Supabase user session | Revoke a key, subject to project permissions. |

## Local call from PowerShell

Set `$env:FEATUREFLOW_API_KEY` privately to the disposable key generated in the dashboard. Do not include the key in PowerShell history, terminal screenshots or public logs.

```powershell
$body = @{flagKey='new-dashboard'; context=@{userId='example-123';role='member'}; fallback=$false} | ConvertTo-Json -Depth 5 -Compress
Invoke-RestMethod 'http://127.0.0.1:5173/api/v1/evaluate' `
  -Method Post -ContentType 'application/json' `
  -Headers @{Authorization="Bearer $env:FEATUREFLOW_API_KEY"} -Body $body
```

Create the flag first, or the supplied fallback will be returned with `FLAG_NOT_FOUND`. A successful response contains `flagKey`, `value`, `reason` and `version`. A missing version is represented as `null`. Typical reasons include `FLAG_DISABLED`, `TARGETING_MATCH`, `ROLLOUT_MATCH` and `DEFAULT`. A disabled flag uses its configured default, not the caller's fallback. Otherwise the first matching priority rule wins, then percentage rollout determines eligibility for the configured value, and the default handles the remainder. Use a stable pseudonymous user ID. Keep targeting context small and avoid transmitting private identifying data.

Errors return `{"error":{"code":"…","message":"…"}}`: explicit invalid/revoked keys are 401, validation errors 400, missing single flag without a caller fallback 404, unsupported media type 415, oversized bodies 413, rate limits 429, and unavailable dependencies 503. Batch can return item fallbacks for missing flags within a successful response. Management auth and permissions are distinct from evaluation. Never use flags to replace authorization in your application.

## SDK source integration

Use the SDK inside this checkout; no npm publication is implied. Example for a Node 24 server-side script placed in the repository root:

```ts
import { FeatureFlowClient } from "./packages/sdk/src/index.ts";

const endpoint = process.env.FEATUREFLOW_API_URL;
const apiKey = process.env.FEATUREFLOW_API_KEY;
if (!endpoint || !apiKey) throw new Error("Set FEATUREFLOW_API_URL and FEATUREFLOW_API_KEY privately");

const client = new FeatureFlowClient({ endpoint, apiKey, timeoutMs: 2500 });
const context = { userId: "example-123", role: "member", version: "1.0.0" };

const enabled = await client.isEnabled("new-dashboard", context, false);
const variant = await client.evaluate("banner-copy", context, "Welcome");
const batch = await client.evaluateBatch([
  { flagKey: "new-dashboard", context, fallback: false },
  { flagKey: "banner-copy", context, fallback: "Welcome" },
]);
console.log({ enabled, variant, batch });
```

Set the local endpoint to `http://127.0.0.1:5173`; remote endpoints must use HTTPS. The SDK can return typed caller fallbacks on timeout, network, HTTP or invalid-response failures; inspect the returned `reason` when you need to distinguish these from a configured default. `isEnabled` returns only the boolean. These are examples against a configured instance, not evidence that a hosted integration was executed.
