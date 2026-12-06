import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { canManageLeagueRole } from "@/lib/app-roles";
import { opponentPlayerIdsBySide, opponentTeamIds } from "@/lib/competition-contact-targets";
import { scorecardMatchFields, scorecardSide, type ScorecardParticipants } from "@/lib/competition-scorecard-links";
import { resolveServerRole } from "@/lib/server-role";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

type PlayerMatch = ScorecardParticipants & {
  competition_id: string;
  status: string;
  is_archived: boolean;
};
type TeamTie = {
  competition_id: string;
  home_team_id: string | null;
  away_team_id: string | null;
  is_bye: boolean;
  fixture_status: string | null;
};

export async function GET(request: NextRequest) {
  const matchId = request.nextUrl.searchParams.get("matchId")?.trim() ?? "";
  if (!uuid.test(matchId)) return reply({ error: "Select a valid competition fixture." }, 400);
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return reply({ error: "Sign in to contact your opponent." }, 401);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return reply({ error: "Contacts are unavailable." }, 503);

  try {
    const { data: { user } } = await createClient(url, anon, { auth: { persistSession: false } }).auth.getUser(token);
    if (!user) return reply({ error: "Sign in to contact your opponent." }, 401);
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const [role, profile, playerMatch] = await Promise.all([
      resolveServerRole(admin, user),
      admin.from("app_users").select("linked_player_id").eq("id", user.id).maybeSingle(),
      admin.from("matches").select(`${scorecardMatchFields},is_archived`).eq("id", matchId).maybeSingle(),
    ]);
    if (profile.error || playerMatch.error) throw profile.error ?? playerMatch.error;
    const requesterPlayerId = profile.data?.linked_player_id as string | null;
    const isOfficer = canManageLeagueRole(role);
    let competitionId: string;
    let targetPlayerIds: string[] | null = null;
    let targetTeamIds: string[] | null = null;

    if (playerMatch.data) {
      const match = playerMatch.data as PlayerMatch;
      if (match.is_archived || ["complete", "bye", "void"].includes(match.status)) return reply({ error: "This fixture is no longer open for arranging." }, 404);
      competitionId = match.competition_id;
    } else {
      const tie = await admin.from("mick_white_draw")
        .select("competition_id,home_team_id,away_team_id,is_bye,fixture_status")
        .eq("id", matchId).maybeSingle();
      if (tie.error) throw tie.error;
      if (!tie.data) return reply({ error: "Fixture not found." }, 404);
      const row = tie.data as TeamTie;
      if (row.is_bye || ["complete", "void"].includes(row.fixture_status ?? "")) return reply({ error: "This fixture is no longer open for arranging." }, 404);
      if (!row.home_team_id || !row.away_team_id) return reply({ error: "The opponent has not been drawn yet." }, 404);
      competitionId = row.competition_id;
      const ownMembership = requesterPlayerId ? await admin.from("league_team_members")
        .select("team_id,is_captain,is_vice_captain").eq("player_id", requesterPlayerId)
        .in("team_id", [row.home_team_id, row.away_team_id]) : null;
      if (ownMembership?.error) throw ownMembership.error;
      const managedTeamIds = (ownMembership?.data ?? [])
        .filter((member) => member.is_captain || member.is_vice_captain).map((member) => member.team_id);
      targetTeamIds = opponentTeamIds(row.home_team_id, row.away_team_id, managedTeamIds, isOfficer);
      if (!targetTeamIds) return reply({ error: "Only the drawn team captains can view opponent contacts." }, 403);
    }

    const [cup, draw] = await Promise.all([
      admin.from("competitions").select("id,name").eq("id", competitionId)
        .eq("is_archived", false).not("is_practice", "is", true).maybeSingle(),
      admin.from("official_draw_broadcasts").select("competition_id,roster").eq("competition_id", competitionId)
        .not("published_at", "is", null).maybeSingle(),
    ]);
    if (cup.error || draw.error) throw cup.error ?? draw.error;
    if (!cup.data || !draw.data) return reply({ error: "Fixture not found." }, 404);

    if (playerMatch.data) {
      const match = playerMatch.data as PlayerMatch;
      const competitionName = cup.data.name as string;
      const roster = Array.isArray(draw.data.roster) ? draw.data.roster as { ids?: string[] }[] : [];
      const expand = (side: "home" | "away") => {
        const slots = scorecardSide(match, side);
        if (!/^(Hodge Cup|Albery Cup)\b/.test(competitionName) || !slots.length) return slots;
        const listed = roster.find((entry) => entry.ids?.[0] === slots[0])?.ids ?? [];
        return [...new Set([...slots, ...listed])];
      };
      targetPlayerIds = opponentPlayerIdsBySide(expand("home"), expand("away"), requesterPlayerId, isOfficer);
      if (!targetPlayerIds) return reply({ error: "Only the drawn players can view opponent contacts." }, 403);
    }

    if (targetTeamIds?.length) {
      const members = await admin.from("league_team_members")
        .select("player_id,is_captain,is_vice_captain").in("team_id", targetTeamIds);
      if (members.error) throw members.error;
      targetPlayerIds = members.data.filter((member) => member.is_captain || member.is_vice_captain)
        .map((member) => member.player_id);
    }
    const ids = [...new Set(targetPlayerIds ?? [])];
    if (!ids.length) return reply({ contacts: [] });
    const [contacts, players] = await Promise.all([
      admin.from("player_private_contacts").select("player_id,phone_number")
        .in("player_id", ids).eq("phone_share_consent", true).not("phone_number", "is", null),
      admin.from("players").select("id,full_name,display_name").in("id", ids),
    ]);
    if (contacts.error || players.error) throw contacts.error ?? players.error;
    const names = new Map(players.data.map((player) =>
      [player.id, player.full_name?.trim() || player.display_name?.trim() || "Player"]));
    return reply({ contacts: contacts.data.flatMap((contact) => {
      const name = names.get(contact.player_id);
      const phoneNumber = contact.phone_number?.trim();
      return name && phoneNumber ? [{ name, phoneNumber }] : [];
    }) });
  } catch {
    return reply({ error: "Contacts could not be loaded. Please try again." }, 503);
  }
}
