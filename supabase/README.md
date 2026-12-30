# Database setup and boundaries

Apply `migrations/202612180001_featureflow.sql` as the privileged Supabase
migration role in a new project. Do not expose the `featureflow_internal`
schema through the Data API. Keep the Supabase secret/service role key only
in the trusted evaluation API environment. The dashboard's publishable key
relies on Supabase Auth and Row-Level Security; it is not the evaluation key.

With the Supabase CLI, initialize local configuration (`supabase init` if no
config exists), set Auth site and redirect URLs for your frontend, and use
`supabase start` then `supabase db reset` in a **disposable local project
only**. To run the role assertions, use the local DB URL printed by
`supabase status`:

```sh
psql "${LOCAL_DB_URL}" -v ON_ERROR_STOP=1 -f supabase/tests/tenant_isolation.sql
```

The SQL test rolls back and does not require a deployed frontend or test
secrets. It assumes the migration has been applied. It does not substitute
for testing hosted Supabase Auth mail/redirects or PostgREST serialization.

- Projects automatically create owner membership plus Development, Staging,
  and Production environments. Every new flag/environment pair starts with
  an independent disabled configuration.
- A member can read the project's data; only owner/editor can change
  environments and flags. Project changes and key lifecycle are owner-only.
  This version has no invitation or user-facing membership management.
- Environment settings and targeting rules are edited with the transactional
  version-checked RPC. Production configuration updates require an explicit
  confirmation flag. This confirmation prevents accidental writes, not
  unauthorized writes; membership and grants provide authorization.
- Raw evaluation keys are generated server-side and shown only when issued.
  The DB normalizes status and scopes each valid key to an environment.
  Key hashes aren't readable via the authenticated role. The rate window
  is per key and shared across API instances. Invalid requests don't create
  rate records; API-level rate controls are still needed.
- Audit entries record allowlisted metadata, not secrets, targeting operands,
  or values. Project deletion removes its tenant-scoped activity and data.
- The public demo uses isolated synthetic fixtures in application code. The
  migration doesn't create demonstration user accounts or changes to an
  existing portfolio, repository, or academic app.

Official references: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security),
[function privileges](https://supabase.com/docs/guides/database/functions).
