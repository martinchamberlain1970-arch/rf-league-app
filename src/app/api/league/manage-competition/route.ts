import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { loadCompetitionClubs, playersShareCompetitionClub } from "@/lib/competition-clubs";
import { isLeagueCup } from "@/lib/knockout-draw";
import { ageFromDob, competitionAgeRule, entrantsRequired, isMickWhiteCompetitionName, meetsCompetitionAgeRule } from "@/lib/public-competition-entry";
import { requireLeagueManager } from "@/lib/server-role";

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const error = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return error("Sign in as a league officer.", 401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return error("Competition management is unavailable.", 503);
  const { data: { user }, error: authError } = await createClient(url, anon).auth.getUser(token);
  if (authError || !user) return error("Sign in as a league officer.", 401);
  const client = createClient(url, service);
  try {
    await requireLeagueManager(client, user);
  } catch {
    return error("League officer access is required.", 403);
  }

  const body = await request.json().catch(() => null);
  const competitionId = body?.competitionId;
  if (typeof competitionId !== "string" || !uuid.test(competitionId)) return error("Select a competition.");
  const competition = await client.from("competitions")
    .select("id,name,match_mode,is_archived,is_completed")
    .eq("id", competitionId).maybeSingle();
  if (competition.error) return error("Competition settings could not be loaded.", 500);
  const cup = competition.data;
  if (!cup || cup.is_archived || cup.is_completed) return error("This competition is unavailable.", 404);
  if (body.action === "publish_draw" || body.action === "publish_team_draw") {
    return error("Use the live draw controls to reveal entrants and publish the fixtures.", 409);
  }
  if (isMickWhiteCompetitionName(cup.name)) {
    if (body.action !== "date_team_tie") return error("Choose a team draw action.");
    const { tieId, fixtureDate } = body;
    if (typeof tieId !== "string" || !uuid.test(tieId) ||
        typeof fixtureDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fixtureDate)) {
      return error("Choose the cup tie and enter the agreed date.");
    }
    const scheduled = await client.rpc("date_mick_white_draw_tie", {
      p_competition_id: cup.id, p_tie_id: tieId, p_fixture_date: fixtureDate,
    });
    if (scheduled.error) return scheduled.error.code === "P0001" || scheduled.error.code === "22008"
      ? error(scheduled.error.message)
      : error("The team fixture could not be saved.", 500);
    return NextResponse.json({ fixtureId: scheduled.data });
  }
  const required = entrantsRequired(cup);

  if (body.action === "add_entry") {
    const ids: unknown = body.playerIds;
    if (!Array.isArray(ids) || ids.length !== required || ids.some((id) => typeof id !== "string" || !uuid.test(id)) || new Set(ids).size !== ids.length) {
      return error(`Select ${required === 1 ? "one player" : `${required} different players`}.`);
    }
    const { minimum, maximum } = competitionAgeRule(cup.name);
    const restricted = minimum !== null || maximum !== null;
    const people = await client.from("players").select("id,display_name,full_name,date_of_birth").in("id", ids).eq("is_archived", false);
    if (people.error) return error("Player records could not be checked.", 500);
    if (people.data.length !== ids.length) return error("Choose active player records.");
    const byId = new Map(people.data.map((person) => [person.id, person]));
    const lead = byId.get(ids[0])!;
    const enteredDob = typeof body.dateOfBirth === "string" ? body.dateOfBirth.trim() : "";
    const dateOfBirth = restricted ? lead.date_of_birth || enteredDob : null;
    if (restricted) {
      const age = ageFromDob(dateOfBirth ?? "");
      if (age === null) return error("Enter a valid date of birth for this player.");
      if (!meetsCompetitionAgeRule(age, { minimum, maximum })) return error("This player does not meet the age requirement.");
    }

    if (required > 1 && isLeagueCup(cup.name)) {
      try {
        const clubs = await loadCompetitionClubs(client, ids);
        if (!playersShareCompetitionClub(clubs, ids)) {
          return error("Choose players registered at the same club.");
        }
      } catch {
        return error("The players’ club registrations could not be checked.", 500);
      }
    }

    const { error: saved } = await client.rpc("add_officer_competition_entry", {
      p_competition_id: cup.id,
      p_actor_id: user.id,
      p_player_ids: ids,
      p_dob: dateOfBirth,
      p_note: { source: "offline_superuser_entry", teamMemberIds: ids.slice(1), teamMemberNames: ids.slice(1).map((id) => {
        const person = byId.get(id)!;
        return person.full_name?.trim() || person.display_name;
      }) },
    });
    if (saved) return error(saved.code === "PGRST202" ? "Saving requires the competition management database update." : saved.message, 409);
    return NextResponse.json({ ok: true });
  }

  return error("Choose a competition action.");
}
