"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import RequireAuth from "@/components/RequireAuth";
import DobSelect from "@/components/DobSelect";
import ScreenHeader from "@/components/ScreenHeader";
import MessageModal from "@/components/MessageModal";
import { supabase } from "@/lib/supabase";
import { isAdministratorRole } from "@/lib/app-roles";

type Claim = { id: string; status: "pending" | "approved" | "rejected"; requested_full_name: string | null; created_at: string };
type Player = { id: string; full_name: string | null; display_name: string; date_of_birth?: string | null };

function calculateAge(dob: string | null | undefined): number | null {
  if (!dob) return null;
  const birth = new Date(`${dob}T12:00:00`);
  if (Number.isNaN(birth.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const monthDiff = now.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) age -= 1;
  return age;
}

function WelcomePageInner() {
  const search = useSearchParams();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [linkedPlayer, setLinkedPlayer] = useState<Player | null>(null);
  const [pendingClaim, setPendingClaim] = useState<Claim | null>(null);
  const [dobInput, setDobInput] = useState("");
  const [savingDob, setSavingDob] = useState(false);
  const promptDob = search.get("prompt") === "dob";
  const incompleteRegistration = search.get("incomplete") === "1";
  const returnTo = search.get("returnTo")?.trim() || null;
  const playerAge = useMemo(() => calculateAge(linkedPlayer?.date_of_birth), [linkedPlayer?.date_of_birth]);

  useEffect(() => {
    const run = async () => {
      const client = supabase;
      if (!client) {
        setMessage("Supabase is not configured.");
        setLoading(false);
        return;
      }
      const userRes = await client.auth.getUser();
      const user = userRes.data.user;
      if (!user) {
        setLoading(false);
        return;
      }
      setEmail(user.email ?? null);
      const appUserRes = await client
        .from("app_users")
        .select("linked_player_id,role")
        .eq("id", user.id)
        .maybeSingle();
      const linkedPlayerId = appUserRes.data?.linked_player_id ?? null;
      const ownerEmail = process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAIL?.trim().toLowerCase()
        ?? process.env.NEXT_PUBLIC_OWNER_EMAIL?.trim().toLowerCase()
        ?? "";
      const isOwnerEmail = Boolean(ownerEmail && user.email?.trim().toLowerCase() === ownerEmail);
      if (!linkedPlayerId && (isOwnerEmail || isAdministratorRole(appUserRes.data?.role))) {
        router.replace("/dashboard");
        return;
      }
      if (linkedPlayerId) {
        const playerRes = await client
          .from("players")
          .select("id,full_name,display_name,date_of_birth")
          .eq("id", linkedPlayerId)
          .maybeSingle();
        if (!playerRes.error && playerRes.data) {
          setLinkedPlayer(playerRes.data as Player);
          setDobInput((playerRes.data as Player).date_of_birth ?? "");
        }
      } else {
        const claimRes = await client
          .from("player_claim_requests")
          .select("id,status,requested_full_name,created_at")
          .eq("requester_user_id", user.id)
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(1);
        if (!claimRes.error && (claimRes.data ?? []).length > 0) {
          setPendingClaim(claimRes.data![0] as Claim);
        }
      }
      setLoading(false);
    };
    void run();
  }, [router]);

  const saveDob = async () => {
    const client = supabase;
    if (!client || !linkedPlayer) return;
    if (!dobInput.trim()) {
      setMessage("Enter your date of birth.");
      return;
    }
    const { data: sessionRes } = await client.auth.getSession();
    const token = sessionRes.session?.access_token;
    if (!token) {
      setMessage("Session expired. Please sign in again.");
      return;
    }
    setSavingDob(true);
    const resp = await fetch("/api/player/date-of-birth", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        playerId: linkedPlayer.id,
        dateOfBirth: dobInput,
      }),
    });
    setSavingDob(false);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      setMessage(data?.error ?? "Failed to save date of birth.");
      return;
    }
    setLinkedPlayer((prev) =>
      prev
        ? {
            ...prev,
            date_of_birth: String(data?.player?.date_of_birth ?? dobInput),
          }
        : prev
    );
    setDobInput(String(data?.player?.date_of_birth ?? dobInput));
    setMessage("Date of birth saved to your player profile.");
  };

  return (
    <main className="min-h-screen bg-slate-100 p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <RequireAuth>
          <ScreenHeader title="Welcome" eyebrow="Account" subtitle="Registration and profile-link status." />
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            {loading ? <p className="text-slate-600">Checking your account status...</p> : null}
            {!loading ? (
              <div className="space-y-3 text-sm text-slate-700">
                <p>
                  Signed in as: <span className="font-semibold text-slate-900">{email ?? "Unknown email"}</span>
                </p>
                {linkedPlayer ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                    Profile linked successfully: <span className="font-semibold">{linkedPlayer.full_name?.trim() || linkedPlayer.display_name}</span>
                    {linkedPlayer.date_of_birth ? (
                      <p className="mt-1 text-sm">
                        Age: <span className="font-semibold">{playerAge ?? "-"}</span>
                      </p>
                    ) : null}
                  </div>
                ) : pendingClaim ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                    Profile-link request pending review
                    {pendingClaim.requested_full_name ? ` for ${pendingClaim.requested_full_name}` : ""}. Requested at{" "}
                    {new Date(pendingClaim.created_at).toLocaleString()}.
                  </div>
                ) : (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">
                    <p className="font-semibold">Registration incomplete</p>
                    <p className="mt-1">
                      This account has no player-profile request or club association. It cannot use the member areas of Rack &amp; Frame until a league officer resolves it.
                    </p>
                    {incompleteRegistration ? (
                      <p className="mt-2 text-xs">
                        Please contact the League Secretary or Chairman. They can remove this incomplete account so you can register again using the full club and player-profile process.
                      </p>
                    ) : null}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {linkedPlayer && (!linkedPlayer.date_of_birth || promptDob) ? (
                    <div className="w-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                      <p className="mb-2 text-sm font-semibold">Date of birth required</p>
                      <p className="mb-2 text-xs">Please add your date of birth so age-restricted competitions can be validated.</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <DobSelect
                          value={dobInput}
                          onChange={setDobInput}
                          className="w-full sm:w-auto sm:min-w-[360px]"
                        />
                        <button
                          type="button"
                          onClick={() => void saveDob()}
                          disabled={savingDob}
                          className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                        >
                          {savingDob ? "Saving..." : "Save date of birth"}
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {returnTo ? (
                    <Link href={returnTo} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700">
                      Return to profile
                    </Link>
                  ) : null}
                  {linkedPlayer ? (
                    <Link href="/dashboard" className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white">
                      Go to dashboard
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>
          <MessageModal message={message} onClose={() => setMessage(null)} />
        </RequireAuth>
      </div>
    </main>
  );
}

export default function WelcomePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-100 p-6">
          <div className="mx-auto max-w-3xl space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-slate-600">Loading...</p>
            </section>
          </div>
        </main>
      }
    >
      <WelcomePageInner />
    </Suspense>
  );
}
