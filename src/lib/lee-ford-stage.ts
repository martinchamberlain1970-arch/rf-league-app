import { knockoutOpeningRound, knockoutSize } from "./knockout-draw";
import { practicePlayers } from "./lee-ford-practice";

export const stageWidth = 960;
export const stageHeight = 760;

const singleReelSpacing = 49;
const entrantSeparator = " / ";
export const reelCenter = 263;

const reelSpeed = 0.0055;
const reelTipOffset = 0.46;
export const reelTipReturnDuration = 480;
export const finalNameHoldMs = 1_200;

export function rehearsalPauseAfterReveal(total: number, revealed: number) {
  const matchSlotsFilled = revealed - knockoutSize(total).byes;
  return matchSlotsFilled > 0 && matchSlotsFilled % 2 === 0 ? 4_000 : 2_000;
}

export function practiceReelOffset(elapsed: number) {
  return Math.max(0, elapsed) * reelSpeed;
}

export function practiceReelLanding(players: readonly string[], from: number, winner: string, pool: readonly string[] = practicePlayers) {
  const remaining = pool.filter((player) => !players.includes(player));
  const index = remaining.findIndex((player) => player === winner);
  if (index < 0) return { target: from, brakingTarget: from, duration: 0, exponent: 2 };
  const target = index + Math.ceil((from + 0.7 - index) / remaining.length) * remaining.length;
  const tip = remaining.length > 2 && (pool.indexOf(winner) + players.length) % 3 === 0;
  const brakingTarget = target + (tip ? reelTipOffset : 0);
  const travelTime = (brakingTarget - from) / reelSpeed;
  const duration = Math.min(2 * travelTime, Math.max(3_600, 1.35 * travelTime));
  // Match the rolling speed at the handoff and decelerate all the way to the stop.
  return { target, brakingTarget, duration, exponent: duration / travelTime };
}

export function practiceReelBrakingOffset(from: number, landing: ReturnType<typeof practiceReelLanding>, progress: number) {
  const elapsed = Math.min(1, Math.max(0, progress));
  return landing.brakingTarget - (landing.brakingTarget - from) * (1 - elapsed) ** landing.exponent;
}

export function practiceReelTipReturn(target: number, progress: number) {
  const elapsed = Math.min(1, Math.max(0, progress));
  return target + reelTipOffset * (1 + Math.cos(Math.PI * elapsed)) / 2;
}

export function stagePairings(players: readonly string[], total: number) {
  return knockoutOpeningRound(Array.from({ length: total }, (_, index) => index)).map(({ home, away }) => ({
    home: players[home], away: away === null ? null : players[away],
    index: home, otherIndex: away,
  }));
}

function paintSnookerTable(context: CanvasRenderingContext2D, matchNight: boolean) {
  const rounded = (x: number, y: number, width: number, height: number, radius: number, colour: string | CanvasGradient) => {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
    context.fillStyle = colour;
    context.fill();
  };
  const wood = context.createLinearGradient(0, 168, 0, 643);
  wood.addColorStop(0, matchNight ? "#75462d" : "#8a5335");
  wood.addColorStop(0.18, matchNight ? "#361f19" : "#4d281e");
  wood.addColorStop(0.82, matchNight ? "#291713" : "#351c17");
  wood.addColorStop(1, matchNight ? "#45271e" : "#6d3d28");
  rounded(18, 177, 924, 476, 31, "#081315");
  rounded(18, 168, 924, 476, 31, wood);
  rounded(32, 181, 896, 450, 26, matchNight ? "#806040" : "#b08b56");
  rounded(37, 186, 886, 440, 22, "#254438");

  const baize = context.createLinearGradient(0, 198, 0, 613);
  baize.addColorStop(0, "#226a45");
  baize.addColorStop(0.47, "#1d6541");
  baize.addColorStop(1, "#124b31");
  rounded(50, 198, 860, 416, 16, baize);

  if (matchNight) {
    // Stretch the overhead light along the table, with shade towards the cushions.
    context.save();
    context.beginPath();
    context.roundRect(50, 198, 860, 416, 16);
    context.clip();
    context.translate(480, 384);
    context.scale(1, 0.56);
    const light = context.createRadialGradient(0, 0, 45, 0, 0, 465);
    light.addColorStop(0, "#a6d56b55");
    light.addColorStop(0.49, "#8ecd6d27");
    light.addColorStop(0.77, "#062e2726");
    light.addColorStop(1, "#041b18b8");
    context.fillStyle = light;
    context.fillRect(-430, -400, 860, 820);
    context.restore();
  }

  context.strokeStyle = "#d0e5bd80";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(227, 203);
  context.lineTo(227, 608);
  context.stroke();
  context.beginPath();
  context.arc(227, 406, 70, Math.PI / 2, Math.PI * 1.5);
  context.stroke();

  for (const [x, y] of [[50,198], [480,192], [910,198], [50,614], [480,620], [910,614]]) {
    context.beginPath();
    context.arc(x, y, 17, 0, Math.PI * 2);
    context.fillStyle = matchNight ? "#b99865" : "#b08b56";
    context.fill();
    context.beginPath();
    context.arc(x, y, 13, 0, Math.PI * 2);
    context.fillStyle = "#081715";
    context.fill();
  }

  const ballRadius = 11.5;
  const ball = (x: number, y: number, colour: string) => {
    const shade = context.createRadialGradient(x - 2.5, y - 3, 0, x, y, ballRadius);
    shade.addColorStop(0, "#ffffff");
    shade.addColorStop(0.23, colour);
    shade.addColorStop(1, "#111c17");
    context.beginPath();
    context.arc(x, y, ballRadius, 0, Math.PI * 2);
    context.fillStyle = shade;
    context.fill();
  };
  ball(192, 431, "#f7f2d7");
  ball(227, 336, "#29a84a");
  ball(227, 406, "#af704d");
  ball(227, 476, "#efca39");
  ball(480, 406, "#3699e4");
  ball(695, 406, "#ef82ae");
  for (let row = 0; row < 5; row++) {
    for (let red = 0; red <= row; red++) {
      ball(719 + row * Math.sqrt(3) * ballRadius, 406 + (2 * red - row) * ballRadius, "#d9353c");
    }
  }
  ball(846, 406, "#454850");
}

