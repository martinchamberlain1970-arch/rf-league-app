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
    home: { name: string; handicap: number }[];
    away: { name: string; handicap: number }[];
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
