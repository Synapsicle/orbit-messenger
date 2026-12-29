import assert from "node:assert/strict";
import test from "node:test";
import { computeRms, formatCallDuration, isSpeakingLevel } from "./call-ui.mjs";

test("formatCallDuration formats mm:ss and h:mm:ss cleanly", () => {
  assert.equal(formatCallDuration(0), "0:00");
  assert.equal(formatCallDuration(-5000), "0:00");
  assert.equal(formatCallDuration(Number.NaN), "0:00");
  assert.equal(formatCallDuration(59_000), "0:59");
  assert.equal(formatCallDuration(252_400), "4:12");
  assert.equal(formatCallDuration(3_725_000), "1:02:05");
});

test("computeRms handles silent and loud Uint8Array buffers", () => {
  assert.equal(computeRms([]), 0);
  assert.equal(computeRms(new Uint8Array([128, 128, 128, 128])), 0);
  const loud = new Uint8Array([128 + 32, 128 - 32, 128 + 32, 128 - 32]);
  assert.ok(Math.abs(computeRms(loud) - 0.25) < 1e-6);
});

test("isSpeakingLevel checks threshold safely", () => {
  assert.equal(isSpeakingLevel(0), false);
  assert.equal(isSpeakingLevel(0.034), false);
  assert.equal(isSpeakingLevel(0.035), true);
  assert.equal(isSpeakingLevel(0.18), true);
  assert.equal(isSpeakingLevel(Number.NaN), false);
});
