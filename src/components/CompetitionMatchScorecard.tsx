"use client";

import { isHamiltonCompetitionName, usesHamiltonEloTargets } from "@/lib/public-competition-entry";
import { hamiltonWinner } from "@/lib/hamilton-handicap";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import ScorecardDraftNotice from "@/components/ScorecardDraftNotice";
import useScorecardDraft from "@/components/useScorecardDraft";
import ScreenHeader from "@/components/ScreenHeader";
import MessageModal from "@/components/MessageModal";
import InfoModal from "@/components/InfoModal";
import { playerWithHandicap } from "@/lib/knockout-fixtures";
import { competitionDeadlineLabel, usesFixedCompetitionHandicaps } from "@/lib/fixed-competition-handicaps";
import { supabase } from "@/lib/supabase";
import { isHodgeCup, scoreHodgeCup, type HodgeSide } from "@/lib/hodge-score";
import CompetitionScorecardLink from "@/components/CompetitionScorecardLink";
import type { AdminState } from "@/lib/admin-status-controller";

type MatchRow = {
  id: string;
  competition_id: string | null;
  status: "pending" | "in_progress" | "complete" | "bye";
  best_of: number;
  player1_id: string | null;
  player2_id: string | null;
  team1_player1_id: string | null;
  team1_player2_id: string | null;
  team2_player1_id: string | null;
  team2_player2_id: string | null;
  winner_player_id: string | null;
  round_no: number | null;
  match_no: number | null;
};

type CompetitionRow = {
  id: string;
  name: string;
  sport_type: string;
};

type MatchHandicap =
  | { ready: false; reason: string }
  | { ready: true; lockedAt: string; homeStart: number; awayStart: number; players: Array<{ id: string; handicap: number }> };

type PlayerRow = { id: string; display_name: string; full_name: string | null };

type SubmissionRow = {
  id: string;
  status: "pending" | "approved" | "rejected" | "needs_correction";
  created_at: string;
  rejection_reason: string | null;
};

const isAlberyCompetitionName = (name: string) =>
  name === "Albery Cup (Billiards 3-Man Team)" || name.startsWith("Albery Cup (Billiards 3-Man Team) - ");

const named = (p?: PlayerRow | null) => (p ? (p.full_name?.trim() ? p.full_name : p.display_name) : "TBC");

const scorecardDefaults = {
  hodgeBlackWinners: [null, null, null] as Array<HodgeSide | null>,
  winnerSide: "home" as "home" | "away",
  homeScore: "0",
  awayScore: "0",
  frameScores: [] as Array<{ home: string; away: string }>,
  alberyHomeP1: "",
  alberyHomeP2: "",
  alberyHomeP3: "",
  alberyAwayP1: "",
  alberyAwayP2: "",
  alberyAwayP3: "",
  leg1Home: "0",
  leg1Away: "0",
  leg2Home: "0",
  leg2Away: "0",
  leg3Home: "0",
  leg3Away: "0",
  breakEntries: [{ playerKey: "", value: "" }, { playerKey: "", value: "" }],
};

function openCompetitionDraft(match: MatchRow, slots: number, scope: string, sides?: { home: string[]; away: string[] }) {
  const entrants = sides
    ? [...sides.home, "|", ...sides.away]
    : [match.player1_id, match.team1_player1_id, match.team1_player2_id, "|",
       match.player2_id, match.team2_player1_id, match.team2_player2_id];
  return {
    key: `competition:${scope}:${match.id}:${slots}:${entrants.join(",")}`,
    initial: { ...scorecardDefaults, frameScores: Array.from({ length: slots }, () => ({ home: "", away: "" })) },
  };
}

