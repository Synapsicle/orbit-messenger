import assert from "node:assert/strict";
import test from "node:test";
import { createCandidateBuffer } from "./call-candidates.mjs";

test("holds local ICE candidates until the call document exists", async () => {
  const sent = [];
  const buffer = createCandidateBuffer(candidate => sent.push(candidate));

  await buffer.add("candidate-1");
  await buffer.add("candidate-2");
  assert.deepEqual(sent, []);

  await buffer.flush();
  assert.deepEqual(sent, ["candidate-1", "candidate-2"]);

  await buffer.add("candidate-3");
  assert.deepEqual(sent, ["candidate-1", "candidate-2", "candidate-3"]);
});

test("clears queued ICE candidates when call setup fails", async () => {
  const sent = [];
  const buffer = createCandidateBuffer(candidate => sent.push(candidate));
  await buffer.add("candidate-1");
  buffer.clear();

  await buffer.flush();
  assert.deepEqual(sent, []);
});
