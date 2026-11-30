import { isHamiltonCompetitionName } from "@/lib/public-competition-entry";

export const usesHamiltonEloTargets = (name: string) => isHamiltonCompetitionName(name) && name.endsWith(" - 2026/2027");

export function hamiltonTargets(round: number, totalRounds: number, homeHandicap: number, awayHandicap: number) {
  const multiplier = round >= Math.max(1, totalRounds - 1) ? 2 : 1;
  return { home: (200 + homeHandicap) * multiplier, away: (200 + awayHandicap) * multiplier };
}

export function hamiltonWinner(homeScore: number, awayScore: number, targets: { home: number; away: number }) {
  if (![homeScore, awayScore].every((score) => Number.isSafeInteger(score) && score >= 0)) {
    return { error: "Enter valid final points for both players." } as const;
  }
  const homeReached = homeScore >= targets.home;
  const awayReached = awayScore >= targets.away;
  if (!homeReached && !awayReached) return { error: "One player must reach their points target." } as const;
  if (homeReached && awayReached) return { error: "Only one player can reach their target. Check the final scores." } as const;
  return { winnerSide: homeReached ? "home" : "away" } as const;
}
