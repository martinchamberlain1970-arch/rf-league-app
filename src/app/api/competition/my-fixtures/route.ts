import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { competitionFixturesClient, currentKnockoutCompetitions, publishedKnockoutFixtures } from "@/lib/knockout-fixtures-server";

const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token) return reply({ error: "Sign in to see your competition fixtures." }, 401);
  if (!url || !anon) return reply({ error: "Competition fixtures are unavailable." }, 503);

  try {
    const { data: { user } } = await createClient(url, anon, { auth: { persistSession: false } }).auth.getUser(token);
    if (!user) return reply({ error: "Sign in to see your competition fixtures." }, 401);
    const client = competitionFixturesClient();
    const profile = await client.from("app_users").select("linked_player_id").eq("id", user.id).maybeSingle();
    if (profile.error) throw profile.error;
    const playerId = profile.data?.linked_player_id;
    if (!playerId) return reply({ linked: false, fixtures: [] });

    const [cups, memberships] = await Promise.all([
      currentKnockoutCompetitions(client),
      client.from("league_team_members").select("team_id,is_captain,is_vice_captain").eq("player_id", playerId),
    ]);
    if (memberships.error) throw memberships.error;
    const teams = new Set(memberships.data.map(({ team_id }) => team_id));
    const captainTeams = new Set(memberships.data.filter((member) => member.is_captain || member.is_vice_captain).map(({ team_id }) => team_id));
    const { fixtures } = await publishedKnockoutFixtures(client, cups);

    const mine = fixtures.flatMap(({ fixture, homeIds, awayIds, teamCup }) => {
      if (fixture.status === "Result confirmed" || fixture.status === "Void") return [];
      const ids = [...homeIds, ...awayIds];
      if (teamCup) {
        if (!ids.some((id) => teams.has(id))) return [];
        const canContact = ids.some((id) => captainTeams.has(id));
        return [canContact ? { ...fixture, canContact } : { ...fixture, scorecardPath: undefined, canContact }];
      }
      return ids.includes(playerId) ? [{ ...fixture, canContact: true }] : [];
    });
    return reply({ linked: true, playerId, fixtures: mine });
  } catch {
    return reply({ error: "Your competition fixtures could not be loaded." }, 503);
  }
}