export default function CompetitionMatchScorecard({
  requestedMatchId = "", guest = false, guestToken = "", admin,
}: { requestedMatchId?: string; guest?: boolean; guestToken?: string; admin: AdminState }) {
  const [declaredWinnerPlayerId, setDeclaredWinnerPlayerId] = useState("");
  const [scorecardSides, setScorecardSides] = useState<{ home: string[]; away: string[] } | null>(null);
  const [guestAccess, setGuestAccess] = useState<{ token: string } | { error: string } | null>(null);
  const [match, setMatch] = useState<MatchRow | null>(null);
  const matchId = match?.id ?? requestedMatchId;
  const [competition, setCompetition] = useState<CompetitionRow | null>(null);
  const [roundDeadline, setRoundDeadline] = useState("Round deadline to be confirmed");
  const [pointsTargets, setPointsTargets] = useState<{ matchId: string; home: number; away: number; homeHandicap: number; awayHandicap: number } | null>(null);
  const [fixedHandicap, setFixedHandicap] = useState<{ matchId: string; data: MatchHandicap } | null>(null);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [linkedPlayerId, setLinkedPlayerId] = useState<string | null>(null);
  const [latestSubmission, setLatestSubmission] = useState<SubmissionRow | null>(null);

  const [message, setMessage] = useState<string | null>(null);
  const [info, setInfo] = useState<{ title: string; description: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const { value, status: draftStatus, openDraft, updateDraft, clearDraft } = useScorecardDraft(scorecardDefaults);
  const { hodgeBlackWinners, winnerSide, homeScore, awayScore, frameScores, alberyHomeP1, alberyHomeP2, alberyHomeP3, alberyAwayP1, alberyAwayP2, alberyAwayP3, leg1Home, leg1Away, leg2Home, leg2Away, leg3Home, leg3Away, breakEntries } = value;

  function setDraftField<K extends keyof typeof scorecardDefaults>(field: K, next: typeof scorecardDefaults[K] |
    ((previous: typeof scorecardDefaults[K]) => typeof scorecardDefaults[K])) {
    updateDraft((previous) => ({ ...previous, [field]: typeof next === "function" ? next(previous[field]) : next }));
  }

  useEffect(() => {
    if (!guest) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const query = requestedMatchId ? `?matchId=${encodeURIComponent(requestedMatchId)}` : "";
        const response = await fetch(`/api/public/competition-scorecard${query}`, {
          headers: guestToken ? { Authorization: `Scorecard ${guestToken}` } : undefined,
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "The private scorecard could not be opened.");
        if (controller.signal.aborted) return;
        const matchRow = data.match as MatchRow;
        const competitionRow = data.competition as CompetitionRow;
        const slots = isHodgeCup(competitionRow.name) ? 6 : Math.max(1, matchRow.best_of || 1);
        setMatch(matchRow);
        setCompetition(competitionRow);
        setRoundDeadline(data.roundDeadline ?? "Round deadline to be confirmed");
        setPlayers(data.players ?? []);
        setScorecardSides(data.sides ?? null);
        const draft = openCompetitionDraft(matchRow, slots, "public", data.sides);
        openDraft(draft.key, draft.initial);
        if (data.pointsTargets) setPointsTargets({ matchId: matchRow.id, ...data.pointsTargets });
        if (data.handicap) setFixedHandicap({ matchId: matchRow.id, data: data.handicap });
        setGuestAccess({ token: guestToken });
      } catch (error) {
        if (!controller.signal.aborted) {
          setGuestAccess({ error: error instanceof Error ? error.message : "The private scorecard could not be opened." });
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [guest, guestToken, requestedMatchId, openDraft]);

  useEffect(() => {
    if (guest) return;
    const client = supabase;
    if (!client) {
      setMessage("Supabase is not configured.");
      return;
    }
    let active = true;
    const load = async () => {
      const [mRes, pRes] = await Promise.all([
        client
          .from("matches")
          .select(
            "id,competition_id,status,best_of,player1_id,player2_id,team1_player1_id,team1_player2_id,team2_player1_id,team2_player2_id,winner_player_id,round_no,match_no"
          )
          .eq("id", requestedMatchId)
          .maybeSingle(),
        client.from("players").select("id,display_name,full_name"),
      ]);
      if (!active) return;
      if (mRes.error || !mRes.data) {
        setMessage(mRes.error?.message ?? "Failed to load match.");
        return;
      }
      const matchRow = mRes.data as MatchRow;
      let slots = Math.max(1, Number(matchRow.best_of || 1));
      let sides: { home: string[]; away: string[] } | undefined;
      setPlayers((pRes.data ?? []) as PlayerRow[]);

      if (mRes.data.competition_id) {
        const cRes = await client.from("competitions").select("id,name,sport_type").eq("id", mRes.data.competition_id).maybeSingle();
        if (!active) return;
        if (cRes.data) {
          setCompetition(cRes.data as CompetitionRow);
          if (isHodgeCup(cRes.data.name)) slots = 6;
          const response = await fetch(`/api/public/competition-scorecard?matchId=${encodeURIComponent(requestedMatchId)}`, { cache: "no-store" })
            .catch(() => null);
          const data = response?.ok ? await response.json().catch(() => null) : null;
          if (!active) return;
          if (data?.roundDeadline) setRoundDeadline(data.roundDeadline);
          if (isHodgeCup(cRes.data.name) || isAlberyCompetitionName(cRes.data.name) || usesHamiltonEloTargets(cRes.data.name)) {
            if (data?.pointsTargets) setPointsTargets({ matchId: matchRow.id, ...data.pointsTargets });
            sides = data?.sides ?? undefined;
            setScorecardSides(sides ?? null);
          }

        }
      }

      const draft = openCompetitionDraft(matchRow, slots, admin.userId ?? "signed-out", sides);
      openDraft(admin.userId ? draft.key : null, draft.initial);
      setMatch(matchRow);

      if (admin.userId) {
        const appRes = await client.from("app_users").select("linked_player_id").eq("id", admin.userId).maybeSingle();
        if (!active) return;
        setLinkedPlayerId((appRes.data?.linked_player_id as string | null) ?? null);
      }

      const sRes = await client
        .from("competition_result_submissions")
        .select("id,status,created_at,rejection_reason")
        .eq("match_id", requestedMatchId)
        .order("created_at", { ascending: false })
        .limit(1);
      if (!active) return;
      if (!sRes.error) setLatestSubmission(((sRes.data ?? [])[0] as SubmissionRow | undefined) ?? null);
    };
    void load();
    return () => {
      active = false;
    };
  }, [requestedMatchId, admin.userId, guest, openDraft]);

  const expectsPointsTargets = usesHamiltonEloTargets(competition?.name ?? "");
  const targets = pointsTargets?.matchId === matchId ? pointsTargets : null;
  const usesFixedHandicap = usesFixedCompetitionHandicaps(competition?.name);
  const handicap = fixedHandicap?.matchId === matchId ? fixedHandicap.data : null;
  useEffect(() => {
    if (guest || !usesFixedHandicap || !admin.userId) return;
    const controller = new AbortController();
    const loadHandicap = async () => {
      try {
        const session = await supabase?.auth.getSession();
        const token = session?.data.session?.access_token;
        if (!token) throw new Error("Sign in again to see the competition handicap.");
        const response = await fetch(`/api/competition/match-handicaps?matchId=${encodeURIComponent(matchId)}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
        });
        const result = await response.json() as { handicap?: MatchHandicap; error?: string };
        if (!response.ok || !result.handicap) throw new Error(result.error ?? "The fixed handicaps could not be loaded.");
        if (!controller.signal.aborted) setFixedHandicap({ matchId, data: result.handicap });
      } catch (error) {
        if (!controller.signal.aborted) setFixedHandicap({ matchId, data: {
          ready: false, reason: error instanceof Error ? error.message : "The fixed handicaps could not be loaded.",
        } });
      }
    };
    void loadHandicap();
    return () => controller.abort();
  }, [matchId, usesFixedHandicap, admin.userId, guest]);

  const playerById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const isHodge = isHodgeCup(competition?.name);
  const isAlbery = Boolean(competition && isAlberyCompetitionName(competition.name));
  const isHamilton = isHamiltonCompetitionName(competition?.name ?? "");
  const isLocked = match?.status === "complete" || match?.status === "bye";
  const participants = useMemo(
    () =>
      scorecardSides ? new Set([...scorecardSides.home, ...scorecardSides.away]) : new Set(
        [
          match?.player1_id,
          match?.player2_id,
          match?.team1_player1_id,
          match?.team1_player2_id,
          match?.team2_player1_id,
          match?.team2_player2_id,
        ].filter(Boolean) as string[]
      ),
    [match, scorecardSides]
  );
  const canSubmit = Boolean((guestAccess && "token" in guestAccess) || admin.canManageLeague || (linkedPlayerId && participants.has(linkedPlayerId)));
  const fixedById = new Map(handicap?.ready ? handicap.players.map(({ id, handicap: value }) => [id, value]) : []);
  const playerLabel = (id: string | null | undefined) =>
    playerWithHandicap(named(playerById.get(id ?? "")), id
      ? fixedById.get(id) ?? (targets && id === match?.player1_id ? targets.homeHandicap
        : targets && id === match?.player2_id ? targets.awayHandicap : undefined)
      : undefined);
  const scorecardSideLabel = (side: "home" | "away") => scorecardSides?.[side].map(playerLabel).join(" & ");
  const homeLabel = scorecardSideLabel("home") || (
    match?.team1_player1_id || match?.team1_player2_id
      ? `${playerLabel(match?.team1_player1_id)} & ${playerLabel(match?.team1_player2_id)}`
      : playerLabel(match?.player1_id));
  const awayLabel = scorecardSideLabel("away") || (
    match?.team2_player1_id || match?.team2_player2_id
      ? `${playerLabel(match?.team2_player1_id)} & ${playerLabel(match?.team2_player2_id)}`
      : playerLabel(match?.player2_id));
  const breakPlayerOptions = useMemo(() => {
    const opts: Array<{ key: string; label: string; playerId: string | null; enteredName: string | null }> = [];
    const pushPlayer = (id: string | null | undefined) => {
      if (!id) return;
      const label = named(playerById.get(id));
      if (!opts.some((o) => o.key === `id:${id}`)) opts.push({ key: `id:${id}`, label, playerId: id, enteredName: null });
    };
    scorecardSides?.home.forEach(pushPlayer);
    scorecardSides?.away.forEach(pushPlayer);
    pushPlayer(match?.player1_id);
    pushPlayer(match?.player2_id);
    pushPlayer(match?.team1_player1_id);
    pushPlayer(match?.team1_player2_id);
    pushPlayer(match?.team2_player1_id);
    pushPlayer(match?.team2_player2_id);
    const pushName = (name: string) => {
      const n = name.trim();
      if (!n) return;
      if (!opts.some((o) => o.key === `name:${n.toLowerCase()}`)) {
        opts.push({ key: `name:${n.toLowerCase()}`, label: n, playerId: null, enteredName: n });
      }
    };
    [alberyHomeP1, alberyHomeP2, alberyHomeP3, alberyAwayP1, alberyAwayP2, alberyAwayP3].forEach(pushName);
    return opts;
  }, [
    scorecardSides,
    match?.player1_id,
    match?.player2_id,
    match?.team1_player1_id,
    match?.team1_player2_id,
    match?.team2_player1_id,
    match?.team2_player2_id,
    playerById,
    alberyHomeP1,
    alberyHomeP2,
    alberyHomeP3,
    alberyAwayP1,
    alberyAwayP2,
    alberyAwayP3,
  ]);

  const mappedBreakEntries = breakEntries
    .map((b) => {
      const v = Number(b.value);
      if (!b.playerKey || !Number.isFinite(v) || String(b.value).trim() === "") return null;
      const hit = breakPlayerOptions.find((o) => o.key === b.playerKey);
      if (!hit) return null;
      return { player_id: hit.playerId, entered_player_name: hit.enteredName, break_value: v };
    })
    .filter(Boolean) as Array<{ player_id: string | null; entered_player_name: string | null; break_value: number }>;

  const submitStandard = async (e: FormEvent) => {
    e.preventDefault();
    if (!match) return;
    if (usesFixedHandicap && !handicap?.ready) return setMessage(handicap?.reason ?? "Wait for the fixed handicaps to load.");
    if (!canSubmit) {
      setMessage("Only match participants or league officers can submit this result.");
      return;
    }
    const frames = frameScores.flatMap(({ home, away }, index) => {
      if (!home.trim() && !away.trim()) return [];
      return [{ frameNo: index + 1, home: home.trim() ? Number(home) : NaN, away: away.trim() ? Number(away) : NaN }];
    });
    let reportedWinner = winnerSide;
    if (isHamilton) {
      const h = Number(homeScore);
      const a = Number(awayScore);
      if (!homeScore.trim() || !awayScore.trim() || !Number.isSafeInteger(h) || !Number.isSafeInteger(a) || h < 0 || a < 0) {
        return setMessage("Enter valid scores for both players.");
      }
      if (expectsPointsTargets) {
        if (!targets) return setMessage("The Hamilton Cup points targets are unavailable. Check with the League Secretary before playing.");
        const outcome = hamiltonWinner(h, a, targets);
        if ("error" in outcome) return setMessage(outcome.error ?? "Check the final points.");
        reportedWinner = outcome.winnerSide;
      }
    } else if (isHodge) {
      if (frames.some(({ frameNo }, index) => frameNo !== index + 1)) {
        return setMessage("Enter the Hodge Cup frames in order without gaps.");
      }
      const points = scoreHodgeCup(frames, hodgeBlackWinners);
      if ("error" in points) return setMessage(points.error ?? "Check the Hodge frame scores.");
    } else {
      const played = frames.map(({ frameNo, home, away }) => ({ frameNo, h: home, a: away }));
      if (!played.length || played.some(({ frameNo, h, a }, index) =>
        frameNo !== index + 1 || !Number.isSafeInteger(h) || !Number.isSafeInteger(a)
      )) return setMessage("Enter both scores for each frame in order.");
      let homeWins = 0;
      let awayWins = 0;
      const winsNeeded = Math.floor(Math.max(1, match.best_of) / 2) + 1;
      for (const p of played) {
        if (p.h < 0 || p.a < 0) return setMessage("Frame scores cannot be negative.");
        if (p.h === p.a) return setMessage("Frame scores cannot be tied.");
        if (homeWins === winsNeeded || awayWins === winsNeeded) {
          return setMessage("The match was already won. Remove scores entered after the deciding frame.");
        }
        if (p.h > p.a) homeWins += 1;
        else awayWins += 1;
      }
      const winnerWins = Math.max(homeWins, awayWins);
      const loserWins = Math.min(homeWins, awayWins);
      if (winnerWins !== winsNeeded || loserWins >= winsNeeded) {
        return setMessage(`Frame results must finish ${winsNeeded}-x or x-${winsNeeded}.`);
      }
    }

    await submitPayload({
      matchId,
      mode: "standard",
      winnerSide: reportedWinner,
      homeScore: Number(homeScore),
      awayScore: Number(awayScore),
      frameResults: isHamilton ? undefined : frames,
      ...(isHodge ? { hodgeBlackWinners } : {}),
      breakEntries: mappedBreakEntries,
    });
  };

  const submitAlbery = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) {
      setMessage("Only match participants or league officers can submit this result.");
      return;
    }
    const vals = [leg1Home, leg1Away, leg2Home, leg2Away, leg3Home, leg3Away].map((v) => Number(v));
    if (vals.some((v) => !Number.isFinite(v) || v < 0)) return setMessage("Enter valid Albery scores.");
    const l1h = Number(leg1Home);
    const l1a = Number(leg1Away);
    const l2h = Number(leg2Home);
    const l2a = Number(leg2Away);
    const l3h = Number(leg3Home);
    const l3a = Number(leg3Away);
    if (l1h === l1a || l2h === l2a || l3h === l3a) return setMessage("Albery legs cannot be tied.");
    if (Math.max(l1h, l1a) < 100 || Math.max(l2h, l2a) < 200 || Math.max(l3h, l3a) < 300) {
      return setMessage("Leg thresholds must reach 100, 200 and 300.");
    }
    const inferredWinner: "home" | "away" = l3h > l3a ? "home" : "away";
    if (inferredWinner !== winnerSide) return setMessage("Winner side must match the final 300-point leg.");
    const names = [alberyHomeP1, alberyHomeP2, alberyHomeP3, alberyAwayP1, alberyAwayP2, alberyAwayP3].map((v) => v.trim());
    if (names.some((n) => !n)) return setMessage("Enter all six player names.");

    await submitPayload({
      matchId,
      mode: "albery",
      winnerSide,
      breakEntries: mappedBreakEntries,
      albery: {
        homePlayers: [alberyHomeP1.trim(), alberyHomeP2.trim(), alberyHomeP3.trim()],
        awayPlayers: [alberyAwayP1.trim(), alberyAwayP2.trim(), alberyAwayP3.trim()],
        leg1: { home: l1h, away: l1a },
        leg2: { home: l2h, away: l2a },
        leg3: { home: l3h, away: l3a },
      },
    });
  };

  const submitPayload = async (payload: Record<string, unknown>) => {
    if (guest && !declaredWinnerPlayerId) return setMessage("Select your name before submitting the result.");
    let authorization: string | undefined;
    if (guestAccess && "token" in guestAccess) {
      if (guestAccess.token) authorization = `Scorecard ${guestAccess.token}`;
    } else {
      const session = await supabase?.auth.getSession();
      const token = session?.data.session?.access_token;
      if (!token) return setMessage("Session expired. Please sign in again.");
      authorization = `Bearer ${token}`;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/competition/submit-result", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authorization ? { Authorization: authorization } : {}),
        },
        body: JSON.stringify({ ...payload, ...(guest ? { declaredWinnerPlayerId } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaving(false);
        return setMessage(data?.error ?? "Failed to submit result.");
      }
      clearDraft();
      setSaving(false);
      setInfo({
        title: "Result Submitted",
        description: "Your result has been sent to the league officers for approval.",
      });
      setLatestSubmission({ id: "latest", status: "pending", created_at: new Date().toISOString(), rejection_reason: null });
    } catch {
      setSaving(false);
      setMessage("Network error while submitting result.");
    }
  };

  if (guest && (!guestAccess || "error" in guestAccess)) {
    return (
      <main className="min-h-screen bg-slate-100 p-5">
        <section className="mx-auto max-w-xl rounded-2xl bg-white p-5">
          <h1 className="text-xl font-bold">Competition scorecard</h1>
          <p className="mt-2 text-slate-700" role={guestAccess ? "alert" : "status"}>
            {guestAccess ? guestAccess.error : "Loading the scorecard…"}
          </p>
          {guestAccess ? <a href="/competition-scorecard" className="mt-3 inline-block font-semibold text-teal-800 underline">Choose a competition and fixture</a> : null}
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100 p-6">
      <div className="mx-auto max-w-4xl space-y-4">
          {guest ? (
            <header className="rounded-2xl bg-slate-900 p-5 text-white">
              <p className="text-sm font-semibold text-teal-200">Rack &amp; Frame</p>
              <h1 className="text-2xl font-bold">Competition scorecard</h1>
              <p className="mt-1 text-sm text-slate-200">The winner, or one player from the winning side, submits the result for league officer approval.</p>
            </header>
          ) : <ScreenHeader title="Match Result Entry" eyebrow="Competition Match" subtitle="Submit the result for league-officer approval." />}
          {match && canSubmit && !isLocked && latestSubmission?.status !== "pending" ? <ScorecardDraftNotice status={draftStatus} /> : null}
          <MessageModal message={message} onClose={() => setMessage(null)} />
          <InfoModal open={Boolean(info)} title={info?.title ?? ""} description={info?.description ?? ""} onClose={() => setInfo(null)} />
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-lg font-semibold text-slate-900">{competition?.name ?? "Competition"}</p>
            <p className="text-sm text-slate-600">
              Round {match?.round_no ?? 1} · Match {match?.match_no ?? 1}
            </p>
            <p className="mt-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm font-bold text-teal-950">{roundDeadline}</p>
            <p className="mt-2 text-sm text-slate-700">{homeLabel} vs {awayLabel}</p>
            {usesFixedHandicap ? <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-950">
              <p className="font-semibold">Fixed competition handicaps</p>
              {handicap?.ready ? <>
                <p className="mt-1 font-semibold">
                  {handicap.homeStart > 0 ? `Home receives ${handicap.homeStart} points per frame`
                    : handicap.awayStart > 0 ? `Away receives ${handicap.awayStart} points per frame` : "Level start"}
                </p>
                {handicap.players.length === 4 ? <p>Pair averages determine the start, with no maximum.</p> : null}
                <p className="mt-1">Fixed at {competitionDeadlineLabel(handicap.lockedAt)} UK time. Division 1 players use their Elo-suggested handicap plus 8; Premier players use their published handicap. The +8 changes the handicap, not the per-frame start. Enter final scoreboard totals including the start.</p>
              </> : <p className="mt-1">{handicap?.reason ?? "Loading the fixed handicaps…"}</p>}
            </div> : null}
            {isLocked ? <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{match?.status === "bye" ? "First-round bye. No scorecard is needed." : "This match is complete and locked."}</p> : null}
            {latestSubmission?.status === "pending" ? (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                Result submission pending review. Editing is locked until reviewed.
              </p>
            ) : null}
            {latestSubmission?.status === "rejected" ? (
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                Last submission was rejected{latestSubmission.rejection_reason ? `: ${latestSubmission.rejection_reason}` : "."}
              </p>
            ) : null}
            {!guest ? <div className="mt-3">
              <Link href={`/competitions/${match?.competition_id ?? ""}`} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                Back to competition
              </Link>
            </div> : null}
          </section>

          {!guest && admin.canManageLeague && match?.competition_id && !isLocked && latestSubmission?.status !== "pending" ? (
            <CompetitionScorecardLink matchId={match.id} />
          ) : null}

          {guest && scorecardSides && match && !isLocked && latestSubmission?.status !== "pending" ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-4">
              <label className="block text-sm font-semibold text-slate-900">
                Your name
                <select value={declaredWinnerPlayerId} onChange={(event) => setDeclaredWinnerPlayerId(event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base">
                  <option value="">Select your name</option>
                  {[...new Set([...scorecardSides.home, ...scorecardSides.away])].map((id) => (
                    <option key={id} value={id}>{named(playerById.get(id))}</option>
                  ))}
                </select>
              </label>
            </section>
          ) : null}

          {match && !isLocked && latestSubmission?.status !== "pending" ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              {!canSubmit ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  You are not a participant in this match, so you cannot submit this result.
                </p>
              ) : usesFixedHandicap && !handicap?.ready ? (
                <p className="text-sm text-slate-700">The result can be entered once the competition handicap is available.</p>
              ) : isAlbery ? (
                <form className="space-y-3" onSubmit={submitAlbery}>
                  <p className="text-sm font-semibold text-slate-900">Albery Cup result (3-man team, race to 300)</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input value={alberyHomeP1} onChange={(e) => setDraftField("alberyHomeP1", e.target.value)} placeholder="Home player 1 (to 100)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={alberyAwayP1} onChange={(e) => setDraftField("alberyAwayP1", e.target.value)} placeholder="Away player 1 (to 100)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={alberyHomeP2} onChange={(e) => setDraftField("alberyHomeP2", e.target.value)} placeholder="Home player 2 (to 200)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={alberyAwayP2} onChange={(e) => setDraftField("alberyAwayP2", e.target.value)} placeholder="Away player 2 (to 200)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={alberyHomeP3} onChange={(e) => setDraftField("alberyHomeP3", e.target.value)} placeholder="Home player 3 (to 300)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={alberyAwayP3} onChange={(e) => setDraftField("alberyAwayP3", e.target.value)} placeholder="Away player 3 (to 300)" className="rounded-xl border border-slate-300 px-3 py-2" />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input value={leg1Home} onChange={(e) => setDraftField("leg1Home", e.target.value)} placeholder="Leg 1 home score (100)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={leg2Home} onChange={(e) => setDraftField("leg2Home", e.target.value)} placeholder="Leg 2 home score (200)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={leg3Home} onChange={(e) => setDraftField("leg3Home", e.target.value)} placeholder="Leg 3 home score (300)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={leg1Away} onChange={(e) => setDraftField("leg1Away", e.target.value)} placeholder="Leg 1 away score (100)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={leg2Away} onChange={(e) => setDraftField("leg2Away", e.target.value)} placeholder="Leg 2 away score (200)" className="rounded-xl border border-slate-300 px-3 py-2" />
                    <input value={leg3Away} onChange={(e) => setDraftField("leg3Away", e.target.value)} placeholder="Leg 3 away score (300)" className="rounded-xl border border-slate-300 px-3 py-2" />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-sm text-slate-700">Winner</label>
                    <select value={winnerSide} onChange={(e) => setDraftField("winnerSide", e.target.value as "home" | "away")} className="rounded-xl border border-slate-300 px-3 py-2">
                      <option value="home">Home team</option>
                      <option value="away">Away team</option>
                    </select>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-900">High breaks (30+)</p>
                    <div className="mt-2 space-y-2">
                      {breakEntries.map((row, idx) => (
                        <div key={`break-${idx}`} className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                          <select
                            value={row.playerKey}
                            onChange={(e) =>
                              setDraftField("breakEntries", (prev) => prev.map((r, i) => (i === idx ? { ...r, playerKey: e.target.value } : r)))
                            }
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                          >
                            <option value="">Select player</option>
                            {breakPlayerOptions.map((o) => (
                              <option key={o.key} value={o.key}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <input
                            value={row.value}
                            onChange={(e) =>
                              setDraftField("breakEntries", (prev) => prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                            }
                            placeholder="Break value"
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2"
                          />
                          <button
                            type="button"
                            onClick={() => setDraftField("breakEntries", (prev) => prev.filter((_, i) => i !== idx))}
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDraftField("breakEntries", (prev) => [...prev, { playerKey: "", value: "" }])}
                      className="mt-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
                    >
                      + Add break
                    </button>
                  </div>
                  <button type="submit" disabled={saving} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">
                    {saving ? "Submitting..." : "Submit for approval"}
                  </button>
                </form>
              ) : (
                <form className="space-y-3" onSubmit={submitStandard}>
                  <p className="text-sm font-semibold text-slate-900">
                    {isHamilton ? "Final points submission" : isHodge ? "Hodge Cup scorecard" : `Frame-by-frame submission (best of ${match?.best_of ?? 1})`}
                  </p>
                  {isHodge ? (
                    <p className="text-sm text-slate-600">Enter the scores for the frames played. The first team to five points wins. The app awards one point per frame and one for each completed aggregate pairing (1 and 4, 2 and 5, 3 and 6).</p>
                  ) : null}
                  {isHamilton ? (
                    <>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input value={homeScore} onChange={(e) => setDraftField("homeScore", e.target.value)} placeholder="Home points" className="rounded-xl border border-slate-300 px-3 py-2" />
                        <input value={awayScore} onChange={(e) => setDraftField("awayScore", e.target.value)} placeholder="Away points" className="rounded-xl border border-slate-300 px-3 py-2" />
                      </div>
                      {expectsPointsTargets ? (
                        <p className="text-sm font-semibold text-slate-700">
                          {targets ? `${homeLabel} plays to ${targets.home} · ${awayLabel} plays to ${targets.away}`
                            : "Points targets are unavailable. Check with the League Secretary before playing."}
                        </p>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-sm text-slate-700">Winner</label>
                          <select value={winnerSide} onChange={(e) => setDraftField("winnerSide", e.target.value as "home" | "away")} className="rounded-xl border border-slate-300 px-3 py-2">
                            <option value="home">Home</option>
                            <option value="away">Away</option>
                          </select>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="space-y-2">
                      {frameScores.map((fr, idx) => (
                        <div key={`fr-${idx}`} className="grid gap-2 sm:grid-cols-[120px_1fr_1fr_120px] sm:items-center">
                          <span className="text-xs font-semibold text-slate-600">Frame {idx + 1}</span>
                          <input
                            value={fr.home}
                            onChange={(e) =>
                              setDraftField("frameScores", (prev) => prev.map((r, i) => (i === idx ? { ...r, home: e.target.value } : r)))
                            }
                            placeholder={`${homeLabel} score`}
                            className="rounded-xl border border-slate-300 px-3 py-2"
                          />
                          <input
                            value={fr.away}
                            onChange={(e) =>
                              setDraftField("frameScores", (prev) => prev.map((r, i) => (i === idx ? { ...r, away: e.target.value } : r)))
                            }
                            placeholder={`${awayLabel} score`}
                            className="rounded-xl border border-slate-300 px-3 py-2"
                          />
                          <span className="text-xs text-slate-600">
                            {Number(fr.home) > Number(fr.away) && String(fr.home).trim() !== "" && String(fr.away).trim() !== ""
                              ? "Home win"
                              : Number(fr.away) > Number(fr.home) && String(fr.home).trim() !== "" && String(fr.away).trim() !== ""
                                ? "Away win"
                                : "-"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {isHodge ? [0, 1, 2].map((index) => {
                    const first = frameScores[index];
                    const second = frameScores[index + 3];
                    if (!first || !second || ![first.home, first.away, second.home, second.away].every((value) => value.trim())) return null;
                    if (Number(first.home) + Number(second.home) !== Number(first.away) + Number(second.away)) return null;
                    return (
                      <label key={index} className="block text-sm font-semibold text-slate-700">
                        Frames {index + 1} and {index + 4} are level. Who won the respotted black?
                        <select
                          value={hodgeBlackWinners[index] ?? ""}
                          onChange={(event) => {
                            const winner = event.target.value === "home" || event.target.value === "away" ? event.target.value : null;
                            setDraftField("hodgeBlackWinners", (current) => current.map((side, slot) => slot === index ? winner : side));
                          }}
                          className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2"
                        >
                          <option value="">Select winner</option>
                          <option value="home">{homeLabel}</option>
                          <option value="away">{awayLabel}</option>
                        </select>
                      </label>
                    );
                  }) : null}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-900">High breaks (30+)</p>
                    <div className="mt-2 space-y-2">
                      {breakEntries.map((row, idx) => (
                        <div key={`std-break-${idx}`} className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                          <select
                            value={row.playerKey}
                            onChange={(e) =>
                              setDraftField("breakEntries", (prev) => prev.map((r, i) => (i === idx ? { ...r, playerKey: e.target.value } : r)))
                            }
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                          >
                            <option value="">Select player</option>
                            {breakPlayerOptions.map((o) => (
                              <option key={o.key} value={o.key}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <input
                            value={row.value}
                            onChange={(e) =>
                              setDraftField("breakEntries", (prev) => prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                            }
                            placeholder="Break value"
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2"
                          />
                          <button
                            type="button"
                            onClick={() => setDraftField("breakEntries", (prev) => prev.filter((_, i) => i !== idx))}
                            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDraftField("breakEntries", (prev) => [...prev, { playerKey: "", value: "" }])}
                      className="mt-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
                    >
                      + Add break
                    </button>
                  </div>
                  <button type="submit" disabled={saving} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">
                    {saving ? "Submitting..." : "Submit for approval"}
                  </button>
                </form>
              )}
            </section>
          ) : null}
      </div>
    </main>
  );
}
