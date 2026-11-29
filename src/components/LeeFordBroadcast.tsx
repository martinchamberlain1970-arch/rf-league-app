"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import useAdminStatus from "@/components/useAdminStatus";
import { isSuperRole } from "@/lib/app-roles";
import { practiceDrawApi, practiceDrawPath, practicePlayers, practiceReplayBucket, type PracticeBroadcast } from "@/lib/lee-ford-practice";
import { recordPracticeReplay } from "@/lib/lee-ford-replay";
import { supabase } from "@/lib/supabase";
import styles from "./LeeFordBroadcast.module.css";

type Replay = Awaited<ReturnType<typeof recordPracticeReplay>>;

async function hostRequest(action: Record<string, unknown>) {
  const { data } = await supabase?.auth.getSession() ?? { data: null };
  if (!data?.session) throw new Error("Sign in to host this rehearsal.");
  const response = await fetch(practiceDrawApi, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
    body: JSON.stringify(action),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "The broadcast could not be updated.");
  return result;
}

function HostControls({ broadcast, onUpdate }: { broadcast: PracticeBroadcast; onUpdate: (value: PracticeBroadcast) => void }) {
  const admin = useAdminStatus();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState(0);
  const attempted = useRef("");
  const rendered = useRef<{ id: string; replay: Replay } | null>(null);
  const complete = broadcast.players.length === practicePlayers.length;
  const allowed = isSuperRole(admin.role);

  const saveReplay = useCallback(async () => {
    if (busy || !supabase || !complete || broadcast.videoUrl) return;
    setMessage("");
    setBusy("replay");
    try {
      const replay = rendered.current?.id === broadcast.id ? rendered.current.replay : await recordPracticeReplay(broadcast.players, setProgress);
      rendered.current = { id: broadcast.id, replay };
      const { path, token } = await hostRequest({ id: broadcast.id, action: "upload", extension: replay.extension });
      const upload = await supabase.storage.from(practiceReplayBucket).uploadToSignedUrl(path, token, replay.video, {
        contentType: replay.video.type, cacheControl: "31536000",
      });
      if (upload.error) throw new Error("The video upload failed. Try saving the replay again.");
      onUpdate(await hostRequest({ id: broadcast.id, action: "publish", path }));
      setMessage("Video replay is live on the audience link.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The replay could not be saved.");
    } finally {
      setBusy("");
    }
  }, [broadcast.id, broadcast.players, broadcast.videoUrl, busy, complete, onUpdate]);

  useEffect(() => {
    if (!allowed || !complete || broadcast.videoUrl || attempted.current === broadcast.id) return;
    const timer = setTimeout(() => {
      attempted.current = broadcast.id;
      void saveReplay();
    }, 100);
    return () => clearTimeout(timer);
  }, [allowed, broadcast.id, broadcast.videoUrl, complete, saveReplay]);

  async function run(action: "draw" | "new") {
    if (busy) return;
    setBusy(action);
    setMessage("");
    try {
      onUpdate(await hostRequest({ id: broadcast.id, action, expectedCount: broadcast.players.length }));
      if (action === "new") setProgress(0);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The broadcast could not be updated.");
    } finally {
      setBusy("");
    }
  }

  async function copyLink() {
    const url = new URL(`${practiceDrawPath}/${broadcast.id}`, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Audience link copied.");
    } catch {
      setMessage("Open the audience view and copy the address from your browser.");
    }
  }

  if (admin.loading) return <p className={styles.host}>Checking host access…</p>;
  if (!admin.userId) return <aside className={styles.host}><Link href={`/auth/sign-in?next=${encodeURIComponent(practiceDrawPath + "/host")}`}>Sign in to host the draw</Link></aside>;
  if (!allowed) return <p className={styles.host}>System Owner access is required to host this draw.</p>;

  return (
    <aside className={styles.host} aria-label="Host controls">
      <div className={styles.actions}>
        {!complete ? (
          <button className={styles.primary} type="button" disabled={Boolean(busy) || broadcast.revealAt !== null} onClick={() => void run("draw")}>Draw player</button>
        ) : broadcast.videoUrl ? (
          <button className={styles.primary} type="button" disabled={Boolean(busy)} onClick={() => void run("new")}>Start a new rehearsal</button>
        ) : (
          <button className={styles.primary} type="button" disabled={Boolean(busy)} onClick={() => void saveReplay()}>
            {busy === "replay" ? `Saving replay · ${progress}%` : "Save video replay"}
          </button>
        )}
        <button type="button" onClick={() => void copyLink()}>Copy audience link</button>
        <Link href={`${practiceDrawPath}/${broadcast.id}`} target="_blank" rel="noreferrer">Open audience view ↗</Link>
      </div>
      <p aria-live="polite">{busy === "replay" ? "Keep this tab in front while the video is prepared." : message || "The replay is saved after the final player is drawn."}</p>
    </aside>
  );
}

