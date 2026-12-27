"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import MyCompetitionFixtures from "@/components/MyCompetitionFixtures";
import RequireAuth from "@/components/RequireAuth";
import ScreenHeader from "@/components/ScreenHeader";
import { hasSupabaseEnv, supabase } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import useAdminStatus from "@/components/useAdminStatus";
import ConfirmModal from "@/components/ConfirmModal";
import InfoModal from "@/components/InfoModal";
import MessageModal from "@/components/MessageModal";
import { useAppDialog } from "@/components/AppDialogProvider";
import { countryCodeToFlagEmoji } from "@/lib/country-flags";
import { targetHandicapFromElo } from "@/lib/snooker-rating";

import { fetchAllSupabasePages } from "@/lib/supabase-pagination";

type Player = {
  id: string;
  display_name: string;
  full_name: string | null;
  date_of_birth?: string | null;
  phone_number?: string | null;
  phone_share_consent?: boolean | null;
  avatar_url?: string | null;
  is_archived?: boolean;
  location_id?: string | null;
  claimed_by?: string | null;
  age_band?: string | null;
  guardian_consent?: boolean | null;
  guardian_name?: string | null;
  guardian_email?: string | null;
  guardian_user_id?: string | null;
  rating_snooker?: number | null;
  peak_rating_snooker?: number | null;
  rated_matches_snooker?: number | null;
  snooker_handicap?: number | null;
  snooker_handicap_base?: number | null;
  nationality_name?: string | null;
  country_code?: string | null;
};
type AppUser = { id: string; email: string | null; linked_player_id?: string | null };
type Location = { id: string; name: string };
type MatchRow = {
  id: string;
  competition_id: string;
  match_mode: "singles" | "doubles";
  player1_id: string | null;
  player2_id: string | null;
  team1_player1_id: string | null;
  team1_player2_id: string | null;
  team2_player1_id: string | null;
  team2_player2_id: string | null;
  winner_player_id: string | null;
  status: "pending" | "in_progress" | "complete" | "bye";
  updated_at: string | null;
};
type Competition = {
  id: string;
  name: string;
  sport_type: "snooker";
  competition_format: "knockout" | "league";
  is_archived?: boolean | null;
  is_completed?: boolean | null;
};
type Frame = { match_id: string; winner_player_id: string | null; is_walkover_award: boolean };
type LeagueFixtureLite = {
  id: string;
  season_id?: string | null;
  fixture_date: string | null;
  week_no: number | null;
  home_team_id: string;
  away_team_id: string;
  home_points?: number | null;
  away_points?: number | null;
  status?: "pending" | "in_progress" | "complete" | null;
};
type LeagueTeamLite = { id: string; name: string };
type LeagueTeamMemberLite = { season_id: string; team_id: string; player_id: string };
type LeagueSeasonLite = {
  id: string;
  name: string;
  is_active?: boolean | null;
  is_published?: boolean | null;
  created_at?: string | null;
};
type LeagueFrameLite = {
  fixture_id: string;
  slot_no: number;
  slot_type: "singles" | "doubles";
  home_player1_id: string | null;
  home_player2_id: string | null;
  away_player1_id: string | null;
  away_player2_id: string | null;
  winner_side: "home" | "away" | null;
  home_forfeit: boolean;
  away_forfeit: boolean;
  home_points_scored?: number | null;
  away_points_scored?: number | null;
};
type HandicapHistoryEntry = {
  id: string;
  player_id: string;
  fixture_id: string | null;
  season_id: string | null;
  change_type: "auto_result" | "manual_adjustment" | "manual_override" | "baseline_override";
  delta: number;
  previous_handicap: number;
  new_handicap: number;
  reason: string | null;
  created_at: string;
};
type RatingHistoryEntry = {
  id: string;
  player_id: string;
  opponent_player_id: string | null;
  source_app: "league" | "club";
  source_result_id: string;
  event_type: "result_win" | "result_loss" | "result_draw";
  rating_before: number;
  rating_after: number;
  rating_delta: number;
  notes: string | null;
  created_at: string;
};
type RecentHistoryItem = {
  key: string;
  kind: "league_fixture" | "competition_match";
  itemId: string;
  date: string | null;
  label: string;
  result: "W" | "L";
  sublabel: string;
  seasonId?: string | null;
};

const LIVE_ACTIVITY_WINDOW_MS = 180 * 24 * 60 * 60 * 1000;

function pct(w: number, p: number) {
  if (!p) return 0;
  return Math.round((w / p) * 100);
}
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
function deriveAgeBandFromDob(dob: string | null | undefined): "under_13" | "13_15" | "16_17" | "18_plus" {
  const age = calculateAge(dob);
  if (age === null) return "18_plus";
  if (age < 13) return "under_13";
  if (age < 16) return "13_15";
  if (age < 18) return "16_17";
  return "18_plus";
}
function displayPlayerName(player: Pick<Player, "full_name" | "display_name">) {
  return player.full_name?.trim() || player.display_name || "Unnamed player";
}
function formatSignedNumber(value: number | null | undefined) {
  const next = Number(value ?? 0);
  return next > 0 ? `+${next}` : `${next}`;
}

function describeAvatarUploadError(error: unknown) {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error";
  if (message === "Failed to fetch") {
    return "Could not reach photo storage just now. Please try again shortly. If it keeps happening, check the Supabase storage connection and avatar bucket setup.";
  }
  return `Avatar upload failed: ${message}`;
}

