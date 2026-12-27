import { db } from "./firebase.js";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  createPrivatePreferencesEntry,
  createPrivateBookmark,
  createPrivateDraft,
  privateDataEntryId,
  privatePreferencesFromEntry
} from "./private-data.mjs";

function entryRef(uid, entryId) {
  if (!uid) throw new Error("Sign in to access private saved data.");
  return doc(db, "privateUserData", uid, "entries", entryId);
}

export function subscribePrivateData(uid, callback, onError) {
  if (!uid) throw new Error("Sign in to access private saved data.");
  return onSnapshot(
    collection(db, "privateUserData", uid, "entries"),
    snapshot => callback(snapshot.docs.map(item => ({ id: item.id, ...item.data() }))),
    onError
  );
}

export async function getPrivateDraft(uid, target) {
  const ref = entryRef(uid, privateDataEntryId("draft", target));
  const snapshot = await getDoc(ref);
  return snapshot.exists() ? snapshot.data() : null;
}

export async function savePrivatePreferences(uid, preferences) {
  const ref = entryRef(uid, privateDataEntryId("preferences"));
  await setDoc(ref, {
    ...createPrivatePreferencesEntry(preferences),
    updatedAt: serverTimestamp()
  });
}

export function readPrivatePreferencesEntry(entry) {
  return privatePreferencesFromEntry(entry);
}

export async function savePrivateDraft(uid, target, draft) {
  const ref = entryRef(uid, privateDataEntryId("draft", target));
  const data = createPrivateDraft(target, draft);
  if (!data.text && !data.imageURL) {
    await deleteDoc(ref);
    return;
  }
  await setDoc(ref, { ...data, updatedAt: serverTimestamp() });
}

export async function setPrivateBookmark(uid, target, messageId, context, saved) {
  const ref = entryRef(uid, privateDataEntryId("bookmark", target, messageId));
  if (!saved) {
    await deleteDoc(ref);
    return;
  }
  await setDoc(ref, {
    ...createPrivateBookmark(target, messageId, context),
    savedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
}

export async function deletePrivateDataEntry(uid, entryId) {
  await deleteDoc(entryRef(uid, entryId));
}