export default function LeeFordBroadcast({ host = false, sessionId }: { host?: boolean; sessionId?: string }) {
  const [broadcast, setBroadcast] = useState<PracticeBroadcast | null>(null);
  const [issue, setIssue] = useState("");
  const changedAt = useRef(0);

  const accept = useCallback((value: PracticeBroadcast) => {
    setBroadcast((current) => {
      if (current?.id === value.id && current.serverNow > value.serverNow) return current;
      return value;
    });
    setIssue("");
  }, []);

  const onHostUpdate = useCallback((value: PracticeBroadcast) => {
    changedAt.current++;
    accept(value);
  }, [accept]);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let fetching = false;
    const controller = new AbortController();
    const url = sessionId ? `${practiceDrawApi}?session=${encodeURIComponent(sessionId)}` : practiceDrawApi;
    let delay = 2_000;
    const pump = async () => {
      if (disposed || fetching) return;
      fetching = true;
      const generation = changedAt.current;
      try {
        if (document.visibilityState !== "hidden") {
          const response = await fetch(url, { signal: controller.signal });
          const value = await response.json();
          if (!response.ok) throw new Error(value.error ?? "Waiting to reconnect.");
          if (!disposed && changedAt.current === generation) accept(value);
          const beforeReveal = value.revealAt === null ? null : value.revealAt - value.serverNow;
          delay = beforeReveal !== null ? Math.max(250, Math.min(1_100, beforeReveal + 80))
            : value.videoUrl ? (sessionId ? 0 : 15_000) : value.players.length === 0 ? 4_000 : 2_000;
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
  }, [accept, sessionId]);

  const players = broadcast?.players ?? [];
  const rolling = broadcast?.revealAt != null;
  const complete = players.length === practicePlayers.length;
  const current = players.at(-1);
  const position = Math.min(players.length + (rolling || !current ? 1 : 0), practicePlayers.length);
  const state = broadcast?.videoUrl ? "Replay available" : complete ? "Draw complete" : rolling || players.length ? "Live rehearsal" : "Waiting for the host";

  return (
    <main className={styles.screen}>
      <div className={styles.shell}>
        <header className={styles.heading}>
          <div>
            <p className={styles.brand}>Rack &amp; Frame</p>
            <h1>Lee Ford Singles</h1>
            <p className={styles.sub}>Practice draw · eight fictional players</p>
          </div>
          <span className={styles.status}><i data-live={rolling || (players.length > 0 && !complete)} aria-hidden="true" />{state}</span>
        </header>
        {broadcast?.videoUrl && !host ? (
          <section className={styles.video} aria-label="Video replay">
            <video controls playsInline preload="metadata" src={broadcast.videoUrl} aria-label="Lee Ford Singles practice draw video replay" />
          </section>
        ) : (
          <section className={`${styles.stage} ${rolling ? styles.rolling : ""}`} aria-label="Draw stage">
            <div className={styles.orbit} aria-hidden="true"><i /><i /><i /></div>
            <div className={styles.ball} aria-hidden="true"><span>{String(position).padStart(2, "0")}</span></div>
            <div className={styles.reveal} aria-live="polite" aria-atomic="true">
              <p>Match {Math.ceil(position / 2)} <span aria-hidden="true">/</span> Player {position} of {practicePlayers.length}</p>
              <strong key={rolling ? "rolling" : current ?? "waiting"}>{rolling ? "Drawing player…" : current ?? "The table is set"}</strong>
            </div>
          </section>
        )}
        {host && broadcast ? <HostControls key={broadcast.id} broadcast={broadcast} onUpdate={onHostUpdate} /> : null}
        {host && broadcast?.videoUrl ? <video className={styles.preview} controls playsInline preload="metadata" src={broadcast.videoUrl} aria-label="Published video replay" /> : null}
        {!host && complete && !broadcast?.videoUrl ? <p className={styles.notice} role="status">The video replay is being prepared. It will appear here when ready.</p> : null}
        {issue ? <p className={styles.notice} role="status">{issue}</p> : null}
        <ol className={styles.pairings} aria-label="Practice draw pairings">
          {Array.from({ length: 4 }, (_, match) => (
            <li key={match}>
              <p>Match {match + 1}</p>
              <div>
                <strong>{players[match * 2] ?? "Awaiting draw"}</strong>
                <span>vs</span>
                <strong>{players[match * 2 + 1] ?? "Awaiting draw"}</strong>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </main>
  );
}
