import { createClient } from "@supabase/supabase-js";
import Link from "next/link";
import CompetitionEntryListDialog, { type CompetitionEntryLabel } from "@/components/CompetitionEntryListDialog";
import { connection } from "next/server";
import { competitionFixturesPath, playerWithHandicap } from "@/lib/knockout-fixtures";
import { competitionDeadlineLabel, competitionEntriesOpen, usesFixedCompetitionHandicaps } from "@/lib/fixed-competition-handicaps";
import { entryRoster, knockoutBestOf, knockoutRoundLabel, knockoutSize } from "@/lib/knockout-draw";
import { competitionEntryFormat, entrantsRequired, isHamiltonCompetitionName, isMickWhiteCompetitionName, specialCompetitionScoring } from "@/lib/public-competition-entry";
import { fetchAllSupabasePages, fetchAllSupabasePagesByChunks } from "@/lib/supabase-pagination";

export const metadata = { title: "Competition entries", robots: { index: false, follow: true } };

type EntryRow = {
  id: string;
  competition_id: string;
  status: "approved" | "pending";
  player_id: string | null;
  league_team_id: string | null;
  note: string | null;
};
type Location = { id: string; name: string };

function submittingTeam(entry: EntryRow) {
  if (entry.league_team_id) return entry.league_team_id;
  try {
    const teamId: unknown = JSON.parse(entry.note ?? "{}")?.teamId;
    return typeof teamId === "string" ? teamId : null;
  } catch {
    return null;
  }
}

