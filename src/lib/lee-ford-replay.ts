const candidates = [
  "video/mp4;codecs=avc1.42001f", "video/mp4", "video/webm;codecs=vp8", "video/webm",
];

export async function recordPracticeReplay(players: readonly string[], progress: (percent: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const context = canvas.getContext("2d");
  if (!context || typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
    throw new Error("Video recording is unavailable here. Open the host page in desktop Chrome to save the replay.");
  }
  const format = candidates.find((type) => MediaRecorder.isTypeSupported(type));
  if (!format) throw new Error("Open the host page in desktop Chrome to save the replay.");
  const extension = format.startsWith("video/mp4") ? "mp4" : "webm";
  const stream = canvas.captureStream(24);
  const chunks: Blob[] = [];
  let frame = 0;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const segment = 3_250;
  const duration = 1_000 + players.length * segment + 2_400;

  try {
    const recorder = new MediaRecorder(stream, { mimeType: format, videoBitsPerSecond: 620_000 });
    const finished = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onerror = () => reject(new Error("The video could not be recorded. Try again in desktop Chrome."));
      recorder.onstop = () => {
        const video = new Blob(chunks, { type: `video/${extension}` });
        if (video.size) resolve(video);
        else reject(new Error("The recorder returned an empty video. Try again in desktop Chrome."));
      };
    });
    const paint = (elapsed: number) => {
      const t = elapsed - 1_000;
      const round = Math.max(0, Math.floor(t / segment));
      const phase = Math.max(0, t % segment);
      const complete = round >= players.length;
      const revealed = Math.min(players.length, round + (t >= 0 && phase >= 1_150 ? 1 : 0));
      const rolling = t >= 0 && !complete && phase < 1_150;
      const background = context.createRadialGradient(480, 204, 30, 480, 204, 560);
      background.addColorStop(0, "#124c42");
      background.addColorStop(1, "#08141d");
      context.fillStyle = background;
      context.fillRect(0, 0, 960, 540);
      context.textAlign = "center";
      context.fillStyle = "#7ee7bb";
      context.font = "bold 18px sans-serif";
      context.fillText("RACK & FRAME  /  PRACTICE DRAW", 480, 53);
      context.fillStyle = "#f9f5e9";
      context.font = "bold 42px sans-serif";
      context.fillText("Lee Ford Singles", 480, 108);
      context.strokeStyle = "#457d70";
      context.lineWidth = 1;
      context.beginPath();
      context.ellipse(480, 224, 305, 91, -0.11, 0, Math.PI * 2);
      context.stroke();
      const ballX = rolling ? 480 + 273 * Math.cos((phase / 1_150) * Math.PI * 3) : 480;
      const ballY = rolling ? 224 + 72 * Math.sin((phase / 1_150) * Math.PI * 3) : 201;
      context.fillStyle = "#f6d284";
      context.beginPath();
      context.arc(ballX, ballY, rolling ? 14 : 23, 0, Math.PI * 2);
      context.fill();
      if (!rolling) {
        context.fillStyle = "#101b22";
        context.font = "bold 19px sans-serif";
        context.fillText(String(Math.max(1, revealed)).padStart(2, "0"), ballX, ballY + 7);
      }
      context.fillStyle = "#f9f5e9";
      context.font = "bold 56px sans-serif";
      context.fillText(complete ? "Draw complete" : rolling ? "Drawing player…" : players[revealed - 1] ?? "The draw is about to begin", 480, 318);
      for (let match = 0; match < 4; match++) {
        const x = 95 + (match % 2) * 392;
        const y = 372 + Math.floor(match / 2) * 65;
        const home = match * 2;
        context.fillStyle = "#10282d";
        context.fillRect(x, y, 377, 51);
        context.fillStyle = "#7ee7bb";
        context.font = "bold 13px sans-serif";
        context.fillText(`MATCH ${match + 1}`, x + 188, y + 17);
        context.fillStyle = "#f9f5e9";
        context.font = "bold 17px sans-serif";
        context.fillText(`${home < revealed ? players[home] : "—"}  vs  ${home + 1 < revealed ? players[home + 1] : "—"}`, x + 188, y + 39);
      }
      progress(Math.floor(100 * Math.min(elapsed / duration, 1)));
    };
    paint(0);
    recorder.start();
    const started = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.min(now - started, duration);
      paint(elapsed);
      if (elapsed < duration) frame = requestAnimationFrame(tick);
      else if (recorder.state === "recording") recorder.stop();
    };
    frame = requestAnimationFrame(tick);
    watchdog = setTimeout(() => {
      if (recorder.state === "recording") recorder.stop();
    }, duration + 4_000);
    const video = await finished;
    if (performance.now() - started < duration || document.visibilityState === "hidden") {
      throw new Error("Keep this tab in front until the replay finishes recording, then try again.");
    }
    if (video.size > 5 * 1024 * 1024) throw new Error("The recording is too large. Try saving the replay again on desktop Chrome.");
    return { video, extension };
  } finally {
    cancelAnimationFrame(frame);
    clearTimeout(watchdog);
    stream.getTracks().forEach((track) => track.stop());
  }
}
