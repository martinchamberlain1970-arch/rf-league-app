import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authorizeLeagueInvoice } from "@/lib/league-invoice-auth";
import { buildInvoiceTeamBreakdown } from "@/lib/invoice-team-breakdown";
import { logServerAudit } from "@/lib/server-audit";
import { invoicePaymentInstructions } from "@/lib/league-invoice-payment";
import { buildLeagueInvoicePreview } from "@/lib/league-invoice";
import { fetchAllSupabasePages } from "@/lib/supabase-pagination";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store, max-age=0" };

function responseForError(error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown error";
  if (message === "SERVER_NOT_CONFIGURED") return NextResponse.json({ error: "Server is not configured." }, { status: 500, headers: noStore });
  if (message === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized." }, { status: 401, headers: noStore });
  if (message === "FORBIDDEN_LEAGUE_MANAGER") return NextResponse.json({ error: "League Secretary, Chairman or Treasurer access is required." }, { status: 403, headers: noStore });
  return NextResponse.json({ error: message }, { status: 400, headers: noStore });
}

async function loadBillingData(client: SupabaseClient) {
  const [seasonsRes, teamsRes, locationsRes, playersRes, membersRes, competitionsRes, entriesRes] = await Promise.all([
    fetchAllSupabasePages((from, to) =>
      client.from("league_seasons").select("id,name,is_active,is_published,created_at").order("created_at", { ascending: false }).order("id", { ascending: true }).range(from, to)
    ),
    fetchAllSupabasePages((from, to) =>
      client.from("league_teams").select("id,season_id,location_id,name,is_active").order("id", { ascending: true }).range(from, to)
    ),
    fetchAllSupabasePages((from, to) =>
      client.from("locations").select("id,name").order("name", { ascending: true }).order("id", { ascending: true }).range(from, to)
    ),
    fetchAllSupabasePages((from, to) =>
      client.from("players").select("id,display_name,full_name,location_id").order("id", { ascending: true }).range(from, to)
    ),
    fetchAllSupabasePages((from, to) =>
      client.from("league_team_members").select("team_id,player_id,is_captain,is_vice_captain").order("team_id", { ascending: true }).order("player_id", { ascending: true }).range(from, to)
    ),
    fetchAllSupabasePages((from, to) =>
      client.from("competitions").select("id,name,signup_open,signup_deadline,is_archived,is_completed,created_at").eq("competition_format", "knockout").order("created_at", { ascending: false }).order("id", { ascending: true }).range(from, to)
    ),
    fetchAllSupabasePages((from, to) =>
      client.from("competition_entries").select("id,competition_id,player_id,status,note").order("id", { ascending: true }).range(from, to)
    ),
  ]);
  const firstError = seasonsRes.error?.message || teamsRes.error?.message || locationsRes.error?.message || playersRes.error?.message || membersRes.error?.message || competitionsRes.error?.message || entriesRes.error?.message;
  if (firstError) throw new Error(firstError);
  return {
    seasons: seasonsRes.data ?? [],
    teams: teamsRes.data ?? [],
    locations: locationsRes.data ?? [],
    players: playersRes.data ?? [],
    members: membersRes.data ?? [],
    competitions: competitionsRes.data ?? [],
    entries: entriesRes.data ?? [],
  };
}

type InvoiceRequest = {
  action?: "preview" | "generate" | "reissue";
  sourceInvoiceId?: string;
  leagueName?: string;
  treasurerName?: string;
  issueDate?: string;
  dueDate?: string;
  paymentInstructions?: string;
  bankAccountName?: string;
  bankSortCode?: string;
  bankAccountNumber?: string;
  seasonIds?: string[];
  competitionIds?: string[];
  teamFeePence?: number;
  individualFeePence?: number;
  mickWhiteTeamFeePence?: number;
};

function normalizedRequest(body: InvoiceRequest) {
  const issueDate = String(body.issueDate ?? "").trim();
  const dueDate = String(body.dueDate ?? "").trim();
  const leagueName = String(body.leagueName ?? "").trim().slice(0, 180);
  const treasurerName = String(body.treasurerName ?? "").trim().slice(0, 140);
  const paymentInstructions = invoicePaymentInstructions(String(body.paymentInstructions ?? "").trim().slice(0, 2000), {
    accountName: body.bankAccountName,
    sortCode: body.bankSortCode,
    accountNumber: body.bankAccountNumber,
  });
  const seasonIds = Array.from(new Set((Array.isArray(body.seasonIds) ? body.seasonIds : []).map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))).slice(0, 20);
  const competitionIds = Array.from(new Set((Array.isArray(body.competitionIds) ? body.competitionIds : []).map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))).slice(0, 100);
  const teamFeePence = Number(body.teamFeePence ?? 3000);
  const individualFeePence = Number(body.individualFeePence ?? 300);
  const mickWhiteTeamFeePence = Number(body.mickWhiteTeamFeePence ?? 500);
  if (!leagueName) throw new Error("League name is required.");
  if (!treasurerName) throw new Error("Treasurer name is required.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate) || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error("Enter valid issue and due dates.");
  if (dueDate < issueDate) throw new Error("The due date cannot be before the issue date.");
  if (!seasonIds.length && !competitionIds.length) throw new Error("Select at least one league or competition.");
  for (const [label, value] of [["team fee", teamFeePence], ["individual fee", individualFeePence], ["Mick White fee", mickWhiteTeamFeePence]] as const) {
    if (!Number.isInteger(value) || value < 0 || value > 100000) throw new Error(`Enter a valid ${label}.`);
  }
  return { leagueName, treasurerName, issueDate, dueDate, paymentInstructions, seasonIds, competitionIds, teamFeePence, individualFeePence, mickWhiteTeamFeePence };
}

