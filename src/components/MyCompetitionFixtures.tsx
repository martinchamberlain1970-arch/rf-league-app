"use client";

import Link from "next/link";
import CompetitionFixtureHandicap from "@/components/CompetitionFixtureHandicap";
import CompetitionOpponentContact from "@/components/CompetitionOpponentContact";
import { useEffect, useState } from "react";
import { competitionFixturesPath, type KnockoutFixtureLabel } from "@/lib/knockout-fixtures";
import { supabase } from "@/lib/supabase";

export default function MyCompetitionFixtures({ userId }: { userId: string }) {
  const [result, setResult] = useState<{ linked: boolean; playerId?: string; fixtures: KnockoutFixtureLabel[] } | null>(null);
  const [contactStatus, setContactStatus] = useState<{ hasNumber: boolean; shared: boolean } | null>(null);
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
        if (body.linked && body.playerId) {
          try {
            const contactResponse = await fetch(`/api/player/contact/${body.playerId}`, {
              headers: { Authorization: `Bearer ${data.session.access_token}` }, cache: "no-store", signal: controller.signal,
            });
            if (contactResponse.ok) {
              const contact = await contactResponse.json();
              if (!controller.signal.aborted) setContactStatus({
                hasNumber: Boolean(contact.phoneNumber), shared: Boolean(contact.phoneNumber && contact.phoneShareConsent),
              });
            }
          } catch {
            // Contact settings must not prevent the fixtures from loading.
          }
        }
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
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-teal-800 underline">
          {result?.playerId ? <Link href={`/players/${result.playerId}?view=settings`}>Update my contact number</Link> : null}
          <Link href={competitionFixturesPath}>All public competition fixtures</Link>
        </div>
      </div>
      {message ? <p className="mt-2 text-sm text-slate-700" role="alert">{message}</p>
        : !result ? <p className="mt-2 text-sm text-slate-700" role="status">Loading your fixtures…</p>
        : !result.linked ? <p className="mt-2 text-sm text-slate-700">Link your player profile to see your fixtures here.</p>
        : !result.fixtures.length ? <p className="mt-2 text-sm text-slate-700">You have no upcoming published competition fixtures.</p>
        : <>{contactStatus && !contactStatus.shared ? <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">
          <p className="font-semibold">Your number is {contactStatus.hasNumber ? "saved privately" : "not saved"} for competition scheduling.</p>
          <p className="mt-1">If you want drawn opponents to contact you directly, <Link href={`/players/${result.playerId}?view=settings`} className="font-semibold underline">update your contact preferences</Link> and choose “Share for scheduling”. You can keep your number private, but you must still make arrangements through your captain or a league officer and play by the published deadline. Keep a record of your attempts to arrange the tie. If it remains unplayed, the League Secretary will apply the competition rules on awarding frames after considering the circumstances. A private number alone does not decide the result.</p>
        </div> : null}<p className="mt-2 text-xs text-slate-600">Tap a competition to see its contacts, handicap and scorecard.</p>
        <ul className="mt-3 space-y-2">
          {result.fixtures.map((fixture) => {
            const { id, competitionName, competitionId, home, away, round, schedule, status, scorecardPath } = fixture;
            return (
            <li key={id}>
              <details className="group rounded-xl border border-slate-200 bg-slate-50 open:bg-white">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-3 marker:hidden [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-950">{competitionName}</span>
                    <span className="mt-0.5 block truncate text-sm text-slate-600">{status === "Bye" ? "Bye this round" : `${home} vs ${away}`}</span>
                    <span className="mt-0.5 block text-xs font-semibold text-teal-900">{round} · {schedule.find((line) => line.startsWith("Play and submit by ")) ?? schedule[0] ?? "Deadline to be confirmed"}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-xs font-semibold text-teal-800">
                    <span className="max-w-24 text-right sm:max-w-none">{status}</span>
                    <span aria-hidden="true" className="text-lg transition-transform group-open:rotate-90">›</span>
                  </span>
                </summary>
                <div className="border-t border-slate-200 px-3 pb-3 pt-2">
                  <p className="text-xs font-semibold text-teal-800">{round}</p>
                  <p className="mt-1 font-semibold text-slate-900">{status === "Bye" ? `${home} · Bye` : `Home · ${home} / Away · ${away}`}</p>
                  {schedule.map((line) => <p key={line} className="mt-1 text-sm text-slate-700">{line}</p>)}
                  <CompetitionFixtureHandicap fixture={fixture} />
                  <CompetitionOpponentContact matchId={id} status={status} canContact={fixture.canContact} />
                  <div className="mt-2 flex flex-wrap gap-3 text-sm font-medium text-teal-800 underline">
                    {scorecardPath ? <Link href={scorecardPath}>Open scorecard</Link> : null}
                    <Link href={`${competitionFixturesPath}?competition=${competitionId}`}>View competition fixtures</Link>
                  </div>
                </div>
              </details>
            </li>
            );
          })}
        </ul></>}
    </section>
  );
}
