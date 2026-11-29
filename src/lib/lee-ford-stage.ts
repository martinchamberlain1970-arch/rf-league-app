import { knockoutOpeningRound, knockoutSize } from "./knockout-draw";
import { practicePlayers } from "./lee-ford-practice";

export const stageWidth = 960;
export const stageHeight = 760;

const reelSpacing = 70;
const reelCenter = 294;

const reelSpeed = 0.0055;
export const reelTipReturnDuration = 480;

export function practiceReelOffset(elapsed: number) {
  return Math.max(0, elapsed) * reelSpeed;
}

export function practiceReelLanding(players: readonly string[], from: number, winner: string, pool: readonly string[] = practicePlayers) {
  const remaining = pool.filter((player) => !players.includes(player));
  const index = remaining.findIndex((player) => player === winner);
  if (index < 0) return { target: from, duration: 0 };
  const target = index + Math.ceil((from + 0.7 - index) / remaining.length) * remaining.length;
  // Begin braking at the same speed as the moving reel and finish at rest.
  const duration = Math.min(3_600, 2 * (target - from) / reelSpeed);
  return { target, duration };
}

export function practiceReelBrakingOffset(from: number, target: number, progress: number) {
  const elapsed = Math.min(1, Math.max(0, progress));
  return from + (target - from) * (1 - (1 - elapsed) ** 2);
}

export function reelTipsForward(pool: readonly string[], winner: string, drawn: number) {
  return pool.length - drawn > 2 && (pool.indexOf(winner) + drawn) % 3 === 0;
}

export function practiceReelTipReturn(target: number, progress: number) {
  const elapsed = Math.min(1, Math.max(0, progress));
  return target + 0.46 * (1 + Math.cos(Math.PI * elapsed)) / 2;
}

export function stagePairings(players: readonly string[], total: number) {
  return knockoutOpeningRound(Array.from({ length: total }, (_, index) => index)).map(({ home, away }) => ({
    home: players[home], away: away === null ? null : players[away],
    index: home, otherIndex: away,
  }));
}

export function paintPracticeStage(
  context: CanvasRenderingContext2D,
  players: readonly string[],
  offset: number | null,
  reducedMotion: boolean,
  settledFromPlayers?: readonly string[],
  pool: readonly string[] = practicePlayers,
  title?: string,
) {
  const rolling = offset !== null && !settledFromPlayers;
  const remaining = pool.filter((player) => !(settledFromPlayers ?? players).includes(player));
  const latest = players.at(-1);
  const ready = !rolling && players.length === 0;
  const position = Math.min(players.length + (rolling || ready ? 1 : 0), pool.length);
  const background = context.createRadialGradient(480, 244, 32, 480, 244, 620);
  background.addColorStop(0, "#175245");
  background.addColorStop(1, "#0c1721");
  context.fillStyle = background;
  context.fillRect(0, 0, stageWidth, stageHeight);
  context.textAlign = "center";
  context.textBaseline = "middle";

  const text = (label: string, x: number, y: number, font: string, color: string, width = 900) => {
    context.font = font + " system-ui, sans-serif";
    context.fillStyle = color;
    context.fillText(label, x, y, width);
  };

  text(title ? "RACK & FRAME  /  OFFICIAL DRAW" : "RACK & FRAME  /  PRACTICE DRAW", 480, 46, "700 22px", "#93ddbf");
  text(title ?? "Lee Ford Singles", 480, 98, "800 56px", "#faf5e8");
  const { byes } = knockoutSize(pool.length);
  if (pool.length) {
    text(`${position <= byes ? "BYE SLOT  /  " : ""}ENTRY ${position} OF ${pool.length}`, 480, 151, "700 22px", "#93ddbf");
  }

  context.save();
  context.beginPath();
  context.roundRect(105, 181, 750, 226, 20);
  context.clip();
  context.fillStyle = "#0e272b";
  context.fillRect(105, 181, 750, 226);
  context.fillStyle = "#1e483e";
  context.fillRect(105, reelCenter - 36, 750, 72);
  context.strokeStyle = "#b79556";
  context.lineWidth = 2;
  context.strokeRect(107, reelCenter - 36, 746, 72);

  if (offset !== null && remaining.length && !reducedMotion) {
    const base = Math.floor(offset);
    for (let delta = -2; delta <= 2; delta++) {
      const item = (base + delta + remaining.length * 2) % remaining.length;
      const shift = delta - (offset - base);
      const focus = Math.max(0, 1 - Math.abs(shift));
      const fontSize = 45 + 7 * focus;
      text(remaining[item], 480, reelCenter + shift * reelSpacing, `750 ${fontSize}px`, focus > 0.48 ? "#fff0cb" : "#96b1aa", 716);
    }
  } else {
    text(rolling ? "Drawing player…" : latest ?? "Ready for the draw", 480, reelCenter, "780 52px", "#fff0cb", 716);
  }
  context.restore();

  text(rolling ? "DRAWING PLAYER" : ready ? "WAITING FOR THE HOST" : players.length === pool.length ? "DRAW COMPLETE" : "PLAYER DRAWN",
    480, 449, "700 21px", "#93ddbf");

  const pairs = stagePairings(players, pool.length);
  const current = pairs.findIndex(({ index, otherIndex }) => index === position - 1 || otherIndex === position - 1);
  const first = Math.min(Math.max(0, current - 1), Math.max(0, pairs.length - 4));
  pairs.slice(first, first + 4).forEach(({ home, away }, index) => {
    const y = 481 + index * 62;
    context.fillStyle = "#122c30";
    context.beginPath();
    context.roundRect(41, y, 878, 54, 9);
    context.fill();
    text(`TIE ${first + index + 1}`, 111, y + 27, "700 21px", "#93ddbf");
    text(home ?? "—", 309, y + 27, "680 28px", "#faf5e8", 246);
    text(away === null ? "" : "vs", 455, y + 27, "500 23px", "#a7c1b7");
    text(away === null ? "Bye" : away ?? "—", 686, y + 27, "680 28px", "#faf5e8", 360);
  });
}
