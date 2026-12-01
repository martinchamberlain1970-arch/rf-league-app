import { NextRequest, NextResponse } from "next/server";
import { authorizeLeagueInvoice } from "@/lib/league-invoice-auth";
import { buildInvoiceTeamBreakdown, type InvoiceTeamCharge } from "@/lib/invoice-team-breakdown";
import type { InvoiceCompetitionEntry, InvoiceMember, InvoicePlayer, InvoiceTeam, LeagueInvoiceItem } from "@/lib/league-invoice";
import { fetchAllSupabasePages, fetchAllSupabasePagesByChunks } from "@/lib/supabase-pagination";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store, max-age=0" };

const json = (value: object, status = 200) => NextResponse.json(value, { status, headers: noStore });
const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const dueDateLabel = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "Europe/London" });

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (message === "UNAUTHORIZED") return json({ error: "Please sign in again." }, 401);
  if (message === "FORBIDDEN_LEAGUE_MANAGER") return json({ error: "League-officer access is required." }, 403);
  console.error("League invoice notices", message);
  return json({ error: "Invoice notifications could not be loaded or sent. Please try again." }, 500);
}

type InvoiceNoticeRow = {
  invoice_id: string;
  created_at: string;
  league_invoices: {
    invoice_number: string;
    club_name: string;
    public_token: string;
    total_pence: number;
    league_invoice_batches: { due_date: string };
  };
};

type SavedInvoice = {
  id: string;
  club_name: string;
  location_id: string | null;
  invoice_number: string;
  items: LeagueInvoiceItem[];
  team_breakdown: InvoiceTeamCharge[] | null;
};

