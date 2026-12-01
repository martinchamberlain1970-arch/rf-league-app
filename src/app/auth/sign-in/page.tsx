"use client";

import LeagueAuthLayout from "@/components/LeagueAuthLayout";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import MessageModal from "@/components/MessageModal";
import { isAdministratorRole } from "@/lib/app-roles";

function readNextPath(): string {
  const raw = new URLSearchParams(window.location.search).get("next");
  if (!raw?.startsWith("/")) return "/dashboard";
  try {
    const destination = new URL(raw, window.location.origin);
    if (destination.origin !== window.location.origin) return "/dashboard";
    const pathname = destination.pathname === "/" ? "/dashboard" : destination.pathname;
    return pathname + destination.search + destination.hash;
  } catch {
    return "/dashboard";
  }
}

function readSignupState(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("signup");
}

function readResetState(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("reset");
}
function hasDob(dob: string | null | undefined) {
  return Boolean(dob && dob.trim());
}

export default function SignInPage() {
  const router = useRouter();
  const signupState = useMemo(() => readSignupState(), []);
  const resetState = useMemo(() => readResetState(), []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (signupState === "created") {
      setMessage("Account created. Once your profile has been approved, sign in to continue.");
      return;
    }
    if (resetState === "success") {
      setMessage("Password updated. Sign in with your new password.");
    }
  }, [resetState, signupState]);

  const onSignIn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const nextPath = readNextPath();
    setMessage(null);
    const credentials = new FormData(e.currentTarget);
    const email = String(credentials.get("email") ?? "");
    const password = String(credentials.get("password") ?? "");
    const client = supabase;
    if (!client) {
      setMessage("Supabase is not configured.");
      return;
    }
    setBusy(true);
    const { error } = await client.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      setMessage(`Sign in failed: ${error.message}`);
      return;
    }
    const authUserRes = await client.auth.getUser();
    const signedInUser = authUserRes.data.user ?? null;
    const signedInUserId = signedInUser?.id ?? null;
    if (signedInUserId) {
      const { data: appUser } = await client.from("app_users").select("linked_player_id").eq("id", signedInUserId).maybeSingle();
      const linkedPlayerId = appUser?.linked_player_id ?? null;
      if (linkedPlayerId) {
        let linkedPlayer: { age_band?: string | null; date_of_birth?: string | null } | null = null;
        const dobRes = await client.from("players").select("age_band,date_of_birth").eq("id", linkedPlayerId).maybeSingle();
        if (dobRes.error && dobRes.error.message.toLowerCase().includes("date_of_birth")) {
          const fallbackRes = await client.from("players").select("age_band").eq("id", linkedPlayerId).maybeSingle();
          linkedPlayer = fallbackRes.data as { age_band?: string | null } | null;
        } else {
          linkedPlayer = dobRes.data as { age_band?: string | null; date_of_birth?: string | null } | null;
        }
        const isUnder18 = Boolean(linkedPlayer?.age_band && linkedPlayer.age_band !== "18_plus");
        if (isUnder18) {
          await client.auth.signOut();
          setMessage("Direct login is available for 18+ accounts only. Under-18 profiles must be managed by a parent/guardian or administrator.");
          return;
        }
        if (!hasDob(linkedPlayer?.date_of_birth)) {
          router.replace("/auth/welcome?prompt=dob");
          return;
        }
      }
    }
    await logAudit("auth_sign_in", { entityType: "auth", summary: "User signed in." });
    const localPending = typeof window !== "undefined" ? window.localStorage.getItem("pending_claim") : null;
    const metadataIntent = signedInUser?.user_metadata?.signup_profile_intent;
    const pending = localPending ?? (metadataIntent && typeof metadataIntent === "object" ? JSON.stringify(metadataIntent) : null);
    if (pending) {
      try {
        const parsed = JSON.parse(pending) as {
          type: "existing" | "create";
          playerId?: string;
          fullName?: string;
          restoreArchived?: boolean;
          firstName?: string;
          secondName?: string;
          dateOfBirth?: string;
          locationId?: string;
          teamId?: string | null;
          ageBand?: "under_13" | "13_15" | "16_17" | "18_plus";
          guardianConsent?: boolean;
          guardianName?: string;
          guardianEmail?: string;
          guardianUserId?: string;
        };
        const userId = signedInUserId;
        if (!userId) {
          window.localStorage.removeItem("pending_claim");
          router.replace("/auth/welcome?incomplete=1");
          return;
        }
        const activeClaim = await client
          .from("player_claim_requests")
          .select("id,status")
          .eq("requester_user_id", userId)
          .in("status", ["pending", "approved"])
          .order("created_at", { ascending: false })
          .limit(1);
        const alreadyHasClaim = Boolean(activeClaim.data?.[0]?.id);
        const submitClaim = async (playerId: string, fullName: string, requestedDateOfBirth?: string | null) => {
          const existingClaim = await client
            .from("player_claim_requests")
            .select("id,status")
            .eq("player_id", playerId)
            .eq("requester_user_id", userId)
            .in("status", ["pending", "approved"])
            .maybeSingle();
          if (existingClaim.data?.id) return false;
          const insertClaim = await client.from("player_claim_requests").insert({
            player_id: playerId,
            requester_user_id: userId,
            requested_full_name: fullName,
            requested_date_of_birth: requestedDateOfBirth ?? null,
            status: "pending",
          });
          if (insertClaim.error) throw insertClaim.error;
          return true;
        };
        const notifySignupRequest = async (subject: string, text: string) => {
          const sessionRes = await client.auth.getSession();
          const accessToken = sessionRes.data.session?.access_token;
          if (!accessToken) return;
          await fetch("/api/auth/notify-signup-request", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({ subject, text }),
          }).catch(() => undefined);
        };
        const requestedLocationId = parsed.locationId?.trim() ?? "";
        const { data: requestedLocation } = requestedLocationId
          ? await client.from("locations").select("id").eq("id", requestedLocationId).maybeSingle()
          : { data: null };
        const validLocationId = requestedLocation?.id ?? null;
        if (!validLocationId) {
          setMessage(
            "Your account was created, but no club was saved with the signup request. Please contact a league officer so your club can be assigned before your profile is linked."
          );
          window.localStorage.removeItem("pending_claim");
          router.replace("/auth/welcome?incomplete=1");
          return;
        }
        if (parsed.type === "existing" && parsed.playerId && parsed.fullName && !alreadyHasClaim) {
          const claimCreated = await submitClaim(parsed.playerId, parsed.fullName, parsed.dateOfBirth ?? null);
          setMessage(
            claimCreated
              ? "Your profile-link request has been submitted for administrator approval."
              : "A profile-link request for this account is already awaiting approval."
          );
          const existingUpdate = await client
            .from("player_update_requests")
            .select("id,status")
            .eq("player_id", parsed.playerId)
            .eq("requester_user_id", userId)
            .eq("status", "pending")
            .maybeSingle();
          if (!existingUpdate.data?.id) {
            await client.from("player_update_requests").insert({
              player_id: parsed.playerId,
              requester_user_id: userId,
              requested_full_name: null,
              requested_location_id: validLocationId,
              requested_age_band: parsed.ageBand ?? null,
              requested_guardian_consent: parsed.guardianConsent ?? null,
              requested_guardian_name: parsed.guardianName ?? null,
              requested_guardian_email: parsed.guardianEmail ?? null,
              requested_guardian_user_id: parsed.guardianUserId ?? null,
              status: "pending",
            });
          }
          if (claimCreated) {
            await notifySignupRequest(
              "New league signup approval request",
              `A new profile-link request is waiting for review.\n\nName: ${parsed.fullName}\nEmail: ${signedInUser?.email ?? "Unknown"}\nClub ID: ${validLocationId}\nRoute: Existing player profile`
            );
          }
        }
        if (parsed.type === "create" && parsed.firstName && !alreadyHasClaim) {
          const effectiveAgeBand = parsed.ageBand ?? "18_plus";
          const fullName = effectiveAgeBand === "18_plus" ? `${parsed.firstName} ${parsed.secondName ?? ""}`.trim() : parsed.firstName;
          const { data: created, error: createPlayerError } = await client
            .from("players")
            .insert({
              display_name: parsed.firstName,
              first_name: parsed.firstName,
              nickname: null,
              full_name: fullName,
              is_archived: false,
              claimed_by: null,
              location_id: effectiveAgeBand === "18_plus" ? validLocationId : null,
              date_of_birth: parsed.dateOfBirth ?? null,
              age_band: effectiveAgeBand,
              guardian_consent: effectiveAgeBand === "18_plus" ? false : Boolean(parsed.guardianConsent),
              guardian_name: parsed.guardianName ?? null,
              guardian_email: parsed.guardianEmail ?? null,
              guardian_user_id: parsed.guardianUserId ?? null,
            })
            .select("id")
            .single();
          if (createPlayerError) throw createPlayerError;
          if (created?.id) {
            if (parsed.teamId) {
              const existingMember = await client
                .from("league_registered_team_members")
                .select("id")
                .eq("team_id", parsed.teamId)
                .eq("player_id", created.id)
                .maybeSingle();
              if (!existingMember.error && !existingMember.data?.id) {
                await client.from("league_registered_team_members").insert({
                  team_id: parsed.teamId,
                  player_id: created.id,
                  is_captain: false,
                  is_vice_captain: false,
                });
              }
            }
            const claimCreated = await submitClaim(created.id, fullName, parsed.dateOfBirth ?? null);
            setMessage(
              claimCreated
                ? "Your profile-link request has been submitted for administrator approval."
                : "A profile-link request for this account is already awaiting approval."
            );
            if (claimCreated) {
              await notifySignupRequest(
                "New league player registration awaiting approval",
                `A new player registration is waiting for review.\n\nName: ${fullName}\nEmail: ${signedInUser?.email ?? "Unknown"}\nClub ID: ${validLocationId}\nRoute: New player profile request`
              );
            }
          }
        }
        await client.auth.updateUser({ data: { signup_profile_intent: null } });
      } catch (claimError) {
        console.error("Failed to complete signup profile request", claimError);
      }
      window.localStorage.removeItem("pending_claim");
    }

    if (signedInUserId) {
      const finalAppUser = await client
        .from("app_users")
        .select("linked_player_id,role")
        .eq("id", signedInUserId)
        .maybeSingle();
      const ownerEmail = process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAIL?.trim().toLowerCase()
        ?? process.env.NEXT_PUBLIC_OWNER_EMAIL?.trim().toLowerCase()
        ?? "";
      const isOwnerEmail = Boolean(ownerEmail && signedInUser?.email?.trim().toLowerCase() === ownerEmail);
      const bypassPlayerOnboarding = isOwnerEmail || isAdministratorRole(finalAppUser.data?.role);
      if (!finalAppUser.data?.linked_player_id && !bypassPlayerOnboarding) {
        const finalClaim = await client
          .from("player_claim_requests")
          .select("id")
          .eq("requester_user_id", signedInUserId)
          .in("status", ["pending", "approved"])
          .limit(1);
        router.replace(finalClaim.data?.[0]?.id ? "/auth/welcome" : "/auth/welcome?incomplete=1");
        return;
      }
    }
    router.replace(nextPath);
  };

  return (
    <LeagueAuthLayout title="Sign in" intro="Players, captains and league officers use the same Rack & Frame account.">
          <form method="post" onSubmit={onSignIn} className="mt-6 space-y-4">
            <div>
              <label htmlFor="sign-in-email" className="mb-2 block text-sm font-medium text-slate-700">Email address</label>
              <input
                id="sign-in-email"
                name="email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                className="h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 shadow-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between gap-3">
                <label htmlFor="sign-in-password" className="block text-sm font-medium text-slate-700">Password</label>
                <Link href="/auth/forgot-password" className="text-sm font-semibold text-teal-700 underline underline-offset-4">
                  Forgot password?
                </Link>
              </div>
              <input
                id="sign-in-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className="h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 shadow-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                placeholder="Enter your password"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="flex h-12 w-full items-center justify-center rounded-xl bg-teal-700 px-5 text-base font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
            >
              {busy ? "Please wait..." : "Sign in"}
            </button>
          </form>

          <div className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-700">
            New to Rack &amp; Frame?
            <Link href="/auth/register" className="font-bold text-teal-800 underline underline-offset-4">Create an account</Link>
          </div>
          <MessageModal message={message} onClose={() => setMessage(null)} />
    </LeagueAuthLayout>
  );
}
