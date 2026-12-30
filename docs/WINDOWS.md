# Run FeatureFlow on Windows

Use Node.js 24, PowerShell and [Docker Desktop with WSL 2](https://docs.docker.com/desktop/setup/install/windows-install/). For a personal project, check Docker Desktop's license; if your workplace requires a paid license, do not install it there without authorization. No hosted accounts, billing, or public deployment are needed to run this local path. A first launch downloads npm packages and Docker images.

1. Extract the source ZIP (or clone the published repository if a real URL has been supplied). In PowerShell enter the folder containing the root `package.json`; verify `node --version` reports `v24.x`. Start Docker Desktop and make sure `docker info` works.
2. Install from the lockfile, then launch [Supabase CLI via npx](https://supabase.com/docs/guides/local-development/cli/getting-started):

```powershell
npm ci
# Run init only if this checkout does not already include config.toml.
if (-not (Test-Path .\supabase\config.toml)) { npx supabase init }
npx supabase start
npx supabase db reset
npx supabase status
```

**Local-only:** `db reset` deletes and recreates local database contents and reapplies migrations. Never pass linked/remote options. The CLI reports the local API URL, public key, privileged secret, and local mail viewer URL. Use the local values, not production keys.

3. Prepare the config. Keep `.env` private and never commit it. Vite loads environment files relative to its root; use a separate frontend file containing only public values:

```powershell
Copy-Item .env.example .env
notepad .env
notepad .\apps\web\.env.local
```

Paste only these two public variables into the web file; use the exact values from local Supabase status:

```dotenv
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_LOCAL_PUBLIC_KEY
```

In root `.env`, set `SUPABASE_URL`, the public `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`), and the function-only `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`, matching the key type shown by your CLI). Set `FEATUREFLOW_ALLOWED_ORIGIN=http://127.0.0.1:5173` for the commands below. Only browser-safe keys may start with `VITE_`.

4. Run two terminals, both in the project root:

```powershell
# Terminal 1
npm run api
# Terminal 2
npm run dev -w @featureflow/web -- --host 127.0.0.1 --port 5173 --strictPort
```

Open Vite's printed URL (normally `http://127.0.0.1:5173/`) and check the same-origin health URL from another terminal:

```powershell
Invoke-RestMethod http://127.0.0.1:5173/api/v1/health
npm run verify
```

The health route checks API liveness, not database or mail readiness. Run an actual signed-in workflow against your **local** database before claiming integration works. For confirmation/reset, read the message in the local mail viewer shown by `npx supabase status`; it is not external email delivery. Stop both apps with Ctrl+C; stop your local Supabase containers with `npx supabase stop`. Keep local Windows validation distinct from any cloud/Linux tests in the release report.
