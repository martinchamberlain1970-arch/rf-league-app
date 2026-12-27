"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import RequireAuth from "@/components/RequireAuth";
import ScreenHeader from "@/components/ScreenHeader";
import { supabase } from "@/lib/supabase";

type RequestRow = {
  id: string;
  requester_name: string;
  phone_number: string;
  phone_share_consent: boolean;
  created_at: string;
  playerName: string;
  teamName: string;
  currentPhone: string | null;
  currentSharing: boolean;
};
type CoverageRow = { id: string; name: string; teams: string[]; competitions: string[]; hasNumber: boolean; sharedWithOpponents: boolean; pendingRequest: boolean };

function whatsappUpdate(rows: CoverageRow[]) {
  const entrants = rows.filter((row) => row.competitions.length);
  const ready = entrants.filter((row) => row.sharedWithOpponents).length;
  const privateCount = entrants.filter((row) => row.hasNumber && !row.sharedWithOpponents).length;
  const missing = entrants.filter((row) => !row.hasNumber && !row.pendingRequest).length;
  const pending = entrants.filter((row) => row.pendingRequest).length;
  return `Hi all — a quick Rack & Frame knockout contact update. ${ready} of ${entrants.length} players in published individual/paired draws currently have a number available to drawn opponents. ${missing} still need to add one${privateCount ? `, and ${privateCount} have a number saved privately but have not agreed to share it` : ""}${pending ? `. ${pending} request${pending === 1 ? " is" : "s are"} awaiting verification` : ""}.\n\nIf you're playing in a knockout competition, please check your contact settings so your opponent can arrange the tie with you. In the app: My player profile → Profile Settings → Contact Preferences. If you don't use the app and want to share your number, submit your own request here:\nhttps://rf-league-app.vercel.app/competition-contact\n\nSharing is optional. Numbers are only shown to drawn opponents (or opposing captains for team ties) after you agree to share them — not on public fixture pages. If you keep your number private, you must still arrange the tie through your captain or a league officer and keep a record of your attempts. The published deadline still applies. If a tie remains unplayed, I will apply the competition rules on awarding frames after considering the circumstances. A private number alone does not decide the result. Check your play-by deadline here:\nhttps://rf-league-app.vercel.app/competition-fixtures\n\nThanks!`;
}

export default function CompetitionContactRequestsPage() {
  return <RequireAuth><ReviewRequests /></RequireAuth>;
}

