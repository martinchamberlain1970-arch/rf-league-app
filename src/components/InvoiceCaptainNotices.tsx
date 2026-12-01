"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";

type DeliveryClub = {
  clubName: string;
  invoiceNumber: string;
  toNotify: number;
  alreadyNotified: number;
  teamsWithoutCaptain: string[];
};
type DeliveryReport = { clubs: DeliveryClub[]; toNotify: number; toPrepare: number };
type Action = "preview" | "prepare" | "notify";

export default function InvoiceCaptainNotices({ batchId }: { batchId: string }) {
  const [report, setReport] = useState<DeliveryReport | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const request = async (action: Action) => {
    const session = await supabase?.auth.getSession();
    const token = session?.data.session?.access_token;
    if (!token) throw new Error("Please sign in again.");
    const response = await fetch("/api/league/invoice-notices", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ batchId, action }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Could not check captain notifications.");
    return payload;
  };

  const handle = async (action: Action) => {
    setBusy(action);
    setError("");
    setFeedback("");
    try {
      if (action !== "preview") {
        const result = await request(action);
        setReport(null);
        setFeedback(action === "notify"
          ? `${result.notified} captain notification${result.notified === 1 ? "" : "s"} added to Rack & Frame.`
          : `Team breakdowns saved for ${result.prepared} invoice${result.prepared === 1 ? "" : "s"}.`);
      }
      setReport(await request("preview"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-4 border-t border-slate-200 pt-4">
      <button type="button" disabled={!!busy} onClick={() => void handle("preview")} className="rounded-xl border border-teal-700 px-4 py-2 text-sm font-bold text-teal-800 disabled:opacity-50">
        {busy === "preview" ? "Checking captains…" : "Review captain notifications"}
      </button>
      {error ? <p role="alert" className="mt-3 text-sm text-rose-800">{error}</p> : null}
      {feedback ? <p role="status" className="mt-3 text-sm font-semibold text-emerald-800">{feedback}</p> : null}
      {report ? (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-slate-600">One notice per linked captain account for each club invoice. Where no captain account is linked, share the invoice directly.</p>
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 text-sm">
            {report.clubs.map((club) => (
              <li key={club.invoiceNumber} className="p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <strong>{club.clubName}</strong>
                  <span>{club.toNotify} to notify · {club.alreadyNotified} already notified</span>
                </div>
                {club.teamsWithoutCaptain.length ? <p className="mt-1 text-amber-800">No linked captain for {club.teamsWithoutCaptain.join(", ")}.</p> : null}
                {!club.toNotify && !club.alreadyNotified ? <p className="mt-1 font-semibold text-amber-800">Manual handoff needed.</p> : null}
              </li>
            ))}
          </ul>
          {report.toPrepare > 0 ? (
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="mb-2 text-sm text-slate-600">Add team breakdowns to older invoices so you can review them before notifying captains.</p>
              <button type="button" disabled={!!busy} onClick={() => void handle("prepare")} className="rounded-xl border border-teal-700 px-4 py-2 text-sm font-bold text-teal-800 disabled:opacity-50">
                {busy === "prepare" ? "Preparing…" : `Prepare team breakdowns (${report.toPrepare})`}
              </button>
            </div>
          ) : report.toNotify > 0 ? (
            <button type="button" disabled={!!busy} onClick={() => void handle("notify")} className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
              {busy === "notify" ? "Notifying captains…" : `Notify captains in Rack & Frame (${report.toNotify})`}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
