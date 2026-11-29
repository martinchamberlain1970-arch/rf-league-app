import { practicePlayers } from "./lee-ford-practice";

export const stageWidth = 960;
export const stageHeight = 760;

const reelSpacing = 70;
const reelCenter = 294;

const reelSpeed = 0.0055;
export const reelRockDuration = 680;

export function practiceReelOffset(elapsed: number) {
  return Math.max(0, elapsed) * reelSpeed;
}

export function practiceReelLanding(players: readonly string[], from: number, winner: string) {
  const remaining = practicePlayers.filter((player) => !players.includes(player));
  const index = remaining.findIndex((player) => player === winner);
  if (index < 0) return { target: from, duration: 0 };
  const target = index + Math.ceil((from + 0.7 - index) / remaining.length) * remaining.length;
  // Begin braking at the same speed as the moving reel and finish at rest.
  const duration = 2 * (target - from) / reelSpeed;
  return { target, duration };
}

export function practiceReelBrakingOffset(from: number, target: number, progress: number) {
  const elapsed = Math.min(1, Math.max(0, progress));
  return from + (target - from) * (1 - (1 - elapsed) ** 2);
}

export function practiceReelRockOffset(target: number, progress: number) {
  const elapsed = Math.min(1, Math.max(0, progress));
  if (elapsed === 0 || elapsed === 1) return target;
  const swing = Math.sin(Math.PI * 2 * elapsed) * Math.sin(Math.PI * elapsed) ** 2;
  return target + 0.62 * swing * (1 - 0.55 * elapsed);
}

export function paintPracticeStage(
  context: CanvasRenderingContext2D,
  players: readonly string[],
  offset: number | null,
  reducedMotion: boolean,
  settledFromPlayers?: readonly string[]
) {
  const rolling = offset !== null && !settledFromPlayers;
  const remaining = practicePlayers.filter((player) => !(settledFromPlayers ?? players).includes(player));
  const latest = players.at(-1);
  const ready = !rolling && players.length === 0;
  const position = Math.min(players.length + (rolling || ready ? 1 : 0), practicePlayers.length);
  const background = context.createRadialGradient(480, 244, 32, 480, 244, 620);
  background.addColorStop(0, "#175245");
  background.addColorStop(1, "#0c1721");
  context.fillStyle = background;
  context.fillRect(0, 0, stageWidth, stageHeight);
  context.textAlign = "center";
  context.textBaseline = "middle";

  const text = (label: string, x: number, y: number, font: string, color: string) => {
    context.font = font + " system-ui, sans-serif";
    context.fillStyle = color;
    context.fillText(label, x, y);
  };

  text("RACK & FRAME  /  PRACTICE DRAW", 480, 46, "700 22px", "#93ddbf");
  text("Lee Ford Singles", 480, 98, "800 56px", "#faf5e8");
  text(`MATCH ${Math.ceil(position / 2)}  /  PLAYER ${position} OF ${practicePlayers.length}`, 480, 151, "700 22px", "#93ddbf");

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
      text(remaining[item], 480, reelCenter + shift * reelSpacing, `750 ${fontSize}px`, focus > 0.48 ? "#fff0cb" : "#96b1aa");
    }
  } else {
    text(rolling ? "Drawing player…" : latest ?? "Ready for the draw", 480, reelCenter, "780 52px", "#fff0cb");
  }
  context.restore();

  text(rolling ? "DRAWING PLAYER" : ready ? "WAITING FOR THE HOST" : players.length === practicePlayers.length ? "DRAW COMPLETE" : "PLAYER DRAWN",
    480, 449, "700 21px", "#93ddbf");

  for (let match = 0; match < 4; match++) {
    const x = 41;
    const y = 481 + match * 62;
    const home = match * 2;
    context.fillStyle = "#122c30";
    context.beginPath();
    context.roundRect(x, y, 878, 54, 9);
    context.fill();
    text(`MATCH ${match + 1}`, 126, y + 27, "700 21px", "#93ddbf");
    text(players[home] ?? "—", 332, y + 27, "680 28px", "#faf5e8");
    text("vs", 530, y + 27, "500 23px", "#a7c1b7");
    text(players[home + 1] ?? "—", 729, y + 27, "680 28px", "#faf5e8");
  }
}
