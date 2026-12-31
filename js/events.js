import { db } from "./firebase.js";
import {
  collection,
  doc,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  arrayUnion,
  arrayRemove,
  query,
  orderBy,
  limit,
  Timestamp,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { EVENT_RECURRENCE } from "./engagement.mjs";

const col = serverId => collection(db, "servers", serverId, "events");

export async function listEvents(serverId, maxCount = 30) {
  const snap = await getDocs(query(col(serverId), orderBy("startsAt", "asc"), limit(maxCount)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function createEvent(serverId, host, { title, description = "", startsAtMs, recurrence = "none", voiceChannelId = "" } = {}) {
  const cleanTitle = String(title || "").trim().slice(0, 80);
  if (cleanTitle.length < 2) throw new Error("Event title must be at least 2 characters.");
  const startMs = Number(startsAtMs) || Date.now() + 3_600_000;
  const safeRecurrence = EVENT_RECURRENCE.some(r => r.id === recurrence) ? recurrence : "none";
  const ref = await addDoc(col(serverId), {
    title: cleanTitle,
    description: String(description || "").trim().slice(0, 500),
    hostId: host.uid,
    hostName: String(host.displayName || host.username || "Host").slice(0, 40),
    startsAt: Timestamp.fromMillis(startMs),
    recurrence: safeRecurrence,
    attendees: [host.uid],
    voiceChannelId: String(voiceChannelId || "").slice(0, 128),
    status: "scheduled",
    createdAt: serverTimestamp()
  });
  return ref.id;
}

export async function toggleEventRsvp(serverId, eventId, uid, currentlyAttending) {
  await updateDoc(doc(db, "servers", serverId, "events", eventId), {
    attendees: currentlyAttending ? arrayRemove(uid) : arrayUnion(uid)
  });
}

export async function deleteEvent(serverId, eventId) {
  await deleteDoc(doc(db, "servers", serverId, "events", eventId));
}
