import { db } from "./firebase.js";
import {
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  addDoc,
  updateDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

export const MUTE_DURATIONS = [
  { label: "10 minutes", ms: 10 * 60 * 1000 },
  { label: "1 hour", ms: 60 * 60 * 1000 },
  { label: "24 hours", ms: 24 * 60 * 60 * 1000 },
  { label: "7 days", ms: 7 * 24 * 60 * 60 * 1000 },
  { label: "Indefinite", ms: null }
];

export const SLOWMODE_OPTIONS = [
  { label: "Off", value: 0 },
  { label: "5 seconds", value: 5 },
  { label: "10 seconds", value: 10 },
  { label: "15 seconds", value: 15 },
  { label: "30 seconds", value: 30 },
  { label: "60 seconds", value: 60 }
];

export function isMuteActive(mute) {
  if (!mute) return false;
  if (mute.expiresAt == null) return true;
  const expiresMs = mute.expiresAt?.toMillis ? mute.expiresAt.toMillis() : Number(mute.expiresAt);
  return Number.isFinite(expiresMs) && expiresMs > Date.now();
}

export function formatMuteExpiry(mute) {
  if (!mute) return "";
  if (mute.expiresAt == null) return "indefinitely";
  const expiresMs = mute.expiresAt?.toMillis ? mute.expiresAt.toMillis() : Number(mute.expiresAt);
  if (!Number.isFinite(expiresMs)) return "";
  return `until ${new Date(expiresMs).toLocaleString()}`;
}

export function subscribeMyMute(serverId, uid, callback, onError) {
  return onSnapshot(
    doc(db, "servers", serverId, "mutes", uid),
    snap => callback(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    onError
  );
}

export async function getMemberMute(serverId, targetUid) {
  const snap = await getDoc(doc(db, "servers", serverId, "mutes", targetUid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function logAuditEvent(serverId, actorUid, { action, targetId = "", reason = "" }) {
  await addDoc(collection(db, "servers", serverId, "auditLog"), {
    action: String(action || "").slice(0, 40),
    actorId: actorUid,
    targetId: String(targetId || "").slice(0, 160),
    reason: String(reason || "").trim().slice(0, 300),
    createdAt: serverTimestamp()
  });
}

export async function muteMember(serverId, actorUid, targetUid, { reason = "", durationMs = null } = {}) {
  const cleanReason = String(reason || "").trim().slice(0, 200);
  const expiresAt = Number.isFinite(durationMs) && durationMs > 0
    ? Timestamp.fromMillis(Date.now() + durationMs)
    : null;
  await setDoc(doc(db, "servers", serverId, "mutes", targetUid), {
    uid: targetUid,
    reason: cleanReason,
    mutedBy: actorUid,
    expiresAt,
    createdAt: serverTimestamp()
  });
  await logAuditEvent(serverId, actorUid, {
    action: "mute",
    targetId: targetUid,
    reason: cleanReason || (expiresAt ? `Timeout until ${expiresAt.toDate().toISOString()}` : "Indefinite mute")
  }).catch(() => {});
}

export async function unmuteMember(serverId, actorUid, targetUid) {
  await deleteDoc(doc(db, "servers", serverId, "mutes", targetUid));
  await logAuditEvent(serverId, actorUid, {
    action: "unmute",
    targetId: targetUid,
    reason: ""
  }).catch(() => {});
}

export function subscribeAuditLog(serverId, callback, onError) {
  const q = query(
    collection(db, "servers", serverId, "auditLog"),
    orderBy("createdAt", "desc"),
    limit(50)
  );
  return onSnapshot(
    q,
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    onError
  );
}

export async function submitMessageReport(serverId, reporterUid, { messageId, channelId, reportedUid, reason }) {
  const cleanReason = String(reason || "").trim().slice(0, 300);
  if (!cleanReason) throw new Error("Please enter a reason for the report.");
  await addDoc(collection(db, "servers", serverId, "reports"), {
    messageId: String(messageId),
    channelId: String(channelId),
    reportedUid: String(reportedUid),
    reporterId: reporterUid,
    reason: cleanReason,
    status: "open",
    createdAt: serverTimestamp()
  });
}

export function subscribeReports(serverId, callback, onError) {
  const q = query(
    collection(db, "servers", serverId, "reports"),
    orderBy("createdAt", "desc"),
    limit(50)
  );
  return onSnapshot(
    q,
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    onError
  );
}

export async function updateReportStatus(serverId, actorUid, reportId, status) {
  if (!["open", "resolved", "dismissed"].includes(status)) {
    throw new Error("Invalid report status.");
  }
  await updateDoc(doc(db, "servers", serverId, "reports", reportId), {
    status,
    resolvedBy: actorUid,
    resolvedAt: serverTimestamp()
  });
  await logAuditEvent(serverId, actorUid, {
    action: `report_${status}`,
    targetId: reportId,
    reason: ""
  }).catch(() => {});
}
