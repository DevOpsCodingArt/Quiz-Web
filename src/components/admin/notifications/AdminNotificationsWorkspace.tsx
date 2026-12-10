"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type { StaffExamRow } from "@/lib/types/admin";
import type {
  AdminCampaignsPayload,
  NotificationAudienceType,
  RecipientOption,
} from "@/lib/types/notifications";
import { NotificationComposerForm } from "./NotificationComposerForm";
import { NotificationCampaignsLedger } from "./NotificationCampaignsLedger";

interface AdminNotificationsWorkspaceProps {
  exams: StaffExamRow[];
  initialPayload: AdminCampaignsPayload;
  initialAudience?: NotificationAudienceType;
  initialExamId?: number | null;
  initialRecipient?: RecipientOption | null;
}

const PAGE_SIZE = 30;

export function AdminNotificationsWorkspace({
  exams,
  initialPayload,
  initialAudience = "all",
  initialExamId = null,
  initialRecipient = null,
}: AdminNotificationsWorkspaceProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"compose" | "history">("compose");
  const [payload, setPayload] = useState<AdminCampaignsPayload>(initialPayload);
  const [loading, setLoading] = useState(false);
  const [audienceFilter, setAudienceFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(0);
  const [bannerFeedback, setBannerFeedback] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadCampaigns = useCallback(
    async (opts: { audience: string; status: string; page: number }) => {
      setLoading(true);
      setLoadError(null);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: rpcErr } = await supabase.rpc(
          "admin_list_notification_campaigns",
          {
            p_audience_type: opts.audience || null,
            p_kind: null,
            p_status: opts.status || null,
            p_limit: PAGE_SIZE,
            p_offset: opts.page * PAGE_SIZE,
          }
        );
        if (rpcErr) {
          setLoadError(
            formatAppError(rpcErr, "Could not load notification campaigns.")
          );
          return;
        }
        if (data && typeof data === "object") {
          setPayload(data as AdminCampaignsPayload);
        }
      } catch (err) {
        setLoadError(
          formatAppError(err, "Could not load notification campaigns.")
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  function handleFilterChange(opts: {
    audience: string;
    status: string;
    page: number;
  }) {
    setAudienceFilter(opts.audience);
    setStatusFilter(opts.status);
    setPage(opts.page);
    void loadCampaigns(opts);
  }

  function handleSent(feedback: string) {
    setBannerFeedback(feedback);
    setPage(0);
    setTab("history");
    void loadCampaigns({
      audience: audienceFilter,
      status: statusFilter,
      page: 0,
    });
    router.refresh();
  }

  function handleUpdated(feedback: string) {
    setBannerFeedback(feedback);
    void loadCampaigns({
      audience: audienceFilter,
      status: statusFilter,
      page,
    });
    router.refresh();
  }

  const { kpis } = payload;

  return (
    <div className="space-y-5 text-admin">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-display-m text-ink">
            Notifications &amp; Updates Studio
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            Send personal alerts to a single user, message job cohorts, or
            publish live product updates &amp; Gazette banners to everyone
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-caption font-mono">
          <span className="px-2.5 py-1 rounded-xs border border-rule bg-sheet text-ink">
            {kpis.total_campaigns} Campaigns
          </span>
          <span className="px-2.5 py-1 rounded-xs border border-lapis-border bg-lapis-tint text-lapis font-semibold">
            {kpis.broadcast_campaigns} Broadcasts
          </span>
          <span className="px-2.5 py-1 rounded-xs border border-sabz-border bg-sabz-tint text-sabz font-semibold">
            {kpis.direct_messages} Direct Sent
          </span>
          <span className="px-2.5 py-1 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink font-semibold">
            {kpis.active_pinned} Pinned Banners
          </span>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-2.5 text-caption font-ui font-semibold text-sindoor flex items-center justify-between gap-2"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            className="text-caption font-mono hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {bannerFeedback && (
        <div
          role="status"
          className="rounded-sm border border-sabz-border bg-sabz-tint px-4 py-2.5 text-caption font-ui font-semibold text-sabz flex items-center justify-between gap-2"
        >
          <span>{bannerFeedback}</span>
          <button
            type="button"
            onClick={() => setBannerFeedback(null)}
            className="text-caption font-mono hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="flex items-center gap-1 border-b border-rule">
        <button
          type="button"
          onClick={() => setTab("compose")}
          className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer ${
            tab === "compose"
              ? "border-turmeric text-ink"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          Compose &amp; Broadcast
        </button>
        <button
          type="button"
          onClick={() => setTab("history")}
          className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer ${
            tab === "history"
              ? "border-turmeric text-ink"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          Sent Campaigns &amp; Updates ({payload.total})
        </button>
      </div>

      {tab === "compose" ? (
        <NotificationComposerForm
          exams={exams}
          initialAudience={initialAudience}
          initialExamId={initialExamId}
          initialRecipient={initialRecipient}
          onCampaignSent={handleSent}
        />
      ) : (
        <NotificationCampaignsLedger
          campaigns={payload.campaigns}
          total={payload.total}
          loading={loading}
          page={page}
          pageSize={PAGE_SIZE}
          audienceFilter={audienceFilter}
          statusFilter={statusFilter}
          onFilterChange={handleFilterChange}
          onCampaignUpdated={handleUpdated}
        />
      )}
    </div>
  );
}
