import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getJobContextBySlug } from "@/lib/data/candidate";
import {
  JobBankWorkspace,
  type BankItem,
  type BankStateFilter,
  type InitialBankPayload,
} from "@/components/bank/JobBankWorkspace";

interface BankPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ state?: string }>;
}

const VALID_STATES = new Set<BankStateFilter>([
  "all",
  "wrong",
  "bookmarked",
  "mastered",
  "unseen",
]);

function BankSkeleton() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-20 rounded-md bg-sheet border border-rule" />
      <div className="h-24 rounded-md bg-sheet border border-rule" />
      <div className="h-56 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function JobBankContent({ params, searchParams }: BankPageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const ctx = await getJobContextBySlug(slug);

  if (ctx.status === "not_found") notFound();
  if (ctx.status === "not_enrolled") {
    redirect(`/my-jobs?request=${encodeURIComponent(slug)}`);
  }

  const initialState: BankStateFilter =
    query.state && VALID_STATES.has(query.state as BankStateFilter)
      ? (query.state as BankStateFilter)
      : "all";

  const supabase = await createSupabaseServerClient();
  let initial: InitialBankPayload = { locked: false, total: 0, items: [] };

  if (supabase) {
    const { data, error } = await supabase.rpc("search_job_bank_paginated", {
      p_exam_id: ctx.data.examId,
      p_subject_id: null,
      p_state_filter: initialState,
      p_query: "",
      p_limit: 20,
      p_offset: 0,
    });

    if (error?.message?.includes("bank_locked_during_active_mock")) {
      initial = { locked: true, total: 0, items: [] };
    } else if (data) {
      const payload = data as { total?: number; items?: BankItem[] };
      initial = {
        locked: false,
        total: payload.total ?? 0,
        items: Array.isArray(payload.items) ? payload.items : [],
      };
    }
  }

  return (
    <JobBankWorkspace
      key={ctx.data.examId}
      progress={ctx.data.progress}
      initial={initial}
      initialStateFilter={initialState}
    />
  );
}

export default function JobBankPage({ params, searchParams }: BankPageProps) {
  return (
    <Suspense fallback={<BankSkeleton />}>
      <JobBankContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
