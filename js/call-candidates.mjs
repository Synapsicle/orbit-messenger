export const DEFAULT_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" }
];
export const STALE_RINGING_CALL_MS = 2 * 60 * 1000;
export const CALL_RING_TIMEOUT_MS = 45 * 1000;

export function getIceServers(override = globalThis.ORBIT_ICE_SERVERS) {
  return Array.isArray(override) && override.length ? override : DEFAULT_ICE_SERVERS;
}

export function clampCallName(value) {
  return String(value || "User").trim().slice(0, 40) || "User";
}

export function safeCallPhotoUrl(value) {
  const url = String(value || "").trim();
  return url.length <= 2048 && /^https?:\/\//i.test(url) ? url : "";
}

export function serializeCandidate(candidate) {
  const json = typeof candidate?.toJSON === "function" ? candidate.toJSON() : candidate || {};
  return {
    candidate: String(json.candidate || ""),
    sdpMid: json.sdpMid ?? null,
    sdpMLineIndex: Number.isInteger(json.sdpMLineIndex) ? json.sdpMLineIndex : null,
    usernameFragment: json.usernameFragment ?? null
  };
}

export function isStaleRingingCall(call, now = Date.now(), maxAgeMs = STALE_RINGING_CALL_MS) {
  const createdMs = call?.createdAt?.toMillis?.();
  return typeof createdMs === "number" && now - createdMs > maxAgeMs;
}

export function isPeerConnected(connection) {
  if (!connection) return false;
  return (
    connection.connectionState === "connected" ||
    connection.iceConnectionState === "connected" ||
    connection.iceConnectionState === "completed"
  );
}

export function createCandidateBuffer(sendCandidate, ready = false) {
  let canSend = ready;
  const pending = [];

  return {
    add(candidate) {
      if (!canSend) {
        pending.push(candidate);
        return Promise.resolve();
      }
      return Promise.resolve().then(() => sendCandidate(candidate));
    },
    async flush() {
      canSend = true;
      const candidates = pending.splice(0);
      await Promise.all(candidates.map(candidate => sendCandidate(candidate)));
    },
    clear() {
      pending.length = 0;
      canSend = false;
    }
  };
}
