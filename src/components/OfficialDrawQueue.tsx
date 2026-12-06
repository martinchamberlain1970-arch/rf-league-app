"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { officialDrawApi } from "@/lib/lee-ford-practice";
import { supabase } from "@/lib/supabase";
import LeeFordBroadcast from "@/components/LeeFordBroadcast";
import { createRehearsalVoice } from "@/lib/lee-ford-voice";
import useAdminStatus from "@/components/useAdminStatus";
import useOfficialDrawQueue from "@/components/useOfficialDrawQueue";
import { canManageLeagueRole } from "@/lib/app-roles";
import { officialDrawQueuePath, type OfficialDrawQueueItem } from "@/lib/official-draw-queue";

const statusText: Record<OfficialDrawQueueItem["state"], string> = {
  ready: "Ready to draw", in_progress: "Draw in progress", recorded: "Recording ready to review", published: "Fixtures published", blocked: "Waiting",
};

export default function OfficialDrawQueue() {
  const admin = useAdminStatus();
  const allowed = Boolean(admin.userId && canManageLeagueRole(admin.role));
  const { draws, error, refresh } = useOfficialDrawQueue(allowed);
  const [remaining, setRemaining] = useState<OfficialDrawQueueItem[]>([]);
  const [completed, setCompleted] = useState<OfficialDrawQueueItem[]>([]);
  const [stopAfterCurrent, setStopAfterCurrent] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [batchError, setBatchError] = useState("");
  const voice = useRef<ReturnType<typeof createRehearsalVoice> | null>(null);
  const [publishProgress, setPublishProgress] = useState<{ current: string; number: number; total: number } | null>(null);
  const [publishResult, setPublishResult] = useState<{ published: number; failures: string[] } | null>(null);
  const ready = draws?.filter(({ state }) => state === "ready") ?? [];
  const current = remaining[0];
  const recorded = [...new Map([
    ...(draws ?? []).filter(({ state }) => state === "recorded"),
    ...completed,
  ].map((draw) => [draw.id, draw])).values()];

  useEffect(() => () => voice.current?.close(), []);

  const saveCompleted = useCallback((id: string) => {
    if (!current || current.id !== id) return;
    setCompleted((previous) => [...previous, current]);
    setRemaining(stopAfterCurrent ? [] : remaining.slice(1));
    if (stopAfterCurrent || remaining.length === 1) {
      voice.current?.close();
      voice.current = null;
    }
  }, [current, remaining, stopAfterCurrent]);

  const onSaved = useRef(saveCompleted);
  useEffect(() => { onSaved.current = saveCompleted; }, [saveCompleted]);
  const activeBatch = useMemo(() => current && voice.current ? {
    voice: voice.current,
    onSaved: (id: string) => onSaved.current(id),
  } : undefined, [current]);

  async function startBatch() {
    if (preparing || !ready.length || !window.confirm(`Run and record all ${ready.length} ready official competitions? Each will have its own replay. You can review them before publishing fixtures.`)) return;
    setBatchError("");
    setPreparing(true);
    try {
      const player = createRehearsalVoice();
      voice.current = player;
      await player.resume();
      setCompleted([]);
      setStopAfterCurrent(false);
      setRemaining(ready);
    } catch {
      voice.current?.close();
      voice.current = null;
      setBatchError("Could not enable the announcements. Open the draw queue in desktop Chrome and try again.");
    } finally {
      setPreparing(false);
    }
  }

  async function publishAll() {
    if (publishProgress || preparing || current) return;
    const queue = recorded;
    if (!queue.length || !window.confirm(`Publish the fixtures and replays for all ${queue.length} recorded draws? Players will be able to see them immediately.`)) return;

    setPublishResult(null);
    setPublishProgress({ current: queue[0].name, number: 1, total: queue.length });
    let published = 0;
    const failures: string[] = [];
    try {
      const { data } = await supabase?.auth.getSession() ?? {};
      const token = data?.session?.access_token;
      if (!token) throw new Error("Sign in again before publishing the draws.");
      for (const [index, draw] of queue.entries()) {
        setPublishProgress({ current: draw.name, number: index + 1, total: queue.length });
        try {
          const response = await fetch(officialDrawApi, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ id: draw.id, action: "finish", requireReplay: true }),
          });
          const result = await response.json().catch(() => null);
          if (!response.ok || !result?.published) throw new Error(result?.error || "Could not confirm publication. Check the refreshed queue.");
          published++;
        } catch (cause) {
          failures.push(`${draw.name} · ${cause instanceof Error ? cause.message : "Publication could not be confirmed."}`);
        }
      }
    } catch (cause) {
      failures.push(cause instanceof Error ? cause.message : "The draws could not be published.");
    } finally {
      setPublishResult({ published, failures });
      setPublishProgress(null);
      setCompleted([]);
      refresh();
    }
  }

  const recordedCount = recorded.length;
  const publishButton = (
    <button type="button" className="rounded-lg bg-teal-800 px-3 py-2 font-semibold text-white disabled:opacity-50"
      onClick={() => void publishAll()} disabled={preparing || Boolean(publishProgress) || !recordedCount}>
      {publishProgress ? "Publishing draws…" : "Publish all draws"}
    </button>
  );
  const publishStatus = publishProgress
    ? <p role="status">Publishing {publishProgress.number} of {publishProgress.total} · {publishProgress.current}</p>
    : publishResult ? (
      <div role="status" className="rounded-lg border border-slate-200 bg-white p-3">
        <p>{publishResult.published} {publishResult.published === 1 ? "draw published" : "draws published"}.</p>
        {publishResult.failures.length ? <ul className="mt-2 space-y-1 text-sm text-rose-800">
          {publishResult.failures.map((failure) => <li key={failure}>{failure}</li>)}
        </ul> : null}
      </div>
    ) : null;

  function returnToQueue() {
    if (current && !window.confirm("Leave this recording? The draw will stay where it is, and any unsaved video will be lost.")) return;
    voice.current?.close();
    voice.current = null;
    setRemaining([]);
    setCompleted([]);
    refresh();
  }

  if (current || completed.length) {
    return (
      <div>
        <section className="mx-auto max-w-3xl space-y-2 px-4 py-4" aria-label="Competition recording progress">
          <p role="status">{current ? `Recording ${current.name} · ${completed.length + 1} of ${completed.length + remaining.length}` : `${completed.length} competition recordings ready to review.`}</p>
          {current && remaining.length > 1 ? (
            <button className="underline" type="button" onClick={() => setStopAfterCurrent(!stopAfterCurrent)}>
              {stopAfterCurrent ? "Continue after this competition" : "Stop after this competition"}
            </button>
          ) : null}
          {current ? <p>Keep this tab open and in front until the recordings have saved.</p> : null}
          {!current ? publishButton : null}
          {publishStatus}
          <button className="block underline" type="button" onClick={returnToQueue} disabled={Boolean(publishProgress)}>Return to draw queue</button>
          {completed.length > 0 ? <ul>{completed.map(({ name, id }) => (
            <li key={id}>{current ? `${name} · Recorded` : <Link className="underline" href={`/official-draw/${id}/host`}>{name} · Review recording</Link>}</li>
          ))}</ul> : null}
        </section>
        {current && activeBatch ? <LeeFordBroadcast key={current.id} host competitionId={current.id} batch={activeBatch} /> : null}
      </div>
    );
  }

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
          <div className="flex flex-wrap gap-3">
            <button type="button" className="rounded-lg bg-teal-800 px-3 py-2 font-semibold text-white disabled:opacity-50" onClick={() => void startBatch()} disabled={preparing || Boolean(publishProgress) || !ready.length}>
              {preparing ? "Preparing announcements…" : "Run draw & record all competitions"}
            </button>
            {publishButton}
            <button type="button" className="font-semibold text-teal-800 underline" onClick={refresh} disabled={Boolean(publishProgress)}>Refresh queue</button>
          </div>
          {publishStatus}
          {recordedCount > 0 && !publishProgress ? <p>{recordedCount} recorded {recordedCount === 1 ? "draw ready" : "draws ready"} to publish with fixtures and replays.</p> : null}
          {ready.length > 0 ? <p>{ready.length} ready to record. Each competition gets its own replay for review before you publish the fixtures.</p> : null}
          {batchError ? <p role="alert">{batchError}</p> : null}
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
                  {state === "ready" || state === "in_progress" || state === "recorded" ? (
                    <Link href={`/official-draw/${id}/host`} className="rounded-lg bg-teal-800 px-3 py-2 text-sm font-semibold text-white">
                      {state === "ready" ? "Open draw" : state === "recorded" ? "Review recording" : "Resume draw"}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>}
        </>}
    </main>
  );
}
