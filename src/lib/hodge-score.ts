export const isHodgeCup = (name?: string | null) => /^Hodge Cup \(Triples\)( - |$)/.test(name ?? "");

export type HodgeSide = "home" | "away";

export function scoreHodgeCup(
  frames: ReadonlyArray<{ home: number; away: number }>,
  blackWinners: ReadonlyArray<HodgeSide | null> = [],
) {
  if (frames.length < 1 || frames.length > 6 || frames.some(({ home, away }) =>
    !Number.isSafeInteger(home) || !Number.isSafeInteger(away) || home < 0 || away < 0 || home === away
  )) {
    return { error: "Enter both scores for each frame played. Individual frames cannot be tied." } as const;
  }

  let home = 0;
  let away = 0;
  for (let frameIndex = 0; frameIndex < frames.length; frameIndex += 1) {
    if (Math.max(home, away) >= 5) {
      return { error: "Remove any frames entered after a team reached five points." } as const;
    }
    const frame = frames[frameIndex];
    if (frame.home > frame.away) home += 1;
    else away += 1;
    if (frameIndex >= 3) {
      const pairIndex = frameIndex - 3;
      const first = frames[pairIndex];
      const aggregate = first.home + frame.home - first.away - frame.away;
      const bonusWinner = aggregate > 0 ? "home" : aggregate < 0 ? "away" : blackWinners[pairIndex];
      if (bonusWinner !== "home" && bonusWinner !== "away") {
        return { error: `Frames ${pairIndex + 1} and ${frameIndex + 1} are level on aggregate. Select who won the respotted black.` } as const;
      }
      if (bonusWinner === "home") home += 1;
      else away += 1;
    }
  }

  if (Math.max(home, away) < 5) return { error: "Enter more frames until one team reaches five points." } as const;

  return { home, away, winnerSide: home > away ? "home" : "away" } as const;
}