export async function GET(req: NextRequest) {
  try {
    const { adminClient, user } = await authorizeLeagueInvoice(req, false);
    const notices = await adminClient.from("league_invoice_notices")
      .select("invoice_id,created_at,league_invoices!inner(invoice_number,club_name,public_token,total_pence,status,league_invoice_batches!inner(due_date))")
      .eq("user_id", user.id).neq("league_invoices.status", "cancelled")
      .order("created_at", { ascending: false }).limit(100).overrideTypes<InvoiceNoticeRow[], { merge: false }>();
    if (notices.error) throw new Error(notices.error.message);
    const rows = (notices.data ?? []).map(({ invoice_id, created_at, league_invoices: invoice }) => ({
      key: `league-invoice:${invoice_id}`,
      title: `Club invoice ${invoice.invoice_number}`,
      detail: `${invoice.club_name} · ${money.format(invoice.total_pence / 100)} · Due ${dueDateLabel(invoice.league_invoice_batches.due_date)}`,
      href: `/league-invoice/${invoice.public_token}`,
      status: "invoice",
      created_at,
    }));
    if (req.nextUrl.searchParams.get("unread") === "1") {
      if (!rows.length) return json({ unread: 0 });
      const reads = await adminClient.from("notification_reads").select("notification_key")
        .eq("user_id", user.id).in("notification_key", rows.map((row) => row.key));
      if (reads.error) throw new Error(reads.error.message);
      return json({ unread: rows.length - (reads.data?.length ?? 0) });
    }
    return json({ rows });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { adminClient } = await authorizeLeagueInvoice(req);
    const { batchId, action } = await req.json().catch(() => ({}));
    if (typeof batchId !== "string" || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(batchId) || !["preview", "prepare", "notify"].includes(action)) {
      return json({ error: "Select a saved invoice run." }, 400);
    }
    const [batch, invoices] = await Promise.all([
      adminClient.from("league_invoice_batches").select("season_ids").eq("id", batchId).maybeSingle(),
      adminClient.from("league_invoices").select("id,club_name,location_id,invoice_number,items,team_breakdown")
        .eq("batch_id", batchId).eq("status", "issued").order("invoice_number"),
    ]);
    if (batch.error || invoices.error) throw new Error(batch.error?.message ?? invoices.error?.message);
    if (!batch.data) return json({ error: "Invoice run could not be found." }, 404);
    const invoiceRows = (invoices.data ?? []) as SavedInvoice[];
    if (!invoiceRows.length) return json({ error: "There are no invoices to notify captains about in this run." }, 409);

    const locations = [...new Set(invoiceRows.flatMap((invoice) => invoice.location_id ? [invoice.location_id] : []))];
    let seasonIds = Array.isArray(batch.data.season_ids) ? batch.data.season_ids as string[] : [];
    if (!seasonIds.length) {
      const active = await adminClient.from("league_seasons").select("id").eq("is_active", true);
      if (active.error) throw new Error(active.error.message);
      seasonIds = (active.data ?? []).map((season) => season.id);
    }
    const teams = locations.length && seasonIds.length
      ? await fetchAllSupabasePages<InvoiceTeam>((from, to) => adminClient.from("league_teams")
        .select("id,name,season_id,location_id,is_active").in("season_id", seasonIds).in("location_id", locations)
        .eq("is_active", true).order("id").range(from, to))
      : { data: [], error: null };
    if (teams.error) throw new Error(teams.error.message);
    const teamRows = teams.data ?? [];
    const invoicesNeedingBreakdown = invoiceRows.filter((invoice) => !invoice.team_breakdown);
    const [members, existingNotices, entries] = await Promise.all([
      fetchAllSupabasePagesByChunks<InvoiceMember, string>(teamRows.map((team) => team.id), (ids, from, to) => {
        let query = adminClient.from("league_team_members").select("team_id,player_id,is_captain").in("team_id", ids);
        if (!invoicesNeedingBreakdown.length || action === "preview") query = query.eq("is_captain", true);
        return query.order("team_id").order("player_id").range(from, to);
      }),
      fetchAllSupabasePagesByChunks<{ invoice_id: string; user_id: string }, string>(invoiceRows.map((invoice) => invoice.id), (ids, from, to) =>
        adminClient.from("league_invoice_notices").select("invoice_id,user_id").in("invoice_id", ids)
          .order("invoice_id").order("user_id").range(from, to)),
      fetchAllSupabasePagesByChunks<InvoiceCompetitionEntry, string>(action !== "preview"
        ? [...new Set(invoicesNeedingBreakdown.flatMap((invoice) => invoice.items.filter((item) => item.kind !== "league_team").flatMap((item) => item.sourceIds)))]
        : [], (ids, from, to) => adminClient.from("competition_entries")
        .select("id,competition_id,player_id,status,note").in("id", ids).order("id").range(from, to)),
    ]);
    const loadError = members.error ?? existingNotices.error ?? entries.error;
    if (loadError) throw new Error(loadError.message);
    const memberRows = members.data ?? [];
    const captainIds = [...new Set(memberRows.filter((member) => member.is_captain).map((member) => member.player_id))];
    const accounts = await fetchAllSupabasePagesByChunks<{ id: string; linked_player_id: string }, string>(captainIds, (ids, from, to) =>
      adminClient.from("app_users").select("id,linked_player_id").in("linked_player_id", ids).order("id").range(from, to));
    if (accounts.error) throw new Error(accounts.error.message);

    const posted = new Set((existingNotices.data ?? []).map(({ invoice_id, user_id }) => `${invoice_id}:${user_id}`));
    const newNotices: Array<{ invoice_id: string; user_id: string }> = [];
    const clubs = invoiceRows.map((invoice) => {
      const clubTeams = teamRows.filter((team) => team.location_id === invoice.location_id);
      const teamsWithoutCaptain = [];
      const recipientIds = new Set<string>();
      for (const team of clubTeams) {
        const linkedPlayers = new Set(memberRows.filter((member) => member.team_id === team.id && member.is_captain).map((member) => member.player_id));
        const recipients = (accounts.data ?? []).filter((account) => linkedPlayers.has(account.linked_player_id));
        if (!recipients.length) teamsWithoutCaptain.push(team.name);
        for (const recipient of recipients) recipientIds.add(recipient.id);
      }
      const alreadyNotified = (existingNotices.data ?? []).filter((row) => row.invoice_id === invoice.id).length;
      let toNotify = 0;
      for (const userId of recipientIds) {
        if (posted.has(`${invoice.id}:${userId}`)) continue;
        newNotices.push({ invoice_id: invoice.id, user_id: userId });
        toNotify++;
      }
      return { clubName: invoice.club_name, invoiceNumber: invoice.invoice_number, alreadyNotified, toNotify, teamsWithoutCaptain };
    });

    if (action === "preview") return json({ clubs, toNotify: newNotices.length, toPrepare: invoicesNeedingBreakdown.length });

    if (invoicesNeedingBreakdown.length) {
      const players = await fetchAllSupabasePagesByChunks<InvoicePlayer, string>([...new Set(memberRows.map((member) => member.player_id))],
        (ids, from, to) => adminClient.from("players").select("id,full_name,display_name,location_id").in("id", ids).order("id").range(from, to));
      if (players.error) throw new Error(players.error.message);
      for (const invoice of invoicesNeedingBreakdown) {
        const breakdown = buildInvoiceTeamBreakdown({
          items: invoice.items,
          teams: teamRows.filter((team) => team.location_id === invoice.location_id),
          members: memberRows,
          players: players.data ?? [],
          entries: entries.data ?? [],
        });
        const saved = await adminClient.from("league_invoices").update({ team_breakdown: breakdown })
          .eq("id", invoice.id).is("team_breakdown", null);
        if (saved.error) throw new Error(saved.error.message);
      }
    }

    if (action === "prepare") return json({ prepared: invoicesNeedingBreakdown.length });
    if (!newNotices.length) return json({ clubs, notified: 0 });

    const delivered = await adminClient.from("league_invoice_notices")
      .upsert(newNotices, { onConflict: "invoice_id,user_id", ignoreDuplicates: true }).select("invoice_id");
    if (delivered.error) throw new Error(delivered.error.message);
    return json({ clubs, notified: delivered.data?.length ?? 0 });
  } catch (error) {
    return failure(error);
  }
}
