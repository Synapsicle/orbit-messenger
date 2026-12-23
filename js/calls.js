import { db } from "./firebase.js";
import {
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const DEFAULT_ICE = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
];

let pc = null;
let localStream = null;
let activeCallId = null;
let candidateUnsubs = [];
let callUnsub = null;
let remoteStream = null;
let micMuted = false;
let cameraOff = false;

const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
const callRef = id => doc(db, "calls", id);
const addCandidate = (id, side, candidate) =>
  addDoc(collection(db, "calls", id, `${side}Candidates`), candidate.toJSON());

export function configureTurnServers(turnServers = []) {
  window.orbitIceServers = [...DEFAULT_ICE, ...turnServers];
}

export function currentCallId() {
  return activeCallId;
}

export function isMicMuted() {
  return micMuted;
}

export function isCameraOff() {
  return cameraOff;
}

export function toggleMic() {
  if (!localStream) return micMuted;
  micMuted = !micMuted;
  localStream.getAudioTracks().forEach(t => {
    t.enabled = !micMuted;
  });
  return micMuted;
}

export function toggleCamera() {
  if (!localStream) return cameraOff;
  const tracks = localStream.getVideoTracks();
  if (!tracks.length) return true;
  cameraOff = !cameraOff;
  tracks.forEach(t => {
    t.enabled = !cameraOff;
  });
  return cameraOff;
}

function attachTrackHandler() {
  pc.ontrack = event => {
    const incoming = event.streams?.[0];
    if (incoming) {
      incoming.getTracks().forEach(track => {
        if (!remoteStream.getTracks().some(t => t.id === track.id)) {
          remoteStream.addTrack(track);
        }
      });
    } else if (event.track) {
      remoteStream.addTrack(event.track);
    }
    emit("orbit:remote-stream", remoteStream);
  };
}

export async function startCall({ conversationId, caller, callee, video = false }) {
  if (activeCallId) throw new Error("You are already in a call.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video });
  localStream = stream;
  micMuted = false;
  cameraOff = !video;

  pc = new RTCPeerConnection({ iceServers: window.orbitIceServers || DEFAULT_ICE });
  remoteStream = new MediaStream();
  stream.getTracks().forEach(track => pc.addTrack(track, stream));
  attachTrackHandler();

  const ref = doc(collection(db, "calls"));
  activeCallId = ref.id;

  pc.onicecandidate = event => {
    if (event.candidate && activeCallId) {
      addCandidate(activeCallId, "caller", event.candidate).catch(err =>
        emit("orbit:call-error", err)
      );
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  await setDoc(ref, {
    conversationId,
    callerId: caller.uid,
    callerName: caller.displayName || caller.username || "User",
    callerPhoto: caller.photoURL || "",
    calleeId: callee.uid,
    calleeName: callee.displayName || callee.username || "User",
    video: !!video,
    offer: { type: offer.type, sdp: offer.sdp },
    status: "ringing",
    createdAt: serverTimestamp()
  });

  watchCandidates(ref.id, "callee", candidate =>
    pc?.addIceCandidate(candidate).catch(err => emit("orbit:call-error", err))
  );
  emit("orbit:local-stream", localStream);
  emit("orbit:call-state", { status: "Ringing…", video: !!video, peerName: callee.displayName || callee.username });
  watchCall(ref.id);
  return ref.id;
}

function watchCandidates(id, side, callback) {
  const unsub = onSnapshot(
    collection(db, "calls", id, `${side}Candidates`),
    snap =>
      snap.docChanges().forEach(change => {
        if (change.type === "added") callback(new RTCIceCandidate(change.doc.data()));
      }),
    err => emit("orbit:call-error", err)
  );
  candidateUnsubs.push(unsub);
}

function watchCall(id) {
  callUnsub = onSnapshot(
    callRef(id),
    async snap => {
      if (!snap.exists()) return;
      const data = snap.data();
      if (data.status === "accepted" && data.answer && pc && !pc.currentRemoteDescription) {
        await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
      }
      if (data.status === "declined" || data.status === "ended") {
        await cleanup(false, data.status);
        return;
      }
      emit("orbit:call-state", {
        status:
          data.status === "accepted"
            ? "Voice Connected"
            : data.status === "ringing"
            ? "Ringing…"
            : data.status,
        video: !!data.video
      });
    },
    err => emit("orbit:call-error", err)
  );
}

export function watchIncomingCalls(uid, callback, onError) {
  return onSnapshot(
    query(collection(db, "calls"), where("calleeId", "==", uid), where("status", "==", "ringing")),
    snap => {
      snap.docChanges().forEach(change => {
        if (change.type === "added") callback({ id: change.doc.id, ...change.doc.data() });
      });
    },
    onError
  );
}

export async function acceptCall(call) {
  if (activeCallId) throw new Error("You are already in a call.");
  activeCallId = call.id;
  micMuted = false;
  cameraOff = !call.video;

  localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: !!call.video });
  pc = new RTCPeerConnection({ iceServers: window.orbitIceServers || DEFAULT_ICE });
  remoteStream = new MediaStream();
  localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
  attachTrackHandler();

  pc.onicecandidate = event => {
    if (event.candidate) {
      addCandidate(call.id, "callee", event.candidate).catch(err =>
        emit("orbit:call-error", err)
      );
    }
  };

  await pc.setRemoteDescription(new RTCSessionDescription(call.offer));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await updateDoc(callRef(call.id), {
    answer: { type: answer.type, sdp: answer.sdp },
    status: "accepted"
  });

  watchCandidates(call.id, "caller", candidate =>
    pc?.addIceCandidate(candidate).catch(err => emit("orbit:call-error", err))
  );
  watchCall(call.id);
  emit("orbit:local-stream", localStream);
  emit("orbit:remote-stream", remoteStream);
  emit("orbit:call-state", { status: "Connecting…", video: !!call.video, peerName: call.callerName });
}

export async function declineCall(call) {
  await updateDoc(callRef(call.id), { status: "declined" });
}

export async function endCall() {
  if (activeCallId) {
    try {
      await updateDoc(callRef(activeCallId), { status: "ended" });
    } catch (error) {
      console.error("Could not update call status:", error);
    }
  }
  await cleanup(true, "ended");
}

async function cleanup(notify, reason = "ended") {
  candidateUnsubs.forEach(unsub => unsub());
  candidateUnsubs = [];
  if (callUnsub) callUnsub();
  callUnsub = null;
  pc?.close();
  pc = null;
  localStream?.getTracks().forEach(track => track.stop());
  localStream = null;
  activeCallId = null;
  remoteStream = null;
  micMuted = false;
  cameraOff = false;
  emit("orbit:call-ended", { notify, reason });
}
