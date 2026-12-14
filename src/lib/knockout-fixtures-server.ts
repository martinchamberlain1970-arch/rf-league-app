import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { competitionDeadlineLabel, fixedCompetitionStarts, usesFixedCompetitionHandicaps } from "@/lib/fixed-competition-handicaps";
import { hamiltonTarget } from "@/lib/hamilton-handicap";
import { knockoutRoundLabel, knockoutSize } from "@/lib/knockout-draw";
import { competitionPlayerName, playerWithHandicap, type KnockoutFixtureLabel } from "@/lib/knockout-fixtures";
import { officialDrawRoundSchedule } from "@/lib/official-draw-schedule";
import { isAlberyCompetitionName, isHodgeCompetitionName, isMickWhiteCompetitionName, specialCompetitionScoring, usesHamiltonEloTargets } from "@/lib/public-competition-entry";
import { scorecardMatchFields, scorecardSide, type ScorecardParticipants } from "@/lib/competition-scorecard-links";
import { fetchAllSupabasePages } from "@/lib/supabase-pagination";
import { confirmedFrameScore } from "@/lib/competition-result-score";

const seasonOf = (name: string) => name.match(/\b\d{4}\/\d{4}$/)?.[0];
const shortName = (name: string) => name.replace(/\s-\s\d{4}\/\d{4}$/, "");
const noRows = { data: [], error: null };

type Competition = {
  id: string;
  name: string;
  signup_deadline: string | null;
  final_scheduled_at: string | null;
  final_venue_location_id: string | null;
};
type Draw = { competition_id: string; roster: { ids: string[] }[] };
type Match = ScorecardParticipants & {
  id: string; competition_id: string; match_no: number | null; round_no: number | null;
  status: string; winner_player_id: string | null;
};
type ResultFrame = { match_id: string; winner_player_id: string | null; is_walkover_award: boolean };
type TeamTie = {
  id: string; competition_id: string; match_no: number; round_no: number;
  fixture_id: string | null; fixture_date: string | null; fixture_status: string | null;
  is_bye: boolean; home_team_id: string | null; away_team_id: string | null;
  winner_team_id: string | null; home_points: number | null; away_points: number | null;
};
type FixedHandicap = { competition_id: string; player_id: string; handicap: number; division_one: boolean };
type Deadline = { competition_id: string; round_no: number; deadline_at: string };
type LoadedFixture = {
  fixture: KnockoutFixtureLabel;
  roundNo: number;
  homeIds: string[];
  awayIds: string[];
  teamCup: boolean;
};

export function competitionFixturesClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Competition fixtures unavailable");
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function currentKnockoutCompetitions(client: SupabaseClient): Promise<Competition[]> {
  const [seasons, cups] = await Promise.all([
    client.from("league_seasons").select("name").eq("is_active", true).eq("is_published", true),
    client.from("competitions").select("id,name,signup_deadline,final_scheduled_at,final_venue_location_id")
      .eq("competition_format", "knockout").eq("is_archived", false).not("is_practice", "is", true)
      .or("signup_open.eq.true,signup_deadline.not.is.null").order("name"),
  ]);
  if (seasons.error || cups.error) throw new Error("Competition fixtures unavailable");
  const years = new Set(seasons.data.map(({ name }) => seasonOf(name)));
  return cups.data.filter(({ name }) => Boolean(seasonOf(name) && years.has(seasonOf(name))));
}

