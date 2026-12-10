import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type AppRole = "candidate" | "moderator" | "support" | "superadmin";

interface AuthenticatedAccount {
  id: string;
  email: string;
  username: string;
  fullName: string;
  role: AppRole;
  status: "active" | "suspended" | "deleted";
}

const STAFF_ROLES = new Set<AppRole>(["superadmin", "moderator", "support"]);

export function isStaffRole(role: AppRole): boolean {
  return STAFF_ROLES.has(role);
}

/**
 * Fetches the authenticated user + database-verified `profiles` row on the server.
 * Never trusts JWT metadata for authorization (`SUPABASE_ISOLATION_SUPERADMIN_SPEC.md` §3.1).
 */
export const getCurrentAccount = cache(
  async (): Promise<AuthenticatedAccount | null> => {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return null;

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) return null;

    const { data: profile, error: profError } = await supabase
      .from("profiles")
      .select("id, email, username, full_name, role, status")
      .eq("id", user.id)
      .maybeSingle();

    if (profError || !profile || profile.status !== "active") {
      return null;
    }

    return {
      id: profile.id,
      email: profile.email || user.email || "",
      username: profile.username || "",
      fullName: profile.full_name || profile.username || profile.email || "User",
      role: profile.role as AppRole,
      status: profile.status as AuthenticatedAccount["status"],
    };
  }
);
