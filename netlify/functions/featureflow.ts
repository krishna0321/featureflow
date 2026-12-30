import { createHandler } from "../../api/handler.ts";
import { supabaseRepository } from "../../api/supabase.ts";

export const config = { path: "/api/v1/*" };
export default createHandler(() => supabaseRepository(), process.env.FEATUREFLOW_ALLOWED_ORIGIN ?? process.env.APP_ORIGIN);
