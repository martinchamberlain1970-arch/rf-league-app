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

function paintSnookerTable(context: CanvasRenderingContext2D) {
  const rounded = (x: number, y: number, width: number, height: number, radius: number, colour: string | CanvasGradient) => {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
    context.fillStyle = colour;
    context.fill();
  };
  const wood = context.createLinearGradient(0, 168, 0, 643);
  wood.addColorStop(0, "#8a5335");
  wood.addColorStop(0.18, "#4d281e");
  wood.addColorStop(0.82, "#351c17");
  wood.addColorStop(1, "#6d3d28");
  rounded(18, 177, 924, 476, 31, "#081315");
  rounded(18, 168, 924, 476, 31, wood);
  rounded(32, 181, 896, 450, 26, "#b08b56");
  rounded(37, 186, 886, 440, 22, "#254438");

  const baize = context.createLinearGradient(0, 198, 0, 613);
  baize.addColorStop(0, "#226a45");
  baize.addColorStop(0.47, "#1d6541");
  baize.addColorStop(1, "#124b31");
  rounded(50, 198, 860, 416, 16, baize);

  context.strokeStyle = "#d0e5bd80";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(236, 203);
  context.lineTo(236, 608);
  context.stroke();
  context.beginPath();
  context.arc(236, 406, 69, Math.PI / 2, Math.PI * 1.5);
  context.stroke();

  for (const [x, y] of [[50,198], [480,192], [910,198], [50,614], [480,620], [910,614]]) {
    context.beginPath();
    context.arc(x, y, 17, 0, Math.PI * 2);
    context.fillStyle = "#b08b56";
    context.fill();
    context.beginPath();
    context.arc(x, y, 13, 0, Math.PI * 2);
    context.fillStyle = "#081715";
    context.fill();
  }

  const ball = (x: number, y: number, colour: string) => {
    const shade = context.createRadialGradient(x - 2.5, y - 3, 0, x, y, 8);
    shade.addColorStop(0, "#ffffff");
    shade.addColorStop(0.23, colour);
    shade.addColorStop(1, "#111c17");
    context.beginPath();
    context.arc(x, y, 8, 0, Math.PI * 2);
    context.fillStyle = shade;
    context.fill();
  };
  ball(78, 266, "#f7f2d7");
  ball(81, 330, "#efca39");
  ball(236, 406, "#af704d");
  ball(236, 475, "#29a84a");
  ball(480, 461, "#3699e4");
  ball(627, 426, "#ef82ae");
  for (let row = 0; row < 5; row++) {
    for (let red = 0; red <= row; red++) ball(649 + row * 15, 426 + (red - row / 2) * 17, "#d9353c");
  }
  ball(879, 272, "#454850");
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
  paintSnookerTable(context);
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
  context.roundRect(105, 212, 750, 165, 20);
  context.clip();
  context.fillStyle = "#0e272b";
  context.fillRect(105, 212, 750, 165);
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
    480, 408, "700 21px", "#93ddbf");

  const pairs = stagePairings(players, pool.length);
  const current = pairs.findIndex(({ index, otherIndex }) => index === position - 1 || otherIndex === position - 1);
  const first = Math.min(Math.max(0, current - 1), Math.max(0, pairs.length - 4));
  if (pairs.length > 4) {
    text(`MATCHES ${first + 1}–${first + 4} OF ${pairs.length}`, 480, 655, "700 15px", "#afe3be");
  }
  pairs.slice(first, first + 4).forEach(({ home, away }, index) => {
    const x = 18 + (index % 2) * 468;
    const y = 670 + Math.floor(index / 2) * 43;
    context.fillStyle = "#122a25";
    context.beginPath();
    context.roundRect(x, y, 456, 40, 7);
    context.fill();
    text(`MATCH ${first + index + 1}`, x + 53, y + 20, "700 15px", "#afe3be");
    text(home ?? "—", x + 177, y + 20, "680 19px", "#faf5e8", 135);
    text(away === null ? "" : "vs", x + 256, y + 20, "500 16px", "#a7c1b7");
    text(away === null ? "Bye" : away ?? "—", x + 355, y + 20, "680 19px", "#faf5e8", 166);
  });
}
