"use client";

import Link from "next/link";
import useAdminStatus from "@/components/useAdminStatus";
import useOfficialDrawQueue from "@/components/useOfficialDrawQueue";
import { canManageLeagueRole } from "@/lib/app-roles";
import { officialDrawQueuePath, type OfficialDrawQueueItem } from "@/lib/official-draw-queue";

const statusText: Record<OfficialDrawQueueItem["state"], string> = {
  ready: "Ready to draw", in_progress: "Draw in progress", published: "Fixtures published", blocked: "Waiting",
};

export default function OfficialDrawQueue() {
  const admin = useAdminStatus();
  const allowed = Boolean(admin.userId && canManageLeagueRole(admin.role));
  const { draws, error, refresh } = useOfficialDrawQueue(allowed);

  return (
    <main className="mx-auto min-h-screen max-w-3xl space-y-4 px-4 py-6 sm:py-10">
      <header className="rounded-2xl bg-slate-900 p-5 text-white">
        <h1 className="text-2xl font-bold">Official draw queue</h1>
        <p className="mt-2 text-sm text-slate-200">Open any ready competition to begin. After publishing its fixtures, you can move straight to the next ready draw.</p>
      </header>
      {admin.loading ? <p role="status">Checking host access…</p>
        : !admin.userId ? <Link className="font-semibold text-teal-800 underline" href={`/auth/sign-in?next=${encodeURIComponent(officialDrawQueuePath)}`}>Sign in to host the draws</Link>
        : !allowed ? <p>League officer access is required to host the draws.</p>
        : <>
          <button type="button" className="font-semibold text-teal-800 underline" onClick={refresh}>Refresh queue</button>
          {error ? <p role="alert" className="text-rose-800">{error}</p>
            : !draws ? <p role="status">Loading draws…</p>
            : !draws.length ? <p>There are no official draws for the active season.</p>
            : <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white px-4">
              {draws.map(({ id, name, approved, state, reason }) => (
                <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div>
                    <h2 className="font-bold text-slate-900">{name}</h2>
                    <p className="mt-1 text-sm text-slate-600">{statusText[state]} · {approved} approved</p>
                    {reason ? <p className="text-sm text-slate-600">{reason}</p> : null}
                  </div>
                  {state === "ready" || state === "in_progress" ? (
                    <Link href={`/official-draw/${id}/host`} className="rounded-lg bg-teal-800 px-3 py-2 text-sm font-semibold text-white">
                      {state === "ready" ? "Open draw" : "Resume draw"}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>}
        </>}
    </main>
  );
}
