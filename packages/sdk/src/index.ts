import type { EvaluationContext, EvaluationReason, FlagValue } from "../../engine/src/index.ts";

type TransportReason = "NETWORK_ERROR" | "TIMEOUT" | "REQUEST_FAILED" | "INVALID_RESPONSE";
export type SDKReason = EvaluationReason | TransportReason;
export interface ClientEvaluation<V extends FlagValue = FlagValue> {
  readonly flagKey: string;
  readonly value: V;
  readonly reason: SDKReason;
  readonly version: number | null;
}

export interface EvaluationRequest {
  readonly flagKey: string;
  readonly context?: EvaluationContext;
  readonly fallback?: FlagValue;
}

export interface FeatureFlowClientOptions {
  readonly endpoint: string;
  readonly apiKey: string;
  readonly timeoutMs?: number;
  readonly fetch?: typeof globalThis.fetch;
}

type InferredValue<F extends FlagValue> = F extends boolean ? boolean : F extends string ? string : F extends number ? number : FlagValue;

const knownReasons = new Set<SDKReason>([
  "FLAG_NOT_FOUND", "FLAG_DISABLED", "TARGETING_MATCH", "ROLLOUT_MATCH", "DEFAULT", "TYPE_MISMATCH",
]);

const failure = <F extends FlagValue>(flagKey: string, value: F, reason: SDKReason): ClientEvaluation<F> =>
  ({ flagKey, value, reason, version: null });

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const isValue = (value: unknown): value is FlagValue => value === null || typeof value === "boolean" || typeof value === "string" || (typeof value === "number" && Number.isFinite(value));

function validateResult(flagKey: string, fallback: FlagValue, data: unknown): ClientEvaluation {
  if (!isRecord(data) || data.flagKey !== flagKey || typeof data.reason !== "string" ||
      !knownReasons.has(data.reason as SDKReason) || !isValue(data.value) ||
      (data.version !== null && (typeof data.version !== "number" || !Number.isSafeInteger(data.version) || data.version < 1))) {
    return failure(flagKey, fallback, "INVALID_RESPONSE");
  }
  if (fallback !== null && typeof data.value !== typeof fallback) return failure(flagKey, fallback, "TYPE_MISMATCH");
  return { flagKey, value: data.value, reason: data.reason as SDKReason, version: data.version };
}

function resolveEvaluate(endpoint: string): URL {
  let url: URL;
  try { url = new URL(endpoint); } catch { throw new Error("FeatureFlow requires a valid API endpoint URL."); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("FeatureFlow requires HTTPS, except on loopback for local development.");
  }
  const base = url.pathname.replace(/\/+$/, "");
  url.pathname = base.endsWith("/api/v1/evaluate") ? base : base.endsWith("/api/v1") ? base + "/evaluate" : base + "/api/v1/evaluate";
  return url;
}

type ResponseData =
  | { readonly data: unknown }
  | { readonly reason: TransportReason | "FLAG_NOT_FOUND" };

export class FeatureFlowClient {
  readonly #evaluateURL: URL;
  readonly #apiKey: string;
  readonly #timeoutMs: number;
  readonly #fetch: typeof globalThis.fetch;

  constructor(options: FeatureFlowClientOptions) {
    if (typeof document !== "undefined") throw new Error("FeatureFlow SDK is server-only. Never bundle an environment API key.");
    this.#evaluateURL = resolveEvaluate(options.endpoint);
    if (typeof options.apiKey !== "string" || options.apiKey.trim() === "" || /[\r\n]/.test(options.apiKey)) {
      throw new Error("FeatureFlow requires an API key.");
    }
    this.#apiKey = options.apiKey;
    const timeoutMs = options.timeoutMs ?? 2500;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60000) {
      throw new Error("FeatureFlow timeoutMs must be an integer from 1 through 60000.");
    }
    this.#timeoutMs = timeoutMs;
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async #request(url: URL, payload: EvaluationRequest | { requests: readonly EvaluationRequest[] }): Promise<ResponseData> {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<ResponseData>(resolve => {
        timeout = setTimeout(() => {
          resolve({ reason: "TIMEOUT" });
          controller.abort();
        }, this.#timeoutMs);
      });
      const request = async (): Promise<ResponseData> => {
        try {
          const response = await this.#fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Accept": "application/json", "Authorization": "Bearer " + this.#apiKey },
            redirect: "error",
            signal: controller.signal,
            body: JSON.stringify(payload),
          });
          if (!response.ok) {
            if (response.status === 404 && "flagKey" in payload) {
              const errorBody: unknown = await response.json().catch(() => null);
              if (isRecord(errorBody) && isRecord(errorBody.error) && errorBody.error.code === "FLAG_NOT_FOUND") {
                return { reason: "FLAG_NOT_FOUND" };
              }
            }
            return { reason: "REQUEST_FAILED" };
          }
          try { return { data: await response.json() }; } catch { return { reason: "INVALID_RESPONSE" }; }
        } catch {
          return { reason: controller.signal.aborted ? "TIMEOUT" : "NETWORK_ERROR" };
        }
      };
      return await Promise.race([deadline, request()]);
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
  }

  async evaluate<F extends FlagValue = null>(
    flagKey: string,
    context: EvaluationContext = {},
    fallback: F = null as F,
  ): Promise<ClientEvaluation<InferredValue<F>>> {
    const response = await this.#request(this.#evaluateURL, { flagKey, context, fallback });
    const result = "reason" in response
      ? failure(flagKey, fallback, response.reason)
      : validateResult(flagKey, fallback, response.data);
    return result as ClientEvaluation<InferredValue<F>>;
  }

  async isEnabled(flagKey: string, context: EvaluationContext = {}, fallback = false): Promise<boolean> {
    return (await this.evaluate(flagKey, context, fallback)).value;
  }

  async evaluateBatch(requests: readonly EvaluationRequest[]): Promise<ClientEvaluation[]> {
    if (!requests.length) return [];
    const url = new URL(this.#evaluateURL);
    // Batch is a sibling route, not a subroute of /evaluate.
    url.pathname = url.pathname.replace(/\/evaluate$/, "/evaluate/batch");
    const response = await this.#request(url, { requests });
    if ("reason" in response) return requests.map(req => failure(req.flagKey, req.fallback ?? null, response.reason));
    const results = isRecord(response.data) && Array.isArray(response.data.results) ? response.data.results : null;
    if (!results || results.length !== requests.length) {
      return requests.map(req => failure(req.flagKey, req.fallback ?? null, "INVALID_RESPONSE"));
    }
    return requests.map((req, index) => validateResult(req.flagKey, req.fallback ?? null, results[index]));
  }
}

export type { EvaluationContext, FlagValue };