export default function PlayerProfilePage() {
  const { showPrompt } = useAppDialog();
  const { id } = useParams<{ id: string }>();
  const [player, setPlayer] = useState<Player | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [appUsers, setAppUsers] = useState<AppUser[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [leagueFixtures, setLeagueFixtures] = useState<LeagueFixtureLite[]>([]);
  const [leagueTeams, setLeagueTeams] = useState<LeagueTeamLite[]>([]);
  const [leagueMembers, setLeagueMembers] = useState<LeagueTeamMemberLite[]>([]);
  const [leagueSeasons, setLeagueSeasons] = useState<LeagueSeasonLite[]>([]);
  const [playerLeagueFrames, setPlayerLeagueFrames] = useState<LeagueFrameLite[]>([]);
  const [leagueFrames, setLeagueFrames] = useState<LeagueFrameLite[]>([]);
  const [handicapHistory, setHandicapHistory] = useState<HandicapHistoryEntry[]>([]);
  const [ratingHistory, setRatingHistory] = useState<RatingHistoryEntry[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [linkedEmail, setLinkedEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [editingPlayer, setEditingPlayer] = useState(false);
  const [savingPlayer, setSavingPlayer] = useState(false);
  const [quickDobInput, setQuickDobInput] = useState("");
  const [savingQuickDob, setSavingQuickDob] = useState(false);
  const [editFullName, setEditFullName] = useState("");
  const [editDateOfBirth, setEditDateOfBirth] = useState("");
  const [editLocationId, setEditLocationId] = useState("");
  const [editPhoneNumber, setEditPhoneNumber] = useState("");
  const [editPhoneConsent, setEditPhoneConsent] = useState(false);
  const [editGuardianConsent, setEditGuardianConsent] = useState(false);
  const [editGuardianName, setEditGuardianName] = useState("");
  const [editGuardianEmail, setEditGuardianEmail] = useState("");
  const [editGuardianUserId, setEditGuardianUserId] = useState("");
  const [editNationalityName, setEditNationalityName] = useState("");
  const [editCountryCode, setEditCountryCode] = useState("");
  const [opponentDetail, setOpponentDetail] = useState<{ opponentId: string; opponentName: string } | null>(null);
  const [historyDetail, setHistoryDetail] = useState<{ kind: "league_fixture" | "competition_match"; itemId: string; title: string } | null>(null);
  const [infoModal, setInfoModal] = useState<{ title: string; description: string } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    tone?: "default" | "danger";
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [deleteChoiceOpen, setDeleteChoiceOpen] = useState(false);
  const [deleteActionBusy, setDeleteActionBusy] = useState<"archive" | "delete" | null>(null);
  const [deleteDataChoiceOpen, setDeleteDataChoiceOpen] = useState(false);
  const [pendingDeleteRequest, setPendingDeleteRequest] = useState<{ id: string; created_at: string; delete_all_data?: boolean | null } | null>(null);
  const [showPerformance, setShowPerformance] = useState(true);
  const [showHandicap, setShowHandicap] = useState(true);
  const [showOpponents, setShowOpponents] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [activeProfileView, setActiveProfileView] = useState<"overview" | "ratings" | "history" | "competitions" | "settings">("overview");
  const [ratingSeasonFilter, setRatingSeasonFilter] = useState("current");
  const [historySeasonFilter, setHistorySeasonFilter] = useState("current");
  const [savingContact, setSavingContact] = useState(false);
  const [savingNationalityRequest, setSavingNationalityRequest] = useState(false);
  const [countryFieldsAvailable, setCountryFieldsAvailable] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const admin = useAdminStatus();
  const hasAdminPower = admin.isAdmin || admin.isSuper;
  const editDerivedAgeBand = deriveAgeBandFromDob(editDateOfBirth || null);
  const editIsMinor = editDerivedAgeBand !== "18_plus";

  useEffect(() => {
    setQuickDobInput(player?.date_of_birth ?? "");
  }, [player?.date_of_birth]);

  useEffect(() => {
    const client = supabase;
    if (!client) {
      setMessage("Supabase is not configured.");
      setLoading(false);
      return;
    }
    let active = true;
    const run = async () => {
      const [authRes, pRes, allPlayersRes, mRes, cRes, fRes, locRes, usersRes, pendingDeleteRes, lfRes, ltRes, ltmRes, lsRes, lfrRes, playerFramesRes] = await Promise.all([
        client.auth.getUser(),
        client
          .from("players")
          .select(
            "id,display_name,full_name,date_of_birth,avatar_url,is_archived,claimed_by,location_id,age_band,guardian_consent,guardian_name,guardian_email,guardian_user_id,rating_snooker,peak_rating_snooker,rated_matches_snooker,snooker_handicap,snooker_handicap_base"
          )
          .eq("id", id)
          .maybeSingle(),
        client
          .from("players")
          .select(
            "id,display_name,full_name,date_of_birth,avatar_url,claimed_by,location_id,age_band,guardian_consent,guardian_user_id,rating_snooker,peak_rating_snooker,rated_matches_snooker,snooker_handicap,snooker_handicap_base"
          )
          .eq("is_archived", false),
        client.from("matches").select("id,competition_id,match_mode,player1_id,player2_id,team1_player1_id,team1_player2_id,team2_player1_id,team2_player2_id,winner_player_id,status,updated_at"),
        client.from("competitions").select("id,name,sport_type,competition_format,is_archived,is_completed"),
        client.from("frames").select("match_id,winner_player_id,is_walkover_award"),
        client.from("locations").select("id,name").order("name"),
        client.from("app_users").select("id,email,linked_player_id"),
        client
          .from("player_deletion_requests")
          .select("id,created_at,delete_all_data")
          .eq("player_id", id)
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(1),
        fetchAllSupabasePages<LeagueFixtureLite>((from, to) => client.from("league_fixtures")
          .select("id,season_id,fixture_date,week_no,home_team_id,away_team_id,home_points,away_points,status")
          .is("cup_competition_id", null)
          .order("id").range(from, to)),
        client.from("league_teams").select("id,name"),
        fetchAllSupabasePages<LeagueTeamMemberLite>((from, to) => client.from("league_team_members")
          .select("season_id,team_id,player_id").order("season_id").order("team_id").order("player_id").range(from, to)),
        client.from("league_seasons").select("id,name,is_active,is_published,created_at").order("created_at", { ascending: false }),
        client
          .from("league_fixture_frames")
          .select("fixture_id,slot_no,slot_type,home_player1_id,home_player2_id,away_player1_id,away_player2_id,winner_side,home_forfeit,away_forfeit,home_points_scored,away_points_scored"),
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
          ? fetchAllSupabasePages<LeagueFrameLite>((from, to) => client.from("league_fixture_frames")
            .select("fixture_id,slot_no,slot_type,home_player1_id,home_player2_id,away_player1_id,away_player2_id,winner_side,home_forfeit,away_forfeit,home_points_scored,away_points_scored")
            .or(`home_player1_id.eq.${id},home_player2_id.eq.${id},away_player1_id.eq.${id},away_player2_id.eq.${id}`)
            .order("id").range(from, to))
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (!active) return;
      if (pRes.error || allPlayersRes.error) {
        const detail =
          pRes.error?.message ||
          allPlayersRes.error?.message ||
          "Unknown error";
        setMessage(`Failed to load player profile: ${detail}`);
        setLoading(false);
        return;
      }
      setUserId(authRes.data.user?.id ?? null);
      const loadedPlayer = (pRes.data as Player & { claimed_by?: string | null }) ?? null;
      let loadedPhone: string | null = null;
      let loadedPhoneConsent = false;
      const countryRes = await client.from("players").select("id,nationality_name,country_code").in("id", [id, ...((allPlayersRes.data ?? []) as Array<{ id: string }>).map((row) => row.id)]);
      const countryById = new Map<string, { nationality_name?: string | null; country_code?: string | null }>();
      if (!countryRes.error) {
        setCountryFieldsAvailable(true);
        ((countryRes.data ?? []) as Array<{ id: string; nationality_name?: string | null; country_code?: string | null }>).forEach((row) => {
          countryById.set(row.id, {
            nationality_name: row.nationality_name ?? null,
            country_code: row.country_code ?? null,
          });
        });
      } else {
        setCountryFieldsAvailable(false);
      }
      if (loadedPlayer?.id) {
        const sessionRes = await client.auth.getSession();
        const token = sessionRes.data.session?.access_token;
        if (token) {
          const phoneRes = await fetch(`/api/player/contact/${loadedPlayer.id}`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          });
          const phoneData = await phoneRes.json().catch(() => ({}));
          if (phoneRes.ok && phoneData?.allowed) {
            loadedPhone = typeof phoneData.phoneNumber === "string" ? phoneData.phoneNumber : null;
            loadedPhoneConsent = Boolean(phoneData.phoneShareConsent);
          }
        }
      }
      setPlayer(
        loadedPlayer
          ? {
              ...loadedPlayer,
              phone_number: loadedPhone,
              phone_share_consent: loadedPhoneConsent,
              nationality_name: countryById.get(loadedPlayer.id)?.nationality_name ?? null,
              country_code: countryById.get(loadedPlayer.id)?.country_code ?? null,
            }
          : null
      );
      setEditFullName(loadedPlayer?.full_name ?? loadedPlayer?.display_name ?? "");
      setEditDateOfBirth(loadedPlayer?.date_of_birth ?? "");
      setEditLocationId(loadedPlayer?.location_id ?? "");
      setEditPhoneNumber(loadedPhone ?? "");
      setEditPhoneConsent(loadedPhoneConsent);
      setEditGuardianConsent(Boolean(loadedPlayer?.guardian_consent));
      setEditGuardianName(loadedPlayer?.guardian_name ?? "");
      setEditGuardianEmail(loadedPlayer?.guardian_email ?? "");
      setEditGuardianUserId(loadedPlayer?.guardian_user_id ?? "");
      setEditNationalityName(countryById.get(loadedPlayer?.id ?? "")?.nationality_name ?? "");
      setEditCountryCode(countryById.get(loadedPlayer?.id ?? "")?.country_code ?? "");
      if (loadedPlayer?.claimed_by) {
        const { data: linked } = await client
          .from("app_users")
          .select("email")
          .eq("id", loadedPlayer.claimed_by)
          .maybeSingle();
        setLinkedEmail(linked?.email ?? null);
      } else {
        setLinkedEmail(null);
      }
      setPlayers(
        ((allPlayersRes.data ?? []) as Player[]).map((row) => ({
          ...row,
          nationality_name: countryById.get(row.id)?.nationality_name ?? null,
          country_code: countryById.get(row.id)?.country_code ?? null,
        }))
      );
      if (!usersRes.error && usersRes.data) setAppUsers(usersRes.data as AppUser[]);
      setMatches((mRes.error ? [] : (mRes.data ?? [])) as MatchRow[]);
      setCompetitions((cRes.error ? [] : (cRes.data ?? [])) as Competition[]);
      setFrames((fRes.error ? [] : (fRes.data ?? [])) as Frame[]);
      setLeagueFixtures((lfRes.error ? [] : (lfRes.data ?? [])) as LeagueFixtureLite[]);
      setLeagueTeams((ltRes.error ? [] : (ltRes.data ?? [])) as LeagueTeamLite[]);
      setLeagueMembers((ltmRes.error ? [] : (ltmRes.data ?? [])) as LeagueTeamMemberLite[]);
      setLeagueSeasons((lsRes.error ? [] : (lsRes.data ?? [])) as LeagueSeasonLite[]);
      setPlayerLeagueFrames(playerFramesRes.data ?? []);
      setLeagueFrames((lfrRes.error ? [] : (lfrRes.data ?? [])) as LeagueFrameLite[]);
      const handicapRes = await client
        .from("league_handicap_history")
        .select("id,player_id,fixture_id,season_id,change_type,delta,previous_handicap,new_handicap,reason,created_at")
        .eq("player_id", id)
        .order("created_at", { ascending: false })
        .limit(500);
      if (!handicapRes.error) {
        setHandicapHistory((handicapRes.data ?? []) as HandicapHistoryEntry[]);
      } else if (!handicapRes.error.message.toLowerCase().includes("league_handicap_history")) {
        setMessage(`Failed to load handicap history: ${handicapRes.error.message}`);
      }
      const ratingRes = await client
        .from("rating_events")
        .select("id,player_id,opponent_player_id,source_app,source_result_id,event_type,rating_before,rating_after,rating_delta,notes,created_at")
        .eq("player_id", id)
        .order("created_at", { ascending: false })
        .limit(1000);
      if (!ratingRes.error) {
        setRatingHistory((ratingRes.data ?? []) as RatingHistoryEntry[]);
      } else if (!ratingRes.error.message.toLowerCase().includes("rating_events")) {
        setMessage(`Failed to load Elo history: ${ratingRes.error.message}`);
      }
      if (!locRes.error && locRes.data) {
        setLocations(locRes.data as Location[]);
      }
      setPendingDeleteRequest(pendingDeleteRes.data?.[0] ?? null);
      setLoading(false);
    };
    run();
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "settings") setActiveProfileView("settings");
    if (params.get("prompt") !== "photo") return;
    setInfoModal({
      title: "Complete your profile",
      description: "You can now review your profile details and optionally upload a profile picture.",
    });
    params.delete("prompt");
    const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
    window.history.replaceState({}, "", next);
  }, []);

  const onEditFullName = async () => {
    const client = supabase;
    if (!client || !player) return;
    const proposed = await showPrompt({
      title: "Update player name",
      description: `Enter the correct name for ${player.display_name}.`,
      initialValue: player.full_name ?? "",
      placeholder: "First and second name",
      confirmLabel: "Save name",
      required: true,
    });
    if (!proposed) return;
    const cleaned = proposed.trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (deriveAgeBandFromDob(player.date_of_birth ?? null) !== "18_plus") {
      if (parts.length !== 1) {
        setMessage("Minors must use first name or nickname only.");
        return;
      }
    } else if (parts.length < 2) {
      setMessage("Name must include first and second name.");
      return;
    }
    setSavingName(true);
    const updatePayload =
      deriveAgeBandFromDob(player.date_of_birth ?? null) !== "18_plus"
        ? { full_name: parts[0], display_name: parts[0] }
        : { full_name: cleaned };
    const { error } = await client.from("players").update(updatePayload).eq("id", player.id);
    setSavingName(false);
    if (error) {
      setMessage(`Failed to update full name: ${error.message}`);
      return;
    }
    setPlayer((prev) => (prev ? { ...prev, full_name: updatePayload.full_name ?? cleaned, display_name: updatePayload.display_name ?? prev.display_name } : prev));
    setMessage("Name updated.");
  };

  const onUploadAvatar = async (file: File) => {
    const client = supabase;
    if (!client || !player) {
      setMessage(hasSupabaseEnv ? "Photo storage is not available at the moment. Please try again shortly." : "Photo uploads are not available because Supabase is not configured.");
      return;
    }
    if (deriveAgeBandFromDob(player.date_of_birth ?? null) !== "18_plus") {
      setMessage("Profile photos are disabled for minors.");
      return;
    }
    if (!file.type.startsWith("image/")) {
      setMessage("Please choose an image file for the profile photo.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setMessage("Profile photos must be 10MB or smaller.");
      return;
    }
    setMessage(null);
    setUploading(true);
    try {
      const { data: sessionRes } = await client.auth.getSession();
      const token = sessionRes.session?.access_token;
      if (!token) {
        setUploading(false);
        setMessage("Session expired. Please sign in again.");
        return;
      }

      const formData = new FormData();
      formData.append("playerId", player.id);
      formData.append("file", file);

      const resp = await fetch("/api/player/avatar", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setMessage(describeAvatarUploadError(data?.error ?? "Failed to upload avatar."));
        setUploading(false);
        return;
      }

      const publicUrl = typeof data?.publicUrl === "string" ? data.publicUrl : null;
      const mode = data?.mode === "direct" ? "direct" : "pending";
      setUploading(false);

      if (mode === "pending") {
        setMessage(null);
        setInfoModal({
          title: "Profile photo submitted",
          description: "Your profile photo has been sent for administrator approval.",
        });
        return;
      }

      if (publicUrl) {
        setPlayer((prev) => (prev ? { ...prev, avatar_url: publicUrl } : prev));
      }
      setMessage(null);
      setInfoModal({
        title: "Profile photo updated",
        description: "Your new profile photo has been saved.",
      });
      profileRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      setUploading(false);
      setMessage(describeAvatarUploadError(error));
    }
  };

  const onArchiveToggle = async () => {
    const client = supabase;
    if (!client || !player || !admin.isSuper) return;
    const nextArchived = !Boolean(player.is_archived);
    const { error } = await client.from("players").update({ is_archived: nextArchived }).eq("id", player.id);
    if (error) {
      setMessage(`Failed to update archive status: ${error.message}`);
      return;
    }
    setPlayer((prev) => (prev ? { ...prev, is_archived: nextArchived } : prev));
    setMessage(nextArchived ? "Player archived." : "Player restored.");
  };

  const onUnlinkAccount = async () => {
    const client = supabase;
    if (!client || !player || !hasAdminPower) return;
    const linkedUserId =
      player.claimed_by || appUsers.find((entry) => entry.linked_player_id === player.id)?.id || null;
    const playerUnlinkRes = await client.from("players").update({ claimed_by: null }).eq("id", player.id);
    if (playerUnlinkRes.error) {
      setMessage(`Failed to unlink account: ${playerUnlinkRes.error.message}`);
      return;
    }
    if (linkedUserId) {
      const userUnlinkRes = await client.from("app_users").update({ linked_player_id: null }).eq("id", linkedUserId);
      if (userUnlinkRes.error) {
        setMessage(`Failed to unlink account: ${userUnlinkRes.error.message}`);
        return;
      }
    }
    await logAudit("player_account_unlinked", {
      entityType: "player",
      entityId: player.id,
      summary: `${player.full_name?.trim() || player.display_name} account link removed.`,
    });
    setPlayer((prev) => (prev ? { ...prev, claimed_by: null } : prev));
    setAppUsers((prev) =>
      prev.map((entry) => (entry.id === linkedUserId || entry.linked_player_id === player.id ? { ...entry, linked_player_id: null } : entry))
    );
    setLinkedEmail(null);
    setMessage("Account link removed.");
  };

  const onSavePlayerEdits = async () => {
    const client = supabase;
    if (!client || !player || !admin.isSuper) return;
    const trimmedName = editFullName.trim();
    const parts = trimmedName.split(/\s+/).filter(Boolean);
    const computedAgeBand = deriveAgeBandFromDob(editDateOfBirth || null);
    const isMinorBand = computedAgeBand !== "18_plus";
    if (!editDateOfBirth) {
      if (!editLocationId) {
        setInfoModal({ title: "Location Required", description: "Select a club before saving." });
        setMessage("Select a club before saving.");
        return;
      }
      if (editLocationId === (player.location_id ?? "")) {
        setInfoModal({
          title: "Date of Birth Required",
          description: "Date of birth is still required before editing the full player profile.",
        });
        setMessage("Date of birth is required before editing the full player profile.");
        return;
      }
      setSavingPlayer(true);
      const { error } = await client.from("players").update({ location_id: editLocationId }).eq("id", player.id);
      setSavingPlayer(false);
      if (error) {
        setMessage(`Failed to save player club: ${error.message}`);
        return;
      }
      setPlayer((prev) => (prev ? { ...prev, location_id: editLocationId } : prev));
      setMessage("Player club updated. Add date of birth later to unlock full profile editing.");
      return;
    }
    if (isMinorBand) {
      if (!trimmedName || parts.length !== 1) {
        setInfoModal({ title: "Invalid Name", description: "For minors, use first name or nickname only." });
        setMessage("For minors, use first name or nickname only.");
        return;
      }
      if (!editLocationId) {
        setInfoModal({ title: "Location Required", description: "Location is required for under-18 profiles." });
        setMessage("Location is required for under-18 profiles.");
        return;
      }
      if (!editGuardianName.trim()) {
        setInfoModal({ title: "Guardian Required", description: "Guardian name is required for minors." });
        setMessage("Guardian name is required for minors.");
        return;
      }
      if (!editGuardianEmail.trim()) {
        setInfoModal({ title: "Guardian Required", description: "Guardian email is required for minors." });
        setMessage("Guardian email is required for minors.");
        return;
      }
      if (!editGuardianUserId) {
        setInfoModal({ title: "Guardian Required", description: "Guardian account must be linked for minors." });
        setMessage("Guardian account must be linked for minors.");
        return;
      }
    } else {
      if (!trimmedName || parts.length < 2) {
        setInfoModal({ title: "Invalid Name", description: "Adults must include first and second name." });
        setMessage("Adults must include first and second name.");
        return;
      }
      if (!editLocationId) {
        setInfoModal({ title: "Location Required", description: "Location is required for adults." });
        setMessage("Location is required for adults.");
        return;
      }
    }
    setSavingPlayer(true);
    const currentFullName = player.full_name?.trim() || player.display_name.trim();
    const nameHasChanged = currentFullName.toLowerCase() !== trimmedName.toLowerCase();
    const preferredDisplayName = parts[0] ?? trimmedName;
    const preferredDisplayNameIsUsed = players.some(
      (candidate) =>
        candidate.id !== player.id &&
        candidate.display_name.trim().toLowerCase() === preferredDisplayName.toLowerCase()
    );
    const displayName = nameHasChanged
      ? preferredDisplayNameIsUsed
        ? trimmedName
        : preferredDisplayName
      : player.display_name;
    const payload: Record<string, unknown> = {
      full_name: trimmedName,
      display_name: displayName,
      date_of_birth: editDateOfBirth || null,
      age_band: computedAgeBand,
      location_id: editLocationId || null,
      guardian_consent: isMinorBand ? editGuardianConsent : false,
      guardian_name: isMinorBand ? editGuardianName.trim() || null : null,
      guardian_email: isMinorBand ? (editGuardianEmail.trim() || null) : null,
      guardian_user_id: isMinorBand ? editGuardianUserId || null : null,
    };
    if (countryFieldsAvailable) {
      payload.nationality_name = editNationalityName.trim() || null;
      payload.country_code = editCountryCode.trim().toUpperCase() || null;
    }
    const { error } = await client.from("players").update(payload).eq("id", player.id);
    setSavingPlayer(false);
    if (error) {
      if (error.message.includes("players_display_name_lower_uniq")) {
        setMessage(null);
        setInfoModal({
          title: "Name already in use",
          description: "A player profile with this full name already exists. Check whether this is a duplicate profile before changing the name.",
        });
        return;
      }
      setMessage(`Failed to save player: ${error.message}`);
      return;
    }
    const contactRes = await client.from("player_private_contacts").upsert({
      player_id: player.id,
      phone_number: editPhoneNumber.trim() || null,
      phone_share_consent: Boolean(editPhoneConsent),
      source: "system_owner_profile_edit",
      updated_at: new Date().toISOString(),
    }, { onConflict: "player_id" });
    if (contactRes.error) {
      setMessage(`Player details saved, but the private contact number failed to update: ${contactRes.error.message}`);
      return;
    }
    setPlayer((prev) =>
      prev
        ? {
            ...prev,
            full_name: payload.full_name as string,
            display_name: payload.display_name as string,
            date_of_birth: (payload.date_of_birth as string | null) ?? null,
            age_band: payload.age_band as string,
            location_id: (payload.location_id as string | null) ?? null,
            nationality_name: (payload.nationality_name as string | null) ?? null,
            country_code: (payload.country_code as string | null) ?? null,
            phone_number: editPhoneNumber.trim() || null,
            phone_share_consent: Boolean(editPhoneConsent),
            guardian_consent: Boolean(payload.guardian_consent),
            guardian_name: (payload.guardian_name as string | null) ?? null,
            guardian_email: (payload.guardian_email as string | null) ?? null,
            guardian_user_id: (payload.guardian_user_id as string | null) ?? null,
          }
        : prev
    );
    setEditingPlayer(false);
    setMessage("Player profile updated.");
  };

  const onSaveDobQuick = async () => {
    const client = supabase;
    if (!client || !player || !admin.isSuper) return;
    if (!quickDobInput.trim()) {
      setInfoModal({ title: "Date of Birth Required", description: "Enter a date of birth before saving." });
      return;
    }
    const computedAgeBand = deriveAgeBandFromDob(quickDobInput || null);
    setSavingQuickDob(true);
    const payload: Record<string, string | null> = {
      date_of_birth: quickDobInput,
      age_band: computedAgeBand,
    };
    if (computedAgeBand !== "18_plus") {
      payload.avatar_url = null;
    }
    const { error } = await client.from("players").update(payload).eq("id", player.id);
    setSavingQuickDob(false);
    if (error) {
      setMessage(`Failed to update date of birth: ${error.message}`);
      return;
    }
    setPlayer((prev) =>
      prev
        ? {
            ...prev,
            date_of_birth: quickDobInput,
            age_band: computedAgeBand,
            avatar_url: computedAgeBand !== "18_plus" ? null : prev.avatar_url,
          }
        : prev
    );
    setEditDateOfBirth(quickDobInput);
    setMessage(null);
    setInfoModal({
      title: "Date of Birth Updated",
      description: "Player date of birth has been saved.",
    });
  };

  const onSaveOwnContact = async () => {
    const client = supabase;
    if (!client || !player || !canEditOwnContact) return;
    const { data: sessionRes } = await client.auth.getSession();
    const token = sessionRes.session?.access_token;
    if (!token) {
      setMessage("Session expired. Please sign in again.");
      return;
    }
    setSavingContact(true);
    const resp = await fetch("/api/player/contact", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        playerId: player.id,
        phoneNumber: editPhoneNumber.trim() || null,
        phoneShareConsent: Boolean(editPhoneConsent),
      }),
    });
    setSavingContact(false);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      setMessage(data?.error ?? "Failed to save contact settings.");
      return;
    }
    setPlayer((prev) =>
      prev
        ? {
            ...prev,
            phone_number: editPhoneNumber.trim() || null,
            phone_share_consent: Boolean(editPhoneConsent),
          }
        : prev
    );
    setInfoModal({
      title: "Contact preferences updated",
      description: "Your phone sharing preference has been saved.",
    });
  };

  const onRequestNationalityUpdate = async () => {
    const client = supabase;
    if (!client || !player || !canEditOwnContact) return;
    if (!editNationalityName.trim() && !editCountryCode.trim()) {
      setMessage("Add nationality or country code before submitting.");
      return;
    }
    const { data: sessionRes } = await client.auth.getSession();
    const token = sessionRes.session?.access_token;
    if (!token) {
      setMessage("Session expired. Please sign in again.");
      return;
    }
    setSavingNationalityRequest(true);
    const resp = await fetch("/api/player-update-requests", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        playerId: player.id,
        requestedNationalityName: editNationalityName.trim() || null,
        requestedCountryCode: editCountryCode.trim().toUpperCase() || null,
      }),
    });
    setSavingNationalityRequest(false);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      setMessage(data?.error ?? "Failed to submit nationality update request.");
      return;
    }
    setInfoModal({
      title: "Nationality update sent",
      description: "Your nationality / country update has been sent for league-officer approval.",
    });
  };

  const playerHasMatchHistory = async (playerId: string) => {
    const client = supabase;
    if (!client) return null;
    const { count, error } = await client
      .from("matches")
      .select("id", { count: "exact", head: true })
      .or(
        [
          `player1_id.eq.${playerId}`,
          `player2_id.eq.${playerId}`,
          `team1_player1_id.eq.${playerId}`,
          `team1_player2_id.eq.${playerId}`,
          `team2_player1_id.eq.${playerId}`,
          `team2_player2_id.eq.${playerId}`,
          `winner_player_id.eq.${playerId}`,
          `opening_break_player_id.eq.${playerId}`,
        ].join(",")
      );
    if (error) return null;
    return (count ?? 0) > 0;
  };

  const onDeletePlayerNow = async () => {
    const client = supabase;
    if (!client || !player || !admin.isSuper) return;
    setDeleteActionBusy("delete");

    const ownerLinked = await client
      .from("app_users")
      .select("id")
      .eq("linked_player_id", player.id)
      .eq("role", "owner")
      .maybeSingle();
    if (ownerLinked.data?.id) {
      setDeleteActionBusy(null);
      setDeleteChoiceOpen(false);
      setInfoModal({
        title: "Cannot Delete",
        description: "This profile is linked to the System Owner account and cannot be deleted.",
      });
      return;
    }

    const hasHistory = await playerHasMatchHistory(player.id);
    if (hasHistory === null) {
      setDeleteActionBusy(null);
      setDeleteChoiceOpen(false);
      setInfoModal({
        title: "Delete unavailable",
        description: "Could not verify player match history. Please try again.",
      });
      return;
    }
    if (hasHistory) {
      setDeleteActionBusy(null);
      setDeleteChoiceOpen(false);
      setInfoModal({
        title: "Cannot delete permanently",
        description: "This profile has match history. Use Archive profile to preserve stats.",
      });
      return;
    }

    const unlinkRes = await client.from("app_users").update({ linked_player_id: null }).eq("linked_player_id", player.id);
    if (unlinkRes.error) {
      setDeleteActionBusy(null);
      setMessage(`Failed to unlink account: ${unlinkRes.error.message}`);
      return;
    }
    const delRes = await client.from("players").delete().eq("id", player.id).select("id").maybeSingle();
    if (delRes.error) {
      setDeleteActionBusy(null);
      setMessage(`Failed to delete player: ${delRes.error.message}`);
      return;
    }
    if (!delRes.data) {
      setDeleteActionBusy(null);
      setMessage("Failed to delete player: no profile was deleted.");
      return;
    }
    setDeleteActionBusy(null);
    setDeleteChoiceOpen(false);
    setInfoModal({ title: "Profile Deleted", description: "Player profile deleted permanently." });
    setTimeout(() => {
      if (typeof window !== "undefined") window.location.href = "/players";
    }, 250);
  };

  const onArchivePlayerNow = async () => {
    const client = supabase;
    if (!client || !player || !admin.isSuper) return;
    setDeleteActionBusy("archive");
    const { data, error } = await client
      .from("players")
      .update({ is_archived: true })
      .eq("id", player.id)
      .select("id")
      .maybeSingle();
    if (error) {
      setDeleteActionBusy(null);
      setMessage(`Failed to archive player: ${error.message}`);
      return;
    }
    if (!data) {
      setDeleteActionBusy(null);
      setMessage("Failed to archive player: no profile was updated.");
      return;
    }
    setPlayer((prev) => (prev ? { ...prev, is_archived: true } : prev));
    setDeleteActionBusy(null);
    setDeleteChoiceOpen(false);
    setInfoModal({
      title: "Profile Archived",
      description: "Player profile archived successfully.",
    });
  };

  const onRequestDeleteProfile = async (deleteAllData: boolean) => {
    const client = supabase;
    if (!client || !player || !userId) return;
    if (pendingDeleteRequest) {
      setInfoModal({
        title: "Request Already Pending",
        description: `A deletion request is already pending (${new Date(pendingDeleteRequest.created_at).toLocaleString()}).`,
      });
      return;
    }
    const { data: reqData, error } = await client
      .from("player_deletion_requests")
      .insert({
        player_id: player.id,
        requester_user_id: userId,
        delete_all_data: deleteAllData,
        status: "pending",
      })
      .select("id,created_at,delete_all_data")
      .single();
    if (error) {
      setMessage(null);
      setInfoModal({
        title: "Unable to submit request",
        description: error.message,
      });
      return;
    }
    setPendingDeleteRequest((reqData as { id: string; created_at: string; delete_all_data?: boolean | null }) ?? null);
    setInfoModal({
      title: "Deletion Request Submitted",
      description: deleteAllData
        ? "Your profile deletion request has been sent to the System Owner for review, with personal-data deletion requested."
        : "Your profile deletion request has been sent to the System Owner for review.",
    });
  };

  const playerName = player?.full_name?.trim() ? player.full_name : player?.display_name ?? "Player";
  const playerAge = calculateAge(player?.date_of_birth ?? null);
  const playerDerivedAgeBand = deriveAgeBandFromDob(player?.date_of_birth ?? null);
  const compMap = useMemo(() => new Map(competitions.map((c) => [c.id, c])), [competitions]);
  const nameMap = useMemo(
    () => new Map(players.map((p) => [p.id, p.full_name?.trim() ? p.full_name : p.display_name])),
    [players]
  );
  const framesByMatch = useMemo(() => {
    const map = new Map<string, Frame[]>();
    for (const f of frames) {
      const prev = map.get(f.match_id) ?? [];
      prev.push(f);
      map.set(f.match_id, prev);
    }
    return map;
  }, [frames]);
  const isMinor = playerDerivedAgeBand !== "18_plus";
  const appUserById = useMemo(() => new Map(appUsers.map((u) => [u.id, u])), [appUsers]);
  const playerById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const guardianUser = player?.guardian_user_id ? appUserById.get(player.guardian_user_id) : null;
  const guardianLinkedPlayer = guardianUser?.linked_player_id ? playerById.get(guardianUser.linked_player_id) : null;
  const guardianProfileId = guardianLinkedPlayer?.id ?? null;
  const guardianLabel =
    guardianLinkedPlayer?.full_name?.trim() || guardianLinkedPlayer?.display_name || player?.guardian_name || null;
  const guardianContact = player?.guardian_email?.trim() || guardianUser?.email || null;
  const currentProfileLinkedUserId = useMemo(() => {
    if (!player?.id) return null;
    if (player.claimed_by) return player.claimed_by;
    const linkedUser = appUsers.find((u) => u.linked_player_id === player.id);
    return linkedUser?.id ?? null;
  }, [appUsers, player?.claimed_by, player?.id]);
  const childProfiles = useMemo(() => {
    if (!currentProfileLinkedUserId) return [] as Player[];
    return players.filter((p) => p.guardian_user_id === currentProfileLinkedUserId);
  }, [players, currentProfileLinkedUserId]);
  const canEditOwnContact = Boolean(userId && (player?.claimed_by === userId || currentProfileLinkedUserId === userId));
  const visiblePhone = admin.canManageLeague || canEditOwnContact
    ? player?.phone_number?.trim() || null
    : player?.phone_share_consent
      ? player?.phone_number?.trim() || null
      : null;
  const liveSnookerPlayers = useMemo(() => {
    const result = new Set<string>();
    const publishedSeasonIds = new Set(leagueSeasons.filter((season) => season.is_published).map((season) => season.id));
    const competitionById = new Map(competitions.map((competition) => [competition.id, competition]));
    const fixtureById = new Map(leagueFixtures.map((fixture) => [fixture.id, fixture]));
    const recentCutoff = Date.now() - LIVE_ACTIVITY_WINDOW_MS;
    players.forEach((entry) => {
      if (entry.claimed_by) result.add(entry.id);
    });
    leagueMembers.forEach((member) => {
      if (publishedSeasonIds.has(member.season_id)) result.add(member.player_id);
    });
    matches.forEach((match) => {
      const competition = competitionById.get(match.competition_id);
      if (!competition) return;
      const participantIds = [
        match.player1_id,
        match.player2_id,
        match.team1_player1_id,
        match.team1_player2_id,
        match.team2_player1_id,
        match.team2_player2_id,
      ].filter((value): value is string => Boolean(value));
      if (!competition.is_archived && !competition.is_completed) {
        participantIds.forEach((playerId) => result.add(playerId));
      }
      if (match.status === "complete" && match.updated_at && new Date(match.updated_at).getTime() >= recentCutoff) {
        participantIds.forEach((playerId) => result.add(playerId));
      }
    });
    leagueFrames.forEach((frame) => {
      const fixture = fixtureById.get(frame.fixture_id);
      if (!fixture || !fixture.fixture_date) return;
      const fixtureTime = new Date(`${fixture.fixture_date}T19:30:00`).getTime();
      if (Number.isNaN(fixtureTime) || fixtureTime < recentCutoff) return;
      [
        frame.home_player1_id,
        frame.home_player2_id,
        frame.away_player1_id,
        frame.away_player2_id,
      ]
        .filter((value): value is string => Boolean(value))
        .forEach((playerId) => result.add(playerId));
    });
    return result;
  }, [competitions, leagueFixtures, leagueFrames, leagueMembers, leagueSeasons, matches, players]);
  const publishedLeaguePlayerIds = useMemo(() => {
    const publishedSeasonIds = new Set(leagueSeasons.filter((season) => season.is_published).map((season) => season.id));
    const ids = new Set<string>();
    leagueMembers.forEach((member) => {
      if (publishedSeasonIds.has(member.season_id)) ids.add(member.player_id);
    });
    return ids;
  }, [leagueMembers, leagueSeasons]);
  const visibleSnookerRankingPlayers = useMemo(
    () => players.filter((entry) => publishedLeaguePlayerIds.has(entry.id) || liveSnookerPlayers.has(entry.id)),
    [players, publishedLeaguePlayerIds, liveSnookerPlayers]
  );
  const rankingCard = useMemo(() => {
    if (!player) return null;
    const bySnooker = [...visibleSnookerRankingPlayers].sort((a, b) => (b.rating_snooker ?? 1000) - (a.rating_snooker ?? 1000));
    const snookerIndex = bySnooker.findIndex((p) => p.id === player.id);
    return {
      snookerRank: snookerIndex >= 0 ? snookerIndex + 1 : null,
      snookerRating: player.rating_snooker ?? 1000,
      snookerPeak: player.peak_rating_snooker ?? 1000,
      snookerMatches: player.rated_matches_snooker ?? 0,
      totalPlayers: visibleSnookerRankingPlayers.length,
    };
  }, [player, visibleSnookerRankingPlayers]);
  const locationName = useMemo(
    () => (player?.location_id ? locations.find((l) => l.id === player.location_id)?.name ?? "Assigned club" : "No club assigned"),
    [locations, player?.location_id]
  );
  const nationalityFlag = useMemo(() => countryCodeToFlagEmoji(player?.country_code), [player?.country_code]);
  const eloLeaderboard = useMemo(
    () =>
      [...visibleSnookerRankingPlayers]
        .sort((a, b) => {
          const ratingDiff = Number(b.rating_snooker ?? 1000) - Number(a.rating_snooker ?? 1000);
          if (ratingDiff !== 0) return ratingDiff;
          return displayPlayerName(a).localeCompare(displayPlayerName(b));
        })
        .map((p, index) => ({
          id: p.id,
          rank: index + 1,
          name: displayPlayerName(p),
          rating: Math.round(Number(p.rating_snooker ?? 1000)),
          handicap: Number(p.snooker_handicap ?? 0),
        })),
    [visibleSnookerRankingPlayers]
  );
  const handicapExplain = useMemo(() => {
    const current = Number(player?.snooker_handicap ?? 0);
    if (current < 0) return `Published handicap after the latest review: this player gives ${Math.abs(current)} points start to a scratch (0) opponent.`;
    if (current > 0) return `Published handicap after the latest review: this player receives ${current} points start from a scratch (0) opponent.`;
    return "Published handicap after the latest review: this player is off scratch and neither gives nor receives points against a 0-handicap opponent.";
  }, [player?.snooker_handicap]);
  const baselineExplain = useMemo(() => {
    const start = Number(player?.snooker_handicap_base ?? 0);
    if (start < 0) return `Baseline handicap set before the season/review cycle: gives ${Math.abs(start)} start.`;
    if (start > 0) return `Baseline handicap set before the season/review cycle: receives ${start} start.`;
    return "Baseline handicap set before the season/review cycle: scratch.";
  }, [player?.snooker_handicap_base]);
  const eloHandicapGuideRows = useMemo(
    () => [
      { elo: "1160", handicap: "-32" },
      { elo: "1140", handicap: "-28" },
      { elo: "1120", handicap: "-24" },
      { elo: "1100", handicap: "-20" },
      { elo: "1080", handicap: "-16" },
      { elo: "1060", handicap: "-12" },
      { elo: "1040", handicap: "-8" },
      { elo: "1020", handicap: "-4" },
      { elo: "1000", handicap: "0" },
      { elo: "980", handicap: "+4" },
      { elo: "960", handicap: "+8" },
      { elo: "940", handicap: "+12" },
      { elo: "920", handicap: "+16" },
      { elo: "900", handicap: "+20" },
      { elo: "880", handicap: "+24" },
      { elo: "860", handicap: "+28" },
      { elo: "840", handicap: "+32" },
    ],
    []
  );
  const currentTargetHandicap = useMemo(
    () => targetHandicapFromElo(Number(player?.rating_snooker ?? 1000)),
    [player?.rating_snooker]
  );
  const currentTargetGap = useMemo(
    () => currentTargetHandicap - Number(player?.snooker_handicap ?? 0),
    [currentTargetHandicap, player?.snooker_handicap]
  );
  const isWalkoverMatch = (m: MatchRow) => {
    const rows = framesByMatch.get(m.id) ?? [];
    return rows.length > 0 && rows.every((f) => f.is_walkover_award);
  };
  const leagueFixtureById = useMemo(() => new Map(leagueFixtures.map((f) => [f.id, f])), [leagueFixtures]);
  const leagueTeamById = useMemo(() => new Map(leagueTeams.map((t) => [t.id, t.name])), [leagueTeams]);
  const currentLeagueSeasons = useMemo(() => {
    const activeSeasons = leagueSeasons.filter((season) => season.is_active && season.is_published);
    const rosterSeasonIds = new Set(leagueMembers.filter((member) => member.player_id === id).map((member) => member.season_id));
    const rosterSeasons = activeSeasons.filter((season) => rosterSeasonIds.has(season.id));
    if (rosterSeasons.length) return rosterSeasons;

    const playedSeasonIds = new Set(playerLeagueFrames.flatMap((frame) => {
      const fixture = leagueFixtureById.get(frame.fixture_id);
      return fixture?.status === "complete" && fixture.season_id ? [fixture.season_id] : [];
    }));
    return activeSeasons.filter((season) => playedSeasonIds.has(season.id));
  }, [id, leagueFixtureById, leagueMembers, leagueSeasons, playerLeagueFrames]);
  const currentLeagueSeasonIds = useMemo(() => new Set(currentLeagueSeasons.map((season) => season.id)), [currentLeagueSeasons]);
  const currentLeagueLabel = currentLeagueSeasons.map((season) => season.name).join(" / ");
  const playerNameById = useMemo(
    () => new Map(players.map((entry) => [entry.id, displayPlayerName(entry)])),
    [players]
  );
  const ratingTimeline = useMemo(
    () =>
      ratingHistory.map((entry) => {
        const opponentName = entry.opponent_player_id ? playerNameById.get(entry.opponent_player_id) ?? "Unknown opponent" : "-";
        const leagueMatch = entry.source_result_id.match(/^league_fixture:(.+):frame:(\d+)$/);
        const fixture = leagueMatch ? leagueFixtureById.get(leagueMatch[1]) ?? null : null;
        const frameNo = leagueMatch ? Number(leagueMatch[2]) : null;
        const fixtureLabel = fixture
          ? `${leagueTeamById.get(fixture.home_team_id) ?? "Home"} vs ${leagueTeamById.get(fixture.away_team_id) ?? "Away"}`
          : entry.notes?.trim() || entry.source_result_id;
        const sublabel =
          fixture && frameNo
            ? `Week ${fixture.week_no ?? "-"} · Frame ${frameNo} · ${fixture.fixture_date ? new Date(`${fixture.fixture_date}T12:00:00`).toLocaleDateString() : "Date TBC"}`
            : entry.created_at
              ? new Date(entry.created_at).toLocaleDateString()
              : "-";
        return {
          ...entry,
          seasonId: fixture?.season_id ?? null,
          opponentName,
          fixtureLabel,
          sublabel,
          resultLabel: entry.event_type === "result_win" ? "Win" : entry.event_type === "result_loss" ? "Loss" : "Draw",
        };
      }),
    [leagueFixtureById, leagueTeamById, playerNameById, ratingHistory]
  );
  const ratingSeasonOptions = useMemo(() => {
    const seasonIdsWithHistory = new Set(ratingTimeline.map((entry) => entry.seasonId).filter(Boolean));
    return leagueSeasons.filter((season) => seasonIdsWithHistory.has(season.id));
  }, [leagueSeasons, ratingTimeline]);
  const displayedRatingTimeline = useMemo(() => {
    if (ratingSeasonFilter === "career") return ratingTimeline;
    const selectedSeasonId = ratingSeasonFilter;
    if (!selectedSeasonId) return ratingTimeline;
    return ratingTimeline.filter((entry) => selectedSeasonId === "current" ? currentLeagueSeasonIds.has(entry.seasonId ?? "") : entry.seasonId === selectedSeasonId);
  }, [currentLeagueSeasonIds, ratingSeasonFilter, ratingTimeline]);
  const displayedHandicapHistory = useMemo(() => {
    if (ratingSeasonFilter === "career") return handicapHistory;
    const selectedSeasonId = ratingSeasonFilter;
    if (!selectedSeasonId) return handicapHistory;
    return handicapHistory.filter((entry) => selectedSeasonId === "current" ? currentLeagueSeasonIds.has(entry.season_id ?? "") : entry.season_id === selectedSeasonId);
  }, [currentLeagueSeasonIds, handicapHistory, ratingSeasonFilter]);
  const selectedRatingPeriodLabel = useMemo(() => {
    if (ratingSeasonFilter === "career") return "Complete career archive";
    if (ratingSeasonFilter === "current") return currentLeagueLabel || "Current season";
    return leagueSeasons.find((season) => season.id === ratingSeasonFilter)?.name ?? "Current season";
  }, [currentLeagueLabel, leagueSeasons, ratingSeasonFilter]);
  const ratingTrendPoints = useMemo(() => {
    const points = [...displayedRatingTimeline]
      .slice()
      .reverse()
      .map((entry, index) => ({
        index,
        value: Number(entry.rating_after ?? entry.rating_before ?? 1000),
        label: entry.sublabel,
        resultLabel: entry.resultLabel,
      }));
    return points;
  }, [displayedRatingTimeline]);
  const ratingTrendChart = useMemo(() => {
    if (ratingTrendPoints.length === 0) return null;
    const width = 520;
    const height = 160;
    const padX = 18;
    const padY = 16;
    const values = ratingTrendPoints.map((point) => point.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const spread = Math.max(1, max - min);
    const xStep = ratingTrendPoints.length === 1 ? 0 : (width - padX * 2) / (ratingTrendPoints.length - 1);
    const toX = (index: number) => padX + index * xStep;
    const toY = (value: number) => {
      if (spread === 0) return height / 2;
      return padY + ((max - value) / spread) * (height - padY * 2);
    };
    const path = ratingTrendPoints
      .map((point, index) => `${index === 0 ? "M" : "L"} ${toX(index).toFixed(2)} ${toY(point.value).toFixed(2)}`)
      .join(" ");
    const points = ratingTrendPoints.map((point, index) => ({
      ...point,
      x: toX(index),
      y: toY(point.value),
    }));
    return { width, height, min, max, path, points };
  }, [ratingTrendPoints]);
  const leagueRelevant = useMemo(
    () =>
      playerLeagueFrames.filter((s) => {
        const inHome = s.home_player1_id === id || s.home_player2_id === id;
        const inAway = s.away_player1_id === id || s.away_player2_id === id;
        if (!inHome && !inAway) return false;
        if (s.home_forfeit || s.away_forfeit) return false;
        return s.winner_side !== null;
      }),
    [playerLeagueFrames, id]
  );
  const relevant = useMemo(
    () =>
      matches.filter((m) => {
        if (m.status !== "complete") return false;
        if (isWalkoverMatch(m)) return false;
        if (!compMap.has(m.competition_id)) return false;
        if (m.match_mode === "singles") return m.player1_id === id || m.player2_id === id;
        return m.team1_player1_id === id || m.team1_player2_id === id || m.team2_player1_id === id || m.team2_player2_id === id;
      }),
    [matches, id, compMap]
  );

  const summary = useMemo(() => {
    let played = 0;
    let won = 0;
    let lost = 0;
    let framesFor = 0;
    let framesAgainst = 0;
    let snookerPlayed = 0;
    let snookerWon = 0;

    for (const m of relevant) {
      played += 1;
      const c = compMap.get(m.competition_id);
      const inTeam1 = m.team1_player1_id === id || m.team1_player2_id === id;
      const winnerIsTeam1 = m.winner_player_id === m.team1_player1_id || m.winner_player_id === m.team1_player2_id;
      const winnerIsTeam2 = m.winner_player_id === m.team2_player1_id || m.winner_player_id === m.team2_player2_id;
      const isWin = m.match_mode === "singles" ? m.winner_player_id === id : inTeam1 ? winnerIsTeam1 : winnerIsTeam2;
      if (isWin) won += 1;
      else lost += 1;
      if (c?.sport_type === "snooker") {
        snookerPlayed += 1;
        if (isWin) snookerWon += 1;
      }

      const ff = frames.filter((f) => f.match_id === m.id && !f.is_walkover_award);
      for (const f of ff) {
        if (m.match_mode === "singles") {
          if (f.winner_player_id === id) framesFor += 1;
          else framesAgainst += 1;
        } else {
          const frameTeam1 = f.winner_player_id === m.team1_player1_id || f.winner_player_id === m.team1_player2_id;
          const frameTeam2 = f.winner_player_id === m.team2_player1_id || f.winner_player_id === m.team2_player2_id;
          if ((inTeam1 && frameTeam1) || (!inTeam1 && frameTeam2)) framesFor += 1;
          if ((inTeam1 && frameTeam2) || (!inTeam1 && frameTeam1)) framesAgainst += 1;
        }
      }
    }

    return { played, won, lost, framesFor, framesAgainst, snookerPlayed, snookerWon };
  }, [relevant, compMap, frames, id]);
  const leagueSummary = useMemo(() => {
    let played = 0;
    let won = 0;
    let lost = 0;
    for (const s of leagueRelevant) {
      const inHome = s.home_player1_id === id || s.home_player2_id === id;
      played += 1;
      if ((inHome && s.winner_side === "home") || (!inHome && s.winner_side === "away")) won += 1;
      else lost += 1;
    }
    return {
      played,
      won,
      lost,
      framesFor: won,
      framesAgainst: lost,
      snookerPlayed: played,
      snookerWon: won,
    };
  }, [leagueRelevant, id]);
  const effectiveSummary = summary.played > 0 ? summary : leagueSummary;
  const currentSeasonLeagueRelevant = useMemo(
    () =>
      leagueRelevant.filter((frame) => {
        const fixture = leagueFixtureById.get(frame.fixture_id);
        return fixture?.status === "complete" && currentLeagueSeasonIds.has(fixture.season_id ?? "");
      }),
    [currentLeagueSeasonIds, leagueFixtureById, leagueRelevant]
  );
  const currentSeasonSummary = useMemo(() => {
    let won = 0;
    for (const frame of currentSeasonLeagueRelevant) {
      const inHome = frame.home_player1_id === id || frame.home_player2_id === id;
      if ((inHome && frame.winner_side === "home") || (!inHome && frame.winner_side === "away")) won += 1;
    }
    const played = currentSeasonLeagueRelevant.length;
    return {
      played,
      won,
      lost: played - won,
      framesFor: won,
      framesAgainst: played - won,
      snookerPlayed: played,
      snookerWon: won,
    };
  }, [currentSeasonLeagueRelevant, id]);
  const overviewSummary = currentLeagueSeasonIds.size ? currentSeasonSummary : effectiveSummary;

  const formGuide = useMemo(() => {
    const chars: string[] = [];
    const sorted = [...relevant].sort((a, b) => Date.parse(b.updated_at ?? "0") - Date.parse(a.updated_at ?? "0"));
    for (const m of sorted) {
      const ff = frames.filter((f) => f.match_id === m.id && !f.is_walkover_award);
      if (ff.length) {
        for (const f of ff) {
          if (m.match_mode === "singles") chars.push(f.winner_player_id === id ? "W" : "L");
          else {
            const inTeam1 = m.team1_player1_id === id || m.team1_player2_id === id;
            const frameTeam1 = f.winner_player_id === m.team1_player1_id || f.winner_player_id === m.team1_player2_id;
            const frameTeam2 = f.winner_player_id === m.team2_player1_id || f.winner_player_id === m.team2_player2_id;
            chars.push((inTeam1 ? frameTeam1 : frameTeam2) ? "W" : "L");
          }
          if (chars.length >= 10) return chars.join("");
        }
      } else {
        const inTeam1 = m.team1_player1_id === id || m.team1_player2_id === id;
        const winnerIsTeam1 = m.winner_player_id === m.team1_player1_id || m.winner_player_id === m.team1_player2_id;
        chars.push(m.match_mode === "singles" ? (m.winner_player_id === id ? "W" : "L") : (inTeam1 ? winnerIsTeam1 : !winnerIsTeam1) ? "W" : "L");
        if (chars.length >= 10) return chars.join("");
      }
    }
    return chars.length ? chars.join("") : "-";
  }, [relevant, frames, id]);
  const leagueFormGuide = useMemo(() => {
    const chars: string[] = [];
    const sorted = [...leagueRelevant].sort((a, b) => {
      const da = Date.parse(leagueFixtureById.get(a.fixture_id)?.fixture_date ?? "0");
      const db = Date.parse(leagueFixtureById.get(b.fixture_id)?.fixture_date ?? "0");
      return db - da;
    });
    for (const s of sorted) {
      const inHome = s.home_player1_id === id || s.home_player2_id === id;
      chars.push((inHome && s.winner_side === "home") || (!inHome && s.winner_side === "away") ? "W" : "L");
      if (chars.length >= 10) break;
    }
    return chars.length ? chars.join("") : "-";
  }, [leagueRelevant, leagueFixtureById, id]);
  const effectiveFormGuide = formGuide !== "-" ? formGuide : leagueFormGuide;
  const currentSeasonFormGuide = useMemo(() => {
    const chars = [...currentSeasonLeagueRelevant]
      .sort((a, b) => {
        const aDate = Date.parse(leagueFixtureById.get(a.fixture_id)?.fixture_date ?? "0");
        const bDate = Date.parse(leagueFixtureById.get(b.fixture_id)?.fixture_date ?? "0");
        return bDate - aDate;
      })
      .slice(0, 10)
      .map((frame) => {
        const inHome = frame.home_player1_id === id || frame.home_player2_id === id;
        return (inHome && frame.winner_side === "home") || (!inHome && frame.winner_side === "away") ? "W" : "L";
      });
    return chars.length ? chars.join("") : "-";
  }, [currentSeasonLeagueRelevant, id, leagueFixtureById]);
  const overviewFormGuide = currentLeagueSeasonIds.size ? currentSeasonFormGuide : effectiveFormGuide;
  const currentLeagueTeams = useMemo(() => {
    const names = new Set<string>();
    for (const member of leagueMembers) {
      if (member.player_id !== id) continue;
      if (!currentLeagueSeasonIds.has(member.season_id)) continue;
      const teamName = leagueTeamById.get(member.team_id);
      if (teamName) names.add(teamName);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [currentLeagueSeasonIds, leagueMembers, leagueTeamById, id]);
  const profileSummaryLine = useMemo(() => {
    const teamText = currentLeagueTeams.length ? currentLeagueTeams.join(", ") : "No active team linked yet";
    return `${locationName} · ${teamText}`;
  }, [currentLeagueTeams, locationName]);

  const opponents = useMemo(() => {
    const map = new Map<string, { played: number; won: number; lost: number }>();
    for (const m of relevant) {
      if (m.match_mode !== "singles") continue;
      const oppId = m.player1_id === id ? m.player2_id : m.player1_id;
      if (!oppId) continue;
      const row = map.get(oppId) ?? { played: 0, won: 0, lost: 0 };
      row.played += 1;
      if (m.winner_player_id === id) row.won += 1;
      else row.lost += 1;
      map.set(oppId, row);
    }
    return [...map.entries()]
      .map(([oppId, s]) => ({ opponentId: oppId, opponent: nameMap.get(oppId) ?? "Unknown", ...s }))
      .sort((a, b) => b.played - a.played || a.opponent.localeCompare(b.opponent));
  }, [relevant, id, nameMap]);
  const leagueOpponents = useMemo(() => {
    const map = new Map<string, { played: number; won: number; lost: number }>();
    for (const s of leagueRelevant) {
      if (s.slot_type !== "singles") continue;
      const inHome = s.home_player1_id === id || s.home_player2_id === id;
      const oppId = inHome ? s.away_player1_id : s.home_player1_id;
      if (!oppId) continue;
      const row = map.get(oppId) ?? { played: 0, won: 0, lost: 0 };
      row.played += 1;
      const isWin = (inHome && s.winner_side === "home") || (!inHome && s.winner_side === "away");
      if (isWin) row.won += 1;
      else row.lost += 1;
      map.set(oppId, row);
    }
    return [...map.entries()]
      .map(([oppId, s]) => ({ opponentId: oppId, opponent: nameMap.get(oppId) ?? "Unknown", ...s }))
      .sort((a, b) => b.played - a.played || a.opponent.localeCompare(b.opponent));
  }, [leagueRelevant, id, nameMap]);
  const effectiveOpponents = opponents.length > 0 ? opponents : leagueOpponents;
  const leagueHistory = useMemo(() => {
    const byFixture = new Map<
      string,
      {
        fixtureId: string;
        date: string | null;
        label: string;
        seasonId: string | null;
        wonFrames: number;
        lostFrames: number;
      }
    >();
    for (const s of leagueRelevant) {
      const fixture = leagueFixtureById.get(s.fixture_id);
      if (!fixture) continue;
      const homeTeam = leagueTeamById.get(fixture.home_team_id) ?? "Home";
      const awayTeam = leagueTeamById.get(fixture.away_team_id) ?? "Away";
      const inHome = s.home_player1_id === id || s.home_player2_id === id;
      const isWin = (inHome && s.winner_side === "home") || (!inHome && s.winner_side === "away");
      const row = byFixture.get(s.fixture_id) ?? {
        fixtureId: s.fixture_id,
        date: fixture.fixture_date,
        label: `Week ${fixture.week_no ?? "?"} · ${homeTeam} vs ${awayTeam}`,
        seasonId: fixture.season_id ?? null,
        wonFrames: 0,
        lostFrames: 0,
      };
      if (isWin) row.wonFrames += 1;
      else row.lostFrames += 1;
      byFixture.set(s.fixture_id, row);
    }
    return Array.from(byFixture.values())
      .map((r) => ({
        key: r.fixtureId,
        fixtureId: r.fixtureId,
        date: r.date,
        label: r.label,
        seasonId: r.seasonId,
        result: r.wonFrames >= r.lostFrames ? "W" as const : "L" as const,
      }))
      .sort((a, b) => Date.parse(b.date ?? "0") - Date.parse(a.date ?? "0"));
  }, [leagueRelevant, leagueFixtureById, leagueTeamById, id]);
  const competitionHistory = useMemo<RecentHistoryItem[]>(() => {
    return relevant
      .flatMap((m) => {
        const competition = compMap.get(m.competition_id);
        if (!competition) return [];
        const inTeam1 = m.team1_player1_id === id || m.team1_player2_id === id;
        const winnerIsTeam1 = m.winner_player_id === m.team1_player1_id || m.winner_player_id === m.team1_player2_id;
        const winnerIsTeam2 = m.winner_player_id === m.team2_player1_id || m.winner_player_id === m.team2_player2_id;
        const isWin = m.match_mode === "singles" ? m.winner_player_id === id : inTeam1 ? winnerIsTeam1 : winnerIsTeam2;
        const opponentLabel =
          m.match_mode === "singles"
            ? nameMap.get(m.player1_id === id ? (m.player2_id ?? "") : (m.player1_id ?? "")) ?? "Opponent"
            : [
                m.team1_player1_id,
                m.team1_player2_id,
                m.team2_player1_id,
                m.team2_player2_id,
              ]
                .filter((playerId) => Boolean(playerId) && playerId !== id)
                .map((playerId) => nameMap.get(playerId as string) ?? "Opponent")
                .join(" / ") || "Opponent";
        return [{
          key: `match-${m.id}`,
          kind: "competition_match",
          itemId: m.id,
          date: m.updated_at ?? null,
          label: `${competition.name} · ${opponentLabel}`,
          result: isWin ? "W" : "L",
          sublabel: competition.competition_format === "knockout" ? "Knockout competition" : "Competition match",
        } satisfies RecentHistoryItem];
      });
  }, [relevant, compMap, id, nameMap]);
  const recentHistory = useMemo<RecentHistoryItem[]>(
    () =>
      [
        ...leagueHistory.map((row) => ({
          ...row,
          kind: "league_fixture" as const,
          itemId: row.fixtureId,
          sublabel: "League fixture",
        })),
        ...competitionHistory,
      ].sort((a, b) => Date.parse(b.date ?? "0") - Date.parse(a.date ?? "0")),
    [competitionHistory, leagueHistory]
  );
  const displayedRecentHistory = useMemo(() => {
    if (historySeasonFilter === "career") return recentHistory;
    const selectedSeasonId = historySeasonFilter;
    if (!selectedSeasonId) return recentHistory;
    return recentHistory.filter((entry) => selectedSeasonId === "current" ? currentLeagueSeasonIds.has(entry.seasonId ?? "") : entry.seasonId === selectedSeasonId);
  }, [currentLeagueSeasonIds, historySeasonFilter, recentHistory]);
  const opponentFrameDetails = useMemo(() => {
    if (!opponentDetail) return [];
    return leagueRelevant
      .filter((s) => {
        if (s.slot_type !== "singles") return false;
        const inHome = s.home_player1_id === id || s.home_player2_id === id;
        const oppId = inHome ? s.away_player1_id : s.home_player1_id;
        return oppId === opponentDetail.opponentId;
      })
      .map((s) => {
        const fixture = leagueFixtureById.get(s.fixture_id);
        const inHome = s.home_player1_id === id || s.home_player2_id === id;
        const isWin = (inHome && s.winner_side === "home") || (!inHome && s.winner_side === "away");
        const myPts = inHome ? s.home_points_scored ?? null : s.away_points_scored ?? null;
        const oppPts = inHome ? s.away_points_scored ?? null : s.home_points_scored ?? null;
        return {
          key: `${s.fixture_id}-${s.slot_no}`,
          date: fixture?.fixture_date ?? null,
          frameLabel: `${s.slot_type === "doubles" ? "Doubles" : "Singles"} ${s.slot_no}`,
          scoreLabel: myPts !== null && oppPts !== null ? `${myPts}-${oppPts}` : "Score not recorded",
          result: isWin ? "W" : "L",
        };
      })
      .sort((a, b) => Date.parse(b.date ?? "0") - Date.parse(a.date ?? "0"));
  }, [opponentDetail, leagueRelevant, leagueFixtureById, leagueTeamById, id]);
  const historyFrameDetails = useMemo(() => {
    if (!historyDetail) return [];
    if (historyDetail.kind === "competition_match") {
      const selectedMatch = relevant.find((match) => match.id === historyDetail.itemId) ?? null;
      if (!selectedMatch) return [];
      return (framesByMatch.get(selectedMatch.id) ?? [])
        .filter((frame) => !frame.is_walkover_award)
        .map((frame, index) => {
          const isWin = frame.winner_player_id === id;
          return {
            key: `${selectedMatch.id}-${index + 1}`,
            slotLabel: `Frame ${index + 1}`,
            opponentName: selectedMatch.match_mode === "singles"
              ? nameMap.get(selectedMatch.player1_id === id ? (selectedMatch.player2_id ?? "") : (selectedMatch.player1_id ?? "")) ?? "Opponent"
              : "Competition frame",
            scoreLabel: "Approved result",
            myResult: isWin ? "W" : "L",
          };
        });
    }
    const selectedFixture = leagueFixtureById.get(historyDetail.itemId) ?? null;
    return playerLeagueFrames
      .filter((s) => {
        if (s.fixture_id !== historyDetail.itemId) return false;
        return s.home_player1_id === id || s.home_player2_id === id || s.away_player1_id === id || s.away_player2_id === id;
      })
      .sort((a, b) => a.slot_no - b.slot_no)
      .map((s) => {
        const inHome = s.home_player1_id === id || s.home_player2_id === id;
        const isMyFrame = inHome || s.away_player1_id === id || s.away_player2_id === id;
        const myResult = !isMyFrame ? "-" : (inHome ? (s.winner_side === "home" ? "W" : s.winner_side === "away" ? "L" : "-") : (s.winner_side === "away" ? "W" : s.winner_side === "home" ? "L" : "-"));
        const myPts = inHome ? s.home_points_scored ?? null : s.away_points_scored ?? null;
        const oppPts = inHome ? s.away_points_scored ?? null : s.home_points_scored ?? null;
        const opponentName =
          s.slot_type === "singles"
            ? (inHome ? (s.away_player1_id ? (nameMap.get(s.away_player1_id) ?? "Opponent") : "Opponent") : (s.home_player1_id ? (nameMap.get(s.home_player1_id) ?? "Opponent") : "Opponent"))
            : "Doubles";
        return {
          key: `${s.fixture_id}-${s.slot_no}-${s.slot_type}`,
          slotLabel: `${s.slot_type === "doubles" ? "Doubles" : "Singles"} ${s.slot_no}`,
          opponentName,
          scoreLabel: myPts !== null && oppPts !== null ? `${myPts}-${oppPts}` : "Score not recorded",
          myResult,
        };
      });
  }, [historyDetail, leagueFixtureById, playerLeagueFrames, nameMap, id, relevant, framesByMatch]);
  const historyMatchSummary = useMemo(() => {
    if (!historyDetail) return null;
    if (historyDetail.kind === "competition_match") {
      const match = relevant.find((row) => row.id === historyDetail.itemId);
      if (!match) return null;
      const competition = compMap.get(match.competition_id);
      const opponentLabel =
        match.match_mode === "singles"
          ? nameMap.get(match.player1_id === id ? (match.player2_id ?? "") : (match.player1_id ?? "")) ?? "Opponent"
          : [
              match.team1_player1_id,
              match.team1_player2_id,
              match.team2_player1_id,
              match.team2_player2_id,
            ]
              .filter((playerId) => Boolean(playerId) && playerId !== id)
              .map((playerId) => nameMap.get(playerId as string) ?? "Opponent")
              .join(" / ") || "Opponent";
      return {
        line: `${competition?.name ?? "Competition"} · ${opponentLabel}`,
        date: match.updated_at,
      };
    }
    const fixture = leagueFixtureById.get(historyDetail.itemId);
    if (!fixture) return null;
    const homeTeam = leagueTeamById.get(fixture.home_team_id) ?? "Home";
    const awayTeam = leagueTeamById.get(fixture.away_team_id) ?? "Away";
    const homePts = fixture.home_points ?? 0;
    const awayPts = fixture.away_points ?? 0;
    return {
      line: `${homeTeam} ${homePts} - ${awayPts} ${awayTeam}`,
      date: fixture.fixture_date,
    };
  }, [historyDetail, leagueFixtureById, leagueTeamById, relevant, compMap, nameMap, id]);
  const historyPlayerContribution = useMemo(() => {
    const won = historyFrameDetails.filter((r) => r.myResult === "W").length;
    const lost = historyFrameDetails.filter((r) => r.myResult === "L").length;
    const played = won + lost;
    return { played, won, lost };
  }, [historyFrameDetails]);

  return (
    <main className="min-h-screen bg-slate-100 p-6">
      <div className="mx-auto max-w-5xl space-y-4">
        <RequireAuth>
          <ScreenHeader
            title="Player Profile"
            eyebrow="Players"
            subtitle="Profile details and individual performance."
          />
          {loading ? <p className="rounded-xl border border-slate-200 bg-white p-4">Loading profile...</p> : null}
          <MessageModal message={message} onClose={() => setMessage(null)} />
          {pendingDeleteRequest ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
              Profile deletion request pending System Owner approval (submitted {new Date(pendingDeleteRequest.created_at).toLocaleString()}).
            </p>
          ) : null}

          {!loading ? (
            <>
              {player ? (
                <section ref={profileRef} className="rounded-[2rem] border border-cyan-200 bg-gradient-to-br from-white via-cyan-50 to-sky-50 p-5 shadow-sm">
                  <div className="flex flex-wrap items-start gap-5">
                    <div className="h-24 w-24 overflow-hidden rounded-full border-2 border-cyan-200 bg-slate-100 shadow-sm">
                      {player.avatar_url ? (
                        <img loading="lazy" decoding="async" src={player.avatar_url} alt={playerName} className="h-full w-full object-cover" />
                      ) : null}
                    </div>
                    <div className="min-w-[220px] flex-1">
                      <p className="text-3xl font-black tracking-tight text-slate-950">{playerName}</p>
                      <p className="mt-1 text-sm font-medium text-slate-600">{profileSummaryLine}</p>
                      {linkedEmail ? <p className="mt-2 text-base text-slate-700">{linkedEmail}</p> : null}
                      <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">
                        Current snooker league profile with live Elo ranking, reviewed handicap, and frame-by-frame performance.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full border border-slate-300 bg-white px-3 py-1 text-slate-700">
                          Age: <span className="font-semibold text-slate-900">{playerAge ?? "Not set"}</span>
                        </span>
                        <span className="rounded-full border border-teal-300 bg-white px-3 py-1 text-teal-800">
                          Current: <span className="font-semibold text-slate-900">{(player?.snooker_handicap ?? 0) > 0 ? `+${player?.snooker_handicap}` : (player?.snooker_handicap ?? 0)}</span>
                        </span>
                        <span className="rounded-full border border-slate-300 bg-white px-3 py-1 text-slate-700">
                          Baseline: <span className="font-semibold text-slate-900">{(player?.snooker_handicap_base ?? 0) > 0 ? `+${player?.snooker_handicap_base}` : (player?.snooker_handicap_base ?? 0)}</span>
                        </span>
                        <span className="rounded-full border border-indigo-300 bg-white px-3 py-1 text-indigo-800">
                          Elo: <span className="font-semibold text-slate-900">{Math.round(Number(player?.rating_snooker ?? 1000))}</span>
                        </span>
                        <span className="rounded-full border border-slate-300 bg-white px-3 py-1 text-slate-700">
                          Club: <span className="font-semibold text-slate-900">{locationName}</span>
                        </span>
                        {(player?.nationality_name || nationalityFlag) ? (
                          <span className="rounded-full border border-slate-300 bg-white px-3 py-1 text-slate-700">
                            Nationality: <span className="font-semibold text-slate-900">{nationalityFlag ? `${nationalityFlag} ` : ""}{player?.nationality_name ?? "Not set"}</span>
                          </span>
                        ) : null}
                        {isMinor ? (
                          <span className={`rounded-full border px-3 py-1 ${player.guardian_consent ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-amber-300 bg-amber-50 text-amber-800"}`}>
                            {player.guardian_consent ? "Guardian consent on file" : "Guardian consent pending"}
                          </span>
                        ) : null}
                      </div>
                      {(guardianLabel || guardianContact) ? (
                        <p className="mt-2 text-sm text-slate-600">
                          Guardian: {guardianLabel ?? "Name missing"}
                          {hasAdminPower ? ` · ${guardianContact ?? "Email missing"}` : ""}
                          {guardianProfileId ? (
                            <>
                              {" "}
                              ·{" "}
                              <Link href={`/players/${guardianProfileId}`} className="font-medium text-teal-700 underline">
                                View profile
                              </Link>
                            </>
                          ) : null}
                        </p>
                      ) : null}
                      {visiblePhone ? (
                        <p className="mt-1 text-sm text-slate-600">
                          Contact number: <span className="font-semibold text-slate-900">{visiblePhone}</span>
                          {player?.phone_share_consent ? " · Shared for match scheduling" : ""}
                        </p>
                      ) : null}
                      {admin.isSuper ? (
                        <p className="mt-1 text-sm text-slate-600">
                          Date of birth: {player?.date_of_birth ? new Date(`${player.date_of_birth}T12:00:00`).toLocaleDateString() : "Not set"}
                        </p>
                      ) : null}
                      {!isMinor ? (
                        <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) onUploadAvatar(file);
                            }}
                            disabled={uploading}
                          />
                          <span className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700">
                            {uploading ? "Uploading..." : "Upload profile photo"}
                          </span>
                        </label>
                      ) : (
                        <p className="mt-2 text-xs text-slate-500">Profile photos are disabled for minors.</p>
                      )}
                      {childProfiles.length > 0 ? (
                        <div className="mt-3 text-sm text-slate-600">
                          <p>Linked child profiles:</p>
                          <div className="mt-1 flex flex-wrap gap-2">
                            {childProfiles.map((c) => (
                              <Link
                                key={c.id}
                                href={`/players/${c.id}`}
                                className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-xs text-teal-700 underline"
                              >
                                {c.full_name?.trim() ? c.full_name : c.display_name}
                              </Link>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </section>
              ) : null}
              {player ? (
                <nav className="sticky top-2 z-20 rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-sm backdrop-blur" aria-label="Player profile sections">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {([
                      ["overview", "Overview"],
                      ["ratings", "Ratings & Handicap"],
                      ["history", "Match History"],
                      ...(canEditOwnContact ? [["competitions", "My Competitions"] as const] : []),
                      ["settings", "Profile Settings"],
                    ] as const).map(([view, label]) => (
                      <button
                        key={view}
                        type="button"
                        onClick={() => setActiveProfileView(view)}
                        className={`rounded-xl px-3 py-2 text-sm font-semibold transition ${
                          activeProfileView === view
                            ? "bg-slate-900 text-white shadow-sm"
                            : "bg-slate-50 text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </nav>
              ) : null}
              {activeProfileView === "competitions" && canEditOwnContact && userId ? <MyCompetitionFixtures key={userId} userId={userId} /> : null}
              {activeProfileView === "overview" && player && rankingCard ? (
                <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-2xl border border-cyan-200 bg-gradient-to-br from-cyan-50 to-white p-4 shadow-sm">
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-700">Current Elo</p>
                    <p className="mt-2 text-3xl font-black text-slate-950">{Math.round(rankingCard.snookerRating)}</p>
                    <p className="mt-1 text-sm font-medium text-slate-900">Live snooker rating after approved results.</p>
                    <p className="mt-2 text-xs text-slate-600">Peak {Math.round(rankingCard.snookerPeak)} · Rated matches {rankingCard.snookerMatches}</p>
                  </div>
                  <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-4 shadow-sm">
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-700">Rank</p>
                    <p className="mt-2 text-3xl font-black text-slate-950">{rankingCard.snookerRank ? `#${rankingCard.snookerRank}` : "—"}</p>
                    <p className="mt-1 text-sm font-medium text-slate-900">
                      {rankingCard.snookerRank
                        ? `Out of ${rankingCard.totalPlayers} published-league and live players.`
                        : "Current rank unavailable."}
                    </p>
                    <p className="mt-2 text-xs text-slate-600">Current position in the snooker ladder for published league players and other live players.</p>
                  </div>
                  <div className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50 to-white p-4 shadow-sm">
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-700">Published handicap</p>
                    <p className="mt-2 text-3xl font-black text-slate-950">{Number(player.snooker_handicap ?? 0) > 0 ? `+${player.snooker_handicap}` : (player.snooker_handicap ?? 0)}</p>
                    <p className="mt-1 text-sm font-medium text-slate-900">Live points-start figure after latest review.</p>
                    <p className="mt-2 text-xs text-slate-600">Baseline {Number(player.snooker_handicap_base ?? 0) > 0 ? `+${player.snooker_handicap_base}` : (player.snooker_handicap_base ?? 0)}</p>
                  </div>
                  <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm">
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-700">Frames Won %</p>
                    <p className="mt-2 text-3xl font-black text-slate-950">{overviewSummary.played ? `${pct(overviewSummary.won, overviewSummary.played)}%` : "—"}</p>
                    <p className="mt-1 text-sm font-medium text-slate-900">
                      {overviewSummary.played ? `${overviewSummary.won} wins from ${overviewSummary.played} recorded frames.` : "No recorded frames for this season."}
                    </p>
                    <p className="mt-2 text-xs text-slate-600">Current season form: {overviewFormGuide}</p>
                  </div>
                </section>
              ) : null}
              {activeProfileView === "ratings" && rankingCard ? (
                <section className="rounded-[2rem] border border-slate-200 bg-gradient-to-br from-white via-cyan-50/40 to-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-900">Ratings & Handicap</h2>
                      <p className="mt-1 text-sm text-slate-600">The current season stays clean while every previous trend remains available in the archive.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={ratingSeasonFilter}
                        onChange={(event) => setRatingSeasonFilter(event.target.value)}
                        className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
                        aria-label="Rating history period"
                      >
                        <option value="current">Current season</option>
                        {ratingSeasonOptions
                          .filter((season) => !currentLeagueSeasonIds.has(season.id))
                          .map((season) => (
                            <option key={season.id} value={season.id}>{season.name} (archive)</option>
                          ))}
                        <option value="career">Complete career archive</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => window.open(`/display/ranking/${id}`, "_blank", "noopener,noreferrer,width=900,height=600")}
                        className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                      >
                        Pop-out Card
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-950">
                    Viewing: <span className="font-semibold">{selectedRatingPeriodLabel}</span>. Resetting the live Elo or handicap does not delete these recorded movements.
                  </div>
                  <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <p className="font-semibold text-slate-900">How ranking is calculated</p>
                    <p className="mt-1">
                      Ratings use an Elo-style model. Every player has a live snooker rating. Before a frame starts, the system works out the expected result from both players&apos; current ratings. After an approved result, ratings move up or down.
                    </p>
                    <p className="mt-1">
                      If a higher-rated player beats a lower-rated player, the change is usually small because that result was expected. If a lower-rated player causes an upset, the change is larger. K-factor is higher for newer players and lower for experienced players, so new ratings settle faster than established ones.
                    </p>
                    <p className="mt-1">
                      Example 1: a 1080-rated player beats a 980-rated player. That is close to the expected result, so the winner may only gain a few points and the loser may only drop a few points.
                    </p>
                    <p className="mt-1">
                      Example 2: a 980-rated player beats a 1080-rated player. That is an upset, so the 980-rated player gains more points and the 1080-rated player loses more points.
                    </p>
                    <p className="mt-1">
                      Example 3: if two players are rated very closely, the result usually produces a balanced change in both directions because the frame was considered close to a 50/50 match.
                    </p>
                    <p className="mt-1">
                      BYE, walkover, no-show, and void outcomes are excluded from ratings. A nominated player is excluded for their frame, but their non-nominated opponent is rated.
                    </p>
                  </div>
                  <div className="mt-3 grid gap-3 xl:grid-cols-[0.9fr_1.1fr]">
                    <div className="rounded-xl border border-cyan-200 bg-gradient-to-br from-cyan-50 to-white p-4">
                      <p className="text-sm font-semibold text-slate-900">Current Elo</p>
                      <p className="mt-1 text-3xl font-black text-slate-950">{Math.round(rankingCard.snookerRating)}</p>
                      <p className="text-sm font-medium text-slate-900">
                        {rankingCard.snookerRank
                          ? `Rank #${rankingCard.snookerRank} of ${rankingCard.totalPlayers}`
                          : "Current rank unavailable"}
                      </p>
                      <p className="text-xs text-slate-500">Peak {Math.round(rankingCard.snookerPeak)} · Rated matches {rankingCard.snookerMatches}</p>
                      {ratingTrendChart ? (
                        <div className="mt-4 rounded-xl border border-cyan-200 bg-white p-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-700">Elo Trend</p>
                            <p className="text-[11px] text-slate-500">{ratingTrendChart.min} to {ratingTrendChart.max}</p>
                          </div>
                          <svg viewBox={`0 0 ${ratingTrendChart.width} ${ratingTrendChart.height}`} className="mt-3 h-36 w-full">
                            <defs>
                              <linearGradient id="eloTrendFill" x1="0" x2="0" y1="0" y2="1">
                                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.25" />
                                <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
                              </linearGradient>
                            </defs>
                            <line x1="18" y1={ratingTrendChart.height - 16} x2={ratingTrendChart.width - 18} y2={ratingTrendChart.height - 16} stroke="#cbd5e1" strokeDasharray="4 4" />
                            <line x1="18" y1="16" x2="18" y2={ratingTrendChart.height - 16} stroke="#e2e8f0" />
                            <path d={`${ratingTrendChart.path} L ${ratingTrendChart.points[ratingTrendChart.points.length - 1]?.x ?? 0} ${ratingTrendChart.height - 16} L ${ratingTrendChart.points[0]?.x ?? 0} ${ratingTrendChart.height - 16} Z`} fill="url(#eloTrendFill)" />
                            <path d={ratingTrendChart.path} fill="none" stroke="#0891b2" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                            {ratingTrendChart.points.map((point) => (
                              <g key={`${point.index}-${point.value}`}>
                                <circle cx={point.x} cy={point.y} r="4" fill="#0f172a" />
                                <title>{`${point.value} Elo · ${point.resultLabel} · ${point.label}`}</title>
                              </g>
                            ))}
                          </svg>
                          <p className="mt-2 text-[11px] text-slate-600">Left to right shows oldest to latest rated frame result. Hover the dots on desktop for the exact Elo after each result.</p>
                        </div>
                      ) : null}
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900">Live Elo and Handicap Table</p>
                        <p className="text-xs text-slate-500">All active players</p>
                      </div>
                      <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-slate-200">
                        <table className="min-w-full border-collapse text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                              <th className="px-3 py-2">#</th>
                              <th className="px-3 py-2">Player</th>
                              <th className="px-3 py-2">Elo</th>
                              <th className="px-3 py-2">Handicap</th>
                            </tr>
                          </thead>
                          <tbody>
                            {eloLeaderboard.map((row) => (
                              <tr
                                key={row.id}
                                className={`border-b border-slate-100 text-slate-800 last:border-b-0 ${row.id === player?.id ? "bg-cyan-50" : "bg-white"}`}
                              >
                                <td className="px-3 py-2 font-semibold">{row.rank}</td>
                                <td className="px-3 py-2">{row.name}</td>
                                <td className="px-3 py-2">{row.rating}</td>
                                <td className="px-3 py-2">{row.handicap > 0 ? `+${row.handicap}` : row.handicap}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}
              {activeProfileView === "overview" ? (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <button
                  type="button"
                  onClick={() => setShowPerformance((v) => !v)}
                  className="flex w-full items-center justify-between text-left"
                >
                  <h2 className="text-lg font-semibold text-slate-900">Performance Snapshot</h2>
                  <span className="text-sm text-slate-600">{showPerformance ? "Hide" : "Show"}</span>
                </button>
                {showPerformance ? (
                  <>
                    <p className="mt-2 text-sm font-semibold text-slate-700">
                      {[currentLeagueTeams.join(" / "), currentLeagueLabel || "Career summary"].filter(Boolean).join(" · ")}
                    </p>
                    {overviewSummary.played === 0 ? (
                      <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                        {currentLeagueLabel ? "No recorded frames in this division for the current season." : "No recorded frames in this summary."}
                      </p>
                    ) : <>
                    <div className="mt-3 grid gap-2 sm:grid-cols-5">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Frames Played</p>
                        <p className="text-xl font-semibold text-slate-900">{overviewSummary.played}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Win %</p>
                        <p className="text-xl font-semibold text-slate-900">{pct(overviewSummary.won, overviewSummary.played)}%</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Frames For</p>
                        <p className="text-xl font-semibold text-slate-900">{overviewSummary.framesFor}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Frames Against</p>
                        <p className="text-xl font-semibold text-slate-900">{overviewSummary.framesAgainst}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Snooker Match Wins</p>
                        <p className="text-xl font-semibold text-slate-900">{overviewSummary.snookerWon}/{overviewSummary.snookerPlayed}</p>
                      </div>
                    </div>
                    <p className="mt-2 text-sm text-slate-700">Recent form (last 10): {overviewFormGuide}</p>
                    </>}
                  </>
                ) : null}
              </section>
              ) : null}
              {activeProfileView === "ratings" ? (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <button
                  type="button"
                  onClick={() => setShowHandicap((v) => !v)}
                  className="flex w-full items-center justify-between text-left"
                >
                  <h2 className="text-lg font-semibold text-slate-900">Handicap</h2>
                  <span className="text-sm text-slate-600">{showHandicap ? "Hide" : "Show"}</span>
                </button>
                {showHandicap ? (
                  <div className="mt-3">
                    <div className="mb-3 rounded-xl border border-fuchsia-200 bg-fuchsia-50 p-3 text-xs leading-6 text-fuchsia-950">
                      <p className="font-semibold">How your handicap is adjusted</p>
                      <p className="mt-1">
                        Your snooker Elo rating updates after every valid competitive frame. Handicap is then reviewed from Elo by the league, rather than changing automatically after every win or loss.
                      </p>
                      <p className="mt-1">
                        Target handicap matches the original Elo seed formula: handicap = nearest multiple of 4 to (1000 - Elo) / 5. Each formal review brings the handicap directly into line with that target. For 2026/27, Premier reviews take place weekly for the first four fixture weeks, then every four weeks. No-show and void frames are excluded; only the nominated player is excluded from a nominated frame.
                      </p>
                      <p className="mt-1">
                        For the 2026/2027 Premier League, reviewed handicaps are used with a maximum playing start of 40 points. Division 1 remains scratch match play while Elo continues in the background.
                      </p>
                    </div>
                    <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-6 text-slate-700">
                      <p className="font-semibold text-slate-900">What your handicap means in points start</p>
                      <p className="mt-1">{handicapExplain}</p>
                      <p className="mt-1">{baselineExplain}</p>
                      <p className="mt-1">Elo suggestion: <span className="font-semibold text-slate-900">{formatSignedNumber(currentTargetHandicap)}</span>. Gap to published handicap: <span className="font-semibold text-slate-900">{formatSignedNumber(currentTargetGap)}</span>.</p>
                    </div>
                    <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                      <p className="font-semibold text-slate-900">2026/2027 division rules</p>
                      <p className="mt-1">
                        Premier League fixtures use reviewed handicaps with a maximum playing start of 40 points. Division 1 fixtures are played off scratch, although their results still build a private Elo history.
                      </p>
                    </div>
                    <div className="mb-3 rounded-xl border border-slate-200 bg-white p-3">
                      <p className="text-sm font-semibold text-slate-900">Elo to handicap guide</p>
                      <p className="mt-1 text-xs text-slate-600">
                        Reference points for the current conversion. Higher Elo means a stronger player and therefore a more negative handicap. Premier League starts cannot exceed 40 points.
                      </p>
                      <div className="mt-3 overflow-auto rounded-xl border border-slate-200">
                        <table className="min-w-full border-collapse text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                              <th className="px-3 py-2">Elo</th>
                              <th className="px-3 py-2">Handicap</th>
                            </tr>
                          </thead>
                          <tbody>
                            {eloHandicapGuideRows.map((row) => (
                              <tr key={row.elo} className="border-b border-slate-100 text-slate-800 last:border-b-0">
                                <td className="px-3 py-2">{row.elo}</td>
                                <td className="px-3 py-2 font-semibold">{row.handicap}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    <div className="mb-3 rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">Elo change history</p>
                          <p className="mt-1 text-xs text-slate-600">Frame-by-frame Elo movements, with opponent and the rating shift recorded for each rated result.</p>
                        </div>
                      </div>
                      {displayedRatingTimeline.length === 0 ? (
                        <p className="mt-3 text-sm text-slate-600">No Elo changes recorded yet.</p>
                      ) : (
                        <div className="mt-3 max-h-64 overflow-auto rounded-xl border border-slate-200">
                          <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                            <span className="col-span-2">Date</span>
                            <span className="col-span-2">Result</span>
                            <span className="col-span-2">Elo</span>
                            <span className="col-span-2">Delta</span>
                            <span className="col-span-4">Fixture / Opponent</span>
                          </div>
                          {displayedRatingTimeline.map((entry) => (
                            <div key={entry.id} className="grid grid-cols-12 border-b border-slate-100 px-3 py-2 text-xs text-slate-700 last:border-b-0">
                              <span className="col-span-2">{new Date(entry.created_at).toLocaleDateString()}</span>
                              <span className={`col-span-2 font-semibold ${entry.event_type === "result_win" ? "text-emerald-700" : entry.event_type === "result_loss" ? "text-rose-700" : "text-amber-700"}`}>
                                {entry.resultLabel}
                              </span>
                              <span className="col-span-2">{entry.rating_before}→{entry.rating_after}</span>
                              <span className={`col-span-2 font-semibold ${entry.rating_delta > 0 ? "text-emerald-700" : entry.rating_delta < 0 ? "text-rose-700" : "text-slate-700"}`}>
                                {formatSignedNumber(entry.rating_delta)}
                              </span>
                              <span className="col-span-4">
                                <span className="block font-medium text-slate-900">{entry.fixtureLabel}</span>
                                <span className="block text-slate-600">v {entry.opponentName} · {entry.sublabel}</span>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    {displayedHandicapHistory.length === 0 ? (
                      <p className="text-sm text-slate-600">No handicap changes recorded yet.</p>
                    ) : (
                      <div className="max-h-56 overflow-auto rounded-xl border border-slate-200">
                        <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                          <span className="col-span-2">Date</span>
                          <span className="col-span-2">Delta</span>
                          <span className="col-span-2">Handicap</span>
                          <span className="col-span-6">Fixture / Reason</span>
                        </div>
                        {displayedHandicapHistory.map((h) => {
                          const fixture = h.fixture_id ? leagueFixtures.find((f) => f.id === h.fixture_id) : null;
                          const homeTeam = fixture ? leagueTeams.find((t) => t.id === fixture.home_team_id)?.name ?? "Home" : null;
                          const awayTeam = fixture ? leagueTeams.find((t) => t.id === fixture.away_team_id)?.name ?? "Away" : null;
                          const fixtureSummary = fixture
                            ? `${homeTeam} ${fixture.home_points ?? 0}-${fixture.away_points ?? 0} ${awayTeam}`
                            : h.reason || "-";
                          return (
                            <div key={h.id} className="grid grid-cols-12 border-b border-slate-100 px-3 py-2 text-xs text-slate-700 last:border-b-0">
                              <span className="col-span-2">{new Date(h.created_at).toLocaleDateString()}</span>
                              <span className={`col-span-2 font-semibold ${h.delta > 0 ? "text-rose-700" : h.delta < 0 ? "text-emerald-700" : "text-slate-700"}`}>
                                {h.delta > 0 ? `+${h.delta}` : h.delta}
                              </span>
                              <span className="col-span-2">{h.previous_handicap}→{h.new_handicap}</span>
                              <span className="col-span-6">{fixtureSummary}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}
              </section>
              ) : null}
              {activeProfileView === "settings" ? (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <h2 className="text-lg font-semibold text-slate-900">Account & Profile Actions</h2>
                <div className="mb-3 mt-2 flex items-center justify-between gap-3">
                  <p className="text-slate-800">
                    Full name: <span className="font-medium text-slate-900">{player?.full_name ?? "Not set"}</span>
                  </p>
                  {hasAdminPower ? (
                    <div className="flex items-center gap-2">
                      {admin.isSuper ? (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmModal({
                              title: player?.is_archived ? "Restore Player" : "Archive Player",
                              description: player?.is_archived
                                ? "Are you sure you want to restore this player?"
                                : "Are you sure you want to archive this player?",
                              confirmLabel: player?.is_archived ? "Restore" : "Archive",
                              onConfirm: async () => {
                                await onArchiveToggle();
                                setConfirmModal(null);
                              },
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700"
                        >
                          {player?.is_archived ? "Restore" : "Archive"}
                        </button>
                      ) : null}
                      {admin.isSuper ? (
                        <button
                          type="button"
                          onClick={() => setDeleteChoiceOpen(true)}
                          className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1 text-sm text-rose-800"
                        >
                          Delete Profile
                        </button>
                      ) : null}
                      {admin.isSuper ? (
                        <button
                          type="button"
                          onClick={() => setEditingPlayer((v) => !v)}
                          className="rounded-lg border border-teal-300 bg-teal-50 px-3 py-1 text-sm text-teal-800"
                        >
                          {editingPlayer ? "Close Edit Player" : "Edit Player"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={onEditFullName}
                        disabled={savingName}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700 disabled:opacity-60"
                      >
                        {savingName ? "Saving..." : player?.full_name ? "Edit name" : "Add name"}
                      </button>
                      {linkedEmail ? (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmModal({
                              title: "Unlink Account",
                              description: "Remove the linked user account from this player profile? This keeps the player record, results, and stats, and only removes the account link.",
                              confirmLabel: "Unlink account",
                              tone: "danger",
                              onConfirm: async () => {
                                await onUnlinkAccount();
                                setConfirmModal(null);
                              },
                            })
                          }
                          className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1 text-sm text-rose-800"
                        >
                          Unlink account
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {admin.isSuper ? (
                  <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-900">Date of birth (System Owner)</p>
                    <p className="mt-1 text-xs text-slate-600">
                      Current: {player?.date_of_birth ? new Date(`${player.date_of_birth}T12:00:00`).toLocaleDateString() : "Not set"}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        type="date"
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        value={quickDobInput}
                        onChange={(e) => setQuickDobInput(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => void onSaveDobQuick()}
                        disabled={savingQuickDob}
                        className="rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-sm text-teal-800 disabled:opacity-60"
                      >
                        {savingQuickDob ? "Saving..." : "Save DOB"}
                      </button>
                    </div>
                  </div>
                ) : null}
                {admin.isSuper && editingPlayer ? (
                  <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-900">System Owner: Edit Player</p>
                    <p className="mt-1 text-xs text-slate-600">Date of birth is managed in the dedicated DOB editor above.</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-1">
                      <input
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        value={editFullName}
                        onChange={(e) => setEditFullName(e.target.value)}
                        placeholder="Full name (or nickname for minors)"
                      />
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <input
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        value={editNationalityName}
                        onChange={(e) => setEditNationalityName(e.target.value)}
                        placeholder="Nationality (optional)"
                        disabled={!countryFieldsAvailable}
                      />
                      <input
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm uppercase"
                        value={editCountryCode}
                        onChange={(e) => setEditCountryCode(e.target.value.slice(0, 2).toUpperCase())}
                        placeholder="Country code, e.g. GB"
                        disabled={!countryFieldsAvailable}
                      />
                    </div>
                    {!countryFieldsAvailable ? (
                      <p className="mt-2 text-xs text-amber-700">Nationality and flag fields will unlock once the latest database migration has been run.</p>
                    ) : null}
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <input
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        value={editPhoneNumber}
                        onChange={(e) => setEditPhoneNumber(e.target.value)}
                        placeholder="Phone number (optional)"
                      />
                      <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={editPhoneConsent}
                          onChange={(e) => setEditPhoneConsent(e.target.checked)}
                        />
                        Share for scheduling
                      </label>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <select
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        value={editLocationId}
                        onChange={(e) => setEditLocationId(e.target.value)}
                      >
                        <option value="">Select club</option>
                        {locations.map((location) => (
                          <option key={location.id} value={location.id}>
                            {location.name}
                          </option>
                        ))}
                      </select>
                      {editIsMinor ? (
                        <select
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          value={editGuardianUserId}
                          onChange={(e) => {
                            const nextUserId = e.target.value;
                            setEditGuardianUserId(nextUserId);
                            const nextUser = appUsers.find((u) => u.id === nextUserId) ?? null;
                            const linked = nextUser?.linked_player_id ? players.find((p) => p.id === nextUser.linked_player_id) : null;
                            const labelName = linked?.full_name?.trim() ? linked.full_name : linked?.display_name;
                            setEditGuardianName(labelName ?? "");
                            setEditGuardianEmail(nextUser?.email ?? "");
                          }}
                        >
                          <option value="">Select registered guardian</option>
                          {appUsers.map((u) => {
                            const linked = players.find((p) => p.id === u.linked_player_id);
                            const labelName = linked?.full_name?.trim() ? linked.full_name : linked?.display_name;
                            const label = labelName ? `${labelName} (${u.email ?? "no email"})` : u.email ?? u.id;
                            return (
                              <option key={u.id} value={u.id}>
                                {label}
                              </option>
                            );
                          })}
                        </select>
                      ) : null}
                    </div>
                    {editIsMinor ? (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <input
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          value={editGuardianName}
                          onChange={(e) => setEditGuardianName(e.target.value)}
                          placeholder="Guardian full name"
                        />
                        <input
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          value={editGuardianEmail}
                          onChange={(e) => setEditGuardianEmail(e.target.value)}
                          placeholder="Guardian email"
                          required={editIsMinor}
                          readOnly
                        />
                        <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                          <input
                            type="checkbox"
                            checked={editGuardianConsent}
                            onChange={(e) => setEditGuardianConsent(e.target.checked)}
                          />
                          Guardian consent confirmed
                        </label>
                      </div>
                    ) : null}
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={onSavePlayerEdits}
                        disabled={savingPlayer}
                        className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                      >
                        {savingPlayer ? "Saving..." : "Save Player"}
                      </button>
                    </div>
                  </div>
                ) : null}
                {canEditOwnContact && !admin.isSuper && player && !player.date_of_birth ? (
                  <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                    <p className="text-sm font-semibold">Date of birth still needed</p>
                    <p className="mt-1 text-xs">
                      Your profile does not currently have a date of birth saved. This is required before you can enter age-restricted competitions such as Over 50s or Over 60s.
                    </p>
                    <div className="mt-3">
                      <Link
                        href={`/auth/welcome?prompt=dob&returnTo=${encodeURIComponent(`/players/${player.id}`)}`}
                        className="inline-flex rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-medium text-amber-900"
                      >
                        Add date of birth now
                      </Link>
                    </div>
                  </div>
                ) : null}
                {canEditOwnContact ? (
                  <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-900">Contact Preferences</p>
                    <p className="mt-1 text-xs text-slate-600">
                      Add your best mobile number. Tick sharing if you want drawn opponents to use it to arrange matches. Your number is not shown on public fixture pages.
                    </p>
                    {!editPhoneNumber.trim() || !editPhoneConsent ? <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-950">
                      Playing in a competition? Your number is {!editPhoneNumber.trim() ? "not saved" : "currently private"}. To let a drawn opponent arrange a tie directly, add a number and choose “Share for scheduling”. Sharing is optional, but the published deadline still applies. If you keep your number private, arrange the tie through your captain or a league officer and keep a record of your attempts. The League Secretary will apply the competition rules on awarding frames if the tie remains unplayed; a private number alone does not decide the result.
                    </p> : null}
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <input
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        value={editPhoneNumber}
                        onChange={(e) => setEditPhoneNumber(e.target.value)}
                        placeholder="Phone number (optional)"
                      />
                      <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={editPhoneConsent}
                          onChange={(e) => setEditPhoneConsent(e.target.checked)}
                        />
                        Share for scheduling
                      </label>
                    </div>
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={onSaveOwnContact}
                        disabled={savingContact}
                        className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                      >
                        {savingContact ? "Saving..." : "Save contact settings"}
                      </button>
                    </div>
                  </div>
                ) : null}
                {canEditOwnContact && !admin.isSuper ? (
                  <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-900">Nationality / Flag</p>
                    <p className="mt-1 text-xs text-slate-600">
                      Submit a nationality update for league-officer approval. This can then appear on your player profile and live match screens.
                    </p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <input
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        value={editNationalityName}
                        onChange={(e) => setEditNationalityName(e.target.value)}
                        placeholder="Nationality"
                        disabled={!countryFieldsAvailable}
                      />
                      <input
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm uppercase"
                        value={editCountryCode}
                        onChange={(e) => setEditCountryCode(e.target.value.slice(0, 2).toUpperCase())}
                        placeholder="Country code, e.g. GB"
                        disabled={!countryFieldsAvailable}
                      />
                    </div>
                    {!countryFieldsAvailable ? (
                      <p className="mt-2 text-xs text-amber-700">Nationality requests will unlock once the latest database migration has been run.</p>
                    ) : null}
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={onRequestNationalityUpdate}
                        disabled={savingNationalityRequest || !countryFieldsAvailable}
                        className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                      >
                        {savingNationalityRequest ? "Submitting..." : "Request nationality update"}
                      </button>
                    </div>
                  </div>
                ) : null}
                <p className="text-xs text-slate-500">
                  The System Owner can assign or change the club here in Edit Player.
                </p>
                {!admin.isSuper && player?.claimed_by === userId ? (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmModal({
                          title: "Request Profile Deletion",
                          description:
                            "Submit a request to the System Owner to delete your player profile? If match history exists, the profile may be archived instead.",
                          confirmLabel: "Submit Request",
                          tone: "danger",
                          onConfirm: async () => {
                            setDeleteDataChoiceOpen(true);
                            setConfirmModal(null);
                          },
                        })
                      }
                      className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800"
                    >
                      Request Profile Deletion
                    </button>
                  </div>
                ) : null}
              </section>
              ) : null}

              {activeProfileView === "history" ? (
                <section className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 to-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-950">Match archive</h2>
                      <p className="mt-1 text-sm text-slate-600">Older seasons stay stored without making the everyday profile longer.</p>
                    </div>
                    <select
                      value={historySeasonFilter}
                      onChange={(event) => setHistorySeasonFilter(event.target.value)}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                      aria-label="Match history season"
                    >
                      <option value="current">Current season</option>
                      {leagueSeasons
                        .filter((season) => !currentLeagueSeasonIds.has(season.id))
                        .map((season) => (
                          <option key={season.id} value={season.id}>{season.name} (archive)</option>
                        ))}
                      <option value="career">Complete career archive</option>
                    </select>
                  </div>
                </section>
              ) : null}
              {activeProfileView === "history" ? (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <button
                  type="button"
                  onClick={() => setShowOpponents((v) => !v)}
                  className="flex w-full items-center justify-between text-left"
                >
                  <h2 className="text-xl font-semibold text-slate-900">Vs Opponents (Singles)</h2>
                  <span className="text-sm text-slate-600">{showOpponents ? "Hide" : "Show"}</span>
                </button>
                {showOpponents ? (
                  <>
                    {effectiveOpponents.length === 0 ? <p className="mt-2 text-slate-600">No singles head-to-head data yet.</p> : null}
                    <div className="mt-2 space-y-2">
                      {effectiveOpponents.map((o) => (
                        <div key={o.opponentId} className="rounded-lg border border-slate-200 px-3 py-2">
                          <button
                            type="button"
                            onClick={() => setOpponentDetail({ opponentId: o.opponentId, opponentName: o.opponent })}
                            className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-2 hover:text-teal-700"
                          >
                            {o.opponent}
                          </button>
                          <p className="text-slate-700">P {o.played} · W {o.won} · L {o.lost}</p>
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}
              </section>
              ) : null}
              {activeProfileView === "history" ? (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <button
                  type="button"
                  onClick={() => setShowHistory((v) => !v)}
                  className="flex w-full items-center justify-between text-left"
                >
                  <h2 className="text-xl font-semibold text-slate-900">Results Archive</h2>
                  <span className="text-sm text-slate-600">{showHistory ? "Hide" : "Show"}</span>
                </button>
                {showHistory ? (
                  <>
                    {displayedRecentHistory.length === 0 ? (
                      <p className="mt-2 text-slate-600">No completed history yet.</p>
                    ) : (
                      <div className="mt-2 max-h-[36rem] space-y-2 overflow-auto pr-1">
                        {displayedRecentHistory.map((h) => (
                          <button
                            key={h.key}
                            type="button"
                            onClick={() => setHistoryDetail({ kind: h.kind, itemId: h.itemId, title: h.label })}
                            className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left hover:border-slate-300 hover:bg-slate-50"
                          >
                            <div>
                              <p className="font-medium text-slate-900">{h.label}</p>
                              <p className="text-xs font-medium text-slate-600">{h.sublabel}</p>
                              <p className="text-xs text-slate-500">{h.date ? new Date(h.date).toLocaleDateString() : "Date not set"}</p>
                            </div>
                            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${h.result === "W" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                              {h.result}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                ) : null}
              </section>
              ) : null}
            </>
          ) : null}
        </RequireAuth>
        {opponentDetail ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <div className="w-[min(92vw,34rem)] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-slate-900">Vs {opponentDetail.opponentName}</h3>
                <button
                  type="button"
                  onClick={() => setOpponentDetail(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
                >
                  Close
                </button>
              </div>
              {opponentFrameDetails.length === 0 ? (
                <p className="mt-3 text-sm text-slate-600">No frame history found versus this opponent.</p>
              ) : (
                <div className="mt-3 max-h-[56vh] space-y-1.5 overflow-auto">
                  {opponentFrameDetails.map((row) => (
                    <div key={row.key} className="flex items-center justify-between rounded-lg border border-slate-200 px-2.5 py-2">
                      <div>
                        <p className="text-sm font-medium text-slate-900">{row.frameLabel}</p>
                        <p className="text-xs text-slate-500">{row.date ? new Date(row.date).toLocaleDateString() : "Date not set"}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-600">{row.scoreLabel}</p>
                        <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${row.result === "W" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                          {row.result}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
        {historyDetail ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <div className="w-[min(94vw,42rem)] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-slate-900">
                  {historyDetail.kind === "league_fixture" ? "Fixture Frame Details" : "Recent Match Details"}
                </h3>
                <button
                  type="button"
                  onClick={() => setHistoryDetail(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700"
                >
                  Close
                </button>
              </div>
              <p className="mt-1 text-sm text-slate-700">{historyDetail.title}</p>
              {historyMatchSummary ? (
                <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <p className="text-sm font-semibold text-slate-900">{historyMatchSummary.line}</p>
                  <p className="text-xs text-slate-500">
                    {historyMatchSummary.date ? new Date(historyMatchSummary.date).toLocaleDateString() : "Date not set"}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Your contribution: {historyPlayerContribution.played} frame(s) · W {historyPlayerContribution.won} · L {historyPlayerContribution.lost}
                  </p>
                </div>
              ) : null}
              {historyFrameDetails.length === 0 ? (
                <p className="mt-3 text-sm text-slate-600">No player frame details found for this fixture.</p>
              ) : (
                <div className="mt-3 max-h-[56vh] space-y-1.5 overflow-auto">
                  {historyFrameDetails.map((row) => (
                    <div key={row.key} className="flex items-center justify-between rounded-lg border border-slate-200 px-2.5 py-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{row.slotLabel}</p>
                        <p className="text-xs text-slate-500">vs {row.opponentName}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-600">{row.scoreLabel}</p>
                        <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${row.myResult === "W" ? "bg-emerald-100 text-emerald-800" : row.myResult === "L" ? "bg-rose-100 text-rose-800" : "bg-slate-100 text-slate-700"}`}>
                          {row.myResult === "W" ? "Frame won" : row.myResult === "L" ? "Frame lost" : "Not recorded"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
        <InfoModal
          open={Boolean(infoModal)}
          title={infoModal?.title ?? ""}
          description={infoModal?.description ?? ""}
          onClose={() => setInfoModal(null)}
        />
        <ConfirmModal
          open={Boolean(confirmModal)}
          title={confirmModal?.title ?? ""}
          description={confirmModal?.description ?? ""}
          confirmLabel={confirmModal?.confirmLabel ?? "Confirm"}
          tone={confirmModal?.tone ?? "default"}
          onCancel={() => setConfirmModal(null)}
          onConfirm={() => confirmModal?.onConfirm()}
        />
        <ConfirmModal
          open={deleteDataChoiceOpen}
          title="Delete Personal Data Too?"
          description="If selected, we will remove personal profile data where possible. If match history exists, match outcomes are retained for opponents and your profile will be anonymized and archived."
          confirmLabel="Yes, delete personal data"
          cancelLabel="No, keep match-linked data"
          onCancel={async () => {
            setDeleteDataChoiceOpen(false);
            await onRequestDeleteProfile(false);
          }}
          onConfirm={async () => {
            setDeleteDataChoiceOpen(false);
            await onRequestDeleteProfile(true);
          }}
        />
        {deleteChoiceOpen ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-lg">
              <h2 className="text-lg font-semibold text-slate-900">Delete Player Profile</h2>
              <p className="mt-2 text-sm text-slate-700">
                Choose how to remove this profile. Archiving keeps historical stats. Permanent delete removes the profile
                and unlinks any account.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteChoiceOpen(false)}
                  disabled={Boolean(deleteActionBusy)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onArchivePlayerNow}
                  disabled={Boolean(deleteActionBusy)}
                  className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                >
                  {deleteActionBusy === "archive" ? "Archiving..." : "Archive profile"}
                </button>
                <button
                  type="button"
                  onClick={onDeletePlayerNow}
                  disabled={Boolean(deleteActionBusy)}
                  className="rounded-lg bg-rose-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                >
                  {deleteActionBusy === "delete" ? "Deleting..." : "Delete permanently"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}
