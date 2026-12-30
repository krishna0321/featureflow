import { FeatureFlowClient } from "../packages/sdk/src/index.ts";

const { FEATUREFLOW_API_URL: endpoint, FEATUREFLOW_API_KEY: apiKey } = process.env;
if (!endpoint || !apiKey) {
  console.error("Set FEATUREFLOW_API_URL and FEATUREFLOW_API_KEY in the server environment.");
  process.exit(1);
}
const flagKey = process.argv[2] ?? "new-dashboard";
const userId = process.argv[3] ?? "demo-42";
const client = new FeatureFlowClient({ endpoint, apiKey, timeoutMs: 2500 });
const result = await client.evaluate<boolean>(flagKey, { userId }, false);
console.log(JSON.stringify(result, null, 2));
