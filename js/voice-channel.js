import { db } from "./firebase.js";
import {
  collection,
  doc,
  addDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { getIceServers, serializeCandidate } from "./call-candidates.mjs";
import { getSelectedDevices } from "./calls.js";

// Firestore-signaled WebRTC mesh for small server voice channels (best for ~2-6 peers).
let activeSession = null; // { serverId, channelId, uid, localStream, peers, audioContainer, signalUnsub, channelUnsub, muted, deafened }

const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

export function isVoiceAudioConnected() {
  return Boolean(activeSession);
}

function signalsCollection(serverId, channelId) {
  return collection(db, "servers", serverId, "channels", channelId, "voiceSignals");
}

function sendSignal(session, toUid, payload) {
  return addDoc(signalsCollection(session.serverId, session.channelId), {
    fromUid: session.uid,
    toUid,
    ...payload,
    createdAt: serverTimestamp()
  });
}

function ensureAudioContainer() {
  let container = document.getElementById("voice-audio-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "voice-audio-container";
    container.className = "hidden";
    container.setAttribute("aria-hidden", "true");
    document.body.append(container);
  }
  return container;
}

function ensurePeer(session, peerUid) {
  let peer = session.peers.get(peerUid);
  if (peer) return peer;

  const pc = new RTCPeerConnection({ iceServers: getIceServers() });
  const remoteStream = new MediaStream();
  const audioEl = document.createElement("audio");
  audioEl.autoplay = true;
  audioEl.playsInline = true;
  audioEl.muted = session.deafened;
  audioEl.dataset.peerUid = peerUid;
  const savedOut = getSelectedDevices().audioOutputId;
  if (savedOut && typeof audioEl.setSinkId === "function") {
    audioEl.setSinkId(savedOut).catch(() => {});
  }
  session.audioContainer.append(audioEl);

  peer = {
    uid: peerUid,
    pc,
    remoteStream,
    audioEl,
    pendingCandidates: [],
    offerSent: false
  };
  session.peers.set(peerUid, peer);

  session.localStream.getAudioTracks().forEach(track => pc.addTrack(track, session.localStream));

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
    audioEl.srcObject = remoteStream;
    audioEl.muted = session.deafened;
    audioEl.play().catch(err => {
      console.warn("[Orbit] Voice channel autoplay blocked:", err);
      emit("orbit:voice-error", new Error("Browser blocked voice audio autoplay. Click the page to hear others."));
    });
  };

  pc.onicecandidate = event => {
    if (event.candidate && activeSession === session) {
      sendSignal(session, peerUid, {
        type: "candidate",
        candidate: serializeCandidate(event.candidate)
      }).catch(err => console.warn("[Orbit] Could not send voice ICE candidate:", err));
    }
  };

  pc.onconnectionstatechange = () => {
    if (activeSession !== session) return;
    if (pc.connectionState === "failed") {
      emit("orbit:voice-error", new Error("A voice connection failed. A TURN server may be required on this network."));
    }
  };

  return peer;
}

function closePeer(session, peerUid) {
  const peer = session.peers.get(peerUid);
  if (!peer) return;
  session.peers.delete(peerUid);
  try {
    peer.pc.close();
  } catch {
    // Ignore close errors.
  }
  peer.audioEl.srcObject = null;
  peer.audioEl.remove();
}

async function flushCandidates(peer) {
  const queued = peer.pendingCandidates.splice(0);
  for (const candidate of queued) {
    await peer.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
  }
}

async function syncPeers(session, peerUids) {
  const activeSet = new Set(peerUids.filter(uid => uid && uid !== session.uid));

  // Remove peers that left the voice channel.
  for (const existingUid of [...session.peers.keys()]) {
    if (!activeSet.has(existingUid)) {
      closePeer(session, existingUid);
    }
  }

  // Ensure connections for present peers; smaller UID initiates the offer to avoid glare.
  for (const peerUid of activeSet) {
    const peer = ensurePeer(session, peerUid);
    if (session.uid < peerUid && !peer.offerSent && peer.pc.signalingState === "stable") {
      peer.offerSent = true;
      try {
        const offer = await peer.pc.createOffer();
        await peer.pc.setLocalDescription(offer);
        await sendSignal(session, peerUid, {
          type: "offer",
          sdp: { type: offer.type, sdp: offer.sdp }
        });
      } catch (err) {
        peer.offerSent = false;
        emit("orbit:voice-error", err);
      }
    }
  }
}