export async function publishedKnockoutFixtures(client: SupabaseClient, cups: Competition[]) {
  const ids = cups.map(({ id }) => id);
  const draws = new Map<string, Draw>();
  const fixtures: LoadedFixture[] = [];
  if (!ids.length) return { draws, fixtures };
  const broadcasts = await client.from("official_draw_broadcasts")
    .select("competition_id,roster").in("competition_id", ids).not("published_at", "is", null);
  if (broadcasts.error) throw broadcasts.error;
  for (const draw of broadcasts.data) draws.set(draw.competition_id, draw);
  if (!draws.size) return { draws, fixtures };

  const published = cups.filter(({ id }) => draws.has(id));
  const teamIds = published.filter(({ name }) => isMickWhiteCompetitionName(name)).map(({ id }) => id);
  const playerIds = published.filter(({ name }) => !isMickWhiteCompetitionName(name)).map(({ id }) => id);
  const fixedCupIds = published.filter(({ name }) => usesFixedCompetitionHandicaps(name) || usesHamiltonEloTargets(name)).map(({ id }) => id);
  const [matches, ties, handicaps, deadlines] = await Promise.all([
    playerIds.length ? fetchAllSupabasePages<Match>((from, to) => client.from("matches")
      .select(`${scorecardMatchFields},winner_player_id`).in("competition_id", playerIds)
      .eq("is_archived", false).order("id").range(from, to)) : noRows,
    teamIds.length ? fetchAllSupabasePages<TeamTie>((from, to) => client.from("mick_white_draw")
      .select("id,competition_id,round_no,match_no,is_bye,fixture_id,fixture_date,fixture_status,home_points,away_points,home_team_id,away_team_id,winner_team_id")
      .in("competition_id", teamIds).order("id").range(from, to)) : noRows,
    fixedCupIds.length ? fetchAllSupabasePages<FixedHandicap>((from, to) => client.from("competition_fixed_handicaps")
      .select("competition_id,player_id,handicap,division_one").in("competition_id", fixedCupIds)
      .order("competition_id").order("player_id").range(from, to)) : noRows,
    fetchAllSupabasePages<Deadline>((from, to) => client.from("competition_round_deadlines").select("competition_id,round_no,deadline_at")
      .in("competition_id", [...draws.keys()]).order("id").range(from, to)),
  ]);
  if (matches.error || ties.error || deadlines.error) throw new Error("Competition fixtures unavailable");
  const completedIds = (matches.data ?? []).filter(({ status }) => status === "complete").map(({ id }) => id);
  const resultFrames: ResultFrame[] = [];
  for (let index = 0; index < completedIds.length; index += 80) {
    const batch = completedIds.slice(index, index + 80);
    const page = await fetchAllSupabasePages<ResultFrame>((from, to) => client.from("frames")
      .select("match_id,winner_player_id,is_walkover_award").in("match_id", batch)
      .order("match_id").range(from, to));
    if (page.error) throw new Error("Competition results unavailable");
    resultFrames.push(...(page.data ?? []));
  }
  const framesByMatch = new Map<string, ResultFrame[]>();
  for (const frame of resultFrames) framesByMatch.set(frame.match_id, [...(framesByMatch.get(frame.match_id) ?? []), frame]);

  const rosterByLead = new Map<string, string[]>();
  for (const { id, name } of published) {
    if (!isHodgeCompetitionName(name) && !isAlberyCompetitionName(name)) continue;
    for (const { ids } of draws.get(id)!.roster) {
      if (ids.length === 3) rosterByLead.set(`${id}:${ids[0]}`, ids);
    }
  }
  const resolveSide = (row: Match, side: "home" | "away") => {
    const slots = scorecardSide(row, side);
    if (!slots.length) return slots;
    return [...new Set([...slots, ...(rosterByLead.get(`${row.competition_id}:${slots[0]}`) ?? [])])];
  };
  const playerMatches = (matches.data ?? []).map((row) => ({ row, home: resolveSide(row, "home"), away: resolveSide(row, "away") }));
  const teamTies = ties.data ?? [];
  const nameIds = [...new Set(playerMatches.flatMap(({ home, away }) => [...home, ...away]))];
  const namedTeams = [...new Set(teamTies.flatMap((row) => [row.home_team_id, row.away_team_id]).filter((id): id is string => Boolean(id)))];
  const playedFixtureIds = teamTies.flatMap(({ fixture_id }) => fixture_id ? [fixture_id] : []);
  const [names, teams, locationsByFixture] = await Promise.all([
    nameIds.length ? client.from("players").select("id,full_name,display_name").in("id", nameIds) : noRows,
    namedTeams.length ? client.from("league_teams").select("id,name").in("id", namedTeams) : noRows,
    playedFixtureIds.length ? client.from("league_fixtures").select("id,location_id").in("id", playedFixtureIds) : noRows,
  ]);
  if (names.error || teams.error || locationsByFixture.error) throw new Error("Fixture names unavailable");
  const players = new Map((names.data ?? []).map((row) => [row.id, competitionPlayerName(row)]));
  const teamNames = new Map((teams.data ?? []).map(({ id, name }) => [id, name]));
  const fixtureLocations = new Map((locationsByFixture.data ?? []).map(({ id, location_id }) => [id, location_id]));
  const venueIds = [...new Set([...published.map((cup) => cup.final_venue_location_id), ...fixtureLocations.values()].filter(Boolean))];
  const venues = venueIds.length ? await client.from("locations").select("id,name").in("id", venueIds) : noRows;
  if (venues.error) throw venues.error;
  const venueById = new Map((venues.data ?? []).map(({ id, name }) => [id, name]));
  const deadlineByRound = new Map((deadlines.data ?? []).map((row) => [`${row.competition_id}:${row.round_no}`, row.deadline_at]));
  const handicapsByPlayer = new Map((handicaps.data ?? []).map((row) => [`${row.competition_id}:${row.player_id}`, row.handicap]));
  const divisionOneByPlayer = new Map((handicaps.data ?? []).map((row) => [`${row.competition_id}:${row.player_id}`, row.division_one]));
  const playerLabel = (ids: string[], competitionId: string, billiardsRound?: { round: number; total: number }) => ids.map((id) => {
    const points = handicapsByPlayer.get(`${competitionId}:${id}`);
    const label = playerWithHandicap(players.get(id) ?? "Player", points);
    return billiardsRound && points !== undefined
      ? `${label} · to ${hamiltonTarget(billiardsRound.round, billiardsRound.total, points)}` : label;
  }).join(" & ");
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/London" });

  for (const cup of published) {
    const rounds = knockoutSize(draws.get(cup.id)!.roster.length).rounds;
    const planned = officialDrawRoundSchedule(cup.name, rounds) ?? [];
    function base(roundNo: number, matchNumber: number) {
      const actual = deadlineByRound.get(`${cup.id}:${roundNo}`);
      const proposed = planned[roundNo - 1];
      const schedule = actual ? [`Play and submit by ${competitionDeadlineLabel(actual)}`]
        : proposed ? [proposed.label, ...(proposed.matchNight ? [proposed.matchNight.label] : [])] : [];
      const finalVenue = roundNo === rounds && cup.final_venue_location_id ? venueById.get(cup.final_venue_location_id) : undefined;
      if (roundNo === rounds && (cup.final_scheduled_at || finalVenue)) {
        const date = cup.final_scheduled_at ? competitionDeadlineLabel(cup.final_scheduled_at) : "Date to be announced";
        schedule.splice(0, schedule.length, finalVenue ? `${date} · ${finalVenue}` : date);
      }
      return { competitionId: cup.id, competitionName: shortName(cup.name), round: knockoutRoundLabel(roundNo, rounds), matchNumber, schedule };
    }

    for (const { row, home, away } of playerMatches.filter(({ row }) => row.competition_id === cup.id)) {
      const status = row.status === "complete" ? "Result confirmed" : row.status === "bye" ? "Bye"
        : row.status === "in_progress" ? "In progress" : row.status === "void" ? "Void"
        : home.length && away.length ? "Ready to play" : "Awaiting opponent";
      const winner = row.winner_player_id
        ? home.includes(row.winner_player_id) ? playerLabel(home, cup.id) : away.includes(row.winner_player_id) ? playerLabel(away, cup.id) : undefined
        : undefined;
      const recordedFrames = framesByMatch.get(row.id) ?? [];
      const frameScore = row.status === "complete" && !specialCompetitionScoring(cup.name, "early")
        ? confirmedFrameScore(recordedFrames, home, away)
        : undefined;
      const requiredOnSide = cup.name.startsWith("Handicap Doubles") ? 2 : 1;
      const fixedSide = (ids: string[]) => ids.flatMap((id) => {
        const handicap = handicapsByPlayer.get(`${cup.id}:${id}`);
        return handicap === undefined ? [] : [{ name: players.get(id) ?? "Player", handicap,
          divisionOne: divisionOneByPlayer.get(`${cup.id}:${id}`) === true }];
      });
      const fixedHome = fixedSide(home);
      const fixedAway = fixedSide(away);
      const handicap = usesFixedCompetitionHandicaps(cup.name) ? {
        home: fixedHome,
        away: fixedAway,
        start: fixedHome.length === requiredOnSide && fixedAway.length === requiredOnSide
          ? fixedCompetitionStarts(fixedHome.map(({ handicap }) => handicap), fixedAway.map(({ handicap }) => handicap)) : undefined,
      } : undefined;
      const billiardsRound = usesHamiltonEloTargets(cup.name) && status !== "Bye" ? { round: row.round_no ?? 1, total: rounds } : undefined;
      fixtures.push({ roundNo: row.round_no ?? 1, teamCup: false, homeIds: home, awayIds: away, fixture: {
        ...base(row.round_no ?? 1, row.match_no ?? 1), id: row.id, status, winner, handicap,
        score: frameScore ?? undefined,
        home: playerLabel(home, cup.id, billiardsRound) || "Awaiting opponent", away: status === "Bye" ? "Bye" : playerLabel(away, cup.id, billiardsRound) || "Awaiting opponent",
        scorecardPath: status === "Ready to play" || status === "In progress" ? `/matches/${row.id}` : undefined,
      } });
    }

    for (const row of teamTies.filter(({ competition_id }) => competition_id === cup.id)) {
      const status = row.is_bye ? "Bye" : row.fixture_status === "complete" ? "Result confirmed"
        : row.fixture_status === "in_progress" ? "In progress" : row.fixture_status === "void" ? "Void"
        : !row.home_team_id || !row.away_team_id ? "Awaiting opponent" : row.fixture_date ? "Ready to play" : "Awaiting match date";
      const info = base(row.round_no, row.match_no);
      if (row.fixture_date) {
        const venue = row.fixture_id ? venueById.get(fixtureLocations.get(row.fixture_id)) : undefined;
        info.schedule = [`Match date · ${competitionDeadlineLabel(row.fixture_date)}${venue ? ` · ${venue}` : ""}`,
          ...info.schedule.filter((text) => text.startsWith("Play and submit by "))];
      }
      fixtures.push({
        roundNo: row.round_no, teamCup: true, homeIds: row.home_team_id ? [row.home_team_id] : [], awayIds: row.away_team_id ? [row.away_team_id] : [],
        fixture: {
          ...info, id: row.id, status, winner: row.winner_team_id ? teamNames.get(row.winner_team_id) : undefined,
          home: teamNames.get(row.home_team_id ?? "") ?? "Awaiting opponent",
          away: row.is_bye ? "Bye" : teamNames.get(row.away_team_id ?? "") ?? "Awaiting opponent",
          score: status === "Result confirmed" && row.home_points != null && row.away_points != null ? `${row.home_points}–${row.away_points}` : undefined,
          scorecardPath: row.fixture_id && row.fixture_date && row.fixture_date <= today && (status === "Ready to play" || status === "In progress")
            ? `/captain-results?fixtureId=${row.fixture_id}` : undefined,
        },
      });
    }
  }
  fixtures.sort((a, b) => a.fixture.competitionName.localeCompare(b.fixture.competitionName, "en-GB")
    || a.roundNo - b.roundNo
    || a.fixture.matchNumber - b.fixture.matchNumber);
  return { draws, fixtures };
}
