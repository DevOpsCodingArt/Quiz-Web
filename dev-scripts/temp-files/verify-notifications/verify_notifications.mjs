import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createServerClient } from "@supabase/ssr";

function loadEnv() {
  const env = {};
  for (const raw of fs.readFileSync(path.resolve(".env.local"), "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    env[k] = v;
  }
  return env;
}

async function signIn(env, email, password) {
  const jar = new Map();
  const sb = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
        setAll: (cookies) => {
          for (const { name, value } of cookies) {
            if (value) jar.set(name, value);
            else jar.delete(name);
          }
        },
      },
    }
  );
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Auth failed for ${email}: ${error.message}`);
  const cookie = Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
  return { sb, cookie, userId: data.user.id };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const env = loadEnv();
const baseUrl = process.env.BASE_URL || "http://localhost:3021";

for (let i = 0; i < 30; i++) {
  try {
    await fetch(`${baseUrl}/`, { redirect: "manual" });
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 400));
  }
}

const admin = await signIn(env, "superadmin@tayyari.pk", "TayyariAdmin#2026");
const cand1 = await signIn(env, "candidate@tayyari.pk", "TayyariUser#2026");
const cand2 = await signIn(env, "ayesha.khan@tayyari.pk", "DemoUser#2026");

// 1. SSR route cloaking & rendering checks
const anonRes = await fetch(`${baseUrl}/admin/notifications`, { redirect: "manual" });
assert(anonRes.status === 404, `Anon /admin/notifications should be 404, got ${anonRes.status}`);

const candAdminRes = await fetch(`${baseUrl}/admin/notifications`, {
  headers: { cookie: cand1.cookie },
  redirect: "manual",
});
assert(candAdminRes.status === 404, `Candidate /admin/notifications should be 404, got ${candAdminRes.status}`);

const adminStudioRes = await fetch(`${baseUrl}/admin/notifications`, {
  headers: { cookie: admin.cookie },
  redirect: "manual",
});
const adminHtml = await adminStudioRes.text();
assert(
  adminStudioRes.status === 200 && adminHtml.includes("Notifications &amp; Updates Studio"),
  `Admin /admin/notifications failed: HTTP ${adminStudioRes.status}`
);

const inboxRes = await fetch(`${baseUrl}/notifications`, {
  headers: { cookie: cand1.cookie },
  redirect: "manual",
});
const inboxHtml = await inboxRes.text();
assert(
  inboxRes.status === 200 && inboxHtml.includes("Updates &amp; Notifications"),
  `Candidate /notifications failed: HTTP ${inboxRes.status}`
);

const profRes = await fetch(`${baseUrl}/profile`, {
  headers: { cookie: cand1.cookie },
  redirect: "manual",
});
const profHtml = await profRes.text();
assert(
  profRes.status === 200 && profHtml.includes("Notification &amp; Update Preferences"),
  `Candidate /profile missing notif prefs: HTTP ${profRes.status}`
);
console.log("1. Cloaking & SSR page checks (/admin/notifications, /notifications, /profile) ✓");

// 2. Security & URL Validation checks
const { error: candSendErr } = await cand1.sb.rpc("admin_send_notification", {
  p_payload: {
    audience_type: "all",
    kind: "announcement",
    priority: "normal",
    title: "Unauthorized attempt",
  },
});
assert(Boolean(candSendErr), "Candidate must be blocked from admin_send_notification");

const { error: xssUrlErr } = await admin.sb.rpc("admin_send_notification", {
  p_payload: {
    audience_type: "single",
    target_user_ids: [cand1.userId],
    kind: "personal",
    priority: "normal",
    title: "XSS URL Guard Test",
    action_url: "javascript:alert(1)",
  },
});
assert(Boolean(xssUrlErr), "Invalid javascript: URL must be rejected");
console.log("2. RBAC guard & action_url sanitization ✓");

// 3. Single-User Direct Notification + Idempotency + Isolation + Read/Click Tracking
const createdCampaignIds = [];
const singleIdem = crypto.randomUUID();
const uniqueSingleTitle = `Direct Review Note ${Date.now()}`;

const { data: s1, error: s1Err } = await admin.sb.rpc("admin_send_notification", {
  p_payload: {
    idempotency_key: singleIdem,
    audience_type: "single",
    target_user_ids: [cand1.userId],
    exam_id: 1,
    kind: "personal",
    priority: "important",
    title: uniqueSingleTitle,
    body: "Please check updated Computer Science solutions.",
    action_url: "/jobs/ppsc-intelligence-officer-bs16/home",
    action_label: "Open Hub",
    is_pinned_banner: false,
  },
});
assert(!s1Err && s1?.campaign_id && s1?.delivery_mode === "direct", `Direct send failed: ${s1Err?.message}`);
createdCampaignIds.push(s1.campaign_id);

const { data: s1Dup, error: s1DupErr } = await admin.sb.rpc("admin_send_notification", {
  p_payload: {
    idempotency_key: singleIdem,
    audience_type: "single",
    target_user_ids: [cand1.userId],
    title: uniqueSingleTitle,
  },
});
assert(!s1DupErr && s1Dup?.deduplicated === true && s1Dup?.campaign_id === s1.campaign_id, "Idempotency retry failed");

const { data: c1Feed } = await cand1.sb.rpc("get_my_notifications", {
  p_limit: 20,
  p_offset: 0,
  p_filter: "personal",
});
const matchedDirect = (c1Feed?.items || []).find((i) => i.title === uniqueSingleTitle);
assert(matchedDirect && matchedDirect.source === "direct", "Candidate 1 missing direct notification");

const { data: c2Feed } = await cand2.sb.rpc("get_my_notifications", {
  p_limit: 20,
  p_offset: 0,
  p_filter: "all",
});
const leakedDirect = (c2Feed?.items || []).find((i) => i.title === uniqueSingleTitle);
assert(!leakedDirect, "PRIVACY LEAK: Candidate 2 saw Candidate 1 personal notification!");

await cand1.sb.rpc("mark_notification_read", {
  p_source: "direct",
  p_id: matchedDirect.raw_id,
  p_clicked: true,
});

const { data: u360 } = await admin.sb.rpc("admin_get_user_360", { p_user_id: cand1.userId });
const u360Notif = (u360?.recent_notifications || []).find((n) => n.title === uniqueSingleTitle);
assert(u360Notif && u360Notif.is_read === true && Boolean(u360Notif.clicked_at), "User-360 recent_notifications missing read/click tracking");
console.log("3. Single-person direct delivery, idempotency, strict BOLA isolation & User-360 tracking ✓");

// 4. Broadcast to All + Pinned Banner + Dismiss Isolation + Live Update/Archive
const { data: previewAll, error: prevErr } = await admin.sb.rpc("admin_preview_notification_audience", {
  p_audience_type: "all",
});
assert(!prevErr && Number(previewAll?.estimated_count ?? 0) >= 2, "Audience preview failed");

const broadcastTitle = `Platform Update v1.8 ${Date.now()}`;
const { data: b1, error: b1Err } = await admin.sb.rpc("admin_send_notification", {
  p_payload: {
    idempotency_key: crypto.randomUUID(),
    audience_type: "all",
    kind: "product_update",
    priority: "important",
    title: broadcastTitle,
    body: "Faster mock submission & improved offline resilience.",
    action_url: "/my-jobs",
    action_label: "Explore",
    is_pinned_banner: true,
  },
});
assert(!b1Err && b1?.broadcast_id && b1?.delivery_mode === "broadcast", `Broadcast failed: ${b1Err?.message}`);
createdCampaignIds.push(b1.campaign_id);

const { data: c1All } = await cand1.sb.rpc("get_my_notifications", { p_limit: 15, p_offset: 0, p_filter: "all" });
const { data: c2All } = await cand2.sb.rpc("get_my_notifications", { p_limit: 15, p_offset: 0, p_filter: "all" });
assert(
  (c1All?.pinned_banners || []).some((b) => b.raw_id === b1.broadcast_id && b.source === "broadcast"),
  "Cand1 missing pinned broadcast banner"
);
assert(
  (c2All?.pinned_banners || []).some((b) => b.raw_id === b1.broadcast_id && b.source === "broadcast"),
  "Cand2 missing pinned broadcast banner"
);

// Cand1 dismisses; Cand2 still keeps it
await cand1.sb.rpc("dismiss_notification", { p_source: "broadcast", p_id: b1.broadcast_id });
const { data: c1AfterDismiss } = await cand1.sb.rpc("get_my_notifications", { p_limit: 15, p_offset: 0, p_filter: "all" });
assert(!(c1AfterDismiss?.pinned_banners || []).some((b) => b.raw_id === b1.broadcast_id), "Dismissed banner still returned for Cand1");

// Edit / Follow-up Update propagates immediately to Cand2
const updatedTitle = `${broadcastTitle} — Live Fixed`;
const { error: updErr } = await admin.sb.rpc("admin_update_notification_campaign", {
  p_campaign_id: b1.campaign_id,
  p_patch: { title: updatedTitle, status: "sent", is_pinned_banner: true },
  p_reason: "Live E2E update verification",
});
assert(!updErr, `Campaign update failed: ${updErr?.message}`);

const { data: c2AfterUpdate } = await cand2.sb.rpc("get_my_notifications", { p_limit: 15, p_offset: 0, p_filter: "all" });
assert(
  (c2AfterUpdate?.pinned_banners || []).some((b) => b.title === updatedTitle),
  "Updated broadcast title did not propagate live to Cand2"
);

// Job-scoped update + Job Hub `job_announcements` sync + Cohort check
const jobTitle = `PPSC IO Mock Check Notice ${Date.now()}`;
const { data: j1, error: j1Err } = await admin.sb.rpc("admin_send_notification", {
  p_payload: {
    idempotency_key: crypto.randomUUID(),
    audience_type: "exam",
    exam_id: 1,
    kind: "exam_alert",
    priority: "normal",
    title: jobTitle,
    body: "Verify syllabus breakdown before Friday mock.",
    action_url: "/jobs/ppsc-intelligence-officer-bs16/home",
    publish_to_job_announcements: true,
    job_announcement_kind: "update",
  },
});
assert(!j1Err && j1?.job_announcement_id, `Exam notification + job_announcement failed: ${j1Err?.message}`);
createdCampaignIds.push(j1.campaign_id);

const { data: hubHtmlRes } = await cand1.sb.from("job_announcements").select("id, title").eq("id", j1.job_announcement_id).maybeSingle();
assert(hubHtmlRes?.title === jobTitle, "Synced job_announcement not readable by enrolled user");

// Archive test campaigns cleanly so demo environment stays clean
for (const cid of createdCampaignIds) {
  await admin.sb.rpc("admin_update_notification_campaign", {
    p_campaign_id: cid,
    p_patch: { status: "archived", is_pinned_banner: false },
    p_reason: "Cleanup after verify_notifications E2E",
  });
}

// Also mark direct notification dismissed for cand1 after archive so demo inbox stays spotless
await cand1.sb.rpc("dismiss_notification", { p_source: "direct", p_id: matchedDirect.raw_id });

const { data: campList } = await admin.sb.rpc("admin_list_notification_campaigns", {
  p_audience_type: null,
  p_kind: null,
  p_status: null,
  p_limit: 10,
  p_offset: 0,
});
assert((campList?.campaigns || []).some((c) => c.id === b1.campaign_id && c.effective_status === "archived"), "Campaigns ledger did not reflect archived status");

console.log("4. O(1) Broadcast, Pinned Banner, Dismiss Isolation, Live Update, Job Notice Sync & Cleanup ✓");
console.log("ALL NOTIFICATION SYSTEM E2E & ISOLATION CHECKS PASSED.");
