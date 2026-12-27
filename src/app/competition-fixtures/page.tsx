import Link from "next/link";
import CompetitionFixtureHandicap from "@/components/CompetitionFixtureHandicap";
import CompetitionOpponentContact, { CompetitionContactAccessProvider } from "@/components/CompetitionOpponentContact";
import { connection } from "next/server";
import { competitionFixturesPath } from "@/lib/knockout-fixtures";
import { competitionDeadlineLabel, usesFixedCompetitionHandicaps } from "@/lib/fixed-competition-handicaps";
import { competitionFixturesClient, currentKnockoutCompetitions, publishedKnockoutFixtures } from "@/lib/knockout-fixtures-server";

export const metadata = { title: "Competition fixtures" };

async function loadFixtures(requested: string | undefined) {
  const client = competitionFixturesClient();
  const competitions = await currentKnockoutCompetitions(client);
  const selected = competitions.find(({ id }) => id === requested);
  const published = await publishedKnockoutFixtures(client, selected ? [selected] : []);
  return { competitions, selected, published: selected ? published.draws.has(selected.id) : false,
    fixtures: published.fixtures.map(({ fixture }) => fixture) };
}

export default async function PublicCompetitionFixtures({ searchParams }: { searchParams: Promise<{ competition?: string }> }) {
  await connection();
  const { competition } = await searchParams;
  const model = await loadFixtures(competition).catch(() => null);
  const byRound = new Map<string, NonNullable<typeof model>["fixtures"]>();
  for (const fixture of model?.fixtures ?? []) {
    if (!byRound.has(fixture.round)) byRound.set(fixture.round, []);
    byRound.get(fixture.round)!.push(fixture);
  }
  return (
    <main className="min-h-screen bg-slate-100 px-4 py-6 text-slate-950 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <header className="rounded-3xl bg-slate-950 p-6 text-white">
          <h1 className="text-3xl font-bold">Competition fixtures</h1>
          <p className="mt-2 text-sm text-slate-200">Published fixtures, round deadlines and confirmed results.</p>
          <div className="mt-3 flex flex-wrap gap-4 text-sm font-semibold text-teal-200">
            {model?.selected ? <Link href={competitionFixturesPath} className="underline">All competitions</Link> : null}
            <Link href="/competition-scorecard" className="underline">Score or submit a result</Link>
            <Link href="/player-guide#competition-matches" className="underline">Competition guide</Link>
            <a href="/guides/Rack-and-Frame-Competition-Player-Guide-2026-27.docx" download className="underline">Download Word guide</a>
            <Link href="/competition-contact" className="underline">Update contact number without an app account</Link>
            <Link href={model?.selected ? `/official-draw/${model.selected.id}` : "/competition-entry/overview"} className="underline">
              {model?.selected ? "Watch draw or replay" : "Entries, live draws and replays"}
            </Link>
          </div>
        </header>
        {!model ? <p role="alert" className="rounded-xl bg-white p-4">Fixtures could not be loaded. Refresh the page to try again.</p>
          : !model.competitions.length ? <p className="rounded-xl bg-white p-4">There are no current competitions.</p>
          : !model.selected ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {model.competitions.map(({ id, name }) => (
                <li key={id}><Link href={`${competitionFixturesPath}?competition=${id}`} className="block rounded-xl border border-slate-200 bg-white p-4 font-semibold text-teal-900 underline">
                  {name.replace(/\s-\s\d{4}\/\d{4}$/, "")}
                </Link></li>
              ))}
            </ul>
          ) : (
            <CompetitionContactAccessProvider><section className="space-y-4">
              <h2 className="text-2xl font-bold">{model.selected.name}</h2>
              {usesFixedCompetitionHandicaps(model.selected.name) ? <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950">
                <p className="font-bold">How these competition handicaps work</p>
                <p className="mt-1">Division 1: take the Elo-suggested handicap at entry close and add 8 points. Premier: use the published playing handicap at entry close. These values stay fixed for the whole competition{model.selected.signup_deadline ? ` (entries closed ${competitionDeadlineLabel(model.selected.signup_deadline)})` : ""}.</p>
                <p className="mt-1">The +8 changes a Division 1 player’s handicap; it is not an automatic 8-point start. The difference between opponents determines the points received per frame. In doubles, each pair’s handicaps are averaged first. There is no maximum start.</p>
              </div> : null}
              {!model.published ? <p className="rounded-xl bg-white p-4">Awaiting official draw. Fixtures will appear here after publication.</p>
                : !byRound.size ? <p className="rounded-xl bg-white p-4">No current fixtures to show.</p> : null}
              {[...byRound].map(([round, matches]) => (
                <section key={round} className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="text-lg font-bold">{round}</h3>
                  <p className="mt-1 rounded-lg bg-teal-50 px-3 py-2 text-sm font-bold text-teal-950">{matches[0]?.schedule.find((line) => line.startsWith("Play and submit by ")) ?? matches[0]?.schedule[0] ?? "Round deadline to be confirmed"}</p>
                  <ol className="mt-2 divide-y divide-slate-200">
                    {matches.map((fixture) => {
                      const { id, home, away, schedule, score, winner, status, matchNumber } = fixture;
                      return (
                      <li key={id} className="py-3">
                        <p className="text-sm font-semibold text-teal-800">Match {matchNumber} · {status}</p>
                        <p className="mt-1 font-bold">{home} <span className="font-normal text-slate-500">vs</span> {away}</p>
                        {status !== "Bye" ? <p className="text-xs text-slate-600">Home side listed first</p> : null}
                        {schedule.map((line) => <p key={line} className="mt-1 text-sm text-slate-600">{line}</p>)}
                        {status === "Result confirmed" && winner ? <p className="mt-1 text-sm font-semibold">Winner · {winner}{score ? ` · ${score}` : ""}</p> : null}
                        <CompetitionFixtureHandicap fixture={fixture} />
                        <CompetitionOpponentContact matchId={id} status={status} />
                      </li>
                      );
                    })}
                  </ol>
                </section>
              ))}
            </section></CompetitionContactAccessProvider>
          )}
      </div>
    </main>
  );
}
