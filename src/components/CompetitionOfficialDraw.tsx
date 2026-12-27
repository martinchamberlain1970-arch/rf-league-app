"use client";

import Link from "next/link";
import { competitionDeadlineLabel, competitionEntriesOpen } from "@/lib/fixed-competition-handicaps";
import { knockoutRosterProblems, knockoutRoundLabel, knockoutSize } from "@/lib/knockout-draw";
import { entrantsRequired } from "@/lib/public-competition-entry";
import { officialDrawRoundSchedule } from "@/lib/official-draw-schedule";

type Entry = { id: string; player_id: string; note?: string | null };
type RoundDeadline = { round_no: number; deadline_at: string };

export default function CompetitionOfficialDraw({ competition, entries, entryLabel, pendingCount, deadlines }: {
  competition: { id: string; name: string; match_mode?: string; signup_open?: boolean; signup_deadline?: string | null };
  entries: Entry[];
  entryLabel: (entry: Entry) => string;
  pendingCount: number;
  deadlines: RoundDeadline[];
}) {
  const { rounds } = knockoutSize(entries.length);
  const { incomplete, duplicated } = knockoutRosterProblems(entries, entrantsRequired(competition));
  const entriesOpen = competition.signup_open && competitionEntriesOpen(competition.signup_deadline);
  const planned = officialDrawRoundSchedule(competition.name, rounds);
  return (
    <section id="official-draw" className="mt-4 scroll-mt-28 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="font-semibold text-slate-900">Official draw</h3>
      <p className="mt-1 text-sm text-slate-700">{entries.length} approved · {pendingCount} awaiting approval</p>
      {entriesOpen ? <p className="mt-2 text-sm text-amber-800">Close entries before running the draw.</p> : null}
      {pendingCount > 0 ? <p className="mt-2 text-sm text-amber-800">Review all pending entries before running the draw.</p> : null}
      {!rounds ? <p className="mt-2 text-sm text-amber-800">Approve at least two entries to run the draw.</p> : null}
      {incomplete.length ? <p className="mt-2 text-sm text-amber-800">Link every player record before running the draw. Check {incomplete.map(entryLabel).join(", ")}.</p> : null}
      {duplicated ? <p className="mt-2 text-sm text-amber-800">A player appears in more than one slot. Resolve duplicate entries before running the draw.</p> : null}
      {rounds > 0 && !entriesOpen ? (
        <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-950">
          <p className="font-bold">Round deadlines (UK time)</p>
          <ul className="mt-2 space-y-1">
            {Array.from({ length: rounds }, (_, index) => {
              const deadline = deadlines.find((row) => row.round_no === index + 1);
              return <li key={index}>{knockoutRoundLabel(index + 1, rounds)} · {deadline ? `Play and submit by ${competitionDeadlineLabel(deadline.deadline_at)}` : planned?.[index]?.label ?? "Date to be set"}</li>;
            })}
          </ul>
          <Link href="/league?view=knockouts" className="mt-2 inline-block font-semibold text-teal-800 underline">Manage round deadlines</Link>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-3">
        <Link href={`/official-draw/${competition.id}/host`} className="rounded-lg bg-teal-800 px-3 py-2 text-sm font-semibold text-white">Open live draw controls</Link>
        <Link href={`/official-draw/${competition.id}`} className="rounded-lg px-3 py-2 text-sm font-semibold text-teal-800 underline">Public draw and replay</Link>
      </div>
    </section>
  );
}
