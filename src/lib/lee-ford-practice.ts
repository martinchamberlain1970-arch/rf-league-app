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
  serverNow: number;
  videoUrl: string | null;
};

type PracticeDrawRow = {
  id: string;
  reveals: { seat: number; revealAt: string }[];
  replay_path: string | null;
};

export function practiceSnapshot(row: PracticeDrawRow, now: number, videoUrl: string | null): PracticeBroadcast {
  const next = row.reveals.findIndex(({ revealAt }) => Date.parse(revealAt) > now);
  const players = row.reveals.slice(0, next < 0 ? undefined : next).map(({ seat }) => practicePlayers[seat]);
  return {
    id: row.id, players, revealAt: next < 0 ? null : Date.parse(row.reveals[next].revealAt), serverNow: now, videoUrl,
  };
}
