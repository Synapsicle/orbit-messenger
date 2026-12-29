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
import {
  CALL_RING_TIMEOUT_MS,
  clampCallName,
  createCandidateBuffer,
  getIceServers,
  isPeerConnected,
  isStaleRingingCall,
  safeCallPhotoUrl,
  serializeCandidate
} from "./call-candidates.mjs";

let pc = null;
let localStream = null;
let activeCallId = null;
let candidateUnsubs = [];
let callUnsub = null;
let remoteStream = null;
let localCandidateBuffer = null;
let pendingRemoteCandidates = [];
let ringTimeoutTimer = null;
let screenStream = null;
let screenSharing = false;
let savedCameraTrack = null;
let micMuted = false;
let cameraOff = false;

function clearRingTimeout() {
  if (ringTimeoutTimer) {
    clearTimeout(ringTimeoutTimer);
    ringTimeoutTimer = null;
  }
}

const CALL_DEVICE_PREFS_KEY = "orbit_call_devices";

function readSelectedDevices() {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(CALL_DEVICE_PREFS_KEY) || "{}");
    return {
      audioInputId: typeof raw.audioInputId === "string" ? raw.audioInputId : "",
      videoInputId: typeof raw.videoInputId === "string" ? raw.videoInputId : "",
      audioOutputId: typeof raw.audioOutputId === "string" ? raw.audioOutputId : ""
    };
  } catch {
    return { audioInputId: "", videoInputId: "", audioOutputId: "" };
  }
}

export function getSelectedDevices() {
  return readSelectedDevices();
}

export function setSelectedDevices(patch = {}) {
  const next = { ...readSelectedDevices(), ...patch };
  try {
    globalThis.localStorage?.setItem(CALL_DEVICE_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota/privacy mode errors.
  }
  return next;
}

export async function listMediaDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return { audioInputs: [], videoInputs: [], audioOutputs: [] };
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const mapGroup = (kind, fallback) =>
    devices
      .filter(d => d.kind === kind)
      .map((d, index) => ({
        deviceId: d.deviceId,
        label: d.label || `${fallback} ${index + 1}`
      }));
  return {
    audioInputs: mapGroup("audioinput", "Microphone"),
    videoInputs: mapGroup("videoinput", "Camera"),
    audioOutputs: mapGroup("audiooutput", "Speaker")
  };
}

async function acquireLocalMedia(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Calling requires HTTPS (or localhost) and a browser with microphone access.");
  }
  const prefs = readSelectedDevices();
  const audioConstraint = prefs.audioInputId ? { deviceId: { ideal: prefs.audioInputId } } : true;
  const videoConstraint = video
    ? prefs.videoInputId
      ? { deviceId: { ideal: prefs.videoInputId } }
      : true
    : false;
  return navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: videoConstraint });
}

export async function switchAudioInput(deviceId) {
  setSelectedDevices({ audioInputId: deviceId || "" });
  if (!localStream || !navigator.mediaDevices?.getUserMedia) return;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: deviceId ? { deviceId: { exact: deviceId } } : true
  });
  const newTrack = stream.getAudioTracks()[0];
  if (!newTrack) return;
  newTrack.enabled = !micMuted;
  const sender = pc?.getSenders?.().find(s => s.track?.kind === "audio");
  if (sender) await sender.replaceTrack(newTrack);
  localStream.getAudioTracks().forEach(oldTrack => {
    localStream.removeTrack(oldTrack);
    oldTrack.stop();
  });
  localStream.addTrack(newTrack);
  emit("orbit:local-stream", localStream);
}

export async function switchVideoInput(deviceId) {
  setSelectedDevices({ videoInputId: deviceId || "" });
  if (!localStream || !localStream.getVideoTracks().length || !navigator.mediaDevices?.getUserMedia) {
    return;
  }
  if (screenSharing) {
    throw new Error("Stop screen sharing before switching your camera.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: deviceId ? { deviceId: { exact: deviceId } } : true
  });
  const newTrack = stream.getVideoTracks()[0];
  if (!newTrack) return;
  newTrack.enabled = !cameraOff;
  const sender = pc?.getSenders?.().find(s => s.track?.kind === "video");
  if (sender) await sender.replaceTrack(newTrack);
  localStream.getVideoTracks().forEach(oldTrack => {
    localStream.removeTrack(oldTrack);
    oldTrack.stop();
  });
  localStream.addTrack(newTrack);
  emit("orbit:local-stream", localStream);
}

const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
const callRef = id => doc(db, "calls", id);
const addCandidate = (id, side, candidate) =>
  addDoc(collection(db, "calls", id, `${side}Candidates`), serializeCandidate(candidate));

export function currentCallId() {
  return activeCallId;
}

export function isMicMuted() {
  return micMuted;
}

export function isCameraOff() {
  return cameraOff;
}

export function isScreenSharing() {
  return screenSharing;
}

