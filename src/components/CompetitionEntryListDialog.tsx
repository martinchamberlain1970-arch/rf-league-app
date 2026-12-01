"use client";

import { useId, useRef, useState } from "react";

export type CompetitionEntryLabel = {
  name: string;
  club: string | null;
  status: "approved" | "pending";
};

export default function CompetitionEntryListDialog({ name, entries }: {
  name: string;
  entries: CompetitionEntryLabel[];
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [club, setClub] = useState("");
  const clubs = [...new Set(entries.flatMap((entry) => entry.club ? [entry.club] : []))]
    .sort((a, b) => a.localeCompare(b, "en-GB"));
  const visibleEntries = club ? entries.filter((entry) => entry.club === club) : entries;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-label={`View entries for ${name}`}
        onClick={() => dialog.current?.showModal()}
        className="inline-flex min-h-10 items-center rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-950 hover:bg-teal-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
      >
        View entries
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        onClose={() => {
          setClub("");
          trigger.current?.focus();
        }}
        className="fixed inset-0 m-auto max-h-[88dvh] w-[calc(100%_-_1.5rem)] max-w-xl overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl backdrop:bg-slate-950/65"
      >
        <div className="sticky top-0 border-b border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 id={title} className="text-lg font-bold sm:text-xl">{name}</h3>
              <p className="mt-1 text-sm text-slate-600" role="status">
                {club ? `${visibleEntries.length} of ` : ""}{entries.length} {entries.length === 1 ? "entry" : "entries"}
              </p>
            </div>
            <form method="dialog">
              <button type="submit" autoFocus className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-50">
                Close
              </button>
            </form>
          </div>
          {clubs.length > 1 ? (
            <label className="mt-3 flex flex-wrap items-center gap-2 text-sm font-medium text-slate-700">
              Filter by club
              <select
                value={club}
                onChange={(event) => setClub(event.target.value)}
                className="min-h-10 min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2"
              >
                <option value="">All clubs</option>
                {clubs.map((label) => <option key={label}>{label}</option>)}
              </select>
            </label>
          ) : null}
        </div>
        <ul className="divide-y divide-slate-200 px-4 sm:px-5">
          {visibleEntries.map(({ name, club, status }, index) => (
            <li key={index} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] sm:gap-4">
              <div>
                <p className="text-sm font-semibold">{name}</p>
                {status === "pending" ? <p className="mt-1 text-xs font-medium text-amber-800">Awaiting approval</p> : null}
              </div>
              <p className="text-sm text-slate-600">{club ?? "Club to be confirmed"}</p>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
