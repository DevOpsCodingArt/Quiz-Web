import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AdminCampaignsPayload,
  MyNotificationsPayload,
} from "@/lib/types/notifications";

const EMPTY_FEED: MyNotificationsPayload = {
  unread_count: 0,
  total: 0,
  has_more: false,
  pinned_banners: [],
  items: [],
};

const EMPTY_ADMIN_CAMPAIGNS: AdminCampaignsPayload = {
  kpis: {
    total_campaigns: 0,
    broadcast_campaigns: 0,
    direct_messages: 0,
    active_pinned: 0,
  },
  total: 0,
  limit: 30,
  offset: 0,
  campaigns: [],
};

export const getMyNotificationsServer = cache(
  async (
    limit = 20,
    offset = 0,
    filter = "all"
  ): Promise<MyNotificationsPayload> => {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return EMPTY_FEED;

    const { data, error } = await supabase.rpc("get_my_notifications", {
      p_limit: limit,
      p_offset: offset,
      p_filter: filter,
    });

    if (error || !data || typeof data !== "object") {
      return EMPTY_FEED;
    }

    const raw = data as Partial<MyNotificationsPayload>;
    return {
      unread_count: Number(raw.unread_count ?? 0),
      total: Number(raw.total ?? 0),
      has_more: Boolean(raw.has_more),
      pinned_banners: Array.isArray(raw.pinned_banners)
        ? raw.pinned_banners
        : [],
      items: Array.isArray(raw.items) ? raw.items : [],
    };
  }
);

export async function getAdminNotificationCampaignsServer(
  limit = 30,
  offset = 0
): Promise<AdminCampaignsPayload> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return EMPTY_ADMIN_CAMPAIGNS;

  const { data, error } = await supabase.rpc(
    "admin_list_notification_campaigns",
    {
      p_audience_type: null,
      p_kind: null,
      p_status: null,
      p_limit: limit,
      p_offset: offset,
    }
  );

  if (error || !data || typeof data !== "object") {
    return EMPTY_ADMIN_CAMPAIGNS;
  }

  const raw = data as Partial<AdminCampaignsPayload>;
  return {
    kpis: raw.kpis ?? EMPTY_ADMIN_CAMPAIGNS.kpis,
    total: Number(raw.total ?? 0),
    limit: Number(raw.limit ?? limit),
    offset: Number(raw.offset ?? offset),
    campaigns: Array.isArray(raw.campaigns) ? raw.campaigns : [],
  };
}
