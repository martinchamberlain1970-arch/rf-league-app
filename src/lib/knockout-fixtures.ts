export const competitionFixturesPath = "/competition-fixtures";

export type KnockoutFixtureLabel = {
  id: string;
  competitionId: string;
  competitionName: string;
  round: string;
  matchNumber: number;
  home: string;
  away: string;
  status: "Awaiting opponent" | "Awaiting match date" | "Ready to play" | "In progress" | "Result confirmed" | "Bye" | "Void";
  schedule: string[];
  handicap?: {
    home: { name: string; handicap: number; divisionOne?: boolean }[];
    away: { name: string; handicap: number; divisionOne?: boolean }[];
    start?: { homeHandicap: number; awayHandicap: number; homeStart: number; awayStart: number };
  };
  score?: string;
  winner?: string;
  scorecardPath?: string;
  canContact?: boolean;
};

export const signedHandicap = (handicap: number) => handicap > 0 ? `+${handicap}` : String(handicap);

export const playerWithHandicap = (name: string, handicap?: number) =>
  handicap === undefined ? name : `${name} (${signedHandicap(handicap)})`;

// Published draws need the full recorded name, not an optional short display name.
export const competitionPlayerName = (player: { full_name?: string | null; display_name?: string | null }) =>
  player.full_name?.trim() || player.display_name?.trim() || undefined;
