import {createClient} from '@supabase/supabase-js';
const env=import.meta.env;
const supaUrl=env.VITE_SUPABASE_URL;
const supaKey=env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
export const supabase=supaUrl&&supaKey?createClient(supaUrl,supaKey):null;
export const apiBase=(env.VITE_FEATUREFLOW_API_URL||'').replace(/\/$/,'');
export async function api<T>(path:string,init:RequestInit={}):Promise<T>{
 const {data}=await supabase?.auth.getSession()??{data:null};
 const r=await fetch(apiBase+path,{...init,headers:{'Content-Type':'application/json',...(data?.session?{Authorization:'Bearer '+data.session.access_token}:{}),...init.headers}});
 const json=await r.json().catch(()=>null);if(!r.ok)throw new Error(json?.error?.message||json?.message||(typeof json?.error==='string'?json.error:null)||'Request failed ('+r.status+').');return json as T;
}
export const errorText=(e:unknown)=>e instanceof Error?e.message:typeof e==='string'?e:'Something went wrong. Please try again.';
