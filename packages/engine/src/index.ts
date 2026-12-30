export type FlagType = "boolean" | "string" | "number";
export type FlagValue = boolean | string | number | null;
export type ContextAttribute = FlagValue | readonly FlagValue[];
export type Operator = "equals" | "not_equals" | "contains" | "one_of";

export interface EvaluationContext {
  readonly userId?: string;
  readonly role?: string;
  readonly version?: string;
  readonly appVersion?: string;
  readonly attributes?: Readonly<Record<string, ContextAttribute>>;
}

export interface TargetingRule {
  readonly attribute: string;
  readonly operator: Operator;
  readonly operand: ContextAttribute;
  readonly value: FlagValue;
  readonly priority?: number;
}

export interface FlagDefinition {
  readonly key: string;
  readonly type: FlagType;
  readonly enabled: boolean;
  readonly defaultValue: FlagValue;
  readonly value: FlagValue;
  readonly rolloutPercentage: number;
  readonly version: number;
  readonly rules?: readonly TargetingRule[];
}

export type EvaluationReason =
  | "FLAG_NOT_FOUND"
  | "FLAG_DISABLED"
  | "TARGETING_MATCH"
  | "ROLLOUT_MATCH"
  | "DEFAULT"
  | "TYPE_MISMATCH";

export interface EvaluationResult<V extends FlagValue = FlagValue> {
  readonly flagKey: string;
  readonly value: V;
  readonly reason: EvaluationReason;
  readonly version: number | null;
}

const encoder = new TextEncoder();

/**
 * Stable bucket in [0, 100). UTF-8 FNV-1a hash with an avalanche pass.
 * This is deliberately not a cryptographic hash. Do not change the algorithm
 * without a planned rollout rebucketing.
 */
export function rolloutBucket(flagKey: string, userId: string): number {
  let hash = 0x811c9dc5;
  for (const byte of encoder.encode(JSON.stringify([flagKey, userId]))) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return ((hash >>> 0) / 0x100000000) * 100;
}

export function matchesType(type: FlagType, value: FlagValue): boolean {
  return typeof value === type && (type !== "number" || Number.isFinite(value));
}

function readAttribute(context: EvaluationContext, attribute: string): ContextAttribute | undefined {
  if (attribute === "userId" || attribute === "role") return context[attribute];
  if (attribute === "version" || attribute === "appVersion") return context[attribute] ?? (attribute === "version" ? context.appVersion : context.version);
  const name = attribute.startsWith("attributes.") ? attribute.slice("attributes.".length) : attribute;
  return context.attributes && Object.hasOwn(context.attributes, name) ? context.attributes[name] : undefined;
}

const isScalar = (value: ContextAttribute): value is FlagValue =>
  value === null || typeof value === "boolean" || typeof value === "string" || (typeof value === "number" && Number.isFinite(value));

/** A missing attribute never matches, including for inequality. */
export function ruleMatches(rule: TargetingRule, context: EvaluationContext): boolean {
  const attribute = readAttribute(context, rule.attribute);
  if (attribute === undefined) return false;
  switch (rule.operator) {
    case "equals": return isScalar(attribute) && isScalar(rule.operand) && attribute === rule.operand;
    case "not_equals": return isScalar(attribute) && isScalar(rule.operand) && attribute !== rule.operand;
    case "contains":
      return typeof attribute === "string" && typeof rule.operand === "string"
        ? rule.operand.length > 0 && attribute.includes(rule.operand)
        : Array.isArray(attribute) && isScalar(rule.operand) && attribute.includes(rule.operand);
    case "one_of":
      return isScalar(attribute) && Array.isArray(rule.operand) && rule.operand.includes(attribute);
    default: return false;
  }
}

const priorityOf = (rule: TargetingRule): number =>
  rule.priority !== undefined && Number.isFinite(rule.priority) ? rule.priority : 0;

/** Disabled → first matching targeting rule → rollout → configured default. */
export function evaluateFlag(
  flag: FlagDefinition | undefined,
  context: EvaluationContext = {},
  fallback: FlagValue = null,
  missingKey = "",
): EvaluationResult {
  if (!flag) return { flagKey: missingKey, value: fallback, reason: "FLAG_NOT_FOUND", version: null };
  const version = Number.isSafeInteger(flag.version) && flag.version > 0 ? flag.version : null;
  const result = (value: FlagValue, reason: EvaluationReason): EvaluationResult =>
    matchesType(flag.type, value)
      ? { flagKey: flag.key, value, reason, version }
      : { flagKey: flag.key, value: fallback, reason: "TYPE_MISMATCH", version };

  if (!flag.enabled) return result(flag.defaultValue, "FLAG_DISABLED");
  let selected: TargetingRule | undefined;
  // Equal priorities keep author order. Never reorder the caller's rules.
  for (const rule of flag.rules ?? []) {
    if ((!selected || priorityOf(rule) < priorityOf(selected)) && ruleMatches(rule, context)) {
      selected = rule;
    }
  }
  if (selected) return result(selected.value, "TARGETING_MATCH");
  const percentage = flag.rolloutPercentage;
  if (Number.isFinite(percentage) && percentage > 0 && percentage <= 100 && (
    percentage === 100 ||
    (typeof context.userId === "string" && context.userId.trim().length > 0 && rolloutBucket(flag.key, context.userId) < percentage)
  )) return result(flag.value, "ROLLOUT_MATCH");

  return result(flag.defaultValue, "DEFAULT");
}
