"use client";

import Link from "next/link";
import CompetitionFixtureHandicap from "@/components/CompetitionFixtureHandicap";
import CompetitionOpponentContact from "@/components/CompetitionOpponentContact";
import { useEffect, useState } from "react";
import { competitionFixturesPath, type KnockoutFixtureLabel } from "@/lib/knockout-fixtures";
import { supabase } from "@/lib/supabase";

export default function MyCompetitionFixtures({ userId }: { userId: string }) {
  const [result, setResult] = useState<{ linked: boolean; fixtures: KnockoutFixtureLabel[] } | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data } = await supabase?.auth.getSession() ?? {};
        if (!data?.session) return;
        const response = await fetch("/api/competition/my-fixtures", {
          headers: { Authorization: `Bearer ${data.session.access_token}` }, cache: "no-store", signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (!controller.signal.aborted) setResult(body);
      } catch {
        if (!controller.signal.aborted) setMessage("Your fixtures could not be loaded. Open the public fixtures list or refresh to try again.");
      }
    }
    void load();
    return () => controller.abort();
  }, [userId]);

  return (
    <section id="my-competition-fixtures" className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-slate-950">My competition fixtures</h2>
        <Link href={competitionFixturesPath} className="text-sm font-semibold text-teal-800 underline">All public competition fixtures</Link>
      </div>
      {message ? <p className="mt-2 text-sm text-slate-700" role="alert">{message}</p>
        : !result ? <p className="mt-2 text-sm text-slate-700" role="status">Loading your fixtures…</p>
        : !result.linked ? <p className="mt-2 text-sm text-slate-700">Link your player profile to see your fixtures here.</p>
        : !result.fixtures.length ? <p className="mt-2 text-sm text-slate-700">You have no upcoming published competition fixtures.</p>
        : <ul className="mt-2 divide-y divide-slate-200">
          {result.fixtures.map((fixture) => {
            const { id, competitionName, competitionId, home, away, round, schedule, status, scorecardPath } = fixture;
            return (
            <li key={id} className="py-3">
              <p className="text-xs font-semibold text-teal-800">{competitionName} · {round} · {status}</p>
              <p className="mt-1 font-semibold text-slate-900">{status === "Bye" ? `${home} · Bye` : `Home · ${home} / Away · ${away}`}</p>
              {schedule.map((line) => <p key={line} className="mt-1 text-sm text-slate-700">{line}</p>)}
              <CompetitionFixtureHandicap fixture={fixture} />
              <CompetitionOpponentContact matchId={id} status={status} canContact={fixture.canContact} />
              <div className="mt-1 flex flex-wrap gap-3 text-sm font-medium text-teal-800 underline">
                {scorecardPath ? <Link href={scorecardPath}>Open scorecard</Link> : null}
                <Link href={`${competitionFixturesPath}?competition=${competitionId}`}>View competition fixtures</Link>
              </div>
            </li>
            );
          })}
        </ul>}
    </section>
  );
}