async function handleSignal(session, docSnap) {
  const data = docSnap.data();
  const signalRef = docSnap.ref;
  if (!data?.fromUid || data.fromUid === session.uid) return;

  try {
    const peer = ensurePeer(session, data.fromUid);
    if (data.type === "offer" && data.sdp) {
      await peer.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      await flushCandidates(peer);
      const answer = await peer.pc.createAnswer();
      await peer.pc.setLocalDescription(answer);
      await sendSignal(session, data.fromUid, {
        type: "answer",
        sdp: { type: answer.type, sdp: answer.sdp }
      });
    } else if (data.type === "answer" && data.sdp) {
      if (!peer.pc.currentRemoteDescription) {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        await flushCandidates(peer);
      }
    } else if (data.type === "candidate" && data.candidate?.candidate) {
      if (!peer.pc.remoteDescription) {
        peer.pendingCandidates.push(data.candidate);
      } else {
        await peer.pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      }
    }
  } catch (err) {
    console.warn("[Orbit] Failed to process voice signal:", err);
  } finally {
    deleteDoc(signalRef).catch(() => {});
  }
}

export async function connectVoiceChannelAudio({
  serverId,
  channelId,
  uid,
  muted = false,
  deafened = false
}) {
  await disconnectVoiceChannelAudio();
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Voice channels require HTTPS (or localhost) and microphone access.");
  }

  const prefs = getSelectedDevices();
  const audioConstraint = prefs.audioInputId ? { deviceId: { ideal: prefs.audioInputId } } : true;
  const localStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
  localStream.getAudioTracks().forEach(track => {
    track.enabled = !muted;
  });

  const session = {
    serverId,
    channelId,
    uid,
    localStream,
    peers: new Map(),
    audioContainer: ensureAudioContainer(),
    signalUnsub: null,
    channelUnsub: null,
    muted: !!muted,
    deafened: !!deafened
  };
  activeSession = session;

  session.signalUnsub = onSnapshot(
    query(signalsCollection(serverId, channelId), where("toUid", "==", uid)),
    snap => {
      if (activeSession !== session) return;
      snap.docChanges().forEach(change => {
        if (change.type === "added") {
          handleSignal(session, change.doc);
        }
      });
    },
    err => emit("orbit:voice-error", err)
  );

  session.channelUnsub = onSnapshot(
    doc(db, "servers", serverId, "channels", channelId),
    snap => {
      if (activeSession !== session || !snap.exists()) return;
      const activeUsers = snap.data().activeVoiceUsers || {};
      syncPeers(session, Object.keys(activeUsers)).catch(err => emit("orbit:voice-error", err));
    },
    err => emit("orbit:voice-error", err)
  );
}

export function setVoiceChannelMuted(muted) {
  if (!activeSession) return;
  activeSession.muted = !!muted;
  activeSession.localStream.getAudioTracks().forEach(track => {
    track.enabled = !activeSession.muted;
  });
}

export function setVoiceChannelDeafened(deafened) {
  if (!activeSession) return;
  activeSession.deafened = !!deafened;
  activeSession.peers.forEach(peer => {
    peer.audioEl.muted = activeSession.deafened;
  });
}

export async function disconnectVoiceChannelAudio() {
  const session = activeSession;
  if (!session) return;
  activeSession = null;

  session.signalUnsub?.();
  session.channelUnsub?.();
  for (const peerUid of [...session.peers.keys()]) {
    closePeer(session, peerUid);
  }
  session.localStream?.getTracks().forEach(track => track.stop());
}
