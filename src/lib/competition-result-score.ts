type ResultFrame = {
  winner_player_id: string | null;
  is_walkover_award: boolean;
};

export function confirmedFrameScore(
  frames: ReadonlyArray<ResultFrame>,
  homeIds: ReadonlyArray<string>,
  awayIds: ReadonlyArray<string>,
): string | null {
  if (frames.some((frame) => frame.is_walkover_award)) return null;
  const home = new Set(homeIds);
  const away = new Set(awayIds);
  let homeWins = 0;
  let awayWins = 0;
  for (const frame of frames) {
    if (frame.winner_player_id && home.has(frame.winner_player_id)) homeWins += 1;
    else if (frame.winner_player_id && away.has(frame.winner_player_id)) awayWins += 1;
  }
  return homeWins + awayWins ? `${homeWins}–${awayWins}` : null;
}
