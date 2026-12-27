import assert from "node:assert/strict";
import test from "node:test";
import { createAmbientAudio, normalizeAmbientVolume } from "./ambient-audio.mjs";

test("clamps ambient volume and defaults invalid values to a quiet level", () => {
  assert.equal(normalizeAmbientVolume(-1), 0);
  assert.equal(normalizeAmbientVolume(1.4), 1);
  assert.equal(normalizeAmbientVolume("0.35"), 0.35);
  assert.equal(normalizeAmbientVolume("not a number"), 0.15);
  assert.equal(normalizeAmbientVolume(null), 0.15);
});

test("keeps generated ambience suspended until the user starts it", async () => {
  class FakeAudioContext {
    constructor() {
      this.currentTime = 0;
      this.destination = {};
      this.resumeCount = 0;
      this.suspendCount = 0;
      this.oscillatorCount = 0;
      FakeAudioContext.instance = this;
    }
    createGain() {
      return { gain: { value: 0, setTargetAtTime() {} }, connect() {} };
    }
    createBiquadFilter() {
      return {
        type: "",
        frequency: { value: 0 },
        Q: { value: 0 },
        connect() {}
      };
    }
    createOscillator() {
      this.oscillatorCount++;
      return {
        frequency: { value: 0 },
        connect() {},
        start() {},
        stop() {}
      };
    }
    async resume() { this.resumeCount++; }
    async suspend() { this.suspendCount++; }
    async close() {}
  }

  const ambience = createAmbientAudio(FakeAudioContext);
  const context = FakeAudioContext.instance;
  assert.equal(context.resumeCount, 0);
  assert.equal(context.oscillatorCount, 4);
  await ambience.play();
  assert.equal(context.resumeCount, 1);
  await ambience.pause();
  assert.equal(context.suspendCount, 1);
  await ambience.close();
});
