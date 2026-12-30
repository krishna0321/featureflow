# FeatureFlow evaluation engine

The same pure TypeScript entry point runs in the browser simulator and on the server. Use a server boundary for private configurations; only public, clearly labeled demonstration rules belong in a browser bundle.

1. A missing flag returns the caller's fallback and no configuration version.
2. A disabled flag returns its configured default. Targeting and rollout are skipped.
3. Rules are evaluated by ascending numeric priority (unspecified defaults to 0). Equal priorities preserve the caller's order. The first matching rule supplies the result.
4. If no rule matches, percentage rollout uses a deterministic bucket keyed by both flag key and user ID. At 0%, no context enters the rollout. At 100%, all contexts enter (including anonymous contexts). Otherwise an absent or blank stable user ID gets the configured default.
5. No match returns the configured default. A selected value of the wrong type returns the caller fallback and `TYPE_MISMATCH`. An invalid percentage fails closed to the configured default.

Supported types are boolean, string and finite number. Equality and membership are case-sensitive and exact; no string/number coercion. Missing attributes never match, including inequality. `contains` is a nonempty substring test for strings and a membership test for simple arrays. Built-in fields are `userId`, `role`, and `version` (also accepts `appVersion`); simple custom fields may use `attributes.field` or `field`.

The bucket implementation uses FNV-1a over UTF-8 JSON of [flag key, user ID], followed by a 32-bit avalanche. It is not cryptographic. Increasing the percentage retains users already in the cohort, assuming the key, identifier and algorithm are unchanged. The same key and identity intentionally track the same bucket across environments, but each environment supplies its own rollout percentage and configuration.