async function loadCompetitionCounts() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Competition updates are unavailable.");

  const client = createClient(url, key, {
    global: { fetch: (input, init) => fetch(input, { ...init, next: { revalidate: 60 } }) },
  });
  const [seasons, competitions] = await Promise.all([
    client.from("league_seasons").select("id,name").eq("is_active", true).eq("is_published", true),
    client.from("competitions")
      .select("id,name,sport_type,match_mode,best_of,knockout_round_best_of,signup_open,signup_deadline")
      .eq("competition_format", "knockout").eq("is_archived", false).eq("is_completed", false).not("is_practice", "is", true)
      .or("signup_open.eq.true,signup_deadline.not.is.null").order("name"),
  ]);
  if (seasons.error || competitions.error) throw new Error("Competition updates are unavailable.");

  const labels = new Set(seasons.data.flatMap(({ name }) => name.match(/\b\d{4}\/\d{4}$/)?.[0] ?? []));
  const current = competitions.data.filter(({ name }) => labels.has(name.match(/\s-\s(\d{4}\/\d{4})$/)?.[1] ?? ""));
  if (!current.length) return [];

  const entries = await fetchAllSupabasePages<EntryRow>((from, to) =>
    client.from("competition_entries").select("id,competition_id,status,player_id,league_team_id,note")
      .in("competition_id", current.map(({ id }) => id))
      .in("status", ["approved", "pending"]).order("id").range(from, to)
  );
  if (entries.error) throw new Error("Competition updates are unavailable.");

  const counts = new Map<string, { approved: number; pending: number }>();
  for (const entry of entries.data ?? []) {
    const total = counts.get(entry.competition_id) ?? { approved: 0, pending: 0 };
    total[entry.status] += 1;
    counts.set(entry.competition_id, total);
  }

  const closedCompetitions = new Map(current
    .filter(({ signup_deadline, signup_open }) => !signup_open || !competitionEntriesOpen(signup_deadline))
    .map((competition) => [competition.id, competition]));

  const rosters = (entries.data ?? []).flatMap((entry) => {
    const competition = closedCompetitions.get(entry.competition_id);
    if (!competition) return [];
    const isTeam = isMickWhiteCompetitionName(competition.name);
    const ids = isTeam
      ? entry.league_team_id ? [entry.league_team_id] : []
      : entry.player_id ? [...new Set(entryRoster({ ...entry, player_id: entry.player_id }))] : [];
    return [{ entry, ids, isTeam, teamId: submittingTeam(entry), required: isTeam ? 1 : entrantsRequired(competition) }];
  });

  const playerIds = [...new Set(rosters.filter(({ isTeam }) => !isTeam).flatMap(({ ids }) => ids))];
  const fixedIds = [...closedCompetitions.values()].filter(({ name }) => usesFixedCompetitionHandicaps(name)).map(({ id }) => id);
  const [players, teams, fixedHandicaps] = await Promise.all([
    fetchAllSupabasePagesByChunks<{ id: string; display_name: string | null; full_name: string | null; location_id: string | null }, string>(
      playerIds, (ids, from, to) => client.from("players").select("id,display_name,full_name,location_id").in("id", ids).order("id").range(from, to)),
    fetchAllSupabasePages<{ id: string; name: string; location_id: string | null }>((from, to) =>
      client.from("league_teams").select("id,name,location_id").in("season_id", seasons.data.map(({ id }) => id)).order("id").range(from, to)),
    fixedIds.length ? fetchAllSupabasePages<{ competition_id: string; player_id: string; handicap: number }>((from, to) =>
      client.from("competition_fixed_handicaps").select("competition_id,player_id,handicap")
        .in("competition_id", fixedIds).order("competition_id").order("player_id").range(from, to)) : { data: [] },
  ]);
  if (players.error || teams.error) throw new Error("Competition entries are unavailable.");

  const playersById = new Map((players.data ?? []).map((row) => [row.id, row]));
  const teamsById = new Map((teams.data ?? []).map((row) => [row.id, row]));
  const locationIds = [...new Set([...(players.data ?? []), ...(teams.data ?? [])]
    .flatMap(({ location_id }) => location_id ? [location_id] : []))];
  const locations = await fetchAllSupabasePagesByChunks<Location, string>(locationIds, (ids, from, to) =>
    client.from("locations").select("id,name").in("id", ids).order("id").range(from, to));
  if (locations.error) throw new Error("Competition clubs are unavailable.");

  const clubsById = new Map((locations.data ?? []).map(({ id, name }) => [id, name.trim()]));
  const fixedByPlayer = new Map((fixedHandicaps.data ?? []).map(({ competition_id, player_id, handicap }) =>
    [`${competition_id}:${player_id}`, handicap]));
  const namesByCompetition = new Map<string, CompetitionEntryLabel[]>();
  for (const { entry, ids, isTeam, teamId, required } of rosters) {
    const team = teamId ? teamsById.get(teamId) : undefined;
    const labels = ids.flatMap((id) => {
      const name = isTeam ? teamsById.get(id)?.name.trim()
        : playersById.get(id)?.full_name?.trim() || playersById.get(id)?.display_name?.trim();
      return name ? [playerWithHandicap(name, fixedByPlayer.get(`${entry.competition_id}:${id}`))] : [];
    });
    const playerClubs = [...new Set(ids.flatMap((id) => {
      const club = clubsById.get(playersById.get(id)?.location_id ?? "");
      return club ? [club] : [];
    }))];
    const club = clubsById.get(team?.location_id ?? "") || playerClubs.join(" / ") || null;
    const name = labels.length === required ? labels.join(" / ") : [...labels, "Entry details to be confirmed"].join(" · ");
    const list = namesByCompetition.get(entry.competition_id) ?? [];
    list.push({ name, club, status: entry.status });
    namesByCompetition.set(entry.competition_id, list);
  }

  return current.map((competition) => {
    const { id, name, signup_deadline, knockout_round_best_of, best_of } = competition;
    const { approved, pending } = counts.get(id) ?? { approved: 0, pending: 0 };
    const forecast = knockoutSize(approved + pending);
    const size = isMickWhiteCompetitionName(name) ? 3 : entrantsRequired(competition);
    const format = competitionEntryFormat(competition);
    const final = knockoutBestOf(knockout_round_best_of, best_of, 1, 1);
    const semi = knockoutBestOf(knockout_round_best_of, best_of, 1, 2);
    const scoring = isHamiltonCompetitionName(name)
      ? "Handicapped billiards. Points targets will be confirmed before the draw."
      : specialCompetitionScoring(name) ?? (best_of === semi && semi === final
        ? `Best of ${best_of} frames`
        : `Best of ${best_of} early · Best of ${semi} in the semi-finals · Best of ${final} in the final`);
    return {
      id, name, approved, pending, forecast, scoring, size, format,
      open: !closedCompetitions.has(id),
      entrants: (namesByCompetition.get(id) ?? []).sort((a, b) => a.name.localeCompare(b.name, "en-GB")),
      deadline: signup_deadline ? competitionDeadlineLabel(signup_deadline) : null,
    };
  });
}

