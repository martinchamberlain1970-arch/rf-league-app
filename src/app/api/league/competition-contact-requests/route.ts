import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { canManageLeagueRole } from "@/lib/app-roles";
import { resolveServerRole } from "@/lib/server-role";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

async function authorised(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) throw new Error("Not configured");
  const { data: { user } } = await createClient(url, anon, { auth: { persistSession: false } }).auth.getUser(token);
  if (!user) return null;
  const client = createClient(url, service, { auth: { persistSession: false } });
  const role = await resolveServerRole(client, user);
  if (!canManageLeagueRole(role)) return null;
  return { client, userId: user.id };
}

export async function GET(request: NextRequest) {
  try {
    const actor = await authorised(request);
    if (!actor) return reply({ error: "League officer access is required." }, 403);
    const requests = await actor.client.from("competition_contact_requests")
      .select("id,player_id,team_id,requester_name,phone_number,phone_share_consent,status,created_at")
      .eq("status", "pending").order("created_at", { ascending: true }).limit(200);
    if (requests.error) throw requests.error;
    const playerIds = [...new Set(requests.data.map((row) => row.player_id))];
    const teamIds = [...new Set(requests.data.map((row) => row.team_id))];
    const [players, teams, existing] = await Promise.all([
      playerIds.length ? actor.client.from("players").select("id,full_name,display_name").in("id", playerIds) : { data: [], error: null },
      teamIds.length ? actor.client.from("league_teams").select("id,name").in("id", teamIds) : { data: [], error: null },
      playerIds.length ? actor.client.from("player_private_contacts").select("player_id,phone_number,phone_share_consent").in("player_id", playerIds) : { data: [], error: null },
    ]);
    if (players.error || teams.error || existing.error) throw players.error ?? teams.error ?? existing.error;
    const names = new Map(players.data.map((row) => [row.id, row.full_name?.trim() || row.display_name?.trim() || "Player"]));
    const teamNames = new Map(teams.data.map((row) => [row.id, row.name]));
    const current = new Map(existing.data.map((row) => [row.player_id, row]));
    return reply({ requests: requests.data.map((row) => ({
      ...row, playerName: names.get(row.player_id) ?? "Player",
      teamName: teamNames.get(row.team_id) ?? "Team",
      currentPhone: current.get(row.player_id)?.phone_number ?? null,
      currentSharing: Boolean(current.get(row.player_id)?.phone_share_consent),
    })) });
  } catch {
    return reply({ error: "Contact requests could not be loaded." }, 503);
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const id = String(body.id ?? "").trim();
  const action = String(body.action ?? "").trim();
  if (!uuid.test(id) || !["approve", "reject"].includes(action) ||
    (action === "approve" && body.verified !== true)) {
    return reply({ error: "Confirm that you verified the request directly with the player before approval." }, 400);
  }
  try {
    const actor = await authorised(request);
    if (!actor) return reply({ error: "League officer access is required." }, 403);
    const reviewer = await actor.client.from("app_users").select("id").eq("id", actor.userId).maybeSingle();
    if (reviewer.error) throw reviewer.error;
    const reviewed = await actor.client.rpc("review_competition_contact_request", {
      p_request_id: id,
      p_approve: action === "approve",
      p_reviewer_id: reviewer.data?.id ?? null,
      p_review_note: action === "approve" ? "Officer confirmed direct verification with the player using a trusted contact route." : null,
    });
    if (reviewed.error) return reply({ error: reviewed.error.message }, 409);
    return reply({ ok: true });
  } catch {
    return reply({ error: "The request could not be reviewed." }, 503);
  }
}
