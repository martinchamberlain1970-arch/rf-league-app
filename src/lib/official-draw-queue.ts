export const officialDrawQueuePath = "/official-draw/host";
export const officialDrawQueueApi = "/api/official-draw/queue";

export type OfficialDrawQueueItem = {
  id: string;
  name: string;
  approved: number;
  state: "ready" | "in_progress" | "recorded" | "published" | "blocked";
  reason?: string;
};

export function nextOfficialDraw(queue: readonly OfficialDrawQueueItem[], currentId: string) {
  const current = queue.findIndex(({ id }) => id === currentId);
  return [...queue.slice(current + 1), ...queue.slice(0, Math.max(0, current))]
    .find(({ state }) => state === "ready" || state === "in_progress");
}
