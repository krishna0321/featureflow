import assert from "node:assert/strict";
import test from "node:test";
import { evaluateFlag, rolloutBucket, ruleMatches } from "../src/index.ts";
import type { FlagDefinition, TargetingRule } from "../src/index.ts";

const defaultFlag: FlagDefinition = {
  key: "new-dashboard", type: "boolean", enabled: true, defaultValue: false,
  value: true, rolloutPercentage: 0, version: 1, rules: [],
};
const alpha: TargetingRule = { attribute: "role", operator: "equals", operand: "beta", value: true, priority: 10 };
const check = (changes: Partial<FlagDefinition>, context = {}) => evaluateFlag({ ...defaultFlag, ...changes }, context, false);
test("missing flag returns caller fallback without inventing a config version", () => {
  assert.deepEqual(evaluateFlag(undefined, {}, "safe", "missing"), { flagKey: "missing", value: "safe", reason: "FLAG_NOT_FOUND", version: null });
});
test("disabled flag always uses configured default even with targeting and 100% rollout", () => {
  assert.deepEqual(check({ enabled: false, rolloutPercentage: 100, rules: [alpha] }, { role: "beta" }), { flagKey: "new-dashboard", value: false, reason: "FLAG_DISABLED", version: 1 });
});
test("lowest matching priority wins and equal priority keeps input order", () => {
  const later = { ...alpha, value: false, priority: 1 };
  const rules = Object.freeze([alpha, later, { ...later, value: true }]);
  assert.equal(check({ rolloutPercentage: 100, rules }, { role: "beta" }).value, false);
  assert.equal(check({ rolloutPercentage: 100, rules }, { role: "beta" }).reason, "TARGETING_MATCH");
  assert.equal(rules[0], alpha);
});
test("rollout boundaries and anonymous users", () => {
  assert.equal(check({}, { userId: "a" }).reason, "DEFAULT");
  assert.equal(check({ rolloutPercentage: 100 }).reason, "ROLLOUT_MATCH");
  assert.equal(check({ rolloutPercentage: 99 }).reason, "DEFAULT");
  for (const invalid of [-1, 101, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(check({ rolloutPercentage: invalid }, { userId: "a" }).reason, "DEFAULT");
  }
});
test("bucketing is stable, flag-specific and monotonic as percentage grows", () => {
  const users = Array.from({ length: 1000 }, (_, i) => "user-" + i);
  const buckets = users.map(id => rolloutBucket("new-dashboard", id));
  assert.deepEqual(buckets, users.map(id => rolloutBucket("new-dashboard", id)));
  const selected = users.filter(id => check({ rolloutPercentage: 25 }, { userId: id }).value);
  assert.ok(selected.length > 200 && selected.length < 300);
  assert.ok(selected.every(id => check({ rolloutPercentage: 50 }, { userId: id }).value));
  assert.ok(users.some(id => rolloutBucket("other-flag", id) !== rolloutBucket("new-dashboard", id)));
  assert.notEqual(rolloutBucket("a|b", "c"), rolloutBucket("a", "b|c"));
  assert.equal(rolloutBucket("new-dashboard", "user-123"), 3.036541910842061);
  assert.equal(rolloutBucket("新", "测试"), 99.5070151053369);
  assert.ok(rolloutBucket("新", "测试") >= 0 && rolloutBucket("新", "测试") < 100);
});
test("rule operators accept only appropriate exact types and missing attributes never match", () => {
  const sample = { role: "member", version: "1.2.3", attributes: { colors: ["red", "blue"], score: 7, explicitlyNull: null } };
  assert.equal(ruleMatches({ ...alpha, attribute: "appVersion", operator: "contains", operand: "1.2" }, sample), true);
  assert.equal(ruleMatches({ ...alpha, attribute: "colors", operator: "contains", operand: "red" }, sample), true);
  assert.equal(ruleMatches({ ...alpha, attribute: "attributes.score", operator: "one_of", operand: [7, 9] }, sample), true);
  assert.equal(ruleMatches({ ...alpha, attribute: "score", operand: "7" }, sample), false);
  assert.equal(ruleMatches({ ...alpha, attribute: "missing", operator: "not_equals", operand: 7 }, sample), false);
  assert.equal(ruleMatches({ ...alpha, attribute: "constructor", operator: "not_equals", operand: null }, sample), false);
  assert.equal(ruleMatches({ ...alpha, attribute: "explicitlyNull", operand: null }, sample), true);
  assert.equal(ruleMatches({ ...alpha, operand: "admin", operator: "not_equals" }, sample), true);
});
test("supports string and numeric flags without coercion or non-finite values", () => {
  assert.equal(check({ type: "string", defaultValue: "baseline", value: "trial", rolloutPercentage: 100 }).value, "trial");
  assert.equal(check({ type: "number", defaultValue: 3, value: 7, rolloutPercentage: 100 }).value, 7);
  assert.equal(check({ type: "number", defaultValue: 3, value: Number.NaN, rolloutPercentage: 100 }).reason, "TYPE_MISMATCH");
  assert.equal(check({ defaultValue: "false" }).value, false);
  assert.equal(check({ defaultValue: "false" }).reason, "TYPE_MISMATCH");
});
