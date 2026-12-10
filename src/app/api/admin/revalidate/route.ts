import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AdminWhoAmI } from "@/lib/types/admin";

interface RevalidateBody {
  slug?: string;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,120}$/;

export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase client unavailable." },
      { status: 500 }
    );
  }

  const { data: whoamiRaw, error: whoErr } = await supabase.rpc("admin_whoami");
  const whoami = whoamiRaw as AdminWhoAmI | null;
  if (whoErr || !whoami || (!whoami.is_superadmin && !whoami.can_edit_content)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let slug = "";
  try {
    const body = (await request.json()) as RevalidateBody;
    const raw = String(body.slug ?? "").trim().toLowerCase();
    if (SLUG_RE.test(raw)) slug = raw;
  } catch {
    // Empty or invalid body still invalidates catalog tags
  }

  revalidateTag("featured-jobs", { expire: 0 });
  revalidateTag("catalog-jobs", { expire: 0 });
  revalidatePath("/");
  revalidatePath("/jobs");

  if (slug) {
    revalidateTag(`public-job-${slug}`, { expire: 0 });
    revalidatePath(`/jobs/${slug}`);
  }

    return NextResponse.json({ ok: true, slug: slug || null });
  } catch {
    return NextResponse.json(
      { error: "Unexpected error while revalidating catalog cache." },
      { status: 500 }
    );
  }
}
