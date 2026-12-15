import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

/**
 * Verifies the logged-in user's current password using an isolated non-persistent
 * client so the active session cannot drop, then updates the login password.
 */
export async function verifyAndUpdateCurrentUserPassword(params: {
  email: string;
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  const { email, currentPassword, newPassword } = params;
  const baseUrl = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  const verifier = createClient(baseUrl, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { error: verifyErr } = await verifier.auth.signInWithPassword({
    email,
    password: currentPassword,
  });
  await verifier.auth.signOut().catch(() => {});

  if (verifyErr) {
    throw new Error("A palavra-passe atual está incorreta.");
  }

  const { error: updErr } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (updErr) throw updErr;
}
