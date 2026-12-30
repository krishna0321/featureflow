# FeatureFlow server SDK

This TypeScript SDK is source in the monorepo, not a published npm package. Use Node 24+ or your backend's TypeScript bundler. Keep the environment API key on a trusted server. Never place it in browser code, a `VITE_` variable, logs, or Git. Browser apps should call your own trusted server; the public simulator uses only the pure engine and public demo data.

```ts
import { FeatureFlowClient } from "@featureflow/sdk";

const endpoint = process.env.FEATUREFLOW_API_URL;
const apiKey = process.env.FEATUREFLOW_API_KEY;
if (!endpoint || !apiKey) throw new Error("Configure FeatureFlow server variables.");

const flags = new FeatureFlowClient({ endpoint, apiKey, timeoutMs: 2500 });
const showDashboard = await flags.isEnabled("new-dashboard", { userId: "user-123", role: "member" }, false);
const banner = await flags.evaluate("banner-copy", { userId: "user-123" }, "Welcome");
const decisions = await flags.evaluateBatch([
  { flagKey: "new-dashboard", context: { userId: "user-123" }, fallback: false },
  { flagKey: "page-size", fallback: 10 },
]);
```

`endpoint` accepts the HTTPS application origin (optionally a base path), a URL ending in `/api/v1`, or the `/api/v1/evaluate` URL. HTTP is accepted only on loopback addresses for local development. The SDK does not follow redirects and does not log credentials. A caller-supplied fallback is returned for transport errors, a timeout, an invalid response or a typed-value mismatch. Check `reason` and `version` to distinguish errors from intentional default values. Use an explicit safe fallback for production behavior. `evaluateBatch` returns results in request order; check every item's reason.

Feature flags are release controls, not a replacement for authentication or authorization in your application. Use pseudonymous stable user IDs and only send the minimum targeting attributes you need.
