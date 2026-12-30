import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
const index = readFileSync(path.join(dir, 'index.html'), 'utf8');
const headers = readFileSync(path.join(dir, '_headers'), 'utf8');
assert.match(index, /FeatureFlow/);
assert.match(headers, /script-src 'self'/);
assert.match(headers, /frame-ancestors 'none'/);
assert.match(headers, /object-src 'none'/);
const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(x => x.isFile());
assert.ok(files.some(x => x.name.endsWith('.js')), 'Missing executable browser bundles');
assert.ok(files.some(x => x.name.endsWith('.css')), 'Missing styles');
const secretInputs = ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY'].map(key => process.env[key]).filter(Boolean);
for (const file of files) {
  assert.ok(!/^\.|(?:\.map|\.sql|\.ts|\.zip)$/i.test(file.name), 'Unexpected release asset: ' + file.name);
  if (!/\.(?:js|html|css|json)$/i.test(file.name)) continue;
  const raw = readFileSync(path.join(file.parentPath, file.name), 'utf8');
  for (const secret of secretInputs) assert.ok(!raw.includes(secret), 'Privileged credential found in ' + file.name);
}
console.log('Static release allowlist checks passed: ' + files.length + ' files. This is not a runtime security audit.');
