export function formatCallDuration(elapsedMs) {
  const safeMs = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = n => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

export function computeRms(samples) {
  if (!samples || !samples.length) return 0;
  const isByteArray = samples instanceof Uint8Array;
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const normalized = isByteArray ? (samples[i] - 128) / 128 : samples[i];
    sumSquares += normalized * normalized;
  }
  return Math.sqrt(sumSquares / samples.length);
}

export function isSpeakingLevel(rms, threshold = 0.035) {
  return Number.isFinite(rms) && rms >= threshold;
}

export function createCallTones(AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext) {
  let context = null;
  let ringTimer = null;
  let mode = null;

  function ensureContext() {
    if (!AudioContextClass) return null;
    if (!context) {
      try {
        context = new AudioContextClass();
      } catch {
        return null;
      }
    }
    if (context.state === "suspended") {
      context.resume().catch(() => {});
    }
    return context;
  }

  function playBeep(frequency, durationSec, gainPeak = 0.08, delaySec = 0) {
    const ctx = ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(frequency, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.04);
  }

  function stop() {
    if (ringTimer) {
      clearInterval(ringTimer);
      ringTimer = null;
    }
    mode = null;
  }

  function startIncoming() {
    if (mode === "incoming") return;
    stop();
    mode = "incoming";
    const chime = () => {
      playBeep(523.25, 0.22, 0.07, 0);
      playBeep(659.25, 0.26, 0.07, 0.16);
      playBeep(783.99, 0.36, 0.06, 0.34);
    };
    chime();
    ringTimer = setInterval(chime, 2600);
  }

  function startRingback() {
    if (mode === "ringback") return;
    stop();
    mode = "ringback";
    const pulse = () => {
      playBeep(440, 0.45, 0.045, 0);
      playBeep(480, 0.45, 0.045, 0);
    };
    pulse();
    ringTimer = setInterval(pulse, 3000);
  }

  function playConnected() {
    stop();
    playBeep(523.25, 0.12, 0.06, 0);
    playBeep(783.99, 0.18, 0.06, 0.1);
  }

  function playEnded() {
    stop();
    playBeep(440, 0.12, 0.055, 0);
    playBeep(311.13, 0.2, 0.055, 0.1);
  }

  async function close() {
    stop();
    if (context) {
      const toClose = context;
      context = null;
      await toClose.close().catch(() => {});
    }
  }

  return {
    startIncoming,
    startRingback,
    stop,
    playConnected,
    playEnded,
    close
  };
}

export function createSpeakingMonitor(
  stream,
  onSpeaking,
  {
    AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext,
    threshold = 0.035,
    hangoverMs = 280,
    intervalMs = 90
  } = {}
) {
  if (!AudioContextClass || !stream?.getAudioTracks?.().length) {
    return { stop() {} };
  }

  let context = null;
  let source = null;
  let analyser = null;
  let timer = null;
  let speaking = false;
  let lastLoudAt = 0;

  try {
    context = new AudioContextClass();
    if (context.state === "suspended") context.resume().catch(() => {});
    source = context.createMediaStreamSource(stream);
    analyser = context.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const buffer = new Uint8Array(analyser.fftSize);

    timer = setInterval(() => {
      const track = stream.getAudioTracks()[0];
      const active = track && track.enabled && track.readyState === "live";
      let nextSpeaking = false;
      if (active) {
        analyser.getByteTimeDomainData(buffer);
        const rms = computeRms(buffer);
        const now = Date.now();
        if (isSpeakingLevel(rms, threshold)) {
          lastLoudAt = now;
          nextSpeaking = true;
        } else {
          nextSpeaking = now - lastLoudAt < hangoverMs;
        }
      }
      if (nextSpeaking !== speaking) {
        speaking = nextSpeaking;
        onSpeaking(speaking);
      }
    }, intervalMs);
  } catch {
    onSpeaking(false);
    return { stop() {} };
  }

  return {
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      try {
        source?.disconnect();
        analyser?.disconnect();
      } catch {
        // Ignore teardown errors.
      }
      if (context) {
        const toClose = context;
        context = null;
        toClose.close().catch(() => {});
      }
      if (speaking) {
        speaking = false;
        onSpeaking(false);
      }
    }
  };
}
