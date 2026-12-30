import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createHandler, hashKey } from "./handler.ts";
import { createHttpServer } from "./server.ts";
import { supabaseRepository } from "./supabase.ts";

const projectId = "8d712196-a89d-42d2-9297-f9e870f022bf";
const environmentId = "7411166b-74a9-4608-8c49-a9a821b456f2";
const prodEnvironment = "0ba05208-db33-495b-a715-e3448e5ba149";
const flagId = "aae21ac7-37d8-4363-8aa3-53fb8894f5fb";
const keyId = "8ae4aa7f-a1cc-4e8d-adbf-b30d04e7b3c3";
const token = "fake.test.session";
const post = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST", headers: {"content-type":"application/json",...headers}, body:JSON.stringify(body)
});

test("local API uses scoped PostgREST, serves real HTTP, and keeps one-time key private", async (t) => {
  let storedHash: string | null = null;
  let revoked = false;
  let evalCount = 0;
  const rest = async (input: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const reqHeaders = new Headers(init?.headers);
    assert.equal(url.origin, "https://database.example");
    const path = url.pathname;
    const body = init?.body && JSON.parse(String(init.body));
    if (path.endsWith("create_api_key")) {
      assert.equal(reqHeaders.get("authorization"), `Bearer ${token}`);
      assert.equal(reqHeaders.get("apikey"), "sb_publishable_test");
      assert.equal(body.p_project_id, projectId);
      assert.equal(body.p_environment_id, environmentId);
      assert.match(body.p_key_hash, /^[a-f0-9]{64}$/);
      storedHash = body.p_key_hash;
      revoked = false;
      return Response.json([{id:keyId, project_id:projectId, environment_id:environmentId, name:body.p_name,
        prefix:body.p_prefix,key_hash:storedHash,internal_secret:"omitted"}]);
    }
    if (path.endsWith("revoke_api_key")) {
      assert.equal(reqHeaders.get("authorization"), `Bearer ${token}`);
      assert.equal(reqHeaders.get("apikey"), "sb_publishable_test");
      assert.equal(body.p_id, keyId);
      revoked = true;
      return Response.json(true);
    }
    assert.equal(reqHeaders.get("apikey"), "sb_secret_test");
    assert.equal(reqHeaders.get("authorization"), null);
    if (path.endsWith("consume_evaluation_key")) {
      if (storedHash !== body.p_key_hash || revoked) return Response.json([{status:"invalid"}]);
      evalCount++;
      return Response.json([evalCount > 4 ? {status:"limited"} : {status:"ok",project_id:projectId,environment_id:environmentId}]);
    }
    assert.equal(url.searchParams.get("project_id"), `eq.${projectId}`);
    if (path.endsWith("feature_flags")) {
      assert.equal(url.searchParams.get("archived_at"),"is.null");
      assert.equal(url.searchParams.get("flag_configurations.project_id"),`eq.${projectId}`);
      assert.equal(url.searchParams.get("flag_configurations.environment_id"),`eq.${environmentId}`);
      assert.notEqual(url.searchParams.get("flag_configurations.environment_id"),`eq.${prodEnvironment}`);
      assert.match(url.searchParams.get("select") ?? "", /flag_configurations!inner\(.+targeting_rules\(/);
      assert.equal(url.searchParams.get("flag_configurations.targeting_rules.order"),"priority.asc,id.asc");
      return Response.json(url.searchParams.get("key")?.includes("new.dashboard") ?
        [{id:flagId,key:"new.dashboard",type:"boolean",default_value:false,flag_configurations:[
          {enabled:true,value:true,rollout_percentage:0,version:5,
            targeting_rules:[{priority:0,attribute:"role",operator:"equals",operand:"staff",value:true}]}
        ]}] : []);
    }
    throw new Error("Unexpected PostgREST path.");
  };
  const server = createHttpServer(createHandler(() => supabaseRepository({
    SUPABASE_URL:"https://database.example/",
    SUPABASE_SERVICE_ROLE_KEY:"sb_secret_test",
    SUPABASE_ANON_KEY:"sb_publishable_test",
  },rest), "http://localhost:5173"));
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(() => new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  const admin = {authorization:`Bearer ${token}`,origin:"http://localhost:5173"};

  const health = await fetch(`${base}/health`);
  assert.equal(health.status,200);
  assert.equal(health.headers.get("cache-control"),"no-store");
  assert.deepEqual(await health.json(),{status:"ok",service:"featureflow"});
  const blocked = await fetch(`${base}/api-keys`,post({projectId,environmentId,name:"Dev"},{...admin,origin:"https://other.example"}));
  assert.equal(blocked.status,403);
  const invalid = await fetch(`${base}/api-keys`,post({projectId,environmentId,name:"Dev",additional:true},admin));
  assert.equal(invalid.status,400);
  const created = await fetch(`${base}/api-keys`,post({projectId,environmentId,name:"Dev"},admin));
  assert.equal(created.status,201);
  const createdBody = await created.json();
  const key: string = createdBody.key;
  assert.match(key,/^ff_[A-Za-z0-9_-]{43}$/);
  assert.equal(hashKey(key),storedHash);
  assert.deepEqual(Object.keys(createdBody.record),["id","project_id","environment_id","name","prefix"]);
  const evalHeaders = {"x-api-key":key};
  const size = await fetch(`${base}/evaluate`,post({flagKey:"x".repeat(33000)},evalHeaders));
  assert.equal(size.status,413);
  const wrongMediaType = await fetch(`${base}/evaluate`,post({flagKey:"new.dashboard"},{...evalHeaders,"content-type":"text/plain"}));
  assert.equal(wrongMediaType.status,415);
  const matched = await fetch(`${base}/evaluate`,post({flagKey:"new.dashboard",context:{role:"staff"}}, evalHeaders));
  assert.equal(matched.status,200);
  assert.deepEqual(await matched.json(),{flagKey:"new.dashboard",value:true,reason:"TARGETING_MATCH",version:5});
  const missing = await fetch(`${base}/evaluate`,post({flagKey:"unknown"}, evalHeaders));
  assert.equal(missing.status,404);
  const explicitFallback = await fetch(`${base}/evaluate`,post({flagKey:"unknown",fallback:"legacy"}, evalHeaders));
  assert.deepEqual(await explicitFallback.json(),{flagKey:"unknown",value:"legacy",reason:"FLAG_NOT_FOUND",version:null});
  const batch = await fetch(`${base}/evaluate/batch`,post({requests:[{flagKey:"new.dashboard"},{flagKey:"unknown",fallback:5}]},evalHeaders));
  assert.deepEqual(await batch.json(),{results:[
    {flagKey:"new.dashboard",value:false,reason:"DEFAULT",version:5},
    {flagKey:"unknown",value:5,reason:"FLAG_NOT_FOUND",version:null},
  ]});
  const throttled = await fetch(`${base}/evaluate`,post({flagKey:"new.dashboard"},evalHeaders));
  assert.equal(throttled.status,429);
  assert.equal(throttled.headers.get("retry-after"),"60");
  assert.equal((await fetch(`${base}/api-keys/${keyId}`,{method:"DELETE",headers:admin})).status,204);
  const retired = await fetch(`${base}/evaluate`,post({flagKey:"new.dashboard"},evalHeaders));
  assert.equal(retired.status,401);
  assert.equal((await retired.json()).error.code,"INVALID_API_KEY");
});
