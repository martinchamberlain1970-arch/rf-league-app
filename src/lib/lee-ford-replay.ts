const videoFormats = [
  "video/mp4;codecs=avc1.42001f", "video/mp4", "video/webm;codecs=vp8", "video/webm",
];

const narratedVideoFormats = [
  "video/mp4;codecs=avc1.42001f,mp4a.40.2", "video/mp4",
  "video/webm;codecs=vp8,opus", "video/webm",
];

export type PracticeVideo = { video: Blob; extension: "mp4" | "webm" };

export function startPracticeRecording(canvas: HTMLCanvasElement, narration?: MediaStream) {
  if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
    throw new Error("Open the host page in desktop Chrome to record the draw.");
  }
  const format = (narration ? narratedVideoFormats : videoFormats).find((type) => MediaRecorder.isTypeSupported(type));
  if (!format) throw new Error("Open the host page in desktop Chrome to record the draw.");
  const extension = format.startsWith("video/mp4") ? "mp4" : "webm";
  // Capture each painted reveal alongside its voice cue, even between frame-rate ticks.
  const stream = narration ? canvas.captureStream() : canvas.captureStream(24);
  for (const track of narration?.getAudioTracks() ?? []) stream.addTrack(track.clone());
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType: format, videoBitsPerSecond: 220_000, ...(narration ? { audioBitsPerSecond: 48_000 } : {}) });
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
  const chunks: Blob[] = [];
  const finished = new Promise<PracticeVideo | null>((resolve) => {
    recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
    recorder.onstop = () => {
      const video = new Blob(chunks, { type: `video/${extension}` });
      stream.getTracks().forEach((track) => track.stop());
      resolve(video.size ? { video, extension } : null);
    };
    recorder.onerror = () => {
      stream.getTracks().forEach((track) => track.stop());
      resolve(null);
    };
  });
  try {
    recorder.start(1_000);
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
  function finish() {
    if (recorder.state !== "inactive") recorder.stop();
    return finished;
  }
  return { finish };
}
