import type { OfficialDrawRound } from "./official-draw-schedule";

export const practicePlayers = [
  "Alex Mercer", "Jamie Vale", "Sam Brook", "Riley Hart",
  "Casey Reed", "Morgan Ellis", "Taylor Lane", "Charlie Moss",
] as const;

export const largePracticePlayers = [
  ...practicePlayers,
  "Jordan Blake", "Drew Spencer", "Robin Chase", "Kendall Hayes", "Ellis Carter",
  "Frankie Quinn", "Jules Reed", "Avery Stone", "Harper Cole", "Parker Wells",
  "Sasha Lane", "Cameron Shaw", "Devon Rivers", "Jess Rowan", "Reese Palmer",
] as const;
export const practiceReplayLimitMb = 20;
export const privatePracticeMediaBucket = "private-lee-ford-media";
export const privatePracticeReplayLimitMb = 40;

export const practiceDrawPath = "/practice-draw/lee-ford";
export const practiceReplayBucket = "practice-draw-replays";
export const officialDrawPath = "/official-draw";
export const officialDrawApi = "/api/official-draw";
export const officialReplayBucket = "official-draw-replays";
export const practiceDrawApi = "/api/practice-draw/lee-ford";

export type PracticeBroadcast = {
  id: string;
  players: string[];
  revealAt: number | null;
  rollDurationMs: number | null;
  serverNow: number;
  videoUrl: string | null;
  pool?: string[];
  title?: string;
  started?: boolean;
  recordOnly?: boolean;
  published?: boolean;
  fixedHandicaps?: Record<string, number>;
  ladderEntrants?: string[];
  hamiltonHandicaps?: Record<string, number>;
  roundSchedule?: OfficialDrawRound[];
};

type PracticeDrawRow = {
  id: string;
  reveals: { seat: number; revealAt: string; startedAt?: string }[];
  replay_path: string | null;
  entrant_count?: number;
};

export function practiceSnapshot(row: PracticeDrawRow, now: number, videoUrl: string | null): PracticeBroadcast {
  const pool = row.entrant_count === largePracticePlayers.length ? [...largePracticePlayers] : [...practicePlayers];
  return { ...drawSnapshot(row, now, videoUrl, pool), pool };
}

export function drawSnapshot(row: Omit<PracticeDrawRow, "replay_path">, now: number, videoUrl: string | null, pool: readonly string[]): PracticeBroadcast {
  const next = row.reveals.findIndex(({ revealAt }) => Date.parse(revealAt) > now);
  const players = row.reveals.slice(0, next < 0 ? undefined : next).map(({ seat }) => pool[seat]);
  const pending = next < 0 ? null : row.reveals[next];
  const revealAt = pending ? Date.parse(pending.revealAt) : null;
  const rollDurationMs = revealAt === null ? null : pending?.startedAt ? revealAt - Date.parse(pending.startedAt) : 2_800;
  return { id: row.id, players, revealAt, rollDurationMs, serverNow: now, videoUrl };
}

export function shouldAcceptDrawSnapshot(previous: PracticeBroadcast | null, next: PracticeBroadcast) {
  if (!previous || previous.id !== next.id) return true;
  // A read can be timestamped after a reveal request while still carrying the older row.
  const progress = (snapshot: PracticeBroadcast) => snapshot.players.length * 2 + Number(snapshot.revealAt !== null);
  const progressChange = progress(next) - progress(previous);
  if (progressChange !== 0) return progressChange > 0;
  if ((previous.videoUrl && !next.videoUrl) || (previous.published && !next.published) || (previous.started && !next.started)) return false;
  return previous.serverNow <= next.serverNow &&
    (previous.revealAt !== next.revealAt || previous.rollDurationMs !== next.rollDurationMs ||
      previous.videoUrl !== next.videoUrl || previous.started !== next.started || previous.published !== next.published);
}

export function practicePollDelay(snapshot: PracticeBroadcast, pinned: boolean) {
  if (snapshot.revealAt !== null) return Math.max(90, snapshot.revealAt - snapshot.serverNow + 30);
  if (snapshot.videoUrl) return pinned && (snapshot.published ?? true) ? 0 : 15_000;
  if (snapshot.started === false) return 2_000;
  return snapshot.players.length === (snapshot.pool ?? practicePlayers).length ? 2_000 : 650;
}
