"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import RequireAuth from "@/components/RequireAuth";
import useAdminStatus from "@/components/useAdminStatus";
import { supabase } from "@/lib/supabase";
import ScreenHeader from "@/components/ScreenHeader";
import MessageModal from "@/components/MessageModal";
import { groupTeamCompetitionEntries } from "@/lib/public-competition-entry";

type NotificationItem = {
  key: string;
  title: string;
  detail: string;
  created_at: string;
  href: string;
  status: string;
};
type NotificationReadRow = {
  notification_key: string;
};

type OpenCompetitionRow = {
  id: string;
  name: string;
  created_at: string;
  signup_deadline: string | null;
};
type LeaguePublicationRow = {
  id: string;
  created_at: string;
  season_id: string;
  location_id: string;
  note: string | null;
};
type LeagueSeasonRow = { id: string; name: string };
type LeagueSubmissionRow = { id: string; fixture_id: string; status: string; created_at: string };
type FixtureChangeRequestRow = { id: string; fixture_id: string; status: string; created_at: string; request_type: "play_early" | "play_late"; proposed_fixture_date: string };
type SignupClaimNotifyRow = {
  id: string;
  player_id: string;
  requester_user_id: string;
  requested_full_name: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};
type LocationRequestNotifyRow = {
  id: string;
  requester_user_id: string | null;
  requester_email: string;
  requester_full_name: string;
  requested_location_name: string;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};
type LeagueFixtureRow = { id: string; home_team_id: string; away_team_id: string; fixture_date: string | null };
type FixtureLineupNotifyRow = {
  id: string;
  home_team_id: string;
  away_team_id: string;
  fixture_date: string | null;
  status: string;
  home_lineup_submitted_at: string | null;
  away_lineup_submitted_at: string | null;
  pre_match_paper_record: boolean | null;
};
type LeagueTeamNameRow = { id: string; name: string };
type CompetitionEntryNotifyRow = {
  id: string;
  competition_id: string;
  requester_user_id: string | null;
  player_id: string | null;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  created_at: string;
  note: string | null;
};
type AppUserEmailRow = { id: string; email: string | null };
type PlayerNameRow = { id: string; full_name: string | null; display_name: string | null };
type LeagueReportRow = {
  id: string;
  report_type: "match" | "weekly";
  season_id: string;
  week_no: number | null;
  fixture_id: string | null;
  target_team_id: string;
  title: string;
  body: string;
  created_at: string;
};
type CompetitionMatchNotifyRow = {
  id: string;
  competition_id: string | null;
  status: "pending" | "in_progress" | "complete" | "bye";
  created_at: string;
  round_no: number | null;
  match_no: number | null;
  player1_id: string | null;
  player2_id: string | null;
  team1_player1_id: string | null;
  team1_player2_id: string | null;
  team2_player1_id: string | null;
  team2_player2_id: string | null;
};
type CompetitionRoundDeadlineRow = {
  id: string;
  competition_id: string;
  round_no: number;
  deadline_at: string;
};
type PushStatus = {
  configured: boolean;
  databaseReady: boolean;
  publicKey: string | null;
  subscriptionCount: number;
  enabledOnDevice: boolean;
  permission: NotificationPermission | "unsupported";
};
type EmailNotificationStatus = {
  databaseReady: boolean;
  emailConfigured: boolean;
  emailEnabled: boolean;
  email: string | null;
};

function urlBase64ToUint8Array(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const raw = window.atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}

function isMissingTableError(message?: string | null) {
  const m = (message ?? "").toLowerCase();
  return m.includes("could not find the table") || m.includes("does not exist");
}

function isMissingColumnError(message?: string | null) {
  const m = (message ?? "").toLowerCase();
  return m.includes("column") && (m.includes("does not exist") || m.includes("schema cache"));
}

const sectionCardClass = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const sectionCardTintClass = "bg-gradient-to-br from-cyan-50 via-white to-emerald-50";

async function softQuery<T>(query: any) {
  const res = await query;
  if (res.error && isMissingTableError(res.error.message)) {
    return { data: [] as T[], error: null };
  }
  return { data: (res.data ?? []) as T[], error: res.error };
}

async function loadPlayerUpdateNotificationRows(
  client: typeof supabase,
  filters: { requesterUserId?: string | null; pendingOnly?: boolean; useAdminRoute?: boolean }
) {
  if (!client) return { data: [] as Array<{ id: string; player_id: string; requested_avatar_url?: string | null; created_at: string; status: string }>, error: null };

  if (filters.useAdminRoute) {
    const { data: sessionRes } = await client.auth.getSession();
    const token = sessionRes.session?.access_token;
    if (!token) return { data: [] as Array<{ id: string; player_id: string; requested_avatar_url?: string | null; created_at: string; status: string }>, error: null };
    const resp = await fetch("/api/player-update-requests?mode=approvals", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        data: [] as Array<{ id: string; player_id: string; requested_avatar_url?: string | null; created_at: string; status: string }>,
        error: { message: payload?.error ?? "Failed to load profile/photo update requests." },
      };
    }
    return {
      data: (payload?.requests ?? []) as Array<{ id: string; player_id: string; requested_avatar_url?: string | null; created_at: string; status: string }>,
      error: null,
    };
  }

  const buildBaseQuery = (selectClause: string) => {
    let query = client.from("player_update_requests").select(selectClause);
    if (filters.requesterUserId) {
      query = query.eq("requester_user_id", filters.requesterUserId);
    }
    if (filters.pendingOnly) {
      query = query.eq("status", "pending");
    } else {
      query = query.in("status", ["pending", "approved", "rejected"]);
    }
    return query.order("created_at", { ascending: false });
  };

  const full = await softQuery<{ id: string; player_id: string; requested_avatar_url?: string | null; created_at: string; status: string }>(
    buildBaseQuery("id,player_id,requested_avatar_url,created_at,status")
  );
  if (!full.error || !isMissingColumnError(full.error.message)) return full;

  const fallback = await softQuery<{ id: string; player_id: string; created_at: string; status: string }>(
    buildBaseQuery("id,player_id,created_at,status")
  );
  return {
    data: (fallback.data ?? []).map((row) => ({ ...row, requested_avatar_url: null })),
    error: fallback.error,
  };
}