export async function GET(req: NextRequest) {
  try {
    const { adminClient } = await authorizeLeagueInvoice(req);
    const [data, batchesRes, invoicesRes] = await Promise.all([
      loadBillingData(adminClient),
      adminClient.from("league_invoice_batches").select("id,league_name,treasurer_name,issue_date,due_date,created_at").order("created_at", { ascending: false }).limit(20),
      adminClient.from("league_invoices").select("id,batch_id,public_token,invoice_number,location_id,club_name,total_pence,status,issued_at").order("issued_at", { ascending: false }).limit(200),
    ]);
    const missingInvoices = batchesRes.error?.message?.toLowerCase().includes("does not exist") || invoicesRes.error?.message?.toLowerCase().includes("does not exist") || batchesRes.error?.message?.toLowerCase().includes("schema cache") || invoicesRes.error?.message?.toLowerCase().includes("schema cache");
    if ((batchesRes.error || invoicesRes.error) && !missingInvoices) throw new Error(batchesRes.error?.message ?? invoicesRes.error?.message);
    return NextResponse.json({
      seasons: data.seasons,
      competitions: data.competitions,
      entryCounts: data.competitions.map((competition) => ({
        competitionId: competition.id,
        approved: data.entries.filter((entry) => entry.competition_id === competition.id && entry.status === "approved").length,
        pending: data.entries.filter((entry) => entry.competition_id === competition.id && entry.status === "pending").length,
      })),
      batches: missingInvoices ? [] : batchesRes.data ?? [],
      invoices: missingInvoices ? [] : invoicesRes.data ?? [],
      migrationRequired: Boolean(missingInvoices),
    }, { headers: noStore });
  } catch (error) {
    return responseForError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { adminClient, user } = await authorizeLeagueInvoice(req);
    const body = (await req.json().catch(() => ({}))) as InvoiceRequest;
    if (body.action === "reissue") {
      if (!/^[0-9a-f-]{36}$/i.test(String(body.sourceInvoiceId ?? ""))) throw new Error("Select an invoice to correct.");
      const sourceRes = await adminClient.from("league_invoices")
        .select("id,batch_id,invoice_number,location_id,club_name,total_pence,status")
        .eq("id", body.sourceInvoiceId).single();
      if (sourceRes.error || !sourceRes.data) throw new Error("The original invoice could not be found.");
      const source = sourceRes.data;
      if (source.status !== "issued") throw new Error("Only an unpaid, issued invoice can be corrected.");
      if (!source.location_id) throw new Error("The original invoice has no linked club.");
      const originalBatchRes = await adminClient.from("league_invoice_batches")
        .select("league_name,treasurer_name,due_date,payment_instructions,season_ids,competition_ids,league_team_fee_pence,individual_fee_pence,mick_white_team_fee_pence")
        .eq("id", source.batch_id).single();
      if (originalBatchRes.error || !originalBatchRes.data) throw new Error("The original invoice settings could not be found.");
      const originalBatch = originalBatchRes.data;
      const issueDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      if (originalBatch.due_date < issueDate) throw new Error("The original payment due date has passed. Set a new due date before correcting this invoice.");
      const data = await loadBillingData(adminClient);
      const preview = buildLeagueInvoicePreview({
        selectedSeasonIds: originalBatch.season_ids,
        selectedCompetitionIds: originalBatch.competition_ids,
        teamFeePence: originalBatch.league_team_fee_pence,
        individualFeePence: originalBatch.individual_fee_pence,
        mickWhiteTeamFeePence: originalBatch.mick_white_team_fee_pence,
        ...data,
      });
      if (preview.blockers.length) throw new Error(`Invoice cannot be corrected yet. ${preview.blockers.join(" ")}`);
      const corrected = preview.invoices.find((invoice) => invoice.locationId === source.location_id);
      if (!corrected) throw new Error("The club is not present in the current invoice preview.");
      if (corrected.totalPence === source.total_pence) throw new Error("The club total has not changed. No replacement invoice was created.");

      const batchRes = await adminClient.from("league_invoice_batches").insert({
        league_name: originalBatch.league_name,
        treasurer_name: originalBatch.treasurer_name,
        issue_date: issueDate,
        due_date: originalBatch.due_date,
        payment_instructions: originalBatch.payment_instructions,
        season_ids: originalBatch.season_ids,
        competition_ids: originalBatch.competition_ids,
        league_team_fee_pence: originalBatch.league_team_fee_pence,
        individual_fee_pence: originalBatch.individual_fee_pence,
        mick_white_team_fee_pence: originalBatch.mick_white_team_fee_pence,
        created_by_user_id: user.id,
      }).select("id").single();
      if (batchRes.error || !batchRes.data) throw new Error(batchRes.error?.message ?? "Could not create the correction run.");
      try {
        const prefix = `GDIGL-${issueDate.slice(0, 4)}-`;
        const existingRes = await adminClient.from("league_invoices").select("invoice_number").like("invoice_number", `${prefix}%`);
        if (existingRes.error) throw new Error(existingRes.error.message);
        const used = new Set((existingRes.data ?? []).map((invoice) => invoice.invoice_number));
        let sequence = 1;
        while (used.has(`${prefix}${String(sequence).padStart(3, "0")}`)) sequence += 1;
        const invoiceNumber = `${prefix}${String(sequence).padStart(3, "0")}`;
        const insertedRes = await adminClient.from("league_invoices").insert({
          batch_id: batchRes.data.id,
          invoice_number: invoiceNumber,
          location_id: corrected.locationId,
          club_name: corrected.clubName,
          recipient_names: corrected.recipientNames,
          items: corrected.items,
          team_breakdown: buildInvoiceTeamBreakdown({
            items: corrected.items,
            teams: data.teams.filter((team) => team.location_id === corrected.locationId && team.is_active !== false &&
              (originalBatch.season_ids.length ? originalBatch.season_ids.includes(team.season_id) : data.seasons.some((season) => season.id === team.season_id && season.is_active))),
            members: data.members,
            players: data.players,
            entries: data.entries,
          }),
          total_pence: corrected.totalPence,
          status: "issued",
        }).select("id,public_token,invoice_number,club_name,total_pence,status,issued_at").single();
        if (insertedRes.error || !insertedRes.data) throw new Error(insertedRes.error?.message ?? "Could not create the corrected invoice.");
        const cancelledRes = await adminClient.from("league_invoices").update({ status: "cancelled" })
          .eq("id", source.id).eq("status", "issued").select("id").maybeSingle();
        if (cancelledRes.error || !cancelledRes.data) {
          await adminClient.from("league_invoices").delete().eq("id", insertedRes.data.id);
          throw new Error("The original invoice could not be cancelled. The replacement was removed; please check the invoice statuses.");
        }
        await logServerAudit(adminClient, {
          actorUserId: user.id,
          actorEmail: user.email ?? null,
          actorRole: "league_manager",
          action: "league_invoice_reissued",
          entityType: "league_invoice",
          entityId: insertedRes.data.id,
          summary: `${source.invoice_number} replaced by ${invoiceNumber} for ${corrected.clubName}.`,
          meta: { source_invoice_id: source.id, source_invoice_number: source.invoice_number, old_total_pence: source.total_pence, new_total_pence: corrected.totalPence },
        });
        return NextResponse.json({ ok: true, invoice: insertedRes.data, cancelledInvoiceNumber: source.invoice_number }, { headers: noStore });
      } catch (error) {
        await adminClient.from("league_invoice_batches").delete().eq("id", batchRes.data.id);
        throw error;
      }
    }
    const values = normalizedRequest(body);
    const data = await loadBillingData(adminClient);
    const preview = buildLeagueInvoicePreview({
      selectedSeasonIds: values.seasonIds,
      selectedCompetitionIds: values.competitionIds,
      teamFeePence: values.teamFeePence,
      individualFeePence: values.individualFeePence,
      mickWhiteTeamFeePence: values.mickWhiteTeamFeePence,
      ...data,
    });
    if (body.action !== "generate") return NextResponse.json({ ok: true, preview }, { headers: noStore });
    if (preview.blockers.length) throw new Error(`Invoices cannot be generated yet. ${preview.blockers.join(" ")}`);

    const batchRes = await adminClient.from("league_invoice_batches").insert({
      league_name: values.leagueName,
      treasurer_name: values.treasurerName,
      issue_date: values.issueDate,
      due_date: values.dueDate,
      payment_instructions: values.paymentInstructions || null,
      season_ids: values.seasonIds,
      competition_ids: values.competitionIds,
      league_team_fee_pence: values.teamFeePence,
      individual_fee_pence: values.individualFeePence,
      mick_white_team_fee_pence: values.mickWhiteTeamFeePence,
      created_by_user_id: user.id,
    }).select("id").single();
    if (batchRes.error) throw new Error(batchRes.error.message);

    try {
      const year = Number(values.issueDate.slice(0, 4));
      const prefix = `GDIGL-${year}-`;
      const existingRes = await adminClient.from("league_invoices").select("invoice_number").like("invoice_number", `${prefix}%`);
      if (existingRes.error) throw new Error(existingRes.error.message);
      const used = new Set((existingRes.data ?? []).map((row) => row.invoice_number));
      let sequence = 1;
      const rows = preview.invoices.map((invoice) => {
        while (used.has(`${prefix}${String(sequence).padStart(3, "0")}`)) sequence += 1;
        const invoiceNumber = `${prefix}${String(sequence).padStart(3, "0")}`;
        used.add(invoiceNumber);
        sequence += 1;
        return {
          batch_id: batchRes.data.id,
          invoice_number: invoiceNumber,
          location_id: invoice.locationId,
          club_name: invoice.clubName,
          recipient_names: invoice.recipientNames,
          items: invoice.items,
          team_breakdown: buildInvoiceTeamBreakdown({
            items: invoice.items,
            teams: data.teams.filter((team) => team.location_id === invoice.locationId && team.is_active !== false &&
              (values.seasonIds.length ? values.seasonIds.includes(team.season_id) : data.seasons.some((season) => season.id === team.season_id && season.is_active))),
            members: data.members,
            players: data.players,
            entries: data.entries,
          }),
          total_pence: invoice.totalPence,
          status: "issued",
        };
      });
      const invoiceRes = await adminClient.from("league_invoices").insert(rows).select("id,public_token,invoice_number,club_name,total_pence,status,issued_at");
      if (invoiceRes.error) throw new Error(invoiceRes.error.message);
      await logServerAudit(adminClient, {
        actorUserId: user.id,
        actorEmail: user.email ?? null,
        actorRole: "league_manager",
        action: "league_invoice_batch_generated",
        entityType: "league_invoice_batch",
        entityId: batchRes.data.id,
        summary: `${invoiceRes.data.length} club invoices generated for ${values.leagueName}.`,
        meta: { invoice_count: invoiceRes.data.length, total_pence: preview.totals.amountPence, season_ids: values.seasonIds, competition_ids: values.competitionIds },
      });
      return NextResponse.json({ ok: true, batchId: batchRes.data.id, invoices: invoiceRes.data }, { headers: noStore });
    } catch (error) {
      await adminClient.from("league_invoice_batches").delete().eq("id", batchRes.data.id);
      throw error;
    }
  } catch (error) {
    return responseForError(error);
  }
}