function entryUnit(size: number, count: number) {
  return size === 3 ? (count === 1 ? "team" : "teams") : size === 2 ? (count === 1 ? "pair" : "pairs") : (count === 1 ? "player" : "players");
}

export default async function CompetitionEntriesOverview() {
  await connection();
  const competitions = await loadCompetitionCounts().catch(() => null);
  const total = competitions?.reduce((sum, row) => sum + row.approved + row.pending, 0);
  const anyOpen = competitions?.some((row) => row.open);

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-6 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="rounded-3xl bg-slate-950 p-6 text-white">
          <p className="text-xs font-semibold uppercase tracking-widest text-teal-300">Rack &amp; Frame</p>
          <h1 className="mt-2 text-3xl font-bold">Competition entries</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-300">
            Captains, open each closed competition to check the entries for your club. Please tell the League Secretary about any missing entries, incorrect names or wrong partners before the official draw.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {total !== undefined && competitions?.length ? <strong>{total} {total === 1 ? "entry" : "entries"} received</strong> : null}
            <Link href={competitionFixturesPath} className="font-semibold text-teal-200 underline underline-offset-4">Competition fixtures</Link>
            {anyOpen ? <Link href="/competition-entry" className="font-semibold text-teal-200 underline underline-offset-4">Captains’ entry form</Link> : null}
          </div>
        </header>

        {!competitions ? (
          <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">Entry totals are temporarily unavailable. Please try again later.</p>
        ) : !competitions.length ? (
          <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">There are no current competitions to show.</p>
        ) : (
          <div className="grid items-start gap-3 sm:grid-cols-2">
            {competitions.map(({ id, name, approved, pending, forecast, scoring, size, format, open, entrants, deadline }) => {
              const count = approved + pending;
              return (
                <article key={id} className="rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-semibold">{name.replace(/\s-\s\d{4}\/\d{4}$/, "")}</h2>
                      <p className="mt-1 text-sm text-slate-600">{format.sport} · {format.mode} · Knockout</p>
                    </div>
                    <p className="font-bold text-teal-900">{count} {entryUnit(size, count)}</p>
                  </div>
                  {pending ? <p className="mt-1 text-xs text-slate-600">{pending} awaiting approval</p> : null}
                  <p className="mt-3 text-sm text-slate-700">
                    {forecast.rounds
                      ? `${forecast.rounds} ${forecast.rounds === 1 ? "round" : "rounds"} including the final · ${knockoutRoundLabel(1, forecast.rounds)} opening · ${forecast.byes} ${forecast.byes === 1 ? "bye" : "byes"}`
                      : "A knockout draw needs at least two entries."}
                  </p>
                  <p className="mt-1 text-sm text-slate-700">{scoring}</p>
                  <p className="mt-3 text-xs text-slate-600">{open ? deadline ? `Entries close ${deadline} (UK time)` : "Entries open" : "Entries closed"}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {!open && entrants.length ? (
                      <CompetitionEntryListDialog name={name.replace(/\s-\s\d{4}\/\d{4}$/, "")} entries={entrants} />
                    ) : null}
                    <Link href={`/official-draw/${id}`} className="text-sm font-semibold text-teal-800 underline underline-offset-4">Watch live draw or replay</Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
