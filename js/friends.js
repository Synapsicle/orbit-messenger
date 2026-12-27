import { db } from "./firebase.js";
import {
  collection,
  doc,
  addDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { canUpdateFriendRequest } from "./friend-requests.mjs";

const requests = collection(db, "friendRequests");

export function subscribeFriendRequests(uid, callback, onError) {
  const received = new Map();
  const sent = new Map();
  const publish = () => {
    callback([
      ...[...received.values()].map(item => ({ ...item, direction: "received" })),
      ...[...sent.values()].map(item => ({ ...item, direction: "sent" }))
    ].sort((a, b) => {
      const aTime = a.createdAt?.toMillis?.() || 0;
      const bTime = b.createdAt?.toMillis?.() || 0;
      return bTime - aTime;
    }));
  };
  const incomingUnsub = onSnapshot(
    query(requests, where("toUid", "==", uid)),
    snapshot => {
      received.clear();
      snapshot.docs.forEach(item => received.set(item.id, { id: item.id, ...item.data() }));
      publish();
    },
    onError
  );
  const outgoingUnsub = onSnapshot(
    query(requests, where("fromUid", "==", uid)),
    snapshot => {
      sent.clear();
      snapshot.docs.forEach(item => sent.set(item.id, { id: item.id, ...item.data() }));
      publish();
    },
    onError
  );
  return () => {
    incomingUnsub();
    outgoingUnsub();
  };
}

export async function sendFriendRequest(fromUid, toUid) {
  if (!fromUid || !toUid || fromUid === toUid) {
    throw new Error("You cannot send a friend request to yourself.");
  }
  const [sent, received] = await Promise.all([
    getDocs(query(
      requests,
      where("fromUid", "==", fromUid),
      where("toUid", "==", toUid)
    )),
    getDocs(query(
      requests,
      where("fromUid", "==", toUid),
      where("toUid", "==", fromUid)
    ))
  ]);
  const existing = [...sent.docs, ...received.docs].find(item =>
    item.data().status !== "declined" && item.data().status !== "cancelled"
  );
  if (existing) throw new Error("A friend request already exists between these users.");

  await addDoc(requests, {
    fromUid,
    toUid,
    status: "pending",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
}

export async function updateFriendRequest(request, uid, status) {
  if (!["accepted", "declined", "cancelled"].includes(status)) {
    throw new Error("Invalid friend request action.");
  }
  if (!canUpdateFriendRequest(request, uid, status)) {
    throw new Error("This friend request can no longer be changed.");
  }
  await updateDoc(doc(db, "friendRequests", request.id), {
    status,
    updatedAt: serverTimestamp()
  });
}
