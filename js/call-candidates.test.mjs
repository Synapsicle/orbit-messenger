import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_ICE_SERVERS,
  CALL_RING_TIMEOUT_MS,
  STALE_RINGING_CALL_MS,
  clampCallName,
  createCandidateBuffer,
  getIceServers,
  isPeerConnected,
  isStaleRingingCall,
  safeCallPhotoUrl,
  serializeCandidate
} from "./call-candidates.mjs";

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

test("serializeCandidate keeps only Firestore-allowed fields", () => {
  const raw = {
    toJSON() {
      return {
        candidate: "candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host",
        sdpMid: "0",
        sdpMLineIndex: 0,
        usernameFragment: "abcd",
        address: "192.0.2.1",
        foundation: "1"
      };
    }
  };
  assert.deepEqual(serializeCandidate(raw), {
    candidate: "candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host",
    sdpMid: "0",
    sdpMLineIndex: 0,
    usernameFragment: "abcd"
  });
  assert.deepEqual(serializeCandidate({ candidate: "cand" }), {
    candidate: "cand",
    sdpMid: null,
    sdpMLineIndex: null,
    usernameFragment: null
  });
});

test("clampCallName and safeCallPhotoUrl satisfy Firestore call validation", () => {
  assert.equal(clampCallName(""), "User");
  assert.equal(clampCallName("   "), "User");
  assert.equal(clampCallName("A".repeat(60)).length, 40);
  assert.equal(safeCallPhotoUrl("https://example.com/a.png"), "https://example.com/a.png");
  assert.equal(safeCallPhotoUrl("http://example.com/a.png"), "http://example.com/a.png");
  assert.equal(safeCallPhotoUrl("data:image/svg+xml;utf8,<svg/>"), "");
  assert.equal(safeCallPhotoUrl("https://example.com/" + "a".repeat(2050)), "");
});

test("isStaleRingingCall ignores old ringing calls but keeps fresh or pending ones", () => {
  const now = 1_000_000;
  assert.equal(isStaleRingingCall({ createdAt: null }, now), false);
  assert.equal(
    isStaleRingingCall({ createdAt: { toMillis: () => now - STALE_RINGING_CALL_MS + 1000 } }, now),
    false
  );
  assert.equal(
    isStaleRingingCall({ createdAt: { toMillis: () => now - STALE_RINGING_CALL_MS - 1000 } }, now),
    true
  );
  assert.ok(CALL_RING_TIMEOUT_MS > 0 && CALL_RING_TIMEOUT_MS < STALE_RINGING_CALL_MS);
});

test("getIceServers supports custom override and falls back to defaults", () => {
  const custom = [{ urls: "turn:turn.example.com:3478", username: "u", credential: "p" }];
  assert.deepEqual(getIceServers(custom), custom);
  assert.deepEqual(getIceServers([]), DEFAULT_ICE_SERVERS);
  assert.deepEqual(getIceServers(null), DEFAULT_ICE_SERVERS);
});

test("isPeerConnected detects connected or completed peer states", () => {
  assert.equal(isPeerConnected(null), false);
  assert.equal(isPeerConnected({ connectionState: "connecting", iceConnectionState: "checking" }), false);
  assert.equal(isPeerConnected({ connectionState: "connected", iceConnectionState: "checking" }), true);
  assert.equal(isPeerConnected({ connectionState: "connecting", iceConnectionState: "completed" }), true);
});
