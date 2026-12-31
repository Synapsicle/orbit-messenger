import { db } from "./firebase.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  orderBy,
  limit,
  writeBatch,
  serverTimestamp,
  updateDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { normalizeProfileExtras } from "./social.mjs";

export async function isFollowingUser(currentUid, targetUid) {
  if (!currentUid || !targetUid || currentUid === targetUid) return false;
  const snap = await getDoc(doc(db, "users", currentUid, "following", targetUid));
  return snap.exists();
}

export async function followUser(currentUid, targetUid) {
  if (!currentUid || !targetUid || currentUid === targetUid) {
    throw new Error("You cannot follow yourself.");
  }
  const batch = writeBatch(db);
  const now = serverTimestamp();
  batch.set(doc(db, "users", currentUid, "following", targetUid), {
    uid: targetUid,
    createdAt: now
  });
  batch.set(doc(db, "users", targetUid, "followers", currentUid), {
    uid: currentUid,
    createdAt: now
  });
  await batch.commit();
}

export async function unfollowUser(currentUid, targetUid) {
  if (!currentUid || !targetUid || currentUid === targetUid) return;
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", currentUid, "following", targetUid));
  batch.delete(doc(db, "users", targetUid, "followers", currentUid));
  await batch.commit();
}

export async function getFollowingIds(uid, maxCount = 200) {
  if (!uid) return [];
  const snap = await getDocs(
    query(collection(db, "users", uid, "following"), orderBy("createdAt", "desc"), limit(maxCount))
  );
  return snap.docs.map(d => d.id);
}

export async function getFollowerIds(uid, maxCount = 200) {
  if (!uid) return [];
  const snap = await getDocs(
    query(collection(db, "users", uid, "followers"), orderBy("createdAt", "desc"), limit(maxCount))
  );
  return snap.docs.map(d => d.id);
}

export async function getFollowCounts(uid) {
  if (!uid) return { following: 0, followers: 0 };
  const [followingSnap, followersSnap] = await Promise.all([
    getDocs(query(collection(db, "users", uid, "following"), limit(500))),
    getDocs(query(collection(db, "users", uid, "followers"), limit(500)))
  ]);
  return {
    following: followingSnap.size,
    followers: followersSnap.size
  };
}

export async function saveProfileExtras(uid, extras = {}) {
  const normalized = normalizeProfileExtras(extras);
  await updateDoc(doc(db, "users", uid), {
    ...normalized,
    lastSeen: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return normalized;
}
