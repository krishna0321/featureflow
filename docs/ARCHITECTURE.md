# FeatureFlow architecture

FeatureFlow separates the dashboard's management lane from its environment-scoped runtime evaluation lane. The public playground uses illustrative data and cannot manage a real project.

```mermaid
flowchart LR
  Owner[Project owner] --> UI[React and TypeScript dashboard]
  UI --> Auth[Supabase Auth]
  UI -->|Session-authorized management| DB[(Supabase PostgreSQL)]
  Client[Integrating application's server] --> SDK[FeatureFlow SDK]
  SDK -->|Environment evaluation key| API[Evaluation HTTP API]
  API -->|Scoped configuration lookup and rate check| DB
  API --> Engine[Deterministic evaluation]
  Demo[Public demo] --> Fixture[Synthetic contexts and flags]
  DB --> Audit[Project activity]
```

Use Supabase Auth for identity and PostgreSQL constraints, restricted privileges and Row-Level Security for data access. A browser session and an environment evaluation key are different credentials; an evaluation key must not grant dashboard or administrative access. SDK callers should pass trusted, server-derived context when targeting relies on roles. A flag is **not** a substitute for application authorization.

## Entity relationships

```mermaid
erDiagram
  AUTH_USERS ||--o| PROFILES : has
  AUTH_USERS ||--o{ PROJECTS : owns
  AUTH_USERS ||--o{ PROJECT_MEMBERS : joins
  PROJECTS ||--o{ PROJECT_MEMBERS : contains
  PROJECTS ||--o{ ENVIRONMENTS : contains
  PROJECTS ||--o{ FEATURE_FLAGS : contains
  PROJECTS ||--o{ FLAG_CONFIGURATIONS : scopes
  FEATURE_FLAGS ||--o{ FLAG_CONFIGURATIONS : has
  ENVIRONMENTS ||--o{ FLAG_CONFIGURATIONS : applies
  FLAG_CONFIGURATIONS ||--o{ TARGETING_RULES : orders
  ENVIRONMENTS ||--o{ API_KEYS : scopes
  API_KEYS ||--o| EVALUATION_RATE : limits
  PROJECTS ||--o{ AUDIT_LOGS : records
  AUTH_USERS o|--o{ AUDIT_LOGS : acts
```

- Environment keys and flag keys are unique within a project. A configuration is unique per flag and environment.
- Composite project foreign keys keep flags, environments, configurations and credentials from pointing across projects.
- Key metadata can be managed without re-exposing the original secret. Only hashes belong in the key store. Never add a raw key to audit details.
- Audit records describe project changes with IDs and timestamps. They are operational history, not an external compliance log or request analytics.
- Project membership is represented in the database. Do not infer invitation or team-management support from that table; only the documented product workflows are supported.
- The internal evaluation-rate relation is not a public analytics dashboard.
