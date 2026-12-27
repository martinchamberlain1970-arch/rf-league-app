import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { hasScorecardOpponents, privateScorecardHeaders, scorecardMatchFields, scorecardPlayerIds } from "@/lib/competition-scorecard-links";

import { competitionDeadlineLabel, usesFixedCompetitionHandicaps } from "@/lib/fixed-competition-handicaps";
import { playerWithHandicap } from "@/lib/knockout-fixtures";
import { officialDrawRoundSchedule } from "@/lib/official-draw-schedule";
import { isMickWhiteCompetitionName, usesHamiltonEloTargets } from "@/lib/public-competition-entry";

const reply = (body: object, status = 200) => NextResponse.json(body, { headers: privateScorecardHeaders, status });

async function cupFixtures(client: SupabaseClient, competitionId: string) {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/London" });
  const { data, error } = await client.from("league_fixtures")
    .select("id,fixture_date,home_team_id,away_team_id,league_seasons!inner(is_active,is_published)")
    .eq("cup_competition_id", competitionId)
    .eq("league_seasons.is_active", true).eq("league_seasons.is_published", true)
    .in("status", ["pending", "in_progress"]).lte("fixture_date", today).order("fixture_date");
  if (error) throw error;
  if (!data.length) return [];
  const [teams, submitted] = await Promise.all([
    client.from("league_teams").select("id,name").in("id", [...new Set(data.flatMap((f) => [f.home_team_id, f.away_team_id]))]),
    client.from("league_result_submissions").select("fixture_id").in("fixture_id", data.map(({ id }) => id)).in("status", ["pending", "approved"]),
  ]);
  if (teams.error || submitted.error) throw teams.error ?? submitted.error;
  const names = new Map((teams.data ?? []).map(({ id, name }) => [id, name]));
  const blocked = new Set((submitted.data ?? []).map(({ fixture_id }) => fixture_id));
  return data.filter((f) => !blocked.has(f.id) && names.has(f.home_team_id) && names.has(f.away_team_id))
    .map((f) => ({ id: f.id, name: `${names.get(f.home_team_id)} vs ${names.get(f.away_team_id)} · ${f.fixture_date.split("-").reverse().join("/")}`, teamCup: true }));
}

export async function GET(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return reply({ error: "Competition scorecards are unavailable." }, 503);

  const competitionId = request.nextUrl.searchParams.get("competitionId");
  if (competitionId && !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(competitionId)) {
    return reply({ error: "Select a valid competition." }, 400);
  }
  const client = createClient(url, key);
  try {
    const competitions = client.from("competitions").select("id,name")
      .eq("competition_format", "knockout").eq("is_archived", false).eq("is_completed", false);
    if (!competitionId) {
      const { data, error } = await competitions.order("name");
      if (error) throw error;
      return reply({ competitions: data });
    }
    const selected = await competitions.eq("id", competitionId).maybeSingle();
    if (selected.error) throw selected.error;
    if (!selected.data) return reply({ error: "This competition is unavailable." }, 404);
    if (isMickWhiteCompetitionName(selected.data.name)) {
      return reply({ fixtures: await cupFixtures(client, competitionId) });
    }


    const matches = await client.from("matches").select(scorecardMatchFields)
      .eq("competition_id", competitionId).eq("is_archived", false).in("status", ["pending", "in_progress"])
      .order("round_no").order("match_no");
    if (matches.error) throw matches.error;
    const ready = matches.data.filter(hasScorecardOpponents);
    const ids = [...new Set(ready.flatMap(scorecardPlayerIds))];
    if (!ids.length) return reply({ fixtures: [] });

    const [players, fixed, deadlines, lastRound] = await Promise.all([
      client.from("players").select("id,display_name,full_name").in("id", ids),
      (usesFixedCompetitionHandicaps(selected.data.name) || usesHamiltonEloTargets(selected.data.name))
        ? client.from("competition_fixed_handicaps").select("player_id,handicap").eq("competition_id", competitionId).in("player_id", ids)
        : { data: [] },
      client.from("competition_round_deadlines").select("round_no,deadline_at").eq("competition_id", competitionId),
      client.from("matches").select("round_no").eq("competition_id", competitionId)
        .eq("is_archived", false).order("round_no", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (players.error || deadlines.error || lastRound.error) throw players.error ?? deadlines.error ?? lastRound.error;
    const deadlineByRound = new Map(deadlines.data.map((row) => [row.round_no, row.deadline_at]));
    const planned = officialDrawRoundSchedule(selected.data.name, lastRound.data?.round_no ?? 1);
    const points = new Map((fixed.data ?? []).map(({ player_id, handicap }) => [player_id, handicap]));
    const names = new Map(players.data.map((player) =>
      [player.id, playerWithHandicap(player.full_name?.trim() || player.display_name, points.get(player.id))]));
    const label = (side: Array<string | null>) => side.flatMap((id) => id && names.get(id) ? [names.get(id)] : []).join(" & ");
    return reply({
      fixtures: ready.map((match) => ({
        id: match.id,
        name: `Round ${match.round_no ?? 1} · ${label(match.team1_player1_id ? [match.team1_player1_id, match.team1_player2_id] : [match.player1_id])} vs ${label(match.team2_player1_id ? [match.team2_player1_id, match.team2_player2_id] : [match.player2_id])} · ${deadlineByRound.has(match.round_no ?? 1) ? `Play by ${competitionDeadlineLabel(deadlineByRound.get(match.round_no ?? 1)!)}` : planned?.[(match.round_no ?? 1) - 1]?.label ?? "Deadline to be confirmed"}`,
      })),
    });
  } catch {
    return reply({ error: "The competition fixtures could not be loaded. Try again." }, 500);
  }
}
