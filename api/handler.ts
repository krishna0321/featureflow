import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { evaluateFlag, type FlagDefinition } from "../packages/engine/src/index.ts";

const MAX_BODY = 32_768;
const uuid = z.string().uuid();
const valueSchema = z.union([z.boolean(), z.string().max(2048), z.number()]);
const attrSchema = z.union([valueSchema, z.null(), z.array(valueSchema).max(30)]);
const attributeKey = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/).refine(key => !["constructor", "prototype"].includes(key));
const contextSchema = z.object({
  userId: z.string().min(1).max(256).optional(),
  role: z.string().max(128).optional(),
  version: z.string().max(128).optional(),
  appVersion: z.string().max(128).optional(),
  attributes: z.record(attributeKey, attrSchema).refine(attrs => Object.keys(attrs).length <= 30).optional(),
}).strict();
const evaluateSchema = z.object({
  flagKey: z.string().min(1).max(80).regex(/^[a-z0-9]+([-_.][a-z0-9]+)*$/),
  context: contextSchema.optional(),
  fallback: valueSchema.nullable().optional(),
}).strict();
const batchSchema = z.object({ requests: z.array(evaluateSchema).min(1).max(25) }).strict();
const keySchema = z.object({
  projectId: uuid,
  environmentId: uuid,
  name: z.string().trim().min(1).max(100),
  rotateId: uuid.optional(),
}).strict();

type EvalInput = z.infer<typeof evaluateSchema>;
type KeyInput = z.infer<typeof keySchema> & { prefix: string; hash: string };
export type Scope =
  | { status: "ok"; projectId: string; environmentId: string }
  | { status: "invalid" | "limited" };
export interface Repository {
  consumeKey(hash: string): Promise<Scope>;
  loadFlags(scope: Extract<Scope, {status:"ok"}>, keys: string[]): Promise<Map<string, FlagDefinition>>;
  createKey(accessToken: string, input: KeyInput): Promise<unknown>;
  revokeKey(accessToken: string, id: string): Promise<void>;
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const headers = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
};

function json(payload: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(payload, { status, headers: { ...headers, ...extra } });
}

function getBearer(request: Request) {
  return /^Bearer ([^\s,]{1,4096})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
}

function parseKey(request: Request) {
  const direct = request.headers.get("x-api-key");
  const bearer = getBearer(request);
  if (direct && bearer && direct !== bearer) throw new ApiError(401, "INVALID_API_KEY", "A valid evaluation key is required.");
  const key = direct ?? bearer;
  if (!key || !/^ff_[A-Za-z0-9_-]{43}$/.test(key)) throw new ApiError(401, "INVALID_API_KEY", "A valid evaluation key is required.");
  return hashKey(key);
}

function adminToken(request: Request, allowedOrigin?: string) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin && origin !== allowedOrigin) {
    throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "This origin is not allowed.");
  }
  const token = getBearer(request);
  if (!token || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
    throw new ApiError(401, "AUTH_REQUIRED", "A valid session is required.");
  }
  return token;
}

export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (!/^application\/json(?:\s*;.*)?$/i.test(request.headers.get("content-type") ?? "")) {
    throw new ApiError(415, "UNSUPPORTED_CONTENT_TYPE", "Use application/json.");
  }
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) throw new ApiError(413, "BODY_TOO_LARGE", "The request body is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "INVALID_JSON", "Provide a valid JSON body.");
  let count = 0;
  let jsonText = "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      count += chunk.value.byteLength;
      if (count > MAX_BODY) {
        void reader.cancel().catch(() => {});
        throw new ApiError(413, "BODY_TOO_LARGE", "The request body is too large.");
      }
      jsonText += decoder.decode(chunk.value, { stream: true });
    }
    jsonText += decoder.decode();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "INVALID_JSON", "Provide a valid JSON body.");
  }
  let raw: unknown;
  try { raw = JSON.parse(jsonText); }
  catch { throw new ApiError(400, "INVALID_JSON", "Provide a valid JSON body."); }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ApiError(400, "INVALID_INPUT", "Check the request fields and try again.");
  return parsed.data;
}

export function createHandler(getRepository: () => Repository, allowedOrigin?: string) {
  return async function handleRequest(request: Request): Promise<Response> {
    try {
      const path = new URL(request.url).pathname
        .replace(/^\/\.netlify\/functions\/featureflow(?=\/|$)/, "")
        .replace(/\/$/, "");
      if (path === "/api/v1/health") {
        if (request.method !== "GET") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET." } }, 405, {allow: "GET"});
        // This checks API liveness; it does not claim database availability.
        return json({ status: "ok", service: "featureflow" });
      }
      if (path === "/api/v1/evaluate" || path === "/api/v1/evaluate/batch") {
        if (request.method !== "POST") return json({ error: {code:"METHOD_NOT_ALLOWED", message:"Use POST."} }, 405, {allow:"POST"});
        const hash = parseKey(request);
        const batch = path.endsWith("/batch");
        const input = batch ? (await readJson(request, batchSchema)).requests : [await readJson(request, evaluateSchema)];
        const repo = getRepository();
        const scope = await repo.consumeKey(hash);
        if (scope.status === "limited") return json({ error: { code: "RATE_LIMITED", message: "The evaluation rate limit was reached." } }, 429, {"retry-after":"60"});
        if (scope.status === "invalid") throw new ApiError(401, "INVALID_API_KEY", "A valid evaluation key is required.");
        if (scope.status !== "ok") throw new ApiError(503, "TEMPORARILY_UNAVAILABLE", "Evaluation is temporarily unavailable.");
        const flags = await repo.loadFlags(scope, [...new Set(input.map(item => item.flagKey))]);
        const evaluate = (item: EvalInput) => evaluateFlag(flags.get(item.flagKey), item.context ?? {}, item.fallback ?? null, item.flagKey);
        if (batch) return json({results: input.map(evaluate)});
        const item = input[0]!;
        if (!flags.has(item.flagKey) && item.fallback === undefined) throw new ApiError(404, "FLAG_NOT_FOUND", "No matching flag was found in this environment.");
        return json(evaluate(item));
      }
      if (path === "/api/v1/api-keys") {
        if (request.method !== "POST") return json({ error: {code:"METHOD_NOT_ALLOWED", message:"Use POST."} }, 405, {allow:"POST"});
        const token = adminToken(request, allowedOrigin);
        const input = await readJson(request, keySchema);
        const key = `ff_${randomBytes(32).toString("base64url")}`;
        const record = await getRepository().createKey(token, {...input, prefix:key.slice(0, 11), hash:hashKey(key)});
        return json({key, record}, 201);
      }
      const revokeMatch = /^\/api\/v1\/api-keys\/([^/]+)$/.exec(path);
      if (revokeMatch) {
        if (request.method !== "DELETE") return json({ error: {code:"METHOD_NOT_ALLOWED", message:"Use DELETE."} }, 405, {allow:"DELETE"});
        const token = adminToken(request, allowedOrigin);
        const id = uuid.safeParse(revokeMatch[1]);
        if (!id.success) throw new ApiError(400, "INVALID_INPUT", "Use a valid key ID.");
        await getRepository().revokeKey(token, id.data);
        return new Response(null, {status:204,headers});
      }
      throw new ApiError(404, "NOT_FOUND", "This endpoint does not exist.");
    } catch (error) {
      const safe = error instanceof ApiError ? error : new ApiError(503, "TEMPORARILY_UNAVAILABLE", "The service is temporarily unavailable.");
      return json({ error: { code: safe.code, message: safe.message } }, safe.status);
    }
  };
}
