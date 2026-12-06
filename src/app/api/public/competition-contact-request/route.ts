import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Not configured");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function currentTeam(client: ReturnType<typeof serviceClient>, teamId: string) {
  const team = await client.from("league_teams").select("id,name,season_id")
    .eq("id", teamId).eq("is_active", true).maybeSingle();
  if (team.error) throw team.error;
  if (!team.data) return null;
  const season = await client.from("league_seasons").select("id")
    .eq("id", team.data.season_id).eq("is_active", true).eq("is_published", true).maybeSingle();
  if (season.error) throw season.error;
  return season.data ? team.data : null;
}

export async function GET(request: NextRequest) {
  try {
    const client = serviceClient();
    const teamId = request.nextUrl.searchParams.get("teamId")?.trim();
    if (teamId) {
      if (!uuid.test(teamId)) return reply({ error: "Select a valid team." }, 400);
      const team = await currentTeam(client, teamId);
      if (!team) return reply({ error: "Team not found." }, 404);
      const members = await client.from("league_team_members").select("player_id")
        .eq("team_id", team.id).eq("season_id", team.season_id);
      if (members.error) throw members.error;
      const ids = [...new Set(members.data.map((member) => member.player_id))];
      if (!ids.length) return reply({ players: [] });
      const players = await client.from("players").select("id,full_name,display_name")
        .in("id", ids).eq("is_archived", false).order("full_name");
      if (players.error) throw players.error;
      return reply({ players: players.data.map((player) => ({
        id: player.id, name: player.full_name?.trim() || player.display_name?.trim() || "Player",
      })) });
    }

    const seasons = await client.from("league_seasons").select("id,name")
      .eq("is_active", true).eq("is_published", true);
    if (seasons.error) throw seasons.error;
    const seasonIds = seasons.data.map((season) => season.id);
    if (!seasonIds.length) return reply({ teams: [] });
    const teams = await client.from("league_teams").select("id,name,season_id")
      .in("season_id", seasonIds).eq("is_active", true).order("name");
    if (teams.error) throw teams.error;
    const seasonNames = new Map(seasons.data.map((season) => [season.id, season.name]));
    return reply({ teams: teams.data.map((team) => ({
      id: team.id, name: team.name, division: seasonNames.get(team.season_id) ?? "League",
    })) });
  } catch {
    return reply({ error: "The contact request form is not available yet. Please try again later." }, 503);
  }
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return reply({ error: "This request must be sent from the form." }, 403);
  if (Number(request.headers.get("content-length") ?? 0) > 4096) return reply({ error: "Request is too large." }, 413);
  const body = await request.json().catch(() => ({}));
  // A hidden field catches simple automated submissions without affecting genuine users.
  if (body.website) return reply({ ok: true, message: "Request received." }, 201);
  const teamId = String(body.teamId ?? "").trim();
  const playerId = String(body.playerId ?? "").trim();
  const phoneNumber = String(body.phoneNumber ?? "").trim();
  const phoneDigits = phoneNumber.replace(/\D/g, "");
  if (!uuid.test(teamId) || !uuid.test(playerId) ||
    !/^\+?[\d\s().-]{10,25}$/.test(phoneNumber) || phoneDigits.length < 10 || phoneDigits.length > 15 ||
    body.confirmOwnership !== true || body.phoneShareConsent !== true) {
    return reply({ error: "Select your team and name, enter a valid number, and confirm this is your own request and that opponents may use the number." }, 400);
  }
  try {
    const client = serviceClient();
    const team = await currentTeam(client, teamId);
    if (!team) return reply({ error: "Select a current league team." }, 400);
    const membership = await client.from("league_team_members").select("player_id")
      .eq("team_id", teamId).eq("season_id", team.season_id).eq("player_id", playerId).maybeSingle();
    if (membership.error) throw membership.error;
    if (!membership.data) return reply({ error: "Select a player from that team." }, 400);
    const player = await client.from("players").select("full_name,display_name")
      .eq("id", playerId).eq("is_archived", false).maybeSingle();
    if (player.error) throw player.error;
    if (!player.data) return reply({ error: "Select a current player." }, 400);
    const playerName = player.data.full_name?.trim() || player.data.display_name?.trim();
    if (!playerName) return reply({ error: "That player's name is missing. Please contact the League Secretary." }, 400);
    const pending = await client.from("competition_contact_requests").select("id")
      .eq("player_id", playerId).eq("status", "pending").limit(1);
    if (pending.error) throw pending.error;
    if (pending.data.length) return reply({ error: "A contact request for this player is already awaiting review. Please speak to the League Secretary if it needs changing." }, 409);
    const inserted = await client.from("competition_contact_requests").insert({
      team_id: teamId,
      player_id: playerId,
      requester_name: playerName,
      phone_number: phoneNumber,
      phone_share_consent: true,
    });
    if (inserted.error?.code === "23505") return reply({ error: "A contact request for this player is already awaiting review." }, 409);
    if (inserted.error) throw inserted.error;
    return reply({ ok: true, message: "Request sent to the League Secretary. Your current contact settings will not change until it is checked and approved." }, 201);
  } catch {
    return reply({ error: "Your request could not be submitted. Please try again later." }, 503);
  }
}
