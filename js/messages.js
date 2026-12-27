import { db } from "./firebase.js";
import {
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  limitToLast,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  writeBatch,
  runTransaction
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

function normalizeTarget(target) {
  if (typeof target === "string") {
    return { kind: "dm", id: target };
  }
  return target;
}

function parentRef(rawTarget) {
  const target = normalizeTarget(rawTarget);
  if (target.kind === "channel") {
    return doc(db, "servers", target.serverId, "channels", target.id);
  }
  return doc(db, "conversations", target.id);
}

function messagesCollection(rawTarget) {
  const target = normalizeTarget(rawTarget);
  if (target.kind === "channel") {
    return collection(db, "servers", target.serverId, "channels", target.id, "messages");
  }
  return collection(db, "conversations", target.id, "messages");
}

function messageDoc(rawTarget, messageId) {
  const target = normalizeTarget(rawTarget);
  if (target.kind === "channel") {
    return doc(db, "servers", target.serverId, "channels", target.id, "messages", messageId);
  }
  return doc(db, "conversations", target.id, "messages", messageId);
}

export async function getMessage(target, messageId) {
  const snapshot = await getDoc(messageDoc(target, messageId));
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
}

function typingCollection(rawTarget) {
  const target = normalizeTarget(rawTarget);
  if (target.kind === "channel") {
    return collection(db, "servers", target.serverId, "channels", target.id, "typing");
  }
  return collection(db, "conversations", target.id, "typing");
}

export function subscribeConversations(uid, callback, onError) {
  return onSnapshot(
    query(
      collection(db, "conversations"),
      where("participantIds", "array-contains", uid),
      orderBy("updatedAt", "desc")
    ),
    snap => {
      callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    },
    onError
  );
}

export function subscribeMessages(target, callback, onError, aroundMessageId = "") {
  const collectionRef = messagesCollection(target);
  if (!aroundMessageId) {
    return onSnapshot(
      query(collectionRef, orderBy("createdAt", "asc"), limitToLast(300)),
      snap => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      },
      onError
    );
  }

  let cancelled = false;
  const unsubscribers = [];
  const unsubscribe = () => {
    cancelled = true;
    unsubscribers.forEach(stop => stop());
  };

  getDoc(messageDoc(target, aroundMessageId)).then(targetSnapshot => {
    if (cancelled) return;
    if (!targetSnapshot.exists()) {
      onError(new Error("The linked message is unavailable or has been deleted."));
      return;
    }
    const targetData = targetSnapshot.data();
    const targetTime = targetData.createdAt;
    if (!targetTime) {
      onError(new Error("The linked message does not have a valid timestamp."));
      return;
    }

    let beforeMessages = [];
    let afterMessages = [];
    let beforeLoaded = false;
    let afterLoaded = false;
    let linkedMessage = { id: targetSnapshot.id, ...targetData };
    const publish = () => {
      if (cancelled || !beforeLoaded || !afterLoaded) return;
      callback([...beforeMessages, linkedMessage, ...afterMessages].sort((a, b) => {
        const timeDifference =
          (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0);
        return timeDifference || a.id.localeCompare(b.id);
      }));
    };
    const beforeQuery = query(
      collectionRef,
      where("createdAt", "<", targetTime),
      orderBy("createdAt", "desc"),
      limit(150)
    );
    const afterQuery = query(
      collectionRef,
      where("createdAt", ">", targetTime),
      orderBy("createdAt", "asc"),
      limit(150)
    );
    unsubscribers.push(onSnapshot(
      beforeQuery,
      snapshot => {
        beforeMessages = snapshot.docs.map(docSnapshot => ({
          id: docSnapshot.id,
          ...docSnapshot.data()
        })).reverse();
        beforeLoaded = true;
        publish();
      },
      onError
    ));
    unsubscribers.push(onSnapshot(
      afterQuery,
      snapshot => {
        afterMessages = snapshot.docs.map(docSnapshot => ({
          id: docSnapshot.id,
          ...docSnapshot.data()
        }));
        afterLoaded = true;
        publish();
      },
      onError
    ));
    unsubscribers.push(onSnapshot(
      messageDoc(target, aroundMessageId),
      snapshot => {
        if (!snapshot.exists()) {
          onError(new Error("The linked message is unavailable or has been deleted."));
          return;
        }
        linkedMessage = { id: snapshot.id, ...snapshot.data() };
        publish();
      },
      onError
    ));
  }).catch(error => {
    if (!cancelled) onError(error);
  });
  return unsubscribe;
}

