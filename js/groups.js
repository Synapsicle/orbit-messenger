import { db } from "./firebase.js";
import { doc, getDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { changeGroupMembers, leaveGroup } from "./messages.js";

export { changeGroupMembers, leaveGroup };

export async function getUsersByIds(uids, cache = new Map()) {
  const uniqueIds = [...new Set(uids.filter(Boolean))];
  const profiles = await Promise.all(
    uniqueIds.map(async uid => {
      if (cache.has(uid)) return cache.get(uid);
      try {
        const snap = await getDoc(doc(db, "users", uid));
        const profile = snap.exists()
          ? { uid, ...snap.data() }
          : { uid, username: "unknown", displayName: "Unknown user", photoURL: "", status: "offline" };
        cache.set(uid, profile);
        return profile;
      } catch {
        return { uid, username: "unknown", displayName: "Unknown user", photoURL: "", status: "offline" };
      }
    })
  );
  return profiles;
}

export async function getConversationMembers(conversation, cache) {
  return getUsersByIds(conversation.participantIds || [], cache);
}

export async function renameGroup(conversationId, uid, name) {
  const ref = doc(db, "conversations", conversationId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().ownerId !== uid) {
    throw new Error("Only the group creator can rename this group.");
  }
  if (!name.trim()) throw new Error("Group name cannot be empty.");
  await updateDoc(ref, {
    name: name.trim().slice(0, 60),
    updatedAt: serverTimestamp()
  });
}
