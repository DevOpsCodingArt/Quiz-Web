"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  createSupabaseBrowserClient,
  hasSupabaseEnv,
} from "@/lib/supabase/client";
import { Button } from "@/components/ui/Button";

export function SignOutButton() {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      if (hasSupabaseEnv()) {
        const supabase = createSupabaseBrowserClient();
        try {
          await supabase.rpc("log_user_activity", {
            p_event_type: "logout",
            p_exam_id: null,
            p_path: "",
            p_metadata: {},
          });
        } catch {
          // Non-blocking
        }
        await supabase.auth.signOut();
      }
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleSignOut}
      disabled={signingOut}
      aria-label="Sign out"
    >
      {signingOut ? "Signing out..." : "Sign out"}
    </Button>
  );
}