export function subscribePinnedMessages(target, callback, onError) {
  return onSnapshot(
    query(messagesCollection(target), where("pinned", "==", true), orderBy("createdAt", "desc"), limit(50)),
    snap => {
      callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    },
    onError
  );
}

export async function openDirectConversation(uid, otherUid) {
  if (uid === otherUid) throw new Error("You cannot message yourself.");
  const ids = [uid, otherUid].sort();
  const id = `dm_${ids[0]}_${ids[1]}`;
  const ref = doc(db, "conversations", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      type: "dm",
      participantIds: ids,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastMessage: "",
      lastSenderId: "",
      unreadCounts: {}
    });
  } else if (!snap.data().participantIds.includes(uid) || !snap.data().participantIds.includes(otherUid)) {
    throw new Error("This conversation is not available.");
  }
  return id;
}

export async function sendMessage(rawTarget, user, payload) {
  const target = normalizeTarget(rawTarget);
  const text = typeof payload === "string" ? payload : payload?.text || "";
  const replyTo = typeof payload === "object" ? payload?.replyTo || null : null;
  const imageURL = typeof payload === "object" ? payload?.imageURL || "" : "";
  const body = String(text).trim();

  if (!body && !imageURL) return;
  if (body.length > 4000) throw new Error("Messages must be 4,000 characters or fewer.");
  if (imageURL && !/^https?:\/\//i.test(imageURL)) {
    throw new Error("Image URL must start with http:// or https://.");
  }

  const pRef = parentRef(target);
  const messageRef = payload?.messageId
    ? messageDoc(target, payload.messageId)
    : doc(messagesCollection(target));
  if (payload?.messageId) {
    const existing = await getDoc(messageRef);
    if (existing.exists()) {
      const saved = existing.data();
      if (
        saved.senderId === user.uid &&
        saved.text === body &&
        saved.imageURL === imageURL &&
        (saved.replyTo?.id || null) === (replyTo?.id || null)
      ) return;
      throw new Error("This message retry ID is already in use.");
    }
  }
  const summary = body ? body.slice(0, 120) : "Shared an image";

  const msgData = {
    text: body,
    senderId: user.uid,
    senderUsername: user.username || "user",
    senderDisplayName: user.displayName || user.username || "User",
    senderPhotoURL: user.photoURL || "",
    replyTo: replyTo
      ? {
          id: replyTo.id,
          senderDisplayName: replyTo.senderDisplayName || "User",
          text: String(replyTo.text || "").slice(0, 120)
        }
      : null,
    reactions: {},
    pinned: false,
    editedAt: null,
    imageURL: imageURL || "",
    createdAt: serverTimestamp()
  };

  if (target.kind === "dm") {
    const snap = await getDoc(pRef);
    if (!snap.exists()) throw new Error("Conversation no longer exists.");
    const conversation = snap.data();
    if (!conversation.participantIds.includes(user.uid)) {
      throw new Error("You are not a member of this conversation.");
    }
    const unreadCounts = { ...(conversation.unreadCounts || {}) };
    conversation.participantIds.forEach(id => {
      if (id !== user.uid) unreadCounts[id] = (unreadCounts[id] || 0) + 1;
    });
    unreadCounts[user.uid] = 0;

    const batch = writeBatch(db);
    batch.set(messageRef, msgData);
    batch.update(pRef, {
      lastMessage: summary,
      lastSenderId: user.uid,
      updatedAt: serverTimestamp(),
      unreadCounts
    });
    try {
      await batch.commit();
    } catch (error) {
      if (error && typeof error === "object") error.messageId = messageRef.id;
      throw error;
    }
  } else {
    const batch = writeBatch(db);
    batch.set(messageRef, msgData);
    batch.update(pRef, {
      lastMessage: summary,
      lastSenderId: user.uid,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    if ((Number(payload?.slowmodeSeconds) || 0) > 0) {
      batch.set(
        doc(db, "servers", target.serverId, "channels", target.id, "cooldowns", user.uid),
        { lastMessageAt: serverTimestamp() }
      );
    }
    try {
      await batch.commit();
    } catch (error) {
      if (error && typeof error === "object") error.messageId = messageRef.id;
      throw error;
    }
  }
}

export async function editMessage(target, messageId, newText) {
  const body = String(newText || "").trim();
  if (!body) throw new Error("Message cannot be empty.");
  if (body.length > 4000) throw new Error("Messages must be 4,000 characters or fewer.");
  await updateDoc(messageDoc(target, messageId), {
    text: body,
    editedAt: serverTimestamp()
  });
}

export async function deleteMessage(target, messageId) {
  await deleteDoc(messageDoc(target, messageId));
}

export async function toggleReaction(target, messageId, emoji, uid) {
  const ref = messageDoc(target, messageId);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const reactions = { ...(snap.data().reactions || {}) };
    const current = Array.isArray(reactions[emoji]) ? [...reactions[emoji]] : [];
    const idx = current.indexOf(uid);
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      current.push(uid);
    }
    if (current.length === 0) {
      delete reactions[emoji];
    } else {
      reactions[emoji] = current;
    }
    tx.update(ref, { reactions });
  });
}

