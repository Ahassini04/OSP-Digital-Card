import { createClient, SupabaseClient } from "@supabase/supabase-js";

let supabase: SupabaseClient;

export function getSupabase(): SupabaseClient {
  if (!supabase) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) {
      throw new Error(
        "Missing SUPABASE_URL or SUPABASE_SECRET_KEY environment variables"
      );
    }
    supabase = createClient(url, key, {
      db: { schema: "public" },
      auth: { persistSession: false },
    });
  }
  return supabase;
}
