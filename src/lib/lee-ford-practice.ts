export const practicePlayers = [
  "Alex Mercer", "Jamie Vale", "Sam Brook", "Riley Hart",
  "Casey Reed", "Morgan Ellis", "Taylor Lane", "Charlie Moss",
] as const;

export const practiceDrawPath = "/practice-draw/lee-ford";
export const practiceReplayBucket = "practice-draw-replays";
export const practiceDrawApi = "/api/practice-draw/lee-ford";

export type PracticeBroadcast = {
  id: string;
  players: string[];
  revealAt: number | null;
  rollDurationMs: number | null;
  serverNow: number;
  videoUrl: string | null;
};

type PracticeDrawRow = {
  id: string;
  reveals: { seat: number; revealAt: string; startedAt?: string }[];
  replay_path: string | null;
};

export function practiceSnapshot(row: PracticeDrawRow, now: number, videoUrl: string | null): PracticeBroadcast {
  const next = row.reveals.findIndex(({ revealAt }) => Date.parse(revealAt) > now);
  const players = row.reveals.slice(0, next < 0 ? undefined : next).map(({ seat }) => practicePlayers[seat]);
  const pending = next < 0 ? null : row.reveals[next];
  const revealAt = pending ? Date.parse(pending.revealAt) : null;
  const rollDurationMs = revealAt === null ? null : pending?.startedAt ? revealAt - Date.parse(pending.startedAt) : 2_800;
  return { id: row.id, players, revealAt, rollDurationMs, serverNow: now, videoUrl };
}

export function practicePollDelay(snapshot: PracticeBroadcast, pinned: boolean) {
  if (snapshot.revealAt !== null) return Math.max(90, snapshot.revealAt - snapshot.serverNow + 30);
  if (snapshot.videoUrl) return pinned ? 0 : 15_000;
  return snapshot.players.length === practicePlayers.length ? 2_000 : 650;
}
