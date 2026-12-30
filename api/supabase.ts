import type { FlagDefinition } from "../packages/engine/src/index.ts";
import { ApiError, type Repository } from "./handler.ts";

type JsonValue = boolean | string | number;
type FlagRow = { id: string; key: string; type: FlagDefinition["type"]; default_value: JsonValue; flag_configurations: ConfigRow[] };
type ConfigRow = { enabled: boolean; value: JsonValue; rollout_percentage: number; version: number; targeting_rules: RuleRow[] };
type Rule = NonNullable<FlagDefinition["rules"]>[number];
type RuleRow = Rule & { priority: number };
type ResultRecord = Record<string, unknown>;

export function supabaseRepository(env: NodeJS.ProcessEnv = process.env, fetcher = fetch): Repository {
  const notConfigured = () => new ApiError(503, "DATABASE_NOT_CONFIGURED", "The application database is not configured.");
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const userKey = env.SUPABASE_PUBLISHABLE_KEY ?? env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY;
  const serverKey = env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SECRET_KEY;
  let configuredUrl: URL | undefined;
  if (url) {
    try {
      const parsed = new URL(url);
      if (!parsed.username && !parsed.password && !parsed.search && !parsed.hash &&
        (parsed.protocol === "https:" || (parsed.protocol === "http:" && ["127.0.0.1","localhost","[::1]"].includes(parsed.hostname)))) {
        configuredUrl = parsed;
      }
    } catch { /* Invalid developer configuration fails closed. */ }
  }

  async function rest<T>(path: string, opts: { body?: object; token?: string; service?: boolean } = {}): Promise<T> {
    const apiKey = opts.service ? serverKey : userKey;
    if (!configuredUrl || !apiKey) throw notConfigured();
    const authorization = opts.token ?? (opts.service && apiKey.startsWith("eyJ") ? apiKey : undefined);
    const response = await fetcher(new URL(`/rest/v1/${path}`, configuredUrl), {
      method: opts.body === undefined ? "GET" : "POST",
      headers: {
        apikey: apiKey,
        accept: "application/json",
        ...(authorization ? {Authorization: `Bearer ${authorization}`} : {}),
        ...(opts.body === undefined ? {} : {"content-type":"application/json"}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      if (!opts.service) {
        if (response.status === 401) throw new ApiError(401, "AUTH_REQUIRED", "Your session has expired or is invalid.");
        if (response.status === 403) throw new ApiError(403, "ACCESS_DENIED", "You do not have permission to manage keys for this scope.");
        if (response.status === 404) throw new ApiError(404, "KEY_SCOPE_NOT_FOUND", "The requested key or scope is unavailable.");
        if (response.status === 409) throw new ApiError(409, "KEY_CONFLICT", "The key could not be changed. Reload and try again.");
        if (response.status === 400) throw new ApiError(400, "KEY_CHANGE_REJECTED", "The key change was rejected. Check its project and environment.");
      }
      throw new ApiError(503, "DATA_UNAVAILABLE", "The application database is temporarily unavailable.");
    }
    if (response.status === 204) return undefined as T;
    const raw = await response.text();
    return (raw ? JSON.parse(raw) : undefined) as T;
  }

  function select<T>(table: string, params: Record<string, string>) {
    return rest<T[]>(`${table}?${new URLSearchParams(params)}`, {service:true});
  }

  return {
    async consumeKey(hash) {
      const result = await rest<ResultRecord | ResultRecord[]>("rpc/consume_evaluation_key", {body:{p_key_hash:hash}, service:true});
      const row = Array.isArray(result) ? result[0] : result;
      if (row?.status === "ok" && typeof row.project_id === "string" && typeof row.environment_id === "string") {
        return {status:"ok",projectId:row.project_id,environmentId:row.environment_id};
      }
      if (row?.status === "limited" || row?.status === "invalid") return {status:row.status};
      throw new ApiError(503, "DATA_UNAVAILABLE", "The application database is temporarily unavailable.");
    },
    async loadFlags(scope, keys) {
      // Every privileged read is narrowed to the project from the validated key.
      const project_id = `eq.${scope.projectId}`;
      const rows = await select<FlagRow>("feature_flags", {
        select:"id,key,type,default_value,flag_configurations!inner(enabled,value,rollout_percentage,version,targeting_rules(priority,attribute,operator,operand,value))",
        project_id,
        archived_at:"is.null",
        key:`in.(${keys.join(",")})`,
        "flag_configurations.project_id":project_id,
        "flag_configurations.environment_id":`eq.${scope.environmentId}`,
        "flag_configurations.targeting_rules.order":"priority.asc,id.asc",
      });
      const flags = new Map<string, FlagDefinition>();
      for (const row of rows) {
        const config = row.flag_configurations[0];
        if (!config) continue;
        flags.set(row.key, {
          key:row.key, type:row.type, defaultValue:row.default_value, enabled:config.enabled,
          value:config.value, rolloutPercentage:config.rollout_percentage, version:config.version,
          rules:config.targeting_rules,
        });
      }
      return flags;
    },
    async createKey(token, input) {
      const result = await rest<ResultRecord | ResultRecord[]>("rpc/create_api_key", {token,body:{
        p_project_id:input.projectId, p_environment_id:input.environmentId, p_name:input.name,
        p_prefix:input.prefix, p_key_hash:input.hash, ...(input.rotateId ? {p_rotate_id:input.rotateId} : {}),
      }});
      const row = Array.isArray(result) ? result[0] : result;
      if (!row || typeof row.id !== "string") throw new ApiError(503, "DATA_UNAVAILABLE", "Could not confirm key creation.");
      // Explicit output allowlist, even if the RPC is later extended.
      return Object.fromEntries(["id","project_id","environment_id","name","prefix","created_at","created_by","last_used_at","revoked_at"].filter(key => Object.hasOwn(row,key)).map(key => [key,row[key]]));
    },
    async revokeKey(token,id) {
      const changed = await rest<boolean>("rpc/revoke_api_key", {token,body:{p_id:id}});
      if (!changed) throw new ApiError(404, "KEY_NOT_FOUND", "The requested key was not found.");
    },
  };
}
