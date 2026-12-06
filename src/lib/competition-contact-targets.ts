import type { ScorecardParticipants } from "@/lib/competition-scorecard-links";
import { scorecardSide } from "@/lib/competition-scorecard-links";

export function opponentPlayerIds(match: ScorecardParticipants, requesterPlayerId: string | null, isOfficer: boolean) {
  return opponentPlayerIdsBySide(scorecardSide(match, "home"), scorecardSide(match, "away"), requesterPlayerId, isOfficer);
}

export function opponentPlayerIdsBySide(home: string[], away: string[], requesterPlayerId: string | null, isOfficer: boolean) {
  if (!home.length || !away.length) return null;
  if (requesterPlayerId && home.includes(requesterPlayerId)) return away;
  if (requesterPlayerId && away.includes(requesterPlayerId)) return home;
  return isOfficer ? [...home, ...away] : null;
}

export function opponentTeamIds(homeTeamId: string | null, awayTeamId: string | null,
  requesterTeamIds: string[], isOfficer: boolean) {
  if (!homeTeamId || !awayTeamId) return null;
  if (requesterTeamIds.includes(homeTeamId)) return [awayTeamId];
  if (requesterTeamIds.includes(awayTeamId)) return [homeTeamId];
  return isOfficer ? [homeTeamId, awayTeamId] : null;
}
