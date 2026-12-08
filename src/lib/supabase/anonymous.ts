import { createClient } from "@/lib/supabase/client";

export async function ensureAnonymousSession() {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user) return session.user;

  const { data, error: signInError } = await supabase.auth.signInAnonymously();
  if (signInError) throw signInError;
  if (!data.user) throw new Error("Could not create a temporary session.");
  return data.user;
}
