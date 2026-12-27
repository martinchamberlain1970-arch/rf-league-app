"use client";

import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import DrawBracket from "./DrawBracket";
import DrawLadder from "./DrawLadder";
import useOfficialDrawQueue from "@/components/useOfficialDrawQueue";
import { nextOfficialDraw, officialDrawQueuePath } from "@/lib/official-draw-queue";
import useAdminStatus from "@/components/useAdminStatus";
import { canManageLeagueRole, isSuperRole } from "@/lib/app-roles";
import { officialDrawApi, officialDrawPath, officialReplayBucket, practiceDrawApi, practiceDrawPath, practicePlayers, practicePollDelay, practiceReplayBucket, practiceReplayLimitMb, privatePracticeMediaBucket, privatePracticeReplayLimitMb, shouldAcceptDrawSnapshot, type PracticeBroadcast } from "@/lib/lee-ford-practice";
import { createRehearsalVoice } from "@/lib/lee-ford-voice";
import { startPracticeRecording, type PracticeVideo } from "@/lib/lee-ford-replay";
import { finalNameHoldMs, paintPracticeStage, practiceReelBrakingOffset, practiceReelLanding, practiceReelOffset, practiceReelTipReturn, rehearsalPauseAfterReveal, drawRevealCaption, stagePairings, reelTipReturnDuration, stageHeight, stageWidth } from "@/lib/lee-ford-stage";
import { supabase } from "@/lib/supabase";
import styles from "./LeeFordBroadcast.module.css";

export type OfficialDrawBatch = {
  voice: ReturnType<typeof createRehearsalVoice>;
  onSaved: (id: string) => void;
};

type StageRef = RefObject<HTMLCanvasElement | null>;

async function hostRequest(api: string, action: Record<string, unknown>) {
  const { data } = await supabase?.auth.getSession() ?? { data: null };
  if (!data?.session) throw new Error("Sign in to host this draw.");
  const options = {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
    body: JSON.stringify(action),
  };
  let response: Response;
  try {
    response = await fetch(api, options);
  } catch (error) {
    if (action.action !== "draw" || !(error instanceof TypeError)) throw error;
    // The draw request includes the same expected count, so a network retry cannot deal another entrant.
    response = await fetch(api, options);
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "The broadcast could not be updated.");
  return result;
}

