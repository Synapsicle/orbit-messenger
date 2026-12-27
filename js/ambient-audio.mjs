export function normalizeAmbientVolume(value) {
  if (value === null || value === undefined || value === "") return 0.15;
  const volume = Number(value);
  return Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.15;
}

export function createAmbientAudio(AudioContextClass = globalThis.AudioContext) {
  if (!AudioContextClass) throw new Error("Ambient audio is not supported in this browser.");

  const context = new AudioContextClass();
  const master = context.createGain();
  master.gain.value = 0.15 * 0.12;
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 520;
  filter.Q.value = 0.4;
  filter.connect(master);
  master.connect(context.destination);

  const notes = [
    { frequency: 110, gain: 0.35 },
    { frequency: 164.81, gain: 0.2 },
    { frequency: 220, gain: 0.08 }
  ];
  const oscillators = notes.map(note => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = note.frequency;
    gain.gain.value = note.gain;
    oscillator.connect(gain);
    gain.connect(filter);
    oscillator.start();
    return oscillator;
  });
  const lfo = context.createOscillator();
  const lfoDepth = context.createGain();
  lfo.frequency.value = 0.07;
  lfoDepth.gain.value = 28;
  lfo.connect(lfoDepth);
  lfoDepth.connect(filter.frequency);
  lfo.start();

  return {
    async play() {
      await context.resume();
    },
    async pause() {
      await context.suspend();
    },
    setVolume(value) {
      master.gain.setTargetAtTime(
        normalizeAmbientVolume(value) * 0.12,
        context.currentTime,
        0.08
      );
    },
    async close() {
      oscillators.forEach(oscillator => oscillator.stop());
      lfo.stop();
      await context.close();
    }
  };
}
