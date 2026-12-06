import type { ScorecardParticipants } from "@/lib/competition-scorecard-links";
import { scorecardSide } from "@/lib/competition-scorecard-links";

export function opponentPlayerIds(match: ScorecardParticipants, requesterPlayerId: string | null) {
  return opponentPlayerIdsBySide(scorecardSide(match, "home"), scorecardSide(match, "away"), requesterPlayerId);
}

export function opponentPlayerIdsBySide(home: string[], away: string[], requesterPlayerId: string | null) {
  if (!home.length || !away.length) return null;
  if (requesterPlayerId && home.includes(requesterPlayerId)) return away;
  if (requesterPlayerId && away.includes(requesterPlayerId)) return home;
  return null;
}

export function opponentTeamIds(homeTeamId: string | null, awayTeamId: string | null,
  requesterTeamIds: string[]) {
  if (!homeTeamId || !awayTeamId) return null;
  if (requesterTeamIds.includes(homeTeamId)) return [awayTeamId];
  if (requesterTeamIds.includes(awayTeamId)) return [homeTeamId];
  return null;
}
