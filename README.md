# FeatureFlow

**Control features. Release with confidence.**

FeatureFlow is a standalone feature-flag manager. Change a flag by environment, preview the decision for a test identity, and evaluate it from another application's server without redeploying that application.

**Developer:** [Krishna Pathak](https://krishna-pathak-portfolio.netlify.app/), Full-Stack Developer · [GitHub](https://github.com/krishna0321) · [LinkedIn](https://www.linkedin.com/in/krishna-pathak-dev/). This portfolio project was developed with AI assistance. No affiliation with any similarly named service is implied.

## Try it locally

Node.js 24 and npm are required. The interactive public demo does not need a database, an account, or an API key; it evaluates realistic sample flags in your browser. The authenticated dashboard and server-side evaluation API require a separate Supabase environment.

```powershell
npm ci
npm run dev
```

Open http://localhost:5173. For the full stack, follow [Windows setup](docs/WINDOWS.md) to initialize Supabase with the included migration and start the API. Never copy production secrets to the browser or into source control.

| Component | Source |
|---|---|
| React and TypeScript dashboard and interactive demo | `apps/web` |
| Node/TypeScript REST API and Netlify function adapter | `api`, `netlify/functions` |
| Shared, deterministic flag evaluator | `packages/engine` |
| Typed server-side JavaScript/TypeScript SDK | [SDK usage](packages/sdk/README.md) |
| PostgreSQL schema, policies and migrations | `supabase` |

Projects separate Development, Staging, and Production flags. Boolean, string, and number flags support environment-specific values, stable rollout bucketing, and ordered targeting rules. Evaluation keys are scoped to an environment; clients should supply a safe fallback. **A feature flag is not an access control.**

## Verify and extend

```powershell
npm run verify
npx playwright install chromium
npm run test:browser
npm run audit:production
```

- [Architecture and database diagram](docs/ARCHITECTURE.md)
- [Local playground screenshot](docs/screenshots/featureflow-playground-1440.png)
- [REST API and SDK](docs/API-SDK.md)
- [Verification and release status](docs/VERIFICATION.md)
- [Separate deployment and security requirements](docs/DEPLOYMENT.md)
- [Contributing](CONTRIBUTING.md)
- [Security reporting](SECURITY.md)
- [Changelog](CHANGELOG.md)
- [MIT license](LICENSE) for the standalone project source; dependencies keep their own licenses.

`node --env-file-if-exists=.env examples/evaluate.ts new-dashboard demo-42` runs a server-side SDK example after you configure the API URL and evaluation key. Use synthetic identities only.

No public repository, npm package, or hosted application is implied by this local release candidate. See the verification notes for measured results and release gates.