export async function togglePinMessage(target, messageId, pinned) {
  await updateDoc(messageDoc(target, messageId), { pinned: !!pinned });
}

export async function setTyping(target, user, isTyping) {
  const ref = doc(typingCollection(target), user.uid);
  if (isTyping) {
    await setDoc(ref, {
      uid: user.uid,
      displayName: user.displayName || user.username || "Someone",
      updatedAt: Date.now()
    });
  } else {
    await deleteDoc(ref).catch(() => {});
  }
}

export function subscribeTyping(target, currentUid, callback) {
  return onSnapshot(
    typingCollection(target),
    snap => {
      const now = Date.now();
      const active = snap.docs
        .map(d => d.data())
        .filter(item => item.uid !== currentUid && now - (item.updatedAt || 0) < 7000);
      callback(active);
    },
    () => callback([])
  );
}

export async function markConversationRead(conversationId, uid) {
  await updateDoc(doc(db, "conversations", conversationId), {
    [`unreadCounts.${uid}`]: 0
  });
}

export async function createGroupConversation(uid, name, memberIds) {
  const ids = [...new Set([uid, ...memberIds])];
  if (ids.length < 3) throw new Error("Choose at least two other people for a group.");
  if (!name.trim()) throw new Error("Enter a group name.");
  const ref = doc(collection(db, "conversations"));
  const batch = writeBatch(db);
  batch.set(ref, {
    type: "group",
    name: name.trim().slice(0, 60),
    participantIds: ids,
    ownerId: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastMessage: "Group created",
    lastSenderId: uid,
    unreadCounts: {}
  });
  await batch.commit();
  return ref.id;
}

export async function changeGroupMembers(conversation, actorUid, addIds = [], removeIds = []) {
  if (conversation.type !== "group") throw new Error("This is not a group conversation.");
  if (conversation.ownerId !== actorUid) throw new Error("Only the group creator can manage members.");
  const members = new Set(conversation.participantIds);
  addIds.forEach(id => members.add(id));
  removeIds.forEach(id => {
    if (id !== conversation.ownerId) members.delete(id);
  });
  await updateDoc(doc(db, "conversations", conversation.id), {
    participantIds: [...members],
    updatedAt: serverTimestamp()
  });
}

export async function leaveGroup(conversation, uid) {
  if (conversation.type !== "group") throw new Error("This is not a group conversation.");
  if (conversation.ownerId === uid) {
    throw new Error("The group creator must transfer ownership before leaving.");
  }
  await updateDoc(doc(db, "conversations", conversation.id), {
    participantIds: conversation.participantIds.filter(id => id !== uid),
    updatedAt: serverTimestamp()
  });
}