function ReviewRequests() {
  const [requests, setRequests] = useState<RequestRow[] | null>(null);
  const [coverage, setCoverage] = useState<CoverageRow[] | null>(null);
  const [whatsappDraft, setWhatsappDraft] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");

  const token = async () => (await supabase?.auth.getSession())?.data.session?.access_token;
  const load = useCallback(async () => {
    setMessage("");
    try {
      const access = await token();
      if (!access) throw new Error("Sign in to review contact requests.");
      const responses = await Promise.all(["competition-contact-requests", "competition-contact-coverage"].map((name) =>
        fetch(`/api/league/${name}`, { headers: { Authorization: `Bearer ${access}` }, cache: "no-store" })));
      const [requestsData, coverageData] = await Promise.all(responses.map((response) => response.json()));
      if (!responses[0].ok) throw new Error(requestsData.error ?? "Requests could not be loaded.");
      if (!responses[1].ok) throw new Error(coverageData.error ?? "Contact coverage could not be loaded.");
      setRequests(requestsData.requests ?? []);
      setCoverage(coverageData.players ?? []);
      setWhatsappDraft(whatsappUpdate(coverageData.players ?? []));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Requests could not be loaded.");
    }
  }, []);

  async function copyWhatsappUpdate() {
    try {
      await navigator.clipboard.writeText(whatsappDraft);
      setCopyMessage("Copied. Paste it into your WhatsApp group when you are ready.");
    } catch {
      setCopyMessage("Automatic copying is unavailable here. Select the message below and copy it manually.");
    }
  }

  useEffect(() => { void load(); }, [load]);

  async function review(id: string, action: "approve" | "reject") {
    setBusyId(id); setMessage("");
    try {
      const access = await token();
      if (!access) throw new Error("Sign in to review contact requests.");
      const response = await fetch("/api/league/competition-contact-requests", {
        method: "POST", headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, note: notes[id] ?? "" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Review could not be saved.");
      await load();
      setMessage(action === "approve" ? "Contact number approved and saved." : "Contact request rejected.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Review could not be saved.");
    } finally { setBusyId(""); }
  }

  return <main className="min-h-screen bg-slate-100 p-3 sm:p-6">
    <div className="mx-auto max-w-4xl space-y-4">
      <ScreenHeader title="Competition contact requests" eyebrow="League administration"
        subtitle="Check each no-login request directly with the player using an existing trusted contact route before approving a number."
        actions={<button type="button" onClick={() => void load()} className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold">Refresh</button>} />
      {message ? <p role="status" className="rounded-xl bg-white p-3 text-sm text-slate-800">{message}</p> : null}
      <section className="rounded-2xl border border-teal-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold text-slate-950">WhatsApp contact update</h2>
        <p className="mt-1 text-sm text-slate-700">Refresh the coverage, then copy this update whenever you want to remind the group. Counts are current when generated; edit the wording before copying if you wish. Nothing is sent automatically.</p>
        <label className="mt-3 block text-sm font-semibold text-slate-900">Message to send
          <textarea value={whatsappDraft} onChange={(event) => setWhatsappDraft(event.target.value)}
            rows={14} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal leading-6" />
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" disabled={!coverage || !whatsappDraft.trim()} onClick={() => void copyWhatsappUpdate()}
            className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Copy WhatsApp update</button>
          <button type="button" disabled={!coverage} onClick={() => { setWhatsappDraft(whatsappUpdate(coverage ?? [])); setCopyMessage(""); }}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50">Reset to current counts</button>
        </div>
        {copyMessage ? <p role="status" className="mt-2 text-sm text-teal-900">{copyMessage}</p> : null}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold text-slate-950">Player contact coverage</h2>
        <p className="mt-1 text-sm text-slate-700">Current league players, including entrants in published individual and paired knockout draws. A saved number is only available to drawn opponents when the player has agreed to share it. Numbers themselves are not shown here.</p>
        <p className="mt-2 text-sm text-slate-700"><Link href="/competition-contact" className="font-semibold text-teal-800 underline">Public contact update form</Link> · Share this link with players who do not use the app.</p>
        {!coverage ? <p className="mt-3 text-sm">Loading coverage…</p> : <>
          <p className="mt-3 text-sm font-semibold text-slate-900">{coverage.length} players · {coverage.filter((row) => row.competitions.length).length} in published individual/paired draws · {coverage.filter((row) => row.sharedWithOpponents).length} shared · {coverage.filter((row) => row.hasNumber && !row.sharedWithOpponents).length} saved privately · {coverage.filter((row) => !row.hasNumber).length} without a number</p>
          {([
            ["No number saved", coverage.filter((row) => !row.hasNumber)],
            ["Number saved, not shared with opponents", coverage.filter((row) => row.hasNumber && !row.sharedWithOpponents)],
            ["Number shared with drawn opponents", coverage.filter((row) => row.sharedWithOpponents)],
          ] as [string, CoverageRow[]][]).map(([heading, rows]) => <details key={heading} className="mt-3 rounded-xl border border-slate-200 p-3">
            <summary className="cursor-pointer font-semibold">{heading} ({rows.length})</summary>
            {rows.length ? <ul className="mt-2 divide-y divide-slate-100 text-sm">{rows.map((row) => <li key={row.id} className="py-2">
              <span className="font-semibold">{row.name}</span>{row.competitions.length ? <span className="ml-2 font-semibold text-teal-800">Knockout entrant</span> : null}{row.pendingRequest ? <span className="ml-2 text-amber-700">Request awaiting verification</span> : null}
              <span className="block text-slate-600">{[...row.teams, ...row.competitions].join(" · ")}</span>
            </li>)}</ul> : <p className="mt-2 text-sm text-slate-600">None.</p>}
          </details>)}
        </>}
      </section>
      {!requests ? <p className="rounded-xl bg-white p-4 text-slate-700">Loading requests…</p>
        : !requests.length ? <p className="rounded-xl bg-white p-4 text-slate-700">No contact changes are awaiting review.</p>
        : <div className="space-y-3">{requests.map((row) => <section key={row.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold text-slate-950">{row.playerName} · {row.teamName}</h2>
          <p className="mt-1 text-xs text-slate-500">Submitted in the name of {row.requester_name} · {new Date(row.created_at).toLocaleString("en-GB")}</p>
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-3"><p className="font-semibold">Current private record</p><p className="mt-1">{row.currentPhone || "No number saved"}</p><p>Sharing: {row.currentSharing ? "Yes" : "No"}</p></div>
            <div className="rounded-xl bg-teal-50 p-3 text-teal-950"><p className="font-semibold">Requested change</p><p className="mt-1">{row.phone_number}</p><p>Share with drawn opponents: {row.phone_share_consent ? "Yes" : "No"}</p></div>
          </div>
          <label className="mt-3 block text-sm font-semibold">Verification note
            <textarea value={notes[row.id] ?? ""} maxLength={500} onChange={(event) => setNotes((current) => ({ ...current, [row.id]: event.target.value }))}
              placeholder="Who confirmed this request and how?" className="mt-1 min-h-20 w-full rounded-xl border border-slate-300 p-3 font-normal" />
          </label>
          <label className="mt-2 flex items-start gap-2 text-sm text-slate-800">
            <input type="checkbox" checked={Boolean(verified[row.id])} onChange={(event) => setVerified((current) => ({ ...current, [row.id]: event.target.checked }))} className="mt-1" />
            <span>I verified this request directly with the player using an existing trusted contact route.</span>
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busyId === row.id || !verified[row.id] || (notes[row.id]?.trim().length ?? 0) < 8}
              onClick={() => void review(row.id, "approve")}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve and save</button>
            <button type="button" disabled={busyId === row.id} onClick={() => void review(row.id, "reject")}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50">Reject request</button>
          </div>
        </section>)}</div>}
    </div>
  </main>;
}
