import { hamiltonTargetsForMatch } from "@/lib/hamilton-handicap-server";
import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { findScorecardLink, hasScorecardOpponents, privateScorecardHeaders, scorecardMatchFields, scorecardSides, scorecardTokenHash } from "@/lib/competition-scorecard-links";
import { fixedHandicapsForMatch } from "@/lib/fixed-competition-handicaps-server";
import { competitionDeadlineLabel } from "@/lib/fixed-competition-handicaps";
import { officialDrawRoundSchedule } from "@/lib/official-draw-schedule";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: privateScorecardHeaders });
const unavailable = () => reply({ error: "This scorecard link has expired, been used or been replaced. Contact a league officer for a new link." }, 410);

export async function GET(request: NextRequest) {
  const authorization = request.headers.get("authorization") ?? "";
  const hash = scorecardTokenHash(authorization.match(/^Scorecard ([A-Za-z0-9_-]+)$/)?.[1] ?? "");
  const requested = request.nextUrl.searchParams.get("matchId");
  if ((authorization && !hash) || (!hash && !requested)) return unavailable();
  if (requested && !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(requested)) return unavailable();
  if (!url || !serviceKey) return reply({ error: "Scorecards are temporarily unavailable." }, 503);

  try {
    const client = createClient(url, serviceKey);
    const matchId = hash ? await findScorecardLink(client, hash) : requested;
    if (!matchId || (requested && requested !== matchId)) return unavailable();
    const { data: match, error } = await client.from("matches").select(scorecardMatchFields).eq("id", matchId).eq("is_archived", false).maybeSingle();
    if (error) throw error;
    if (!match?.competition_id || !["pending", "in_progress"].includes(match.status) || !hasScorecardOpponents(match)) return hash ? unavailable() : reply({ error: "This fixture is unavailable for scoring." }, 404);

    const [competition, pending, withdrawal] = await Promise.all([
      client.from("competitions").select("id,name,sport_type").eq("id", match.competition_id)
        .eq("competition_format", "knockout").eq("is_archived", false).eq("is_completed", false).maybeSingle(),
      client.from("competition_result_submissions").select("id").eq("match_id", match.id).eq("status", "pending").limit(1),
      client.rpc("knockout_match_has_withdrawal", { p_match_id: match.id }),
    ]);
    if (competition.error || pending.error || withdrawal.error) throw competition.error ?? pending.error ?? withdrawal.error;
    if (!competition.data) return unavailable();
    if (pending.data?.length) return reply({ error: "A result has already been submitted for this match and is awaiting approval." }, 409);

    if (withdrawal.data) return reply({ error: "A player or team has withdrawn. A league officer must resolve this tie." }, 409);
    const sides = await scorecardSides(client, { ...match, competition_id: match.competition_id }, competition.data.name);
    const players = await client.from("players").select("id,display_name,full_name").in("id", [...new Set([...sides.home, ...sides.away])]);
    if (players.error) throw players.error;
    const fixture = { ...match, competition_id: match.competition_id };
    const [handicap, pointsTargets] = await Promise.all([
      fixedHandicapsForMatch(client, fixture, competition.data.name),
      hamiltonTargetsForMatch(client, fixture, competition.data.name),
    ]);
    const [deadline, lastRound] = await Promise.all([
      client.from("competition_round_deadlines").select("deadline_at").eq("competition_id", competition.data.id)
        .eq("round_no", match.round_no ?? 1).maybeSingle(),
      client.from("matches").select("round_no").eq("competition_id", competition.data.id)
        .eq("is_archived", false).order("round_no", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (deadline.error || lastRound.error) throw deadline.error ?? lastRound.error;
    const roundDeadline = deadline.data?.deadline_at
      ? `Play and submit by ${competitionDeadlineLabel(deadline.data.deadline_at)}`
      : officialDrawRoundSchedule(competition.data.name, lastRound.data?.round_no ?? 1)?.[(match.round_no ?? 1) - 1]?.label
        ?? "Round deadline to be confirmed";
    return reply({ match, competition: competition.data, players: players.data, sides, handicap, pointsTargets, roundDeadline });
  } catch {
    return reply({ error: "The scorecard could not be loaded. Try again." }, 500);
  }
}
