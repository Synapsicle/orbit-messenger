import { db } from "./firebase.js";
import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { REPUTATION_TAGS, aggregateReputation } from "./progression.mjs";

export async function listServerEndorsements(serverId, maxCount = 200) {
  if (!serverId) return [];
  const snap = await getDocs(
    query(collection(db, "servers", serverId, "endorsements"), limit(maxCount))
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function endorseMember(serverId, fromUid, target, { reason = "", tag = "helpful" } = {}) {
  if (!serverId || !fromUid || !target?.uid) throw new Error("Choose a member to endorse.");
  if (fromUid === target.uid) throw new Error("You cannot endorse yourself.");
  const safeTag = REPUTATION_TAGS.some(t => t.id === tag) ? tag : "helpful";
  const safeReason = String(reason || "").trim().slice(0, 160);
  const endorsementId = `${fromUid}_${target.uid}`;
  const photoURL = /^https?:\/\//i.test(target.photoURL || "") ? target.photoURL : "";
  await setDoc(doc(db, "servers", serverId, "endorsements", endorsementId), {
    fromUid,
    toUid: target.uid,
    toDisplayName: String(target.displayName || target.username || "Member").slice(0, 40),
    toPhotoURL: photoURL,
    reason: safeReason,
    tag: safeTag,
    createdAt: serverTimestamp()
  });
}

export async function removeEndorsement(serverId, fromUid, toUid) {
  await deleteDoc(doc(db, "servers", serverId, "endorsements", `${fromUid}_${toUid}`));
}

export async function getReputationSummary(serverId) {
  const items = await listServerEndorsements(serverId);
  return {
    items,
    summary: aggregateReputation(items)
  };
}
