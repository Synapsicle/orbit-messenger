import { db } from "./firebase.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { COMMUNITY_CATEGORIES, normalizeTags } from "./social.mjs";

const PUBLIC_COMMUNITIES = "publicCommunities";

export async function listPublicCommunities(maxCount = 60) {
  const snap = await getDocs(
    query(collection(db, PUBLIC_COMMUNITIES), orderBy("updatedAt", "desc"), limit(maxCount))
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function getPublicCommunity(serverId) {
  if (!serverId) return null;
  const snap = await getDoc(doc(db, PUBLIC_COMMUNITIES, serverId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function publishCommunity(server, { category = "General", tags = "", description = "" } = {}) {
  if (!server?.id) throw new Error("Select a community first.");
  if (!server.inviteCode) throw new Error("This community needs an invite code to be listed publicly.");
  const safeCategory = COMMUNITY_CATEGORIES.includes(category) ? category : "General";
  const safeTags = normalizeTags(tags);
  const safeDesc = String(description || server.description || "").trim().slice(0, 240);
  const memberCount = Math.max(1, Array.isArray(server.memberIds) ? server.memberIds.length : 1);
  const ref = doc(db, PUBLIC_COMMUNITIES, server.id);
  const existing = await getDoc(ref);

  if (existing.exists()) {
    await updateDoc(ref, {
      name: String(server.name || "Community").trim().slice(0, 60),
      description: safeDesc,
      iconURL: server.iconURL || "",
      iconColor: server.iconColor || "#5865f2",
      category: safeCategory,
      tags: safeTags,
      memberCount,
      inviteCode: server.inviteCode,
      updatedAt: serverTimestamp()
    });
  } else {
    await setDoc(ref, {
      serverId: server.id,
      name: String(server.name || "Community").trim().slice(0, 60),
      description: safeDesc,
      iconURL: server.iconURL || "",
      iconColor: server.iconColor || "#5865f2",
      category: safeCategory,
      tags: safeTags,
      memberCount,
      inviteCode: server.inviteCode,
      ownerId: server.ownerId,
      featured: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  }
}

export async function unpublishCommunity(serverId) {
  if (!serverId) return;
  await deleteDoc(doc(db, PUBLIC_COMMUNITIES, serverId));
}
