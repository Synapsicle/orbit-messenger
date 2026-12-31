import { db } from "./firebase.js";
import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  setDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  increment,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { FEED_KINDS, FEED_REACTIONS, validatePostDraft } from "./social.mjs";

const POSTS = "posts";

export async function createFeedPost(
  author,
  {
    text = "",
    imageURL = "",
    mediaLink = "",
    kind = "post",
    visibility = "public",
    serverId = "",
    serverName = ""
  } = {}
) {
  const clean = validatePostDraft({ text, imageURL, mediaLink });
  const safeKind = FEED_KINDS.some(k => k.id === kind) ? kind : "post";
  const safeVisibility = visibility === "followers" ? "followers" : "public";
  const ref = await addDoc(collection(db, POSTS), {
    authorId: author.uid,
    authorUsername: String(author.username || "user").slice(0, 30),
    authorDisplayName: String(author.displayName || author.username || "User").slice(0, 40),
    authorPhotoURL: author.photoURL || "",
    text: clean.text,
    imageURL: clean.imageURL,
    mediaLink: clean.mediaLink,
    kind: safeKind,
    visibility: safeVisibility,
    serverId: String(serverId || "").slice(0, 128),
    serverName: String(serverName || "").slice(0, 60),
    commentCount: 0,
    reactionCount: 0,
    editedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return ref.id;
}

export async function updateFeedPost(postId, { text, imageURL, mediaLink, visibility } = {}) {
  const clean = validatePostDraft({ text, imageURL, mediaLink });
  const safeVisibility = visibility === "followers" ? "followers" : "public";
  await updateDoc(doc(db, POSTS, postId), {
    text: clean.text,
    imageURL: clean.imageURL,
    mediaLink: clean.mediaLink,
    visibility: safeVisibility,
    editedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
}

export async function deleteFeedPost(postId) {
  await deleteDoc(doc(db, POSTS, postId));
}

export async function listPublicPosts({ pageSize = 15, afterDoc = null } = {}) {
  const parts = [
    collection(db, POSTS),
    where("visibility", "==", "public"),
    orderBy("createdAt", "desc"),
    limit(pageSize)
  ];
  if (afterDoc) parts.push(startAfter(afterDoc));
  const snap = await getDocs(query(...parts));
  return {
    posts: snap.docs.map(d => ({ id: d.id, ...d.data() })),
    lastDoc: snap.docs.length ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize
  };
}

export async function listPostsByAuthors(authorIds = [], maxPerBatch = 10, maxTotal = 30) {
  const unique = [...new Set(authorIds.filter(Boolean))];
  if (!unique.length) return [];
  const chunks = [];
  for (let i = 0; i < unique.length; i += maxPerBatch) {
    chunks.push(unique.slice(i, i + maxPerBatch));
  }
  const results = [];
  for (const chunk of chunks.slice(0, 3)) {
    const snap = await getDocs(
      query(
        collection(db, POSTS),
        where("authorId", "in", chunk),
        orderBy("createdAt", "desc"),
        limit(maxTotal)
      )
    );
    snap.docs.forEach(d => results.push({ id: d.id, ...d.data() }));
  }
  return results
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
    .slice(0, maxTotal);
}

export async function togglePostReaction(postId, uid, emoji) {
  if (!FEED_REACTIONS.includes(emoji)) throw new Error("Unsupported reaction.");
  const reactionRef = doc(db, POSTS, postId, "reactions", uid);
  const postRef = doc(db, POSTS, postId);
  const existing = await getDoc(reactionRef);

  if (existing.exists() && existing.data().emoji === emoji) {
    await deleteDoc(reactionRef);
    await updateDoc(postRef, { reactionCount: increment(-1) }).catch(() => {});
    return { active: false, emoji: "" };
  }
  const wasPresent = existing.exists();
  await setDoc(reactionRef, {
    uid,
    emoji,
    createdAt: serverTimestamp()
  });
  if (!wasPresent) {
    await updateDoc(postRef, { reactionCount: increment(1) }).catch(() => {});
  }
  return { active: true, emoji };
}

export async function listPostReactions(postId) {
  const snap = await getDocs(collection(db, POSTS, postId, "reactions"));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function listPostComments(postId, maxCount = 50) {
  const snap = await getDocs(
    query(collection(db, POSTS, postId, "comments"), orderBy("createdAt", "asc"), limit(maxCount))
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function addPostComment(postId, author, text) {
  const clean = String(text || "").trim().slice(0, 600);
  if (!clean) throw new Error("Write a comment before posting.");
  const ref = await addDoc(collection(db, POSTS, postId, "comments"), {
    authorId: author.uid,
    authorUsername: String(author.username || "user").slice(0, 30),
    authorDisplayName: String(author.displayName || author.username || "User").slice(0, 40),
    authorPhotoURL: author.photoURL || "",
    text: clean,
    createdAt: serverTimestamp()
  });
  await updateDoc(doc(db, POSTS, postId), { commentCount: increment(1) }).catch(() => {});
  return ref.id;
}

export async function deletePostComment(postId, commentId) {
  await deleteDoc(doc(db, POSTS, postId, "comments", commentId));
  await updateDoc(doc(db, POSTS, postId), { commentCount: increment(-1) }).catch(() => {});
}
