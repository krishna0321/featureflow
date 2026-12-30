import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const input = process.env.VITE_SUPABASE_URL;
let connect = "'self'";
if (input) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('VITE_SUPABASE_URL must be an HTTPS origin for deployment.');
  }
  connect += ' ' + url.origin;
}
const csp = [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src " + connect,
  "frame-src 'none'",
  "upgrade-insecure-requests"
].join('; ');
const lines = [
  '/*',
  '  Content-Security-Policy: ' + csp,
  '  X-Content-Type-Options: nosniff',
  '  X-Frame-Options: DENY',
  '  Referrer-Policy: strict-origin-when-cross-origin',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  '  Strict-Transport-Security: max-age=31536000',
  '',
];
writeFileSync(fileURLToPath(new URL('../apps/web/dist/_headers', import.meta.url)), lines.join('\n'));
