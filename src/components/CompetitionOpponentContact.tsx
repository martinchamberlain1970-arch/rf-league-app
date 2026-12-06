"use client";

import Link from "next/link";
import { useState } from "react";
import { supabase } from "@/lib/supabase";

type Contact = { name: string; phoneNumber: string };

function whatsappNumber(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const international = digits.startsWith("07") ? `44${digits.slice(1)}` : digits;
  return /^447\d{9}$/.test(international) ? international : null;
}

export default function CompetitionOpponentContact({ matchId, status }: { matchId: string; status: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [message, setMessage] = useState("");
  const [signIn, setSignIn] = useState(false);
  if (!["Ready to play", "In progress", "Awaiting match date"].includes(status)) return null;

  async function toggle() {
    if (open) { setOpen(false); return; }
    setOpen(true);
    if (contacts || message) return;
    setBusy(true);
    try {
      const { data: { session } } = await supabase?.auth.getSession() ?? { data: { session: null } };
      if (!session) {
        setSignIn(true);
        setMessage("Sign in to see any contact number your opponent has chosen to share.");
        return;
      }
      const response = await fetch(`/api/competition/match-contacts?matchId=${encodeURIComponent(matchId)}`, {
        headers: { Authorization: `Bearer ${session.access_token}` }, cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Contacts could not be loaded.");
      setContacts(data.contacts ?? []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Contacts could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  const returnTo = typeof window === "undefined" ? "/competition-fixtures"
    : `${window.location.pathname}${window.location.search}`;
  return (
    <div className="mt-2 text-sm">
      <button type="button" onClick={() => void toggle()}
        aria-expanded={open} disabled={busy}
        className="rounded-lg border border-teal-300 bg-white px-3 py-2 font-semibold text-teal-900 hover:bg-teal-50 disabled:opacity-60">
        {busy ? "Loading contacts…" : open ? "Hide contacts" : "Contact opponent"}
      </button>
      {open ? <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-800">
        {message ? <p role="status">{message}{signIn ? <> <Link className="font-semibold text-teal-800 underline" href={`/auth/sign-in?next=${encodeURIComponent(returnTo)}`}>Sign in</Link></> : null}</p> : null}
        {contacts && !contacts.length ? <p>No number has been shared for this fixture. Please arrange the match through your captain or league officer.</p> : null}
        {contacts?.map(({ name, phoneNumber }) => {
          const whatsapp = whatsappNumber(phoneNumber);
          return <div key={`${name}:${phoneNumber}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
            <span className="font-semibold">{name}</span>
            <a href={`tel:${phoneNumber.replace(/[^+\d]/g, "")}`} className="text-teal-800 underline">{phoneNumber}</a>
            {whatsapp ? <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer"
              className="font-semibold text-teal-800 underline">WhatsApp</a> : null}
          </div>;
        })}
      </div> : null}
    </div>
  );
}
