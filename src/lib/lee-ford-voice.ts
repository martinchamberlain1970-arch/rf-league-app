type Clip = { name: string; audio: string | string[] };
const nameGapSeconds = 0.15;

export function createRehearsalVoice() {
  const context = new AudioContext();
  const recording = context.createMediaStreamDestination();
  // Keep audio timestamps advancing between clips in Chrome's MP4 recorder.
  const silence = context.createConstantSource();
  silence.offset.value = 0;
  silence.connect(recording);
  silence.start();
  const speaker = context.createGain();
  speaker.connect(context.destination);
  const clips = new Map<string, AudioBuffer[]>();

  return {
    stream: recording.stream,
    async enable(loadClips: () => Promise<Clip[]>) {
      await context.resume();
      const entries = await loadClips();
      await Promise.all(entries.map(async ({ name, audio }) => {
        const segments = await Promise.all((Array.isArray(audio) ? audio : [audio]).map((base64) => {
          const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
          return context.decodeAudioData(bytes.buffer);
        }));
        clips.set(name, segments);
      }));
    },
    durationMs(name: string) {
      const segments = clips.get(name) ?? [];
      return (segments.reduce((total, segment) => total + segment.duration, 0)
        + Math.max(0, segments.length - 1) * nameGapSeconds) * 1_000;
    },
    play(name: string) {
      const segments = clips.get(name);
      if (!segments || context.state !== "running") return;
      let at = context.currentTime;
      for (const segment of segments) {
        const source = context.createBufferSource();
        source.buffer = segment;
        source.connect(speaker);
        source.connect(recording);
        source.start(at);
        at += segment.duration + nameGapSeconds;
      }
    },
    mute(muted: boolean) {
      speaker.gain.value = muted ? 0 : 1;
    },
    async resume() {
      await context.resume();
    },
    close() {
      recording.stream.getTracks().forEach((track) => track.stop());
      void context.close().catch(() => undefined);
    },
  };
}
