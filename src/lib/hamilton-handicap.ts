import { hamiltonEloTargetBases } from "@/lib/public-competition-entry";

export function hamiltonTarget(round: number, totalRounds: number, handicap: number) {
  const stage = round >= Math.max(1, totalRounds - 1) ? "late" : "early";
  return hamiltonEloTargetBases[stage] + handicap;
}

export function hamiltonTargets(round: number, totalRounds: number, homeHandicap: number, awayHandicap: number) {
  return {
    home: hamiltonTarget(round, totalRounds, homeHandicap),
    away: hamiltonTarget(round, totalRounds, awayHandicap),
  };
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