export function drawRevealCaption(pairs: ReturnType<typeof stagePairings>, position: number) {
  const byes = pairs.filter(({ otherIndex }) => otherIndex === null).length;
  if (position <= byes) {
    return { phase: `Bye ${position} of ${byes}`, slot: null };
  }

  const bracketIndex = pairs.findIndex(({ index, otherIndex }) => index === position - 1 || otherIndex === position - 1);
  const side = pairs[bracketIndex].index === position - 1 ? "Home" : "Away";
  const played = Math.ceil((position - byes) / 2);
  return { phase: `Opening matches · ${played} of ${pairs.length - byes}`, slot: `Match ${bracketIndex + 1} · ${side}` };
}

export function paintPracticeStage(
  context: CanvasRenderingContext2D,
  players: readonly string[],
  offset: number | null,
  reducedMotion: boolean,
  settledFromPlayers?: readonly string[],
  pool: readonly string[] = practicePlayers,
  title?: string,
  holdFinalName = false,
) {
  const rolling = offset !== null && !settledFromPlayers;
  const remaining = pool.filter((player) => !(settledFromPlayers ?? players).includes(player));
  const latest = players.at(-1);
  const groupSize = pool.reduce((size, entrant) => Math.max(size, entrant.split(entrantSeparator).length), 1);
  const reelSpacing = groupSize > 1 ? 64 + (groupSize - 1) * 16 : singleReelSpacing;
  const highlightHeight = groupSize > 1 ? Math.min(112, 64 + (groupSize - 1) * 16) : 56;
  const ready = !rolling && players.length === 0;
  const complete = !rolling && !ready && players.length === pool.length;
  const endCard = complete && !holdFinalName;
  const position = Math.min(players.length + (rolling || ready ? 1 : 0), pool.length);
  const pairs = stagePairings(players, pool.length);
  const caption = pairs.length ? drawRevealCaption(pairs, position) : null;
  const matchNight = !title;
  const highlightName = matchNight && Boolean(latest) && !rolling && !endCard;
  const background = context.createRadialGradient(480, 244, 32, 480, 244, 620);
  background.addColorStop(0, matchNight ? "#254638" : "#175245");
  background.addColorStop(1, matchNight ? "#070b12" : "#0c1721");
  context.fillStyle = background;
  context.fillRect(0, 0, stageWidth, stageHeight);
  paintSnookerTable(context, matchNight);
  context.textAlign = "center";
  context.textBaseline = "middle";

  const text = (label: string, x: number, y: number, font: string, color: string, width = 900) => {
    context.font = font + " system-ui, sans-serif";
    context.fillStyle = color;
    context.fillText(label, x, y, width);
  };

  const entrantText = (label: string, y: number, focus: number, resting = false) => {
    const members = label.split(entrantSeparator);
    const color = focus > 0.48 ? "#fff0cb" : "#96b1aa";
    if (members.length === 1) {
      text(label, 480, y, resting ? "780 52px" : `750 ${45 + 7 * focus}px`, color, 716);
      return;
    }
    const lineHeight = members.length === 2 ? 32 : 28;
    const font = (members.length === 2 ? 35 : 32) * (0.88 + 0.12 * focus);
    members.forEach((name, index) => {
      text(name, 480, y + (index - (members.length - 1) / 2) * lineHeight, `750 ${font}px`, color, 716);
    });
  };

  text(title ? "RACK & FRAME  /  OFFICIAL DRAW" : "RACK & FRAME  /  PRACTICE DRAW", 480, 46, "700 22px", "#93ddbf");
  text(title ?? "Lee Ford Singles", 480, 98, "800 56px", "#faf5e8");
  if (caption && !endCard) {
    text(caption.phase.toUpperCase(), 480, 151, "750 26px", "#93ddbf");
  }

  context.save();
  context.beginPath();
  context.roundRect(105, 202, 750, 122, 20);
  context.clip();
  context.fillStyle = "#0e272b";
  context.fillRect(105, 202, 750, 122);
  context.fillStyle = "#1e483e";
  context.fillRect(105, reelCenter - highlightHeight / 2, 750, highlightHeight);
  if (highlightName) {
    context.save();
    context.translate(480, reelCenter);
    context.scale(1, 0.13);
    const nameLight = context.createRadialGradient(0, 0, 35, 0, 0, 372);
    nameLight.addColorStop(0, "#e6a44377");
    nameLight.addColorStop(0.55, "#d595452d");
    nameLight.addColorStop(1, "#d5954500");
    context.fillStyle = nameLight;
    context.fillRect(-375, -500, 750, 1000);
    context.restore();
    context.shadowColor = "#ffca6d";
    context.shadowBlur = 14;
  }
  context.strokeStyle = highlightName ? "#ffd387" : "#b79556";
  context.lineWidth = highlightName ? 3 : 2;
  context.strokeRect(107, reelCenter - highlightHeight / 2, 746, highlightHeight);
  if (highlightName) context.shadowBlur = 9;

  if (endCard) {
    text("DRAW COMPLETE", 480, reelCenter, "800 52px", "#fff0cb", 716);
  } else if (offset !== null && remaining.length && !reducedMotion) {
    const base = Math.floor(offset);
    for (let delta = -2; delta <= 2; delta++) {
      const item = (base + delta + remaining.length * 2) % remaining.length;
      const shift = delta - (offset - base);
      const focus = Math.max(0, 1 - Math.abs(shift));
      entrantText(remaining[item], reelCenter + shift * reelSpacing, focus);
    }
  } else {
    entrantText(rolling ? "Drawing player…" : latest ?? "Ready for the draw", reelCenter, 1, true);
  }
  context.restore();

  if (caption && !ready && !endCard) {
    text((caption.slot ?? (rolling ? "DRAWING BYES" : "THROUGH TO THE NEXT ROUND")).toUpperCase(),
      480, 354, "800 27px", "#fff0cb", 430);
  }
  if (endCard) {
    text(`${players.length} ENTRIES DRAWN`, 480, 563, "700 24px", "#93ddbf");
  } else if (!caption || ready) {
    text(rolling ? "DRAWING PLAYER" : ready ? "WAITING FOR THE HOST" : "PLAYER DRAWN",
      480, 563, "700 21px", "#93ddbf");
  }

  const byesPhase = caption !== null && caption.slot === null;
  const cards = pairs.map((pair, index) => ({ ...pair, number: index + 1 }))
    .filter(({ otherIndex }) => !caption || complete || (otherIndex === null) === byesPhase);
  const current = cards.findIndex(({ index, otherIndex }) => index === position - 1 || otherIndex === position - 1);
  const first = Math.min(Math.max(0, current - 1), Math.max(0, cards.length - 4));
  if (cards.length > 4) {
    const label = !caption || complete ? "MATCHES" : byesPhase ? "BYES" : "PLAYED MATCHES";
    text(`${label} ${first + 1}–${first + 4} OF ${cards.length}`, 480, 655, "700 15px", "#afe3be");
  }
  const cardEntrantText = (label: string, x: number, y: number, width: number) => {
    const members = label.split(entrantSeparator);
    if (members.length === 1) {
      text(label, x, y, "680 19px", "#faf5e8", width);
      return;
    }
    members.forEach((name, index) => {
      text(name, x, y + (index - (members.length - 1) / 2) * 11, "680 12px", "#faf5e8", width);
    });
  };
  cards.slice(first, first + 4).forEach(({ home, away, number }, index) => {
    const x = 18 + (index % 2) * 468;
    const y = 670 + Math.floor(index / 2) * 43;
    context.fillStyle = "#122a25";
    context.beginPath();
    context.roundRect(x, y, 456, 40, 7);
    context.fill();
    text(byesPhase && !complete ? `BYE ${first + index + 1}` : `MATCH ${number}`, x + 53, y + 20, "700 15px", "#afe3be");
    cardEntrantText(home ?? "—", x + 177, y + 20, 135);
    text(away === null ? "" : "vs", x + 256, y + 20, "500 16px", "#a7c1b7");
    cardEntrantText(away === null ? "Bye" : away ?? "—", x + 355, y + 20, 166);
  });
}