export default function NotificationsPage() {
  const admin = useAdminStatus();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [serverRead, setServerRead] = useState<Set<string>>(new Set());
  const [pushStatus, setPushStatus] = useState<PushStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [emailStatus, setEmailStatus] = useState<EmailNotificationStatus | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<"inbox" | "invoices" | "settings">("inbox");
  const [statusFilter, setStatusFilter] = useState("all");
  const [visibleLimit, setVisibleLimit] = useState(20);

  const [fixtureNotices, setFixtureNotices] = useState<{ userId: string; rows: NotificationItem[] } | null>(null);
  useEffect(() => {
    const userId = admin.userId;
    if (!userId) return;
    const controller = new AbortController();
    const loadFixtureNotices = async () => {
      try {
        const session = await supabase?.auth.getSession();
        const token = session?.data.session?.access_token;
        if (!token || controller.signal.aborted) return;
        const response = await fetch("/api/league/fixture-change-requests?scope=captain_inbox", {
          headers: { Authorization: `Bearer ${token}` }, signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error("Fixture date notifications could not be loaded.");
        const payload = await response.json() as { rows: NotificationItem[] };
        if (!controller.signal.aborted) setFixtureNotices({ userId, rows: payload.rows });
      } catch {
        if (!controller.signal.aborted) setMessage("Fixture date notifications could not be loaded. Refresh to try again.");
      }
    };
    void loadFixtureNotices();
    return () => controller.abort();
  }, [admin.userId]);

  const [invoiceNotices, setInvoiceNotices] = useState<{ userId: string; rows: NotificationItem[] } | null>(null);
  useEffect(() => {
    const userId = admin.userId;
    if (!userId) return;
    const controller = new AbortController();
    const loadInvoiceNotices = async () => {
      try {
        const session = await supabase?.auth.getSession();
        const token = session?.data.session?.access_token;
        if (!token || controller.signal.aborted) return;
        const response = await fetch("/api/league/invoice-notices", {
          headers: { Authorization: `Bearer ${token}` }, signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error("Club invoice notifications could not be loaded.");
        const payload = await response.json() as { rows: NotificationItem[] };
        if (!controller.signal.aborted) setInvoiceNotices({ userId, rows: payload.rows });
      } catch {
        if (!controller.signal.aborted) setMessage("Club invoice notifications could not be loaded. Refresh to try again.");
      }
    };
    void loadInvoiceNotices();
    return () => controller.abort();
  }, [admin.userId]);

  const dismissedKey = useMemo(
    () => (admin.userId ? `notifications_dismissed_${admin.userId}` : "notifications_dismissed"),
    [admin.userId]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = window.localStorage.getItem(dismissedKey);
    setDismissed(new Set(raw ? (JSON.parse(raw) as string[]) : []));
  }, [dismissedKey]);
  useEffect(() => {
    const loadRead = async () => {
      const client = supabase;
      if (!client || !admin.userId) return;
      const res = await softQuery<NotificationReadRow>(
        client.from("notification_reads").select("notification_key").eq("user_id", admin.userId)
      );
      if (res.error) {
        if (!isMissingTableError(res.error.message)) {
          setMessage(`Failed to load notifications: ${res.error.message}`);
        }
        return;
      }
      setServerRead(new Set((res.data ?? []).map((r) => r.notification_key)));
    };
    loadRead();
  }, [admin.userId]);

  const saveDismissed = (next: Set<string>) => {
    setDismissed(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(dismissedKey, JSON.stringify(Array.from(next)));
    }
  };

  const pushRequest = async (method: "GET" | "POST" | "DELETE", body?: Record<string, unknown>) => {
    const client = supabase;
    if (!client) throw new Error("The app connection is unavailable.");
    const sessionResult = await client.auth.getSession();
    const accessToken = sessionResult.data.session?.access_token;
    if (!accessToken) throw new Error("Please sign in again.");
    const response = await fetch("/api/push/subscriptions", {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), Authorization: `Bearer ${accessToken}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? "Notification settings could not be updated.");
    return data;
  };

  const refreshPushStatus = async () => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setPushStatus({ configured: false, databaseReady: false, publicKey: null, subscriptionCount: 0, enabledOnDevice: false, permission: "unsupported" });
      return;
    }
    try {
      const [data, registration] = await Promise.all([pushRequest("GET"), navigator.serviceWorker.ready]);
      const subscription = await registration.pushManager.getSubscription();
      setPushStatus({
        configured: Boolean(data.configured),
        databaseReady: Boolean(data.databaseReady),
        publicKey: data.publicKey ?? null,
        subscriptionCount: Number(data.subscriptionCount ?? 0),
        enabledOnDevice: Boolean(subscription),
        permission: Notification.permission,
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Notification status could not be checked.");
    }
  };

  const emailPreferenceRequest = async (method: "GET" | "PATCH", emailEnabled?: boolean) => {
    const client = supabase;
    if (!client) throw new Error("The app connection is unavailable.");
    const sessionResult = await client.auth.getSession();
    const accessToken = sessionResult.data.session?.access_token;
    if (!accessToken) throw new Error("Please sign in again.");
    const response = await fetch("/api/notifications/preferences", {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(method === "PATCH" ? { "Content-Type": "application/json" } : {}),
      },
      ...(method === "PATCH" ? { body: JSON.stringify({ emailEnabled }) } : {}),
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? "Email notification settings could not be updated.");
    return data;
  };

  const refreshEmailStatus = async () => {
    try {
      const data = await emailPreferenceRequest("GET");
      setEmailStatus({
        databaseReady: Boolean(data.databaseReady),
        emailConfigured: Boolean(data.emailConfigured),
        emailEnabled: Boolean(data.emailEnabled),
        email: typeof data.email === "string" ? data.email : null,
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Email notification status could not be checked.");
    }
  };

  const enablePush = async () => {
    if (!pushStatus?.databaseReady) {
      setMessage("Mobile notifications need the latest Supabase migration before they can be enabled.");
      return;
    }
    if (!pushStatus.configured || !pushStatus.publicKey) {
      setMessage("Mobile notifications are awaiting secure server configuration.");
      return;
    }
    setPushBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Notifications were not allowed. Enable notifications for Rack & Frame in this device's app or browser settings, then try again.");
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(pushStatus.publicKey),
      });
      await pushRequest("POST", { subscription: subscription.toJSON() });
      const test = await pushRequest("POST", { action: "test" });
      setMessage(Number(test.sent ?? 0) > 0
        ? "Mobile notifications are enabled. A test notification has been sent to this device."
        : "Notifications were enabled, but the test notification could not yet be delivered.");
      await refreshPushStatus();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Notifications could not be enabled.");
    } finally {
      setPushBusy(false);
    }
  };

  const disablePush = async () => {
    setPushBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await pushRequest("DELETE", { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setMessage("Notifications disabled on this device.");
      await refreshPushStatus();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Notifications could not be disabled.");
    } finally {
      setPushBusy(false);
    }
  };

  const toggleEmailNotifications = async () => {
    if (!emailStatus?.databaseReady) {
      setMessage("Email notifications need the latest Supabase migration before they can be enabled.");
      return;
    }
    if (!emailStatus.emailConfigured) {
      setMessage("Email notifications are awaiting secure server configuration.");
      return;
    }
    setEmailBusy(true);
    try {
      const nextEnabled = !emailStatus.emailEnabled;
      const result = await emailPreferenceRequest("PATCH", nextEnabled);
      setEmailStatus((current) => current ? { ...current, emailEnabled: nextEnabled } : current);
      setMessage(nextEnabled
        ? result.confirmationSent
          ? `Email notifications enabled for ${emailStatus.email ?? "your signed-in email address"}. A confirmation email has been sent.`
          : `Email notifications are enabled, but the confirmation email could not be delivered${result.confirmationError ? `: ${result.confirmationError}` : "."}`
        : "Email notifications disabled.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Email notifications could not be updated.");
    } finally {
      setEmailBusy(false);
    }
  };

  useEffect(() => {
    if (admin.loading || !admin.userId) return;
    void refreshPushStatus();
    void refreshEmailStatus();
    // Status is refreshed after each explicit notification setting change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin.loading, admin.userId]);
  const markRead = async (keys: string[]) => {
    const client = supabase;
    if (!client || !admin.userId || keys.length === 0) return;
    const rows = Array.from(new Set(keys)).map((k) => ({ user_id: admin.userId, notification_key: k }));
    const res = await client.from("notification_reads").upsert(rows, { onConflict: "user_id,notification_key" });
    if (res.error) {
      if (!isMissingTableError(res.error.message)) {
        setMessage(`Failed to save notification read state: ${res.error.message}`);
      }
      return;
    }
    setServerRead((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
    if (keys.some((key) => key.startsWith("league-invoice:"))) {
      window.dispatchEvent(new Event("rf-invoice-notice-read"));
    }
  };

  const loadLeagueFixtureLabels = async (rows: LeagueSubmissionRow[]) => {
    const client = supabase;
    const labels = new Map<string, string>();
    if (!client || rows.length === 0) return labels;

    const fixtureIds = Array.from(new Set(rows.map((r) => r.fixture_id).filter(Boolean)));
    if (!fixtureIds.length) return labels;

    const fixturesRes = await client
      .from("league_fixtures")
      .select("id,home_team_id,away_team_id,fixture_date")
      .in("id", fixtureIds);
    const fixtures = (fixturesRes.data ?? []) as LeagueFixtureRow[];
    if (!fixtures.length) return labels;

    const teamIds = Array.from(new Set(fixtures.flatMap((f) => [f.home_team_id, f.away_team_id]).filter(Boolean)));
    const teamsRes = teamIds.length
      ? await client.from("league_teams").select("id,name").in("id", teamIds)
      : { data: [] as LeagueTeamNameRow[] };
    const teamById = new Map(((teamsRes.data ?? []) as LeagueTeamNameRow[]).map((t) => [t.id, t.name]));

    for (const f of fixtures) {
      const left = teamById.get(f.home_team_id) ?? "Home";
      const right = teamById.get(f.away_team_id) ?? "Away";
      const dateLabel = f.fixture_date ? ` · ${new Date(`${f.fixture_date}T12:00:00`).toLocaleDateString()}` : "";
      labels.set(f.id, `${left} vs ${right}${dateLabel}`);
    }
    return labels;
  };

  useEffect(() => {
    const load = async () => {
      const client = supabase;
      if (!client || admin.loading || !admin.userId) return;

      const out: NotificationItem[] = [];
      let userLocationId: string | null = null;
      let linkedPlayerId: string | null = null;
      let captainTeamIds = new Set<string>();
      if (admin.userId && !admin.isSuper) {
        const appUserRes = await client.from("app_users").select("linked_player_id").eq("id", admin.userId).maybeSingle();
        linkedPlayerId = (appUserRes.data?.linked_player_id as string | null) ?? null;
        if (linkedPlayerId) {
          const playerRes = await client.from("players").select("location_id").eq("id", linkedPlayerId).maybeSingle();
          userLocationId = (playerRes.data?.location_id as string | null) ?? null;
          const captainRowsRes = await softQuery<{ team_id: string; is_captain: boolean; is_vice_captain: boolean }>(
            client
              .from("league_team_members")
              .select("team_id,is_captain,is_vice_captain")
              .eq("player_id", linkedPlayerId)
          );
          if (!captainRowsRes.error) {
            captainTeamIds = new Set(
              (captainRowsRes.data ?? [])
                .filter((r) => r.is_captain || r.is_vice_captain)
                .map((r) => r.team_id)
                .filter(Boolean)
            );
          }
        }
      }
      const openCompsRes = await client
        .from("competitions")
        .select("id,name,created_at,signup_deadline")
        .eq("signup_open", true)
        .eq("is_archived", false)
        .eq("is_completed", false)
        .order("created_at", { ascending: false })
        .limit(100);
      if (!openCompsRes.error) {
        (openCompsRes.data ?? []).forEach((c: OpenCompetitionRow) => {
          out.push({
            key: `open_competition:${c.id}`,
            title: "Open competition available",
            detail: c.signup_deadline
              ? `${c.name} · Sign-up closes ${new Date(c.signup_deadline).toLocaleString()}`
              : `${c.name} · Sign-up is open`,
            created_at: c.created_at,
            href: "/signups",
            status: "open",
          });
        });
      }
      const roundDeadlineRes = await softQuery<CompetitionRoundDeadlineRow>(
        client
          .from("competition_round_deadlines")
          .select("id,competition_id,round_no,deadline_at")
          .order("deadline_at", { ascending: true })
          .limit(300)
      );
      if (!roundDeadlineRes.error) {
        const deadlineRows = roundDeadlineRes.data ?? [];
        let relevantCompetitionIds = new Set<string>();
        if (admin.canManageLeague) {
          relevantCompetitionIds = new Set(deadlineRows.map((r) => r.competition_id));
        } else {
          const [myByUserRes, myByPlayerRes] = await Promise.all([
            softQuery<{ competition_id: string }>(
              client
                .from("competition_entries")
                .select("competition_id")
                .eq("requester_user_id", admin.userId)
                .in("status", ["pending", "approved"])
                .limit(500)
            ),
            linkedPlayerId
              ? softQuery<{ competition_id: string }>(
                  client
                    .from("competition_entries")
                    .select("competition_id")
                    .eq("player_id", linkedPlayerId)
                    .in("status", ["pending", "approved"])
                    .limit(500)
                )
              : Promise.resolve({ data: [] as { competition_id: string }[], error: null }),
          ]);
          relevantCompetitionIds = new Set(
            [...(myByUserRes.data ?? []), ...(myByPlayerRes.data ?? [])]
              .map((r) => r.competition_id)
              .filter(Boolean)
          );
        }
        const relevantDeadlines = deadlineRows.filter((r) => relevantCompetitionIds.has(r.competition_id));
        const compIds = Array.from(new Set(relevantDeadlines.map((r) => r.competition_id)));
        const compNameRes = compIds.length
          ? await softQuery<{ id: string; name: string }>(client.from("competitions").select("id,name").in("id", compIds))
          : { data: [] as { id: string; name: string }[], error: null };
        const compNameById = new Map((compNameRes.data ?? []).map((c) => [c.id, c.name]));
        for (const r of relevantDeadlines) {
          const diffDays = (Date.parse(r.deadline_at) - Date.now()) / (1000 * 60 * 60 * 24);
          let stage: "14d" | "7d" | "overdue" | null = null;
          let title = "";
          let status = "pending";
          if (diffDays < 0) {
            stage = "overdue";
            title = "Competition round deadline overdue";
            status = "rejected";
          } else if (diffDays <= 7) {
            stage = "7d";
            title = "Competition round deadline in 7 days";
            status = "pending";
          } else if (diffDays <= 14) {
            stage = "14d";
            title = "Competition round deadline in 14 days";
            status = "open";
          }
          if (!stage) continue;
          out.push({
            key: `comp_round_deadline:${stage}:${r.competition_id}:${r.round_no}`,
            title,
            detail: `${compNameById.get(r.competition_id) ?? "Competition"} · Round ${r.round_no} · Due ${new Date(r.deadline_at).toLocaleString()}`,
            created_at: r.deadline_at,
            href: "/league",
            status,
          });
        }
      }
      const publicationQuery = client
        .from("league_fixture_publications")
        .select("id,created_at,season_id,location_id,note")
        .order("created_at", { ascending: false })
        .limit(100);
      if (!admin.canManageLeague && userLocationId) publicationQuery.eq("location_id", userLocationId);
      const publicationRes = await publicationQuery;
      if (!publicationRes.error) {
        const publicationRows = (publicationRes.data ?? []) as LeaguePublicationRow[];
        const seasonIds = Array.from(new Set(publicationRows.map((r) => r.season_id)));
        const seasonRes = seasonIds.length
          ? await client.from("league_seasons").select("id,name").in("id", seasonIds)
          : { data: [] as LeagueSeasonRow[] };
        const seasonById = new Map(((seasonRes.data ?? []) as LeagueSeasonRow[]).map((s) => [s.id, s.name]));
        publicationRows.forEach((r) => {
          out.push({
            key: `league_publication:${r.id}`,
            title: "League fixtures published",
            detail: `${seasonById.get(r.season_id) ?? "League season"} · ${r.note ?? "Fixtures are now available."}`,
            created_at: r.created_at,
            href: "/league",
            status: "published",
          });
        });
      }
      if (admin.isAdmin) {
        const leagueSubmissionRes = await client
          .from("league_result_submissions")
          .select("id,fixture_id,status,created_at")
          .eq("submitted_by_user_id", admin.userId)
          .in("status", ["pending", "approved", "rejected"]);
        if (!leagueSubmissionRes.error) {
          (leagueSubmissionRes.data ?? []).forEach((r: LeagueSubmissionRow) => {
            const statusLabel = r.status === "pending" ? "Pending approval" : r.status === "approved" ? "Approved" : "Rejected";
            out.push({
              key: `league_submission:${r.id}`,
              title: "League result submission update",
              detail: `${statusLabel} · Fixture ${r.fixture_id.slice(0, 8)}`,
              created_at: r.created_at,
              href: "/captain-results",
              status: r.status,
            });
          });
        }
      }
      if (admin.canManageLeague) {
        const [leaguePendingRes, fixtureChangePendingRes, claimRes, updateRes, adminReqRes, locationReqRes, competitionPendingRes, entryPackRes, playerAdditionRes] = await Promise.all([
          softQuery<LeagueSubmissionRow>(client.from("league_result_submissions").select("id,fixture_id,status,created_at").eq("status", "pending").order("created_at", { ascending: false })),
          softQuery<FixtureChangeRequestRow>(client.from("league_fixture_change_requests").select("id,fixture_id,status,created_at,request_type,proposed_fixture_date").eq("status", "pending").order("created_at", { ascending: false })),
          softQuery<{ id: string; created_at: string; status: string }>(client.from("player_claim_requests").select("id,created_at,status").eq("status", "pending").order("created_at", { ascending: false })),
          loadPlayerUpdateNotificationRows(client, { pendingOnly: true, useAdminRoute: true }),
          admin.isSuper
            ? softQuery<{ id: string; created_at: string; status: string }>(client.from("admin_requests").select("id,created_at,status").eq("status", "pending").order("created_at", { ascending: false }))
            : Promise.resolve({ data: [] as { id: string; created_at: string; status: string }[], error: null }),
          softQuery<{ id: string; requester_full_name: string; requested_location_name: string; created_at: string; status: string }>(client.from("location_requests").select("id,requester_full_name,requested_location_name,created_at,status").eq("status", "pending").order("created_at", { ascending: false })),
          softQuery<CompetitionEntryNotifyRow>(client.from("competition_entries").select("id,competition_id,requester_user_id,player_id,status,created_at,note").eq("status", "pending").order("created_at", { ascending: false })),
          softQuery<{ id: string; season_id: string; team_id: string; contact_name: string | null; status: string; updated_at: string }>(client.from("league_entry_packs").select("id,season_id,team_id,contact_name,status,updated_at").eq("status", "submitted").order("updated_at", { ascending: false })),
          softQuery<{ id: string; team_id: string; requested_full_name: string; status: string; created_at: string }>(client.from("league_player_addition_requests").select("id,team_id,requested_full_name,status,created_at").eq("status", "pending").order("created_at", { ascending: false })),
        ]);

        if (leaguePendingRes.error || fixtureChangePendingRes.error || claimRes.error || updateRes.error || adminReqRes.error || locationReqRes.error || competitionPendingRes.error || entryPackRes.error || playerAdditionRes.error) {
          const firstError =
            leaguePendingRes.error?.message ??
            fixtureChangePendingRes.error?.message ??
            claimRes.error?.message ??
            updateRes.error?.message ??
            adminReqRes.error?.message ??
            locationReqRes.error?.message ??
            competitionPendingRes.error?.message ??
            entryPackRes.error?.message ??
            playerAdditionRes.error?.message ??
            "Unknown error";
          setMessage(`Failed to load notifications: ${firstError}`);
          return;
        }

        const pendingRows = (leaguePendingRes.data ?? []) as LeagueSubmissionRow[];
        const labels = await loadLeagueFixtureLabels(pendingRows);
        pendingRows.forEach((r) => {
          out.push({
            key: `league_pending:${r.id}`,
            title: "League result submission pending approval",
            detail: labels.get(r.fixture_id) ?? `Fixture ${r.fixture_id.slice(0, 8)}`,
            created_at: r.created_at,
            href: "/results",
            status: r.status,
          });
        });
        const fixtureChangeRows = (fixtureChangePendingRes.data ?? []) as FixtureChangeRequestRow[];
        const fixtureChangeLabels = await loadLeagueFixtureLabels(fixtureChangeRows.map((r) => ({ id: r.id, fixture_id: r.fixture_id, status: r.status, created_at: r.created_at })));
        fixtureChangeRows.forEach((r) => {
          const typeLabel = r.request_type === "play_early" ? "Play before league date" : "Exceptional postponement request";
          out.push({
            key: `fixture_change_pending:${r.id}`,
            title: "Fixture date request pending approval",
            detail: `${fixtureChangeLabels.get(r.fixture_id) ?? `Fixture ${r.fixture_id.slice(0, 8)}`} · ${typeLabel} · ${new Date(`${r.proposed_fixture_date}T12:00:00`).toLocaleDateString()}`,
            created_at: r.created_at,
            href: "/results",
            status: r.status,
          });
        });
        (claimRes.data ?? []).forEach((r: { id: string; created_at: string; status: string }) => {
          out.push({
            key: `claim:${r.id}`,
            title: "Player claim request pending",
            detail: "Review on Signup Requests",
            created_at: r.created_at,
            href: "/signup-requests",
            status: r.status,
          });
        });
        (updateRes.data ?? []).forEach((r: { id: string; player_id: string; requested_avatar_url?: string | null; created_at: string; status: string }) => {
          out.push({
            key: `update:${r.id}`,
            title: r.requested_avatar_url ? "Profile photo approval pending" : "Profile update request pending",
            detail: r.requested_avatar_url ? `Player ${r.player_id} · photo submitted for approval` : `Player ${r.player_id}`,
            created_at: r.created_at,
            href: "/players?tab=claims",
            status: r.status,
          });
        });
        (adminReqRes.data ?? []).forEach((r: { id: string; created_at: string; status: string }) => {
          out.push({
            key: `admin:${r.id}`,
            title: "Admin access request pending",
            detail: "Review in Role Management",
            created_at: r.created_at,
            href: "/players",
            status: r.status,
          });
        });
        (locationReqRes.data ?? []).forEach((r: { id: string; requester_full_name: string; requested_location_name: string; created_at: string; status: string }) => {
          out.push({
            key: `location:${r.id}`,
            title: "Location request pending",
            detail: `${r.requester_full_name} requested "${r.requested_location_name}"`,
            created_at: r.created_at,
            href: "/signup-requests",
            status: r.status,
          });
        });
        const entryPackRows = entryPackRes.data ?? [];
        const entryPackTeamIds = Array.from(new Set(entryPackRows.map((row) => row.team_id)));
        const entryPackTeamsRes = entryPackTeamIds.length
          ? await client.from("league_teams").select("id,name").in("id", entryPackTeamIds)
          : { data: [] as Array<{ id: string; name: string }> };
        const entryPackTeamName = new Map(((entryPackTeamsRes.data ?? []) as Array<{ id: string; name: string }>).map((team) => [team.id, team.name]));
        entryPackRows.forEach((row) => {
          out.push({
            key: `entry-pack:${row.id}`,
            title: "League team registration awaiting review",
            detail: entryPackTeamName.get(row.team_id) ?? "Team",
            created_at: row.updated_at,
            href: `/entry-packs?seasonId=${encodeURIComponent(row.season_id)}&packId=${encodeURIComponent(row.id)}`,
            status: row.status,
          });
        });
        const playerAdditionRows = playerAdditionRes.data ?? [];
        const playerAdditionTeamIds = Array.from(new Set(playerAdditionRows.map((row) => row.team_id)));
        const playerAdditionTeamsRes = playerAdditionTeamIds.length
          ? await client.from("league_teams").select("id,name").in("id", playerAdditionTeamIds)
          : { data: [] as Array<{ id: string; name: string }> };
        const playerAdditionTeamName = new Map(((playerAdditionTeamsRes.data ?? []) as Array<{ id: string; name: string }>).map((team) => [team.id, team.name]));
        playerAdditionRows.forEach((row) => {
          out.push({
            key: `player_addition:${row.id}`,
            title: "Player addition awaiting review",
            detail: `${row.requested_full_name} · ${playerAdditionTeamName.get(row.team_id) ?? "Team"}`,
            created_at: row.created_at,
            href: "/player-additions",
            status: row.status,
          });
        });
        const { forms: pendingCompetitionForms, individual: pendingCompetitionEntries } = groupTeamCompetitionEntries(competitionPendingRes.data ?? []);
        const formTeamIds = [...new Set(pendingCompetitionForms.map((form) => form.teamId))];
        const formTeams = formTeamIds.length
          ? await client.from("league_teams").select("id,name").in("id", formTeamIds)
          : { data: [] };
        const formTeamNames = new Map((formTeams.data ?? []).map(({ id, name }) => [id, name]));
        for (const form of pendingCompetitionForms) {
          out.push({
            key: `competition_form_pending:${form.id}`,
            title: "Team competition form awaiting approval",
            detail: `${formTeamNames.get(form.teamId) ?? "Team"} · ${form.entries.length} pending ${form.entries.length === 1 ? "entry" : "entries"}`,
            created_at: form.entries[0].created_at,
            href: "/signups#team-form-approvals",
            status: "pending",
          });
        }
        const pendingCompetitionIds = Array.from(new Set(pendingCompetitionEntries.map((r) => r.competition_id).filter(Boolean)));
        const pendingCompetitionPlayerIds = Array.from(new Set(pendingCompetitionEntries.map((r) => r.player_id).filter(Boolean))) as string[];
        const pendingCompetitionRequesterIds = Array.from(new Set(pendingCompetitionEntries.flatMap((r) => r.requester_user_id ? [r.requester_user_id] : [])));
        const competitionNamesRes = pendingCompetitionIds.length
          ? await client.from("competitions").select("id,name").in("id", pendingCompetitionIds)
          : { data: [] as Array<{ id: string; name: string }> };
        const playerNamesRes = pendingCompetitionPlayerIds.length
          ? await client.from("players").select("id,full_name,display_name").in("id", pendingCompetitionPlayerIds)
          : { data: [] as PlayerNameRow[] };
        const requesterEmailsRes = pendingCompetitionRequesterIds.length
          ? await client.from("app_users").select("id,email").in("id", pendingCompetitionRequesterIds)
          : { data: [] as AppUserEmailRow[] };
        const competitionNameById = new Map(((competitionNamesRes.data ?? []) as Array<{ id: string; name: string }>).map((c) => [c.id, c.name]));
        const playerNameById = new Map(
          ((playerNamesRes.data ?? []) as PlayerNameRow[]).map((p) => [p.id, p.full_name?.trim() || p.display_name || "Unknown player"])
        );
        const requesterEmailById = new Map(((requesterEmailsRes.data ?? []) as AppUserEmailRow[]).map((u) => [u.id, u.email || "Unknown user"]));
        pendingCompetitionEntries.forEach((r) => {
          const entrantLabel = r.player_id
            ? playerNameById.get(r.player_id) ?? "Unknown player"
            : requesterEmailById.get(r.requester_user_id ?? "") ?? "Unknown user";
          out.push({
            key: `competition_entry_pending:${r.id}`,
            title: "Competition entry pending approval",
            detail: `${competitionNameById.get(r.competition_id) ?? "Competition"} · ${entrantLabel}`,
            created_at: r.created_at,
            href: "/league",
            status: r.status,
          });
        });
      } else if (admin.isAdmin) {
        const [leaguePendingRes, fixtureChangePendingRes, updateRes, signupClaimRes, locationReqRes] = await Promise.all([
          softQuery<LeagueSubmissionRow>(
            client
              .from("league_result_submissions")
              .select("id,fixture_id,status,created_at")
              .eq("status", "pending")
              .order("created_at", { ascending: false })
          ),
          softQuery<FixtureChangeRequestRow>(
            client
              .from("league_fixture_change_requests")
              .select("id,fixture_id,status,created_at,request_type,proposed_fixture_date")
              .eq("status", "pending")
              .order("created_at", { ascending: false })
          ),
          loadPlayerUpdateNotificationRows(client, { pendingOnly: true, useAdminRoute: true }),
          softQuery<SignupClaimNotifyRow>(
            client
              .from("player_claim_requests")
              .select("id,player_id,requester_user_id,requested_full_name,status,created_at")
              .eq("status", "pending")
              .order("created_at", { ascending: false })
          ),
          softQuery<LocationRequestNotifyRow>(
            client
              .from("location_requests")
              .select("id,requester_user_id,requester_email,requester_full_name,requested_location_name,status,created_at")
              .eq("status", "pending")
              .order("created_at", { ascending: false })
          ),
        ]);
        if (leaguePendingRes.error || fixtureChangePendingRes.error || updateRes.error || signupClaimRes.error || locationReqRes.error) {
          setMessage(`Failed to load notifications: ${leaguePendingRes.error?.message ?? fixtureChangePendingRes.error?.message ?? updateRes.error?.message ?? signupClaimRes.error?.message ?? locationReqRes.error?.message}`);
          return;
        }
        const pendingRows = (leaguePendingRes.data ?? []) as LeagueSubmissionRow[];
        const labels = await loadLeagueFixtureLabels(pendingRows);
        pendingRows.forEach((r) => {
          out.push({
            key: `league_pending:${r.id}`,
            title: "League result submission pending approval",
            detail: labels.get(r.fixture_id) ?? `Fixture ${r.fixture_id.slice(0, 8)}`,
            created_at: r.created_at,
            href: "/results",
            status: r.status,
          });
        });
        const fixtureChangeRows = (fixtureChangePendingRes.data ?? []) as FixtureChangeRequestRow[];
        const fixtureChangeLabels = await loadLeagueFixtureLabels(fixtureChangeRows.map((r) => ({ id: r.id, fixture_id: r.fixture_id, status: r.status, created_at: r.created_at })));
        fixtureChangeRows.forEach((r) => {
          const typeLabel = r.request_type === "play_early" ? "Play before league date" : "Exceptional postponement request";
          out.push({
            key: `fixture_change_pending:${r.id}`,
            title: "Fixture date request pending approval",
            detail: `${fixtureChangeLabels.get(r.fixture_id) ?? `Fixture ${r.fixture_id.slice(0, 8)}`} · ${typeLabel} · ${new Date(`${r.proposed_fixture_date}T12:00:00`).toLocaleDateString()}`,
            created_at: r.created_at,
            href: "/results",
            status: r.status,
          });
        });
        (updateRes.data ?? []).forEach((r: { id: string; player_id: string; requested_avatar_url?: string | null; created_at: string; status: string }) => {
          out.push({
            key: `update:${r.id}`,
            title: r.requested_avatar_url ? "Profile photo approval pending" : "Profile update request pending",
            detail: r.requested_avatar_url ? `Player ${r.player_id} · photo submitted for approval` : `Player ${r.player_id}`,
            created_at: r.created_at,
            href: "/players?tab=claims",
            status: r.status,
          });
        });
        const signupClaims = (signupClaimRes.data ?? []) as SignupClaimNotifyRow[];
        const claimPlayerIds = Array.from(new Set(signupClaims.map((r) => r.player_id).filter(Boolean)));
        const claimRequesterIds = Array.from(new Set(signupClaims.map((r) => r.requester_user_id).filter(Boolean)));
        const [claimPlayersRes, claimUsersRes] = await Promise.all([
          claimPlayerIds.length
            ? client.from("players").select("id,full_name,display_name").in("id", claimPlayerIds)
            : Promise.resolve({ data: [] as PlayerNameRow[], error: null }),
          claimRequesterIds.length
            ? client.from("app_users").select("id,email").in("id", claimRequesterIds)
            : Promise.resolve({ data: [] as AppUserEmailRow[], error: null }),
        ]);
        const claimPlayerById = new Map(((claimPlayersRes.data ?? []) as PlayerNameRow[]).map((p) => [p.id, p.full_name?.trim() || p.display_name || "Unknown player"]));
        const claimEmailByUserId = new Map(((claimUsersRes.data ?? []) as AppUserEmailRow[]).map((u) => [u.id, u.email || "Unknown user"]));
        signupClaims.forEach((r) => {
          out.push({
            key: `signup_claim:${r.id}`,
            title: "Signup approval pending",
            detail: `${r.requested_full_name ?? claimPlayerById.get(r.player_id) ?? "Unknown player"} · ${claimEmailByUserId.get(r.requester_user_id) ?? "Unknown user"}`,
            created_at: r.created_at,
            href: "/signup-requests",
            status: r.status,
          });
        });
        ((locationReqRes.data ?? []) as LocationRequestNotifyRow[]).forEach((r) => {
          out.push({
            key: `location_request:${r.id}`,
            title: "New club request pending approval",
            detail: `${r.requester_full_name} · ${r.requested_location_name}`,
            created_at: r.created_at,
            href: "/signup-requests",
            status: r.status,
          });
        });
      } else {
        const [leagueResultRes, claimRes, updateRes, adminReqRes, competitionEntryRes] = await Promise.all([
          softQuery<LeagueSubmissionRow>(
            client
              .from("league_result_submissions")
              .select("id,fixture_id,status,created_at")
              .eq("submitted_by_user_id", admin.userId)
              .in("status", ["pending", "approved", "rejected"])
              .order("created_at", { ascending: false })
          ),
          softQuery<{ id: string; created_at: string; status: string }>(
            client
              .from("player_claim_requests")
              .select("id,created_at,status")
              .eq("requester_user_id", admin.userId)
              .in("status", ["pending", "approved", "rejected"])
              .order("created_at", { ascending: false })
          ),
          loadPlayerUpdateNotificationRows(client, { requesterUserId: admin.userId, pendingOnly: false }),
          softQuery<{ id: string; created_at: string; status: string }>(
            client
              .from("admin_requests")
              .select("id,created_at,status")
              .eq("requester_user_id", admin.userId)
              .in("status", ["pending", "approved", "rejected"])
              .order("created_at", { ascending: false })
          ),
          softQuery<CompetitionEntryNotifyRow>(
            client
              .from("competition_entries")
              .select("id,competition_id,requester_user_id,player_id,status,created_at")
              .eq("requester_user_id", admin.userId)
              .in("status", ["pending", "approved", "rejected"])
              .order("created_at", { ascending: false })
          ),
        ]);

        if (leagueResultRes.error || claimRes.error || updateRes.error || adminReqRes.error || competitionEntryRes.error) {
          const firstError =
            leagueResultRes.error?.message ??
            claimRes.error?.message ??
            updateRes.error?.message ??
            adminReqRes.error?.message ??
            competitionEntryRes.error?.message ??
            "Unknown error";
          setMessage(`Failed to load notifications: ${firstError}`);
          return;
        }

        const resultRows = (leagueResultRes.data ?? []) as LeagueSubmissionRow[];
        const labels = await loadLeagueFixtureLabels(resultRows);
        resultRows.forEach((r) => {
          out.push({
            key: `league_submission:${r.id}`,
            title: `League result submission ${r.status}`,
            detail: labels.get(r.fixture_id) ?? `Fixture ${r.fixture_id.slice(0, 8)}`,
            created_at: r.created_at,
            href: "/captain-results",
            status: r.status,
          });
        });
        (claimRes.data ?? []).forEach((r: { id: string; created_at: string; status: string }) => {
          out.push({
            key: `claim:${r.id}`,
            title: `Profile claim ${r.status}`,
            detail: r.status === "pending" ? "Open claim status" : "Open dashboard",
            created_at: r.created_at,
            href: r.status === "pending" ? "/?claimStatus=1" : "/",
            status: r.status,
          });
        });
        (updateRes.data ?? []).forEach((r: { id: string; player_id: string; requested_avatar_url?: string | null; created_at: string; status: string }) => {
          out.push({
            key: `update:${r.id}`,
            title: r.requested_avatar_url ? `Profile photo ${r.status}` : `Profile update ${r.status}`,
            detail: r.requested_avatar_url ? "Photo submission status" : `Player ${r.player_id}`,
            created_at: r.created_at,
            href: "/players",
            status: r.status,
          });
        });
        (adminReqRes.data ?? []).forEach((r: { id: string; created_at: string; status: string }) => {
          out.push({
            key: `admin:${r.id}`,
            title: `Admin access request ${r.status}`,
            detail: "Open your profile",
            created_at: r.created_at,
            href: "/dashboard",
            status: r.status,
          });
        });
        const userCompetitionEntries = (competitionEntryRes.data ?? []) as CompetitionEntryNotifyRow[];
        const competitionIds = Array.from(new Set(userCompetitionEntries.map((r) => r.competition_id).filter(Boolean)));
        const competitionNamesRes = competitionIds.length
          ? await client.from("competitions").select("id,name").in("id", competitionIds)
          : { data: [] as Array<{ id: string; name: string }> };
        const competitionNameById = new Map(((competitionNamesRes.data ?? []) as Array<{ id: string; name: string }>).map((c) => [c.id, c.name]));
        userCompetitionEntries.forEach((r) => {
          const statusLabel = r.status === "pending" ? "Pending review" : r.status === "approved" ? "Approved" : "Rejected";
          out.push({
            key: `competition_entry:${r.id}`,
            title: "Competition entry update",
            detail: `${statusLabel} · ${competitionNameById.get(r.competition_id) ?? "Competition"}`,
            created_at: r.created_at,
            href: "/signups",
            status: r.status,
          });
        });

        if (captainTeamIds.size > 0) {
          let lineupRows: FixtureLineupNotifyRow[] = [];
          const lineupRes = await client
            .from("league_fixtures")
            .select("id,home_team_id,away_team_id,fixture_date,status,home_lineup_submitted_at,away_lineup_submitted_at,pre_match_paper_record")
            .in("away_team_id", Array.from(captainTeamIds))
            .in("status", ["pending", "in_progress"])
            .not("home_lineup_submitted_at", "is", null)
            .is("away_lineup_submitted_at", null)
            .eq("pre_match_paper_record", false)
            .order("fixture_date", { ascending: true });
          if (!lineupRes.error) {
            lineupRows = (lineupRes.data ?? []) as FixtureLineupNotifyRow[];
          } else if (!lineupRes.error.message.toLowerCase().includes("pre_match_")) {
            setMessage(`Failed to load notifications: ${lineupRes.error.message}`);
            return;
          }
          if (lineupRows.length > 0) {
            const labels = await loadLeagueFixtureLabels(
              lineupRows.map((row) => ({
                id: row.id,
                fixture_id: row.id,
                status: row.status,
                created_at: row.home_lineup_submitted_at ?? row.fixture_date ?? new Date().toISOString(),
              }))
            );
            lineupRows.forEach((row) => {
              out.push({
                key: `away_lineup_due:${row.id}:${row.home_lineup_submitted_at ?? ""}`,
                title: "Away lineup required",
                detail: `${labels.get(row.id) ?? `Fixture ${row.id.slice(0, 8)}`} · Home team has submitted its lineup`,
                created_at: row.home_lineup_submitted_at ?? row.fixture_date ?? new Date().toISOString(),
                href: `/captain-results?fixtureId=${row.id}`,
                status: "pending",
              });
            });
          }
        }

        if (linkedPlayerId) {
          const matchRes = await softQuery<CompetitionMatchNotifyRow>(
            client
              .from("matches")
              .select(
                "id,competition_id,status,created_at,round_no,match_no,player1_id,player2_id,team1_player1_id,team1_player2_id,team2_player1_id,team2_player2_id"
              )
              .eq("is_archived", false)
              .not("competition_id", "is", null)
              .or(
                [
                  `player1_id.eq.${linkedPlayerId}`,
                  `player2_id.eq.${linkedPlayerId}`,
                  `team1_player1_id.eq.${linkedPlayerId}`,
                  `team1_player2_id.eq.${linkedPlayerId}`,
                  `team2_player1_id.eq.${linkedPlayerId}`,
                  `team2_player2_id.eq.${linkedPlayerId}`,
                ].join(",")
              )
              .order("created_at", { ascending: false })
              .limit(100)
          );
          if (matchRes.error) {
            setMessage(`Failed to load notifications: ${matchRes.error.message}`);
            return;
          }
          const matchRows = (matchRes.data ?? []) as CompetitionMatchNotifyRow[];
          const compIds = Array.from(new Set(matchRows.map((m) => m.competition_id).filter(Boolean))) as string[];
          const allPlayerIds = Array.from(
            new Set(
              matchRows.flatMap((m) =>
                [
                  m.player1_id,
                  m.player2_id,
                  m.team1_player1_id,
                  m.team1_player2_id,
                  m.team2_player1_id,
                  m.team2_player2_id,
                ].filter(Boolean)
              )
            )
          ) as string[];
          const [compRes, playersRes] = await Promise.all([
            compIds.length ? client.from("competitions").select("id,name").in("id", compIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
            allPlayerIds.length ? client.from("players").select("id,full_name,display_name").in("id", allPlayerIds) : Promise.resolve({ data: [] as PlayerNameRow[] }),
          ]);
          const compName = new Map(((compRes.data ?? []) as Array<{ id: string; name: string }>).map((c) => [c.id, c.name]));
          const playerName = new Map(
            ((playersRes.data ?? []) as PlayerNameRow[]).map((p) => [p.id, p.full_name?.trim() || p.display_name || "Unknown"])
          );
          for (const m of matchRows) {
            const names = [
              m.player1_id,
              m.player2_id,
              m.team1_player1_id,
              m.team1_player2_id,
              m.team2_player1_id,
              m.team2_player2_id,
            ]
              .filter(Boolean)
              .map((id) => id as string);
            const opponents = names.filter((id) => id !== linkedPlayerId).map((id) => playerName.get(id) ?? "Opponent");
            const oppLabel = opponents.length ? opponents.join(" / ") : "Opponent TBC";
            const roundLabel = m.round_no ? `Round ${m.round_no}` : "Round";
            const matchLabel = m.match_no ? `Match ${m.match_no}` : "Match";
            out.push({
              key: `competition_match:${m.id}:${m.status}`,
              title:
                m.status === "complete"
                  ? "Competition match completed"
                  : m.status === "in_progress"
                    ? "Competition match in progress"
                    : "Competition draw assignment",
              detail: `${compName.get(m.competition_id ?? "") ?? "Competition"} · ${roundLabel} · ${matchLabel} · vs ${oppLabel}`,
              created_at: m.created_at,
              href: `/matches/${m.id}`,
              status: m.status,
            });
          }
        }
      }
      if (!admin.canManageLeague && captainTeamIds.size > 0) {
        const reportRes = await softQuery<LeagueReportRow>(
          client
            .from("league_reports")
            .select("id,report_type,season_id,week_no,fixture_id,target_team_id,title,body,created_at")
            .in("target_team_id", Array.from(captainTeamIds))
            .order("created_at", { ascending: false })
            .limit(200)
        );
        if (reportRes.error) {
          setMessage(`Failed to load notifications: ${reportRes.error.message}`);
          return;
        }
        (reportRes.data ?? []).forEach((r) => {
          out.push({
            key: `league_report:${r.id}`,
            title: r.title,
            detail:
              r.report_type === "weekly"
                ? `Week ${r.week_no ?? "?"} round-up available`
                : "Match report available",
            created_at: r.created_at,
            href: "/events?view=league",
            status: "report",
          });
        });
      }

      out.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      const unique: NotificationItem[] = [];
      const seen = new Set<string>();
      for (const item of out) {
        if (seen.has(item.key)) continue;
        seen.add(item.key);
        unique.push(item);
      }
      setItems(unique);
    };
    load();
  }, [admin.loading, admin.isAdmin, admin.isSuper, admin.canManageLeague, admin.userId]);

  const clubInvoices = invoiceNotices?.userId === admin.userId ? invoiceNotices : null;
  const visible = useMemo(
    () => [...items, ...(fixtureNotices?.userId === admin.userId ? fixtureNotices?.rows ?? [] : []), ...(clubInvoices?.rows ?? [])]
      .filter((n) => !dismissed.has(n.key) && !serverRead.has(n.key))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)),
    [items, fixtureNotices, clubInvoices, admin.userId, dismissed, serverRead]
  );
  const notificationStatuses = useMemo(
    () => Array.from(new Set(visible.map((n) => n.status))).sort(),
    [visible]
  );
  const filteredVisible = useMemo(
    () => statusFilter === "all" ? visible : visible.filter((n) => n.status === statusFilter),
    [statusFilter, visible]
  );

  const statusClass = (status: string) => {
    if (status === "pending") return "border-amber-200 bg-amber-50 text-amber-800";
    if (status === "approved" || status === "published") return "border-emerald-200 bg-emerald-50 text-emerald-800";
    if (status === "rejected") return "border-rose-200 bg-rose-50 text-rose-800";
    if (status === "report") return "border-indigo-200 bg-indigo-50 text-indigo-800";
    return "border-slate-200 bg-slate-100 text-slate-700";
  };

  return (
    <main className="min-h-screen bg-slate-100 p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <RequireAuth>
          <ScreenHeader title="Notifications" eyebrow="Inbox" subtitle="Read and manage your notifications." />
          <section className={`${sectionCardClass} ${sectionCardTintClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-700">
                {admin.isSuper
                  ? "System-owner and league-operation notifications."
                  : admin.canManageLeague
                    ? "League-operation notifications."
                    : admin.isAdmin
                    ? "Operational notifications."
                    : "Your notifications."}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setWorkspaceView("inbox")} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${workspaceView === "inbox" ? "border-violet-700 bg-violet-700 text-white" : "border-slate-300 bg-white text-slate-700"}`}>
                  Inbox ({visible.length})
                </button>
                {clubInvoices?.rows.length ? <button type="button" onClick={() => setWorkspaceView("invoices")} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${workspaceView === "invoices" ? "border-violet-700 bg-violet-700 text-white" : "border-slate-300 bg-white text-slate-700"}`}>
                  Club invoices
                </button> : null}
                <button type="button" onClick={() => setWorkspaceView("settings")} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${workspaceView === "settings" ? "border-violet-700 bg-violet-700 text-white" : "border-slate-300 bg-white text-slate-700"}`}>
                  Settings
                </button>
              </div>
            </div>
          </section>
          {workspaceView === "invoices" && clubInvoices ? <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-bold">Club invoices</h2>
            {clubInvoices.rows.map((invoice) => (
              <Link key={invoice.key} href={invoice.href} className="block rounded-xl border border-slate-200 px-3 py-2 hover:bg-slate-50">
                <p className="font-medium text-teal-800">{invoice.title}</p>
                <p className="text-sm text-slate-600">{invoice.detail}</p>
              </Link>
            ))}
          </section> : null}
          {workspaceView === "settings" ? <section className="space-y-5 rounded-2xl border border-violet-200 bg-violet-50 p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-violet-950">Mobile notifications</p>
                <p className="mt-1 max-w-2xl text-sm text-violet-800">
                  Enable notifications separately on each phone or tablet. On iPhone or iPad, install Rack &amp; Frame to the Home Screen first; Android supports the installed app and compatible browsers.
                </p>
                <p className="mt-2 text-xs font-semibold text-violet-700">
                  {!pushStatus
                    ? "Checking this device…"
                    : pushStatus.permission === "unsupported"
                      ? "Web Push is not available here. Install the PWA or use a supported browser."
                      : !pushStatus.databaseReady
                        ? "Database setup required."
                        : !pushStatus.configured
                          ? "Secure server setup required."
                          : pushStatus.enabledOnDevice && pushStatus.permission === "granted"
                            ? "Enabled on this device"
                            : pushStatus.permission === "denied"
                              ? "Blocked in this device's app or browser settings"
                              : "Not enabled on this device"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(pushStatus?.enabledOnDevice)}
                aria-label="Mobile notifications"
                disabled={pushBusy || pushStatus?.permission === "unsupported" || (!pushStatus?.enabledOnDevice && (!pushStatus?.configured || !pushStatus?.databaseReady))}
                onClick={() => void (pushStatus?.enabledOnDevice ? disablePush() : enablePush())}
                className={`relative h-8 w-14 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${pushStatus?.enabledOnDevice ? "bg-violet-700" : "bg-slate-300"}`}
              >
                <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition ${pushStatus?.enabledOnDevice ? "left-7" : "left-1"}`} />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-violet-200 pt-5">
              <div>
                <p className="font-semibold text-violet-950">Email notifications</p>
                <p className="mt-1 max-w-2xl text-sm text-violet-800">
                  Receive important league approval and submission alerts at {emailStatus?.email ?? "your signed-in email address"}.
                </p>
                <p className="mt-2 text-xs font-semibold text-violet-700">
                  {!emailStatus
                    ? "Checking your email preference…"
                    : !emailStatus.databaseReady
                      ? "Database setup required."
                      : !emailStatus.emailConfigured
                        ? "Secure email delivery setup required."
                        : emailStatus.emailEnabled
                          ? "Enabled"
                          : "Off"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(emailStatus?.emailEnabled)}
                aria-label="Email notifications"
                disabled={emailBusy || !emailStatus?.databaseReady || (!emailStatus?.emailEnabled && !emailStatus?.emailConfigured)}
                onClick={() => void toggleEmailNotifications()}
                className={`relative h-8 w-14 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${emailStatus?.emailEnabled ? "bg-violet-700" : "bg-slate-300"}`}
              >
                <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition ${emailStatus?.emailEnabled ? "left-7" : "left-1"}`} />
              </button>
            </div>
          </section> : null}
          {workspaceView === "inbox" ? <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-slate-600">Notifications stay here until you delete them.</p>
                <select
                  aria-label="Filter notifications by status"
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value);
                    setVisibleLimit(20);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700"
                >
                  <option value="all">All statuses</option>
                  {notificationStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  const keys = visible.map((n) => n.key);
                  saveDismissed(new Set([...dismissed, ...keys]));
                  void markRead(keys);
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700"
              >
                Delete all
              </button>
            </div>
            <MessageModal message={message} onClose={() => setMessage(null)} />
            <div className="space-y-2">
              {filteredVisible.length === 0 ? <p className="text-sm text-slate-600">No notifications for this filter.</p> : null}
              {filteredVisible.slice(0, visibleLimit).map((n) => (
                <div key={n.key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-gradient-to-br from-white via-white to-cyan-50 px-3 py-2">
                  <Link href={n.href} onClick={() => { if (n.status === "invoice") void markRead([n.key]); }} className="min-w-[220px] flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <p className="font-medium text-slate-900">{n.title}</p>
                      <span className={`rounded-full border px-2 py-0.5 text-xs font-medium uppercase ${statusClass(n.status)}`}>
                        {n.status}
                      </span>
                    </div>
                    <p className="text-sm text-slate-600">{n.detail}</p>
                    <p className="text-xs text-slate-500">{new Date(n.created_at).toLocaleString()}</p>
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      const next = new Set(dismissed);
                      next.add(n.key);
                      saveDismissed(next);
                      void markRead([n.key]);
                    }}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700"
                  >
                    Delete
                  </button>
                </div>
              ))}
              {filteredVisible.length > visibleLimit ? (
                <button type="button" onClick={() => setVisibleLimit((current) => current + 20)} className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700">
                  Load 20 more
                </button>
              ) : null}
            </div>
          </section> : null}
        </RequireAuth>
      </div>
    </main>
  );
}
