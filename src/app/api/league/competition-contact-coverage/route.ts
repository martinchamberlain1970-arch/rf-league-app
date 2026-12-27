import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { canManageLeagueRole } from "@/lib/app-roles";
import { resolveServerRole } from "@/lib/server-role";
import { currentKnockoutCompetitions } from "@/lib/knockout-fixtures-server";
import { isMickWhiteCompetitionName } from "@/lib/public-competition-entry";
import { fetchAllSupabasePagesByChunks } from "@/lib/supabase-pagination";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers });

export async function GET(request: NextRequest) {
  try {
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!token || !url || !anon || !service) return reply({ error: "League officer access is required." }, 403);
    const { data: { user } } = await createClient(url, anon, { auth: { persistSession: false } }).auth.getUser(token);
    if (!user) return reply({ error: "League officer access is required." }, 403);
    const client = createClient(url, service, { auth: { persistSession: false } });
    if (!canManageLeagueRole(await resolveServerRole(client, user))) return reply({ error: "League officer access is required." }, 403);

    const cups = (await currentKnockoutCompetitions(client)).filter(({ name }) => !isMickWhiteCompetitionName(name));
    const cupNames = new Map(cups.map(({ id, name }) => [id, name.replace(/\s-\s\d{4}\/\d{4}$/, "")]));
    const seasons = await client.from("league_seasons").select("id").eq("is_active", true).eq("is_published", true);
    if (seasons.error) throw seasons.error;
    const teams = await fetchAllSupabasePagesByChunks<{ id: string; name: string }, string>(
      seasons.data.map(({ id }) => id),
      (ids, from, to) => client.from("league_teams").select("id,name").in("season_id", ids)
        .eq("is_active", true).order("id").range(from, to)
    );
    if (teams.error) throw teams.error;
    const teamNames = new Map((teams.data ?? []).map(({ id, name }) => [id, name]));
    const members = await fetchAllSupabasePagesByChunks<{ player_id: string; team_id: string }, string>(
      [...teamNames.keys()],
      (ids, from, to) => client.from("league_team_members").select("player_id,team_id")
        .in("team_id", ids).order("team_id").order("player_id").range(from, to)
    );
    if (members.error) throw members.error;
    const teamsByPlayer = new Map<string, Set<string>>();
    for (const row of members.data ?? []) {
      if (!teamsByPlayer.has(row.player_id)) teamsByPlayer.set(row.player_id, new Set());
      teamsByPlayer.get(row.player_id)!.add(teamNames.get(row.team_id)!);
    }
    const draws = await fetchAllSupabasePagesByChunks<{ competition_id: string; roster: { ids: string[] }[] }, string>(
      cups.map(({ id }) => id),
      (ids, from, to) => client.from("official_draw_broadcasts").select("competition_id,roster")
        .in("competition_id", ids).not("published_at", "is", null).order("competition_id").range(from, to)
    );
    if (draws.error) throw draws.error;
    const cupsByPlayer = new Map<string, Set<string>>();
    for (const draw of draws.data ?? []) {
      for (const entry of draw.roster ?? []) {
        for (const id of entry.ids ?? []) {
          if (!id || !cupNames.has(draw.competition_id)) continue;
          if (!cupsByPlayer.has(id)) cupsByPlayer.set(id, new Set());
          cupsByPlayer.get(id)!.add(cupNames.get(draw.competition_id)!);
        }
      }
    }
    const ids = [...new Set([...teamsByPlayer.keys(), ...cupsByPlayer.keys()])];
    if (!ids.length) return reply({ players: [] });
    const [names, contacts, pending] = await Promise.all([
      fetchAllSupabasePagesByChunks<{ id: string; full_name: string | null; display_name: string | null }, string>(ids,
        (chunk, from, to) => client.from("players").select("id,full_name,display_name").in("id", chunk).order("id").range(from, to)),
      fetchAllSupabasePagesByChunks<{ player_id: string; phone_number: string | null; phone_share_consent: boolean }, string>(ids,
        (chunk, from, to) => client.from("player_private_contacts").select("player_id,phone_number,phone_share_consent").in("player_id", chunk).order("player_id").range(from, to)),
      fetchAllSupabasePagesByChunks<{ player_id: string }, string>(ids,
        (chunk, from, to) => client.from("competition_contact_requests").select("player_id").in("player_id", chunk).eq("status", "pending").order("id").range(from, to)),
    ]);
    if (names.error || contacts.error || pending.error) throw names.error ?? contacts.error ?? pending.error;
    const nameById = new Map((names.data ?? []).map((row) => [row.id, row.full_name?.trim() || row.display_name?.trim() || "Player"]));
    const contactById = new Map((contacts.data ?? []).map((row) => [row.player_id, row]));
    const pendingIds = new Set((pending.data ?? []).map((row) => row.player_id));
    const players = ids.map((id) => {
      const contact = contactById.get(id);
      return { id, name: nameById.get(id) ?? "Player", teams: [...(teamsByPlayer.get(id) ?? [])].sort(),
        competitions: [...(cupsByPlayer.get(id) ?? [])].sort(),
        hasNumber: Boolean(contact?.phone_number?.trim()), sharedWithOpponents: Boolean(contact?.phone_number?.trim() && contact.phone_share_consent),
        pendingRequest: pendingIds.has(id) };
    }).sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
    return reply({ players });
  } catch {
    return reply({ error: "Competition contact coverage could not be loaded." }, 503);
  }
}
