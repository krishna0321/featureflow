import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { FeatureFlowClient } from "../src/index.ts";
import type { AddressInfo } from "node:net";

const options = { endpoint: "https://featureflow.test", apiKey: "ff_test_example" };

test("SDK evaluates against real HTTP entry points using Bearer and JSON", async t => {
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, "Bearer ff_test_example");
    assert.equal(req.method, "POST");
    const body = JSON.parse(Buffer.concat(await Array.fromAsync(req)).toString());
    const response = (flagKey: string, context: { role?: string } = {}) => ({ flagKey, value: context.role === "beta", reason: "TARGETING_MATCH", version: 1 });
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/v1/evaluate") {
      res.end(JSON.stringify(response(body.flagKey, body.context)));
    } else if (req.url === "/api/v1/evaluate/batch") {
      res.end(JSON.stringify({ results: body.requests.map((r: { flagKey: string }) => response(r.flagKey)) }));
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  t.after(() => { server.closeAllConnections(); server.close(); });
  await once(server, "listening");
  const endpoint = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const client = new FeatureFlowClient({ ...options, endpoint });
  assert.equal(await client.isEnabled("feature-a", { role: "beta" }), true);
  assert.deepEqual(await client.evaluateBatch([{ flagKey: "a", fallback: false }, { flagKey: "b" }]), [
    { flagKey: "a", value: false, reason: "TARGETING_MATCH", version: 1 },
    { flagKey: "b", value: false, reason: "TARGETING_MATCH", version: 1 },
  ]);
});
test("fall back safely for timeout, rejected requests, missing and invalid responses", async () => {
  const hanging = new FeatureFlowClient({ ...options, timeoutMs: 8, fetch: () => new Promise(() => {}) });
  assert.deepEqual(await hanging.evaluate("limit", {}, 3), { flagKey: "limit", reason: "TIMEOUT", value: 3, version: null });
  const failed = new FeatureFlowClient({ ...options, fetch: async () => { throw new Error("connection refused"); } });
  assert.equal((await failed.evaluate("a", {}, "fallback")).reason, "NETWORK_ERROR");
  const denied = new FeatureFlowClient({ ...options, fetch: async () => new Response("denied", { status: 401 }) });
  assert.deepEqual(await denied.evaluate("a", {}, false), { flagKey: "a", reason: "REQUEST_FAILED", value: false, version: null });
  const missing = new FeatureFlowClient({ ...options, fetch: async () => Response.json({ error: { code: "FLAG_NOT_FOUND" } }, { status: 404 }) });
  assert.equal((await missing.evaluate("a", {}, false)).reason, "FLAG_NOT_FOUND");
  const wrongPath = new FeatureFlowClient({ ...options, fetch: async () => new Response("not found", { status: 404 }) });
  assert.equal((await wrongPath.evaluate("a", {}, false)).reason, "REQUEST_FAILED");
  const invalid = new FeatureFlowClient({ ...options, fetch: async () => Response.json({ flagKey: "other", value: false, reason: "DEFAULT", version: 1 }) });
  assert.equal((await invalid.evaluate("a", {}, false)).reason, "INVALID_RESPONSE");
  const mismatched = new FeatureFlowClient({ ...options, fetch: async () => Response.json({ flagKey: "a", value: "false", reason: "DEFAULT", version: 1 }) });
  assert.equal((await mismatched.evaluate("a", {}, false)).reason, "TYPE_MISMATCH");
});
test("typed evaluation with string and numeric defaults", async () => {
  const client = new FeatureFlowClient({
    ...options, endpoint: "https://featureflow.test/api/v1", fetch: async (input, init) => {
      assert.equal(String(input), "https://featureflow.test/api/v1/evaluate");
      assert.equal(init?.redirect, "error");
      const payload = JSON.parse(init?.body as string);
      return Response.json({ flagKey: payload.flagKey, value: payload.flagKey === "theme" ? "quiet" : 7, reason: "DEFAULT", version: 2 });
    },
  });
  const theme: string = (await client.evaluate("theme", {}, "dark")).value;
  const count: number = (await client.evaluate("count", {}, 3)).value;
  assert.deepEqual([theme, count], ["quiet", 7]);
  assert.throws(() => new FeatureFlowClient({ ...options, endpoint: "http://featureflow.test" }));
  assert.throws(() => new FeatureFlowClient({ ...options, apiKey: " " }));
});
