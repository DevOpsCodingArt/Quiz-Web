import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AdminWhoAmI,
  StaffAgencyRow,
  StaffExamRow,
} from "@/lib/types/admin";

export async function getAdminWhoAmI(): Promise<AdminWhoAmI | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data, error } = await supabase.rpc("admin_whoami");
  if (error || !data) return null;
  return data as AdminWhoAmI;
}

export async function requireAdminAccess(options?: {
  allowMfaPage?: boolean;
  requireSuperadmin?: boolean;
  requireUsersAccess?: boolean;
  requireContentAccess?: boolean;
  nextPath?: string;
}): Promise<AdminWhoAmI> {
  const whoami = await getAdminWhoAmI();
  if (!whoami) {
    notFound();
  }

  if (!options?.allowMfaPage && whoami.requires_mfa) {
    const next = options?.nextPath || "/admin";
    redirect(`/admin/mfa?next=${encodeURIComponent(next)}`);
  }

  if (options?.requireSuperadmin && !whoami.is_superadmin) {
    if (whoami.role === "moderator") redirect("/admin/mcqs");
    if (whoami.role === "support") redirect("/admin/users");
    notFound();
  }

  if (options?.requireUsersAccess && !whoami.can_view_users) {
    if (whoami.role === "moderator") redirect("/admin/mcqs");
    notFound();
  }

  if (options?.requireContentAccess && !whoami.can_edit_content) {
    if (whoami.role === "support") redirect("/admin/users");
    notFound();
  }

  return whoami;
}

export async function getStaffCatalog(): Promise<{
  agencies: StaffAgencyRow[];
  exams: StaffExamRow[];
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { agencies: [], exams: [] };

  const { data, error } = await supabase.rpc("staff_list_exams_and_subjects");
  if (error || !data) return { agencies: [], exams: [] };

  const payload = data as {
    agencies?: StaffAgencyRow[];
    exams?: StaffExamRow[];
  };
  return {
    agencies: Array.isArray(payload.agencies) ? payload.agencies : [],
    exams: Array.isArray(payload.exams) ? payload.exams : [],
  };
}
