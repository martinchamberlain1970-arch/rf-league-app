type Clip = { name: string; audio: string };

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
  const clips = new Map<string, AudioBuffer>();

  return {
    stream: recording.stream,
    async enable(loadClips: () => Promise<Clip[]>) {
      await context.resume();
      const entries = await loadClips();
      await Promise.all(entries.map(async ({ name, audio }) => {
        const bytes = Uint8Array.from(atob(audio), (character) => character.charCodeAt(0));
        clips.set(name, await context.decodeAudioData(bytes.buffer));
      }));
    },
    durationMs(name: string) {
      return (clips.get(name)?.duration ?? 0) * 1_000;
    },
    play(name: string) {
      const buffer = clips.get(name);
      if (!buffer || context.state !== "running") return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(speaker);
      source.connect(recording);
      source.start();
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
