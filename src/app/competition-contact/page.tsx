"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Team = { id: string; name: string; division: string };
type Player = { id: string; name: string };

export default function CompetitionContactRequestPage() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [teamId, setTeamId] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [phoneShareConsent, setPhoneShareConsent] = useState(false);
  const [confirmOwnership, setConfirmOwnership] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const teamRequest = useRef(0);

  useEffect(() => {
    void fetch("/api/public/competition-contact-request", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Teams could not be loaded.");
        setTeams(data.teams ?? []);
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : "Teams could not be loaded."))
      .finally(() => setLoading(false));
  }, []);

  async function selectTeam(value: string) {
    const requestNumber = ++teamRequest.current;
    setTeamId(value); setPlayerId(""); setPlayers([]); setMessage("");
    if (!value) return;
    try {
      const response = await fetch(`/api/public/competition-contact-request?teamId=${encodeURIComponent(value)}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Players could not be loaded.");
      if (requestNumber === teamRequest.current) setPlayers(data.players ?? []);
    } catch (error) {
      if (requestNumber === teamRequest.current) setMessage(error instanceof Error ? error.message : "Players could not be loaded.");
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const website = String(new FormData(event.currentTarget).get("website") ?? "");
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/public/competition-contact-request", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamId, playerId, phoneNumber, phoneShareConsent, confirmOwnership, website }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Request could not be sent.");
      setMessage(data.message ?? "Request sent for review.");
      setDone(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request could not be sent.");
    } finally { setBusy(false); }
  }

  return <main className="min-h-screen bg-slate-100 px-4 py-6 text-slate-950 sm:px-6">
    <div className="mx-auto max-w-2xl space-y-4">
      <header className="rounded-3xl bg-slate-950 p-6 text-white">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-300">Rack &amp; Frame</p>
        <h1 className="mt-2 text-3xl font-bold">Competition contact number</h1>
        <p className="mt-2 text-sm text-slate-200">For players who do not use the app. Submit your own match-arranging number to the League Secretary for checking.</p>
      </header>
      <section className="rounded-2xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950">
        <p className="font-semibold">This is a request, not an instant change.</p>
        <p className="mt-1">Only the player named on the form should submit it. The Secretary will verify the request directly with you before approving it. Your existing number is never shown on this form.</p>
        <p className="mt-1">Sharing is your choice. If you prefer not to share a number, do not use this form; arrange your ties through your captain or a league officer and keep a record of your attempts. The published round deadline still applies. If a tie remains unplayed, the League Secretary will apply the competition rules on awarding frames after considering the circumstances. A private number alone does not decide the result.</p>
      </section>
      {done ? <section className="rounded-2xl border border-emerald-300 bg-white p-5">
        <p role="status" className="font-semibold text-emerald-900">{message}</p>
        <p className="mt-2 text-sm text-slate-700">If you need to change this request, contact the League Secretary rather than submitting another one.</p>
      </section> : <form onSubmit={(event) => void submit(event)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <input aria-hidden="true" tabIndex={-1} autoComplete="off" name="website" className="hidden" />
        <label className="block text-sm font-semibold">Team
          <select required disabled={loading || busy} value={teamId} onChange={(event) => void selectTeam(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 font-normal">
            <option value="">{loading ? "Loading teams…" : "Select your team"}</option>
            {teams.map((team) => <option key={team.id} value={team.id}>{team.name} · {team.division}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Player
          <select required disabled={!teamId || busy} value={playerId} onChange={(event) => setPlayerId(event.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 font-normal">
            <option value="">Select your name</option>
            {players.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Best mobile or telephone number for arranging matches
          <input required type="tel" maxLength={25} value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)}
            autoComplete="tel" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" />
        </label>
        <label className="flex items-start gap-3 text-sm text-slate-800">
          <input required type="checkbox" checked={phoneShareConsent} onChange={(event) => setPhoneShareConsent(event.target.checked)} className="mt-1" />
          <span>I agree that, once approved, my number will be saved in the app and made available to my drawn opponents (or opposing captains in team competitions) for arranging matches. It will not appear on public fixture pages.</span>
        </label>
        <label className="flex items-start gap-3 text-sm text-slate-800">
          <input required type="checkbox" checked={confirmOwnership} onChange={(event) => setConfirmOwnership(event.target.checked)} className="mt-1" />
          <span>I am the player selected above and I am submitting my own number.</span>
        </label>
        {message ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{message}</p> : null}
        <button type="submit" disabled={busy || loading || !teams.length}
          className="rounded-xl bg-teal-700 px-5 py-3 font-semibold text-white disabled:opacity-60">
          {busy ? "Sending…" : "Send request for approval"}
        </button>
      </form>}
      <p className="text-sm text-slate-700">Already use the app? <Link href="/dashboard" className="font-semibold text-teal-800 underline">Sign in</Link>, then open <strong>My player profile → Profile Settings → Contact Preferences</strong> to update your own number directly.</p>
      <p className="text-xs text-slate-600">See the <Link href="/privacy" className="underline">privacy notice</Link> for how match-arranging contact details are used.</p>
    </div>
  </main>;
}