async function stopScreenShareInternal(notify = true) {
  const activeStream = screenStream;
  screenStream = null;
  const wasSharing = screenSharing;
  screenSharing = false;
  const restoreTrack = savedCameraTrack;
  savedCameraTrack = null;

  if (activeStream) {
    activeStream.getTracks().forEach(track => {
      track.onended = null;
      track.stop();
    });
  }
  if (wasSharing && pc) {
    const sender = pc.getSenders?.().find(s => s.track?.kind === "video");
    if (sender) {
      await sender.replaceTrack(restoreTrack || null).catch(() => {});
    }
  }
  if (notify && wasSharing) {
    if (localStream) emit("orbit:local-stream", localStream);
    emit("orbit:screen-share", { active: false });
  }
  return false;
}

export async function toggleScreenShare() {
  if (!pc || !activeCallId) {
    throw new Error("Start or join a call before sharing your screen.");
  }
  if (screenSharing) {
    return stopScreenShareInternal(true);
  }
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error("Screen sharing is not supported in this browser.");
  }
  const videoSender = pc.getSenders?.().find(s => s.track?.kind === "video");
  if (!videoSender) {
    throw new Error("Screen sharing is currently available during video calls.");
  }
  const displayStream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false
  });
  const screenTrack = displayStream.getVideoTracks()[0];
  if (!screenTrack) {
    displayStream.getTracks().forEach(t => t.stop());
    throw new Error("No screen video track was selected.");
  }
  savedCameraTrack = videoSender.track || null;
  screenStream = displayStream;
  screenSharing = true;
  screenTrack.onended = () => {
    stopScreenShareInternal(true).catch(() => {});
  };
  try {
    await videoSender.replaceTrack(screenTrack);
  } catch (error) {
    await stopScreenShareInternal(false);
    throw error;
  }
  const preview = new MediaStream([screenTrack]);
  emit("orbit:local-stream", preview);
  emit("orbit:screen-share", { active: true });
  return true;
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
  const connection = pc;
  connection.ontrack = event => {
    if (!remoteStream) return;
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

function attachConnectionHandler(video) {
  const connection = pc;
  let lastReported = "";
  const reportState = state => {
    if (pc !== connection || state === lastReported) return;
    if (state === "connected" || state === "completed") {
      lastReported = "connected";
      emit("orbit:call-state", {
        status: video ? "Video Connected" : "Voice Connected",
        video
      });
    } else if (state === "disconnected") {
      lastReported = "disconnected";
      emit("orbit:call-state", { status: "Reconnecting…", video });
    } else if (state === "failed") {
      lastReported = "failed";
      emit("orbit:call-state", { status: "Connection failed", video });
      emit(
        "orbit:call-error",
        new Error("The call could not connect. A TURN server may be required for this network.")
      );
    }
  };
  connection.onconnectionstatechange = () => reportState(connection.connectionState);
  connection.oniceconnectionstatechange = () => {
    const iceState = connection.iceConnectionState;
    if (iceState === "connected" || iceState === "completed" || iceState === "disconnected" || iceState === "failed") {
      reportState(iceState);
    }
  };
}

async function addRemoteCandidate(candidate) {
  if (!pc) return;
  if (!pc.remoteDescription) {
    pendingRemoteCandidates.push(candidate);
    return;
  }
  try {
    await pc.addIceCandidate(candidate);
  } catch (error) {
    emit("orbit:call-error", error);
  }
}

async function flushRemoteCandidates() {
  const candidates = pendingRemoteCandidates.splice(0);
  for (const candidate of candidates) await addRemoteCandidate(candidate);
}

export async function startCall({ conversationId, caller, callee, video = false }) {
  if (activeCallId) throw new Error("You are already in a call.");
  const ref = doc(collection(db, "calls"));
  activeCallId = ref.id;
  pendingRemoteCandidates = [];
  localCandidateBuffer = createCandidateBuffer(candidate =>
    addCandidate(ref.id, "caller", candidate).catch(err => emit("orbit:call-error", err))
  );
  const candidateBuffer = localCandidateBuffer;
  let callDocumentCreated = false;

  try {
    localStream = await acquireLocalMedia(video);
    micMuted = false;
    cameraOff = !video;

    pc = new RTCPeerConnection({ iceServers: getIceServers() });
    remoteStream = new MediaStream();
    localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
    attachTrackHandler();
    attachConnectionHandler(!!video);
    pc.onicecandidate = event => {
      if (event.candidate && activeCallId === ref.id) {
        candidateBuffer.add(event.candidate);
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    await setDoc(ref, {
      conversationId,
      callerId: caller.uid,
      callerName: clampCallName(caller.displayName || caller.username),
      callerPhoto: safeCallPhotoUrl(caller.photoURL),
      calleeId: callee.uid,
      calleeName: clampCallName(callee.displayName || callee.username),
      video: !!video,
      offer: { type: offer.type, sdp: offer.sdp },
      status: "ringing",
      createdAt: serverTimestamp()
    });
    callDocumentCreated = true;
    await localCandidateBuffer.flush();

    watchCandidates(ref.id, "callee", addRemoteCandidate);
    emit("orbit:local-stream", localStream);
    emit("orbit:call-state", {
      status: "Ringing…",
      video: !!video,
      peerName: callee.displayName || callee.username
    });
    watchCall(ref.id);
    clearRingTimeout();
    ringTimeoutTimer = setTimeout(async () => {
      if (activeCallId !== ref.id) return;
      ringTimeoutTimer = null;
      await updateDoc(callRef(ref.id), { status: "ended" }).catch(err =>
        emit("orbit:call-error", err)
      );
      await cleanup(false, "timeout");
      emit("orbit:call-error", new Error("No answer — call timed out."));
    }, CALL_RING_TIMEOUT_MS);
    return ref.id;
  } catch (error) {
    if (callDocumentCreated) {
      await updateDoc(callRef(ref.id), { status: "ended" }).catch(err =>
        emit("orbit:call-error", err)
      );
    }
    await cleanup(false, "failed");
    throw error;
  }
}

function watchCandidates(id, side, callback) {
  const connection = pc;
  const unsub = onSnapshot(
    collection(db, "calls", id, `${side}Candidates`),
    snap =>
      snap.docChanges().forEach(change => {
        if (change.type === "added" && activeCallId === id && pc === connection) {
          const data = change.doc.data();
          if (data?.candidate) callback(new RTCIceCandidate(data));
        }
      }),
    err => emit("orbit:call-error", err)
  );
  candidateUnsubs.push(unsub);
}

function watchCall(id) {
  callUnsub = onSnapshot(
    callRef(id),
    async snap => {
      if (!snap.exists() || activeCallId !== id) return;
      try {
        const data = snap.data();
        if (data.status === "accepted") {
          clearRingTimeout();
          if (data.answer && pc && !pc.currentRemoteDescription) {
            await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
            await flushRemoteCandidates();
          }
        }
        if (data.status === "declined" || data.status === "ended") {
          await cleanup(false, data.status);
          return;
        }
        if (isPeerConnected(pc)) return;
        emit("orbit:call-state", {
          status:
            data.status === "accepted"
              ? "Connecting…"
              : data.status === "ringing"
              ? "Ringing…"
              : data.status,
          video: !!data.video
        });
      } catch (error) {
        emit("orbit:call-error", error);
        if (activeCallId === id) {
          await updateDoc(callRef(id), { status: "ended" }).catch(err =>
            emit("orbit:call-error", err)
          );
          await cleanup(false, "failed");
        }
      }
    },
    err => emit("orbit:call-error", err)
  );
}

export function watchIncomingCalls(uid, callback, onError) {
  return onSnapshot(
    query(collection(db, "calls"), where("calleeId", "==", uid), where("status", "==", "ringing")),
    snap => {
      snap.docChanges().forEach(change => {
        if (change.type === "added") {
          const call = { id: change.doc.id, ...change.doc.data() };
          if (!isStaleRingingCall(call)) callback(call);
        }
        if (change.type === "removed") callback(null, change.doc.id);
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
  pendingRemoteCandidates = [];
  localCandidateBuffer = createCandidateBuffer(candidate =>
    addCandidate(call.id, "callee", candidate).catch(err => emit("orbit:call-error", err))
  );
  const candidateBuffer = localCandidateBuffer;
  let callWasAccepted = false;

  try {
    localStream = await acquireLocalMedia(call.video);
    pc = new RTCPeerConnection({ iceServers: getIceServers() });
    remoteStream = new MediaStream();
    localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
    attachTrackHandler();
    attachConnectionHandler(!!call.video);
    pc.onicecandidate = event => {
      if (event.candidate && activeCallId === call.id) {
        candidateBuffer.add(event.candidate);
      }
    };

    await pc.setRemoteDescription(new RTCSessionDescription(call.offer));
    await flushRemoteCandidates();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await updateDoc(callRef(call.id), {
      answer: { type: answer.type, sdp: answer.sdp },
      status: "accepted"
    });
    callWasAccepted = true;
    await localCandidateBuffer.flush();

    watchCandidates(call.id, "caller", addRemoteCandidate);
    watchCall(call.id);
    emit("orbit:local-stream", localStream);
    emit("orbit:remote-stream", remoteStream);
    emit("orbit:call-state", {
      status: "Connecting…",
      video: !!call.video,
      peerName: call.callerName
    });
  } catch (error) {
    if (callWasAccepted) {
      await updateDoc(callRef(call.id), { status: "ended" }).catch(err =>
        emit("orbit:call-error", err)
      );
    }
    await cleanup(false, "failed");
    throw error;
  }
}

export async function declineCall(call) {
  await updateDoc(callRef(call.id), { status: "declined" });
}

export async function endCall() {
  if (activeCallId) {
    try {
      await updateDoc(callRef(activeCallId), { status: "ended" });
    } catch (error) {
      emit("orbit:call-error", error);
    }
  }
  await cleanup(true, "ended");
}

async function cleanup(notify, reason = "ended") {
  clearRingTimeout();
  await stopScreenShareInternal(false);
  candidateUnsubs.forEach(unsub => unsub());
  candidateUnsubs = [];
  localCandidateBuffer?.clear();
  localCandidateBuffer = null;
  pendingRemoteCandidates = [];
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
