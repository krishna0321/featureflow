import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const db = new PGlite()
await db.exec(`
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated,anon,service_role;
`)
const list = (directory) => readdirSync(new URL(directory, import.meta.url)).filter((name) => name.endsWith('.sql')).sort().map((name) => fileURLToPath(new URL(directory + name, import.meta.url)));
const files = process.argv.length > 2 ? process.argv.slice(2) : [...list('../supabase/migrations/'), ...list('../supabase/tests/')];
for(const arg of files){
  try{
   await db.exec(readFileSync(arg,'utf8'))
   console.log('Passed',arg)
  }catch(e){console.error('Failed',arg,e.message,e.detail??'',e.where??'',e.position??'');await db.close();process.exit(1)}
}
await db.close()
