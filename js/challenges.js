import { db } from "./firebase.js";
import {
  collection,
  doc,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  arrayUnion,
  increment,
  query,
  orderBy,
  limit,
  Timestamp,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { CHALLENGE_KINDS } from "./engagement.mjs";

const col = serverId => collection(db, "servers", serverId, "challenges");

export async function listChallenges(serverId, maxCount = 30) {
  const snap = await getDocs(query(col(serverId), orderBy("createdAt", "desc"), limit(maxCount)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function createChallenge(serverId, uid, { title, description = "", kind = "weekly", xpReward = 50, target = 10, days = 7 } = {}) {
  const cleanTitle = String(title || "").trim().slice(0, 80);
  if (cleanTitle.length < 2) throw new Error("Challenge title must be at least 2 characters.");
  const safeKind = CHALLENGE_KINDS.some(k => k.id === kind) ? kind : "weekly";
  const safeXp = Math.max(5, Math.min(500, Math.round(Number(xpReward) || 50)));
  const safeTarget = Math.max(1, Math.min(10000, Math.round(Number(target) || 10)));
  const endsAt = Timestamp.fromMillis(Date.now() + Math.max(1, Number(days) || 7) * 86_400_000);
  const ref = await addDoc(col(serverId), {
    title: cleanTitle,
    description: String(description || "").trim().slice(0, 400),
    kind: safeKind,
    xpReward: safeXp,
    target: safeTarget,
    progress: 0,
    participants: [],
    status: "active",
    createdBy: uid,
    createdAt: serverTimestamp(),
    endsAt
  });
  return ref.id;
}

export async function joinChallenge(serverId, challengeId, uid) {
  await updateDoc(doc(db, "servers", serverId, "challenges", challengeId), {
    participants: arrayUnion(uid)
  });
}

export async function advanceChallengeProgress(serverId, challengeId, uid) {
  await updateDoc(doc(db, "servers", serverId, "challenges", challengeId), {
    participants: arrayUnion(uid),
    progress: increment(1)
  });
}

export async function deleteChallenge(serverId, challengeId) {
  await deleteDoc(doc(db, "servers", serverId, "challenges", challengeId));
}