function HostControls({ broadcast, onUpdate, stage, settling, narration, newRehearsal, batch }: {
  broadcast: PracticeBroadcast; onUpdate: (value: PracticeBroadcast) => void; stage: StageRef; settling: boolean;
  narration?: {
    audio: MediaStream | undefined;
    enableAudio: () => Promise<MediaStream | undefined>;
    roster: () => string[];
    durationMs: (name: string) => number;
  };
  newRehearsal?: () => Promise<void>;
  batch?: OfficialDrawBatch;
}) {
  const admin = useAdminStatus();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [recordingActive, setRecordingActive] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const capture = useRef<ReturnType<typeof startPracticeRecording> | null>(null);
  const video = useRef<PracticeVideo | null>(null);
  const official = broadcast.started !== undefined;
  const isPrivate = Boolean(newRehearsal);
  const recordPrivately = isPrivate || Boolean(broadcast.recordOnly);
  const total = (broadcast.pool ?? practicePlayers).length;
  const revealed = broadcast.players.length;
  const complete = total > 0 && revealed === total;
  const latest = broadcast.players.at(-1);
  const narrationMs = latest ? narration?.durationMs(latest) ?? 0 : 0;
  const pauseMs = narrationMs + rehearsalPauseAfterReveal(total, revealed);
  const finalHoldMs = isPrivate || broadcast.recordOnly ? pauseMs : finalNameHoldMs;
  const api = official ? officialDrawApi : isPrivate ? `${practiceDrawApi}/entrants` : practiceDrawApi;
  const audiencePath = `${official ? officialDrawPath : isPrivate ? `${practiceDrawPath}/entrants` : practiceDrawPath}/${broadcast.id}`;
  const bucket = recordPrivately ? privatePracticeMediaBucket : official ? officialReplayBucket : practiceReplayBucket;
  const limitMb = official ? 40 : isPrivate ? privatePracticeReplayLimitMb : practiceReplayLimitMb;
  const allowed = official ? canManageLeagueRole(admin.role) : isSuperRole(admin.role);
  const started = Boolean(broadcast.players.length || broadcast.revealAt !== null);
  const revealing = broadcast.revealAt !== null || settling;
  const fixturesPublished = official && Boolean(broadcast.published);
  const { draws, error: queueError } = useOfficialDrawQueue(Boolean(admin.userId && allowed && fixturesPublished));
  const nextDraw = draws ? nextOfficialDraw(draws, broadcast.id) : undefined;
  const waitingForReplay = recordingActive || busy === "replay";
  const canRecordOfficial = official && !broadcast.published && (!broadcast.started || Boolean(broadcast.recordOnly && !revealed));
  const batchStarted = useRef(false);

  function allowNavigation(event: React.MouseEvent<HTMLAnchorElement>) {
    if (hasVideo && !broadcast.videoUrl && !window.confirm("This replay has not uploaded. Leave this draw without saving the recording?")) {
      event.preventDefault();
    }
  }


  const saveReplay = useCallback(async (recording: PracticeVideo) => {
    if (!supabase) return;
    setMessage("");
    setBusy("replay");
    try {
      if (recording.video.size > limitMb * 1024 * 1024) {
        throw new Error(`This recording exceeds the ${limitMb} MB replay limit.`);
      }
      const { path, token } = await hostRequest(api, { id: broadcast.id, action: "upload", extension: recording.extension });
      const upload = await supabase.storage.from(bucket).uploadToSignedUrl(path, token, recording.video, {
        contentType: recording.video.type, cacheControl: recordPrivately ? "0" : "31536000",
      });
      if (upload.error) throw new Error("The video upload failed. Try publishing the replay again.");
      const saved = await hostRequest(api, { id: broadcast.id, action: "publish", path });
      onUpdate(saved);
      setMessage(broadcast.recordOnly ? "Recording ready to review. Publish the fixtures when you’re ready to share the draw." : "Draw complete. The video replay is ready on the audience link.");
      batch?.onSaved(broadcast.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The replay could not be saved.");
    } finally {
      setBusy("");
    }
  }, [api, batch, broadcast.id, broadcast.recordOnly, bucket, limitMb, onUpdate, recordPrivately]);

  useEffect(() => {
    if (!allowed || !complete || !recordingActive || settling || broadcast.videoUrl) return;
    const timer = setTimeout(() => {
      const recording = capture.current;
      capture.current = null;
      if (!recording) return;
      void recording.finish().then((result) => {
        setRecordingActive(false);
        if (!result) {
          setMessage(official ? "The live recording could not be saved." : "The live recording could not be saved. Start a new rehearsal in desktop Chrome.");
          return;
        }
        video.current = result;
        setHasVideo(true);
        void saveReplay(result);
      }).catch(() => {
        setRecordingActive(false);
        setMessage(official ? "The live recording could not be saved." : "The live recording could not be saved. Start a new rehearsal in desktop Chrome.");
      });
    }, finalHoldMs + 1_500);
    return () => clearTimeout(timer);
  }, [allowed, complete, recordingActive, settling, broadcast.videoUrl, saveReplay, official, finalHoldMs]);

  useEffect(() => {
    if (!recordingActive && busy !== "replay" && !(hasVideo && !broadcast.videoUrl)) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [recordingActive, busy, hasVideo, broadcast.videoUrl]);

  useEffect(() => () => {
    if (capture.current) void capture.current.finish();
    capture.current = null;
  }, []);

  const requestReveal = useCallback(async (expectedCount: number) => {
    const next: PracticeBroadcast = await hostRequest(api, { id: broadcast.id, action: "draw", expectedCount });
    if (isPrivate && next.players.length === expectedCount && next.revealAt === null) {
      throw new Error("The next entry could not be drawn. Try resuming the rehearsal.");
    }
    onUpdate(next);
  }, [api, broadcast.id, isPrivate, onUpdate]);

  useEffect(() => {
    if (!allowed || !automatic || !recordingActive || complete || revealing || busy || !revealed) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const advance = async () => {
      if (document.visibilityState === "hidden") return;
      setBusy("draw");
      try {
        await requestReveal(revealed);
      } catch (error) {
        setAutomatic(false);
        setMessage(error instanceof Error ? error.message : "The rehearsal paused. Try resuming it.");
      } finally {
        setBusy("");
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") timer = setTimeout(() => void advance(), pauseMs);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [allowed, automatic, busy, complete, pauseMs, recordingActive, requestReveal, revealed, revealing]);

  async function run(action: "draw" | "auto" | "new" | "start" | "finish") {
    if (busy) return;
    if (action === "start" && !window.confirm("Go live with the approved entrants? You will reveal them one at a time.")) return;
    if (action === "finish" && !window.confirm("Publish the fixtures from the live draw?")) return;
    const drawing = action === "draw" || action === "auto";
    setBusy(action);
    setMessage("");
    try {
      if (action === "new" && newRehearsal) {
        await newRehearsal();
        return;
      }
      if (drawing && !capture.current && (!official || !started || canRecordOfficial)) {
        if (started) throw new Error("Start a new rehearsal to record the whole draw.");
        if (!stage.current) throw new Error("Wait for the draw stage to load.");
        const audio = action === "auto" ? await narration?.enableAudio() : narration?.audio;
        if ((action === "auto" || isPrivate) && !audio) throw new Error("The name announcements could not be prepared. Check the sound message and try again.");
        capture.current = startPracticeRecording(stage.current, audio);
        setRecordingActive(true);
      }
      if (drawing) {
        if (action === "auto" && canRecordOfficial) {
          onUpdate(await hostRequest(api, { id: broadcast.id, action: "start", recordOnly: true, voiceRoster: narration?.roster() }));
        }
        if (action === "auto") setAutomatic(true);
        if (action === "draw" || !revealed) await requestReveal(revealed);
      } else {
        onUpdate(await hostRequest(api, { id: broadcast.id, action, expectedCount: revealed }));
      }
    } catch (error) {
      if (action === "auto") {
        setAutomatic(false);
        if (!revealed && capture.current) {
          void capture.current.finish();
          capture.current = null;
          setRecordingActive(false);
        }
      }
      setMessage(error instanceof Error ? error.message : "The broadcast could not be updated.");
    } finally {
      setBusy("");
    }
  }

  const startBatchDraw = useEffectEvent(() => void run("auto"));
  useEffect(() => {
    if (!batch || !allowed || admin.loading || !canRecordOfficial || batchStarted.current) return;
    batchStarted.current = true;
    startBatchDraw();
  }, [admin.loading, allowed, batch, canRecordOfficial]);

  async function copyLink() {
    const url = new URL(audiencePath, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Audience link copied.");
    } catch {
      setMessage("Open the audience view and copy the address from your browser.");
    }
  }

  if (admin.loading) return <p className={styles.host}>Checking host access…</p>;
  if (!admin.userId) return <aside className={styles.host}><Link href={`/auth/sign-in?next=${encodeURIComponent((official ? audiencePath : practiceDrawPath) + "/host")}`}>Sign in to host the draw</Link></aside>;
  if (!allowed) return <p className={styles.host}>{official ? "League officer" : "System Owner"} access is required to host this draw.</p>;

  return (
    <aside className={styles.host} aria-label="Host controls">
      <div className={styles.actions}>
        {canRecordOfficial && !automatic && !revealing ? (
          <>
            <button className={styles.primary} type="button" disabled={Boolean(busy)} onClick={() => {
              if (batch || window.confirm("Run and record this official draw? You can review the replay before publishing the fixtures.")) void run("auto");
            }}>
              {busy === "auto" ? "Preparing recording…" : "Run draw & record"}
            </button>
            {!broadcast.started && !batch ? <button type="button" disabled={Boolean(busy)} onClick={() => void run("start")}>Start live draw</button> : null}
          </>
        ) : (!complete && (official || !started || recordingActive)) ? (
          <>
            {isPrivate || (broadcast.recordOnly && recordingActive) ? (
              <button className={styles.primary} type="button" disabled={Boolean(busy) || revealing || automatic} onClick={() => void run("auto")}>
                {busy === "auto" ? "Preparing recording…" : automatic ? "Running and recording…" : started ? "Resume draw & record" : "Run draw & record"}
              </button>
            ) : null}
            {!broadcast.recordOnly ? (
              <button className={`${!isPrivate ? styles.primary : ""} ${styles.drawButton}`} type="button" disabled={Boolean(busy) || revealing || automatic || Boolean(isPrivate && !narration?.audio)} onClick={() => void run("draw")}>
                {busy === "draw" && !automatic ? "Starting draw…" : revealing && !automatic ? "Drawing…" : total - revealed === 1 ? "Reveal last entry" : "Draw player"}
              </button>
            ) : null}
          </>
        ) : complete && (recordingActive || busy === "replay") ? (
          <button className={styles.primary} type="button" disabled>{broadcast.recordOnly ? "Saving recording…" : "Publishing replay…"}</button>
        ) : hasVideo && !broadcast.videoUrl ? (
          <button className={styles.primary} type="button" disabled={Boolean(busy)} onClick={() => { if (video.current) void saveReplay(video.current); }}>{broadcast.recordOnly ? "Save recording" : "Publish recording"}</button>
        ) : official ? null : confirmRestart ? (
          <>
            <button className={styles.primary} type="button" disabled={Boolean(busy)} onClick={() => void run("new")}>Confirm new rehearsal</button>
            <button type="button" onClick={() => setConfirmRestart(false)}>Cancel</button>
          </>
        ) : (
          <button type="button" disabled={Boolean(busy)} onClick={() => setConfirmRestart(true)}>Start a new rehearsal</button>
        )}
        {official && !batch && complete && !broadcast.published ? (
          <button className={styles.primary} type="button" disabled={Boolean(busy) || settling || Boolean(broadcast.recordOnly && !broadcast.videoUrl)} onClick={() => void run("finish")}>Publish official fixtures</button>
        ) : null}
        {fixturesPublished && waitingForReplay ? <button type="button" disabled>Next competition draw</button> : null}
        {fixturesPublished && !waitingForReplay && nextDraw ? (
          <Link className={styles.primary} href={`${officialDrawPath}/${nextDraw.id}/host`} onClick={allowNavigation}>
            Next competition draw · {nextDraw.name}
          </Link>
        ) : null}
        {official && !batch && (!broadcast.started || fixturesPublished) && !waitingForReplay ? (
          <Link href={officialDrawQueuePath} onClick={allowNavigation}>Draw queue</Link>
        ) : null}
        <button type="button" onClick={() => void copyLink()}>Copy audience link</button>
        <Link href={audiencePath} target="_blank" rel="noreferrer">Open audience view ↗</Link>
      </div>
      <p aria-live="polite">{message || (busy === "auto" ? "Getting the announcements and recording ready. The first name will start automatically."
        : busy === "replay" ? "Uploading the recording. Keep this tab open."
        : recordingActive && automatic ? "Recording the draw with pauses after each announcement. Keep this tab open and in front."
        : recordingActive ? "Recording live, including pauses. Keep this tab open and in front."
        : confirmRestart ? "A new rehearsal gets a new audience link."
        : broadcast.videoUrl ? broadcast.recordOnly && !broadcast.published
          ? "Recording ready to review. Publish the fixtures when you’re ready to share the draw."
          : "Draw complete. The video replay is ready on the audience link."
        : official && broadcast.published ? "The official fixtures have been published."
        : official && !broadcast.started ? "The audience link is ready to share. Start the draw here when you’re ready to go live."
        : started ? "The recording must be made from the first reveal in this tab."
        : isPrivate && !narration?.audio ? "Enable name announcements to record the voices in the replay."
        : "Recording starts when you draw the first player.")}</p>
      {fixturesPublished && waitingForReplay ? <p>Wait for the replay upload before moving on.</p> : null}
      {fixturesPublished && !waitingForReplay && (queueError || (draws && !nextDraw)) ? (
        <p>{queueError ? "Open the draw queue to check the remaining competitions."
          : draws?.every(({ state }) => state === "published") ? "All official draws have been published."
          : "No more draws are ready. Check the draw queue for any remaining competitions."}</p>
      ) : null}
    </aside>
  );
}

export default function LeeFordBroadcast({ host = false, sessionId, competitionId, privateRehearsal = false, privateWatch = false, batch }: {
  host?: boolean; sessionId?: string; competitionId?: string; privateRehearsal?: boolean; privateWatch?: boolean; batch?: OfficialDrawBatch;
}) {
  const [broadcast, setBroadcast] = useState<PracticeBroadcast | null>(null);
  const [issue, setIssue] = useState("");
  const [loadingEntrants, setLoadingEntrants] = useState(false);
  const [pendingEntrants, setPendingEntrants] = useState(0);
  const privateSession = privateRehearsal ? broadcast?.id ?? sessionId : undefined;
  const isHost = host || (privateRehearsal && !privateWatch);
  const voiceSession = privateSession ?? (isHost ? competitionId : undefined);
  const privatePath = `${practiceDrawPath}/entrants`;
  const privateWatchPath = privateSession ? `${privatePath}/${privateSession}` : null;
  const privateReturnPath = privateWatch && privateWatchPath ? privateWatchPath
    : privateSession ? `${privatePath}?session=${privateSession}` : privatePath;
  const changedAt = useRef(0);
  const accepted = useRef<PracticeBroadcast | null>(null);
  const stage = useRef<HTMLCanvasElement>(null);
  const screen = useRef<HTMLElement>(null);
  const [presentation, setPresentation] = useState(false);
  const [view, setView] = useState<{ id: string; mode: "bracket" | "ladder" | "stage" | "replay" } | null>(null);

  useEffect(() => {
    const exit = () => { if (!document.fullscreenElement) setPresentation(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !document.fullscreenElement) setPresentation(false); };
    document.addEventListener("fullscreenchange", exit);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", exit);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  async function togglePresentation() {
    if (presentation) {
      setPresentation(false);
      if (document.fullscreenElement === screen.current) await document.exitFullscreen().catch(() => undefined);
    } else {
      setPresentation(true);
      await screen.current?.requestFullscreen?.().catch(() => undefined);
    }
  }
  const finalNameUntil = useRef(0);
  const activeRoll = useRef<{ id: string; players: string[]; offset: number } | null>(null);
  const settledRoll = useRef<{ id: string; winner: string; players: string[]; offset: number } | null>(null);
  const [settling, setSettling] = useState(false);
  const voice = useRef<{ id: string; player: ReturnType<typeof createRehearsalVoice>; roster: string[] } | null>(null);
  const lastSpokenPosition = useRef<{ id: string; count: number } | null>(null);
  const [sound, setSound] = useState<{ id: string; state: "loading" | "enabled" | "muted"; stream?: MediaStream } | null>(null);
  const [soundError, setSoundError] = useState("");
  const currentSound = sound?.id === voiceSession ? sound : null;
  const soundState = currentSound?.state;

  useEffect(() => () => {
    const current = voice.current;
    if (current && current.id === voiceSession) {
      if (!batch) current.player.close();
      voice.current = null;
    }
  }, [batch, voiceSession]);

  async function toggleSound(enableOnly = false): Promise<MediaStream | undefined> {
    if (!voiceSession || soundState === "loading") return;
    setSoundError("");
    try {
      if (voice.current?.id === voiceSession && soundState) {
        const muted = !enableOnly && soundState === "enabled";
        if (!muted) await voice.current.player.resume();
        voice.current.player.mute(muted);
        setSound({ id: voiceSession, state: muted ? "muted" : "enabled", stream: voice.current.player.stream });
        return voice.current.player.stream;
      }
      const player = batch?.voice ?? createRehearsalVoice();
      voice.current = { id: voiceSession, player, roster: [] };
      setSound({ id: voiceSession, state: "loading" });
      await player.enable(async () => {
        if (competitionId) {
          const body = await hostRequest(officialDrawApi, { action: "audio", id: competitionId });
          if (voice.current?.player === player) voice.current.roster = body.clips.map(({ name }: { name: string }) => name);
          return body.clips;
        }
        const session = await supabase?.auth.getSession();
        const token = session?.data.session?.access_token;
        if (!token) throw new Error("Sign in to enable name announcements.");
        const response = await fetch(`${practiceDrawApi}/entrants?session=${encodeURIComponent(voiceSession)}&audio=1`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "The announcement audio is unavailable.");
        return body.clips;
      });
      if (voice.current?.player === player) {
        setSound({ id: voiceSession, state: "enabled", stream: player.stream });
        return player.stream;
      }
    } catch (error) {
      if (voice.current?.id === voiceSession) {
        if (!batch) voice.current.player.close();
        voice.current = null;
      }
      setSound(null);
      setSoundError(error instanceof Error ? error.message : "Could not enable sound.");
    }
  }

  const accept = useCallback((value: PracticeBroadcast) => {
    setIssue("");
    const previous = accepted.current;
    if (!shouldAcceptDrawSnapshot(previous, value)) return;
    const total = (value.pool ?? practicePlayers).length;
    if (previous?.id !== value.id || value.players.length < total) finalNameUntil.current = 0;
    if (previous?.id === value.id && previous.players.length < total && value.players.length === total) {
      const player = voice.current?.id === value.id ? voice.current.player : null;
      const finalHold = privateRehearsal || value.recordOnly
        ? (player?.durationMs(value.players[total - 1]) ?? 0) + rehearsalPauseAfterReveal(total, total)
        : finalNameHoldMs;
      finalNameUntil.current = performance.now() + finalHold;
    }
    accepted.current = value;
    setSettling(Boolean(previous?.id === value.id && previous.revealAt !== null && value.revealAt === null &&
      value.players.length < total && value.players.length === previous.players.length + 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches));
    setBroadcast(value);
  }, [privateRehearsal]);

  const onHostUpdate = useCallback((value: PracticeBroadcast) => {
    changedAt.current++;
    accept(value);
  }, [accept]);

  async function newPrivateRehearsal() {
    if (loadingEntrants) return;
    setLoadingEntrants(true);
    setIssue("");
    setSoundError("");
    try {
      const result = await hostRequest(`${practiceDrawApi}/entrants`, { action: "new" });
      setPendingEntrants(result.pending);
      setView(null);
      window.history.replaceState(null, "", `${privatePath}?session=${result.id}`);
      onHostUpdate(result);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "The rehearsal could not be opened.");
    } finally {
      setLoadingEntrants(false);
    }
  }

  useEffect(() => {
    if (privateRehearsal && !privateSession) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let fetching = false;
    const controller = new AbortController();
    const officialUrl = competitionId ? `${officialDrawApi}?competition=${encodeURIComponent(competitionId)}${host ? "&host=1" : ""}` : null;
    let delay = 2_000;
    const pump = async () => {
      if (disposed || fetching) return;
      fetching = true;
      const generation = changedAt.current;
      try {
        if (document.visibilityState !== "hidden") {
          const pinnedSession = sessionId ?? (!host ? accepted.current?.id : undefined);
          const url = privateSession ? `${practiceDrawApi}/entrants?session=${encodeURIComponent(privateSession)}`
            : officialUrl ?? (pinnedSession ? `${practiceDrawApi}?session=${encodeURIComponent(pinnedSession)}` : practiceDrawApi);
          let headers: HeadersInit | undefined;
          if (privateSession || (competitionId && host)) {
            const { data } = await supabase?.auth.getSession() ?? { data: null };
            if (!data?.session) throw new Error("Sign in with the same System Owner account to open this rehearsal.");
            headers = { Authorization: `Bearer ${data.session.access_token}` };
          }
          const response = await fetch(url, { signal: controller.signal, headers, cache: "no-store" });
          const value = await response.json();
          if (!response.ok) throw new Error(value.error ?? "Waiting to reconnect.");
          if (!disposed && changedAt.current === generation) {
            if (privateSession) setPendingEntrants(value.pending);
            accept(value);
          }
          delay = practicePollDelay(value, Boolean(privateSession || pinnedSession || competitionId));
        }
      } catch (error) {
        if (!disposed) setIssue(error instanceof Error ? error.message : "Waiting to reconnect.");
        delay = 5_000;
      } finally {
        fetching = false;
        if (!disposed && delay) timer = setTimeout(pump, delay);
      }
    };
    const wake = () => { clearTimeout(timer); void pump(); };
    void pump();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      disposed = true;
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [accept, competitionId, host, privateRehearsal, privateSession, sessionId]);

  useEffect(() => {
    const context = stage.current?.getContext("2d");
    if (!context) return;
    const players = broadcast?.players ?? [];
    const pool = broadcast?.pool ?? (competitionId || privateRehearsal ? [] : practicePlayers);
    const title = competitionId ? broadcast?.title ?? "Official competition draw" : undefined;
    const revealAt = broadcast?.revealAt ?? null;
    const serverNow = broadcast?.serverNow ?? 0;
    const duration = broadcast?.rollDurationMs ?? 8_000;
    const started = performance.now();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const previous = activeRoll.current;
    const winner = players.at(-1);
    let animation = 0;
    let stillTimer: ReturnType<typeof setInterval> | undefined;
    let endCardTimer: ReturnType<typeof setTimeout> | undefined;
    if (broadcast && revealAt !== null) {
      if (voiceSession && lastSpokenPosition.current?.id !== broadcast.id) {
        lastSpokenPosition.current = { id: broadcast.id, count: players.length };
      }
      settledRoll.current = null;
      const roll = () => {
        const elapsed = duration - (revealAt - serverNow) + performance.now() - started;
        const offset = practiceReelOffset(elapsed);
        activeRoll.current = { id: broadcast.id, players, offset };
        paintPracticeStage(context, players, offset, reduced, undefined, pool, title);
        animation = requestAnimationFrame(roll);
      };
      if (reduced) paintPracticeStage(context, players, 0, true, undefined, pool, title);
      else roll();
    } else {
      activeRoll.current = null;
      const still = () => {
        const holdFinalName = performance.now() < finalNameUntil.current;
        const settled = settledRoll.current;
        if (settled && settled.id === broadcast?.id && settled.winner === winner) {
          paintPracticeStage(context, players, settled.offset, reduced, settled.players, pool, title, holdFinalName);
        } else {
          paintPracticeStage(context, players, null, reduced, undefined, pool, title, holdFinalName);
        }
        if (!voiceSession || !broadcast || !winner) return;
        const announced = lastSpokenPosition.current;
        const count = players.length;
        lastSpokenPosition.current = { id: broadcast.id, count };
        if (announced?.id === broadcast.id && count === announced.count + 1 && voice.current?.id === broadcast.id) {
          voice.current.player.play(winner);
        }
      };
      if (previous && previous.id === broadcast?.id && players.length < pool.length && players.length === previous.players.length + 1 && winner && !reduced) {
        const landing = practiceReelLanding(previous.players, previous.offset, winner, pool);
        const { target, brakingTarget, duration: brakingDuration } = landing;
        const settleDuration = brakingTarget > target ? reelTipReturnDuration : 0;
        const land = () => {
          const elapsed = performance.now() - started;
          if (elapsed >= brakingDuration + settleDuration) {
            settledRoll.current = { id: previous.id, winner, players: previous.players, offset: target };
            still();
            setSettling(false);
            if (isHost) stillTimer = setInterval(still, 200);
            return;
          }
          const offset = elapsed < brakingDuration
            ? practiceReelBrakingOffset(previous.offset, landing, elapsed / brakingDuration)
            : practiceReelTipReturn(target, (elapsed - brakingDuration) / settleDuration);
          paintPracticeStage(context, previous.players, offset, false, undefined, pool, title);
          animation = requestAnimationFrame(land);
        };
        land();
      } else {
        still();
        const remainingHold = finalNameUntil.current - performance.now();
        if (remainingHold > 0) endCardTimer = setTimeout(still, remainingHold + 16);
        if (isHost) stillTimer = setInterval(still, 200);
      }
    }
    return () => {
      cancelAnimationFrame(animation);
      clearInterval(stillTimer);
      clearTimeout(endCardTimer);
    };
  }, [broadcast, competitionId, isHost, privateRehearsal, voiceSession]);

  const players = broadcast?.players ?? [];
  const awaitingReveal = broadcast?.revealAt != null;
  const rolling = awaitingReveal || settling;
  const total = (broadcast?.pool ?? (competitionId || privateRehearsal ? [] : practicePlayers)).length;
  const complete = total > 0 && players.length === total;
  const heading = competitionId ? broadcast?.title ?? "Official competition draw" : "Lee Ford Singles";
  const current = players.at(-1);
  const position = Math.min(players.length + (awaitingReveal || !current ? 1 : 0), total);
  const caption = total > 1 ? drawRevealCaption(stagePairings(players, total), position) : null;
  const revealLabel = caption ? [caption.phase, caption.slot].filter(Boolean).join(" · ") : total ? `Entry ${position} of ${total}` : null;
  const state = complete && !rolling ? "Draw complete" : rolling || players.length || broadcast?.started
    ? competitionId ? broadcast?.recordOnly ? "Recording draw" : "Live draw" : privateRehearsal ? "Rehearsal in progress" : "Live rehearsal"
    : privateRehearsal ? broadcast ? "Ready to rehearse" : privateSession ? "Opening rehearsal" : "Load entries to begin" : "Waiting for the host";

  const activeView = view && view.id === broadcast?.id ? view.mode : "stage";
  const showLadder = activeView === "ladder" && complete && !rolling;
  const showBracket = activeView === "bracket" && complete && !rolling;
  const showResults = showLadder || showBracket;
  const showReplay = activeView === "replay" && Boolean(broadcast?.videoUrl);
  const selectView = (mode: "bracket" | "ladder" | "stage" | "replay") => {
    if (broadcast) setView({ id: broadcast.id, mode });
  };

  return (
    <main className={styles.screen} ref={screen} data-presentation={presentation} data-bracket={showBracket}>
      <div className={styles.shell}>
        <header className={styles.heading}>
          <div>
            <p className={styles.brand}>Rack &amp; Frame</p>
            <h1>{heading}</h1>
            <p className={styles.sub}>{competitionId ? "Official competition draw"
              : privateRehearsal ? total ? `Private rehearsal · ${total - pendingEntrants} approved · ${pendingEntrants} awaiting approval` : "Private rehearsal with current entrants"
              : `Practice draw · ${total} fictional players`}</p>
          </div>
          <span className={styles.status}><i data-live={rolling || (players.length > 0 && !complete)} aria-hidden="true" />{state}</span>
        </header>
        <div className={styles.toolbar} aria-label="Draw view">
          {complete && !rolling && (!broadcast?.recordOnly || broadcast.videoUrl) ? (
            <>
              <button type="button" aria-pressed={showBracket} onClick={() => selectView("bracket")}>Show whole bracket</button>
              <button type="button" aria-pressed={showLadder} onClick={() => selectView("ladder")}>Show round-by-round ladder</button>
            </>
          ) : null}
          {showResults || broadcast?.videoUrl ? (
            <button type="button" onClick={() => selectView(showResults || showReplay ? "stage" : "replay")}>
              {showResults ? "Back to draw" : showReplay ? "Show draw stage" : "Watch replay"}
            </button>
          ) : null}
          {voiceSession && broadcast && !complete && (privateRehearsal || soundState) ? (
            <button type="button" disabled={soundState === "loading"} onClick={() => void toggleSound()}>
              {soundState === "loading" ? "Loading voice…" : soundState === "enabled" ? "Mute sound" : "Enable sound"}
            </button>
          ) : null}
          <button type="button" onClick={() => void togglePresentation()}>{presentation ? "Exit full screen" : "Full screen"}</button>
        </div>
        {broadcast?.roundSchedule?.length && !presentation ? (
          <div className={styles.proposedSchedule}>
            <strong>{broadcast.published ? "Round deadlines" : "Proposed round dates"}</strong>
            <ul>
              {broadcast.roundSchedule.map(({ name, label, dateTime, matchNight }, index) => (
                <li key={index}>
                  <strong>{name}</strong> · {dateTime ? <time dateTime={dateTime}>{label}</time> : label}
                  {matchNight ? <><br /><time dateTime={matchNight.dateTime}>{matchNight.label}</time></> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {privateRehearsal && !broadcast ? (
          <aside className={styles.host} aria-label={privateWatch ? "Private viewing access" : "Private rehearsal controls"}>
            <div className={styles.actions}>
              {!privateWatch ? (
                <button className={styles.primary} type="button" disabled={loadingEntrants || Boolean(privateSession && !issue)} onClick={() => void newPrivateRehearsal()}>
                  {loadingEntrants ? "Loading entries…" : "Load current entries"}
                </button>
              ) : null}
              <Link href={`/auth/sign-in?next=${encodeURIComponent(privateReturnPath)}`}>Sign in</Link>
            </div>
            <p>Use the same System Owner account on both devices. The rehearsal link expires after 24 hours.</p>
          </aside>
        ) : null}
        {isHost && broadcast ? (
          <div hidden={showResults || showReplay}>
            <HostControls key={broadcast.id} broadcast={broadcast} onUpdate={onHostUpdate} stage={stage} settling={settling}
              batch={batch} newRehearsal={privateRehearsal ? newPrivateRehearsal : undefined}
              narration={voiceSession ? {
                audio: currentSound?.stream,
                enableAudio: () => toggleSound(true),
                durationMs: (name) => voice.current?.player.durationMs(name) ?? 0,
                roster: () => voice.current?.roster ?? [],
              } : undefined} />
          </div>
        ) : null}
        <div className={styles.content}>
          {showBracket ? <DrawBracket entrants={broadcast?.ladderEntrants ?? players} schedule={broadcast?.roundSchedule} /> : null}
          {showLadder ? <DrawLadder key={broadcast?.id} entrants={broadcast?.hamiltonHandicaps ? players : broadcast?.ladderEntrants ?? players}
            hamiltonHandicaps={broadcast?.hamiltonHandicaps} schedule={broadcast?.roundSchedule} /> : null}
          {showReplay && broadcast?.videoUrl ? (
            <section className={styles.video} aria-label="Video replay">
              <video controls playsInline preload="metadata" src={broadcast.videoUrl} aria-label={`${heading} draw video replay`} />
            </section>
          ) : null}
          <section hidden={showResults || showReplay} className={styles.stage} aria-label="Draw stage">
            <canvas ref={stage} width={stageWidth} height={stageHeight} aria-hidden="true" />
            <p className="sr-only" aria-live="polite" aria-atomic="true">
              {revealLabel ? `${revealLabel} · ` : ""}
              {rolling ? "Drawing player…" : complete ? `Draw complete · Last drawn ${current}` : current ?? "Ready for the draw"}
              {caption && !caption.slot && current && !rolling ? " · Through to the next round" : ""}
            </p>
          </section>
        </div>
        {!isHost && complete && !broadcast?.videoUrl && !showResults ? <p className={styles.notice} role="status">The video replay is being prepared. It will appear here when ready.</p> : null}
        {soundError ? <p className={styles.notice} role="status">{soundError}</p> : null}
        {issue ? <p className={styles.notice} role="status">{issue}</p> : null}
      </div>
    </main>
  );
}
