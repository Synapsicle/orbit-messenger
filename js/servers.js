import { db } from "./firebase.js";
import {
  FieldPath,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  writeBatch,
  serverTimestamp,
  deleteField,
  arrayUnion,
  arrayRemove,
  getDocs
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { normalizeServerRoleInput } from "./server-roles.mjs";

export const SERVER_COLOR_PRESETS = [
  "#5865f2",
  "#eb459e",
  "#3ba55d",
  "#faa61a",
  "#ed4245",
  "#00a8fc",
  "#9b59b6",
  "#1abc9c",
  "#f38ba8",
  "#89b4fa",
  "#a6e3a1",
  "#cba6f7",
  "#fab387",
  "#94e2d5",
  "#f9e2af",
  "#f5c2e7"
];

export function randomServerColor() {
  return SERVER_COLOR_PRESETS[Math.floor(Math.random() * SERVER_COLOR_PRESETS.length)];
}

export function slugifyChannelName(name) {
  return String(name || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-_]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

export function generateInviteCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function serverMonogram(name = "S") {
  const words = String(name || "S")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] || "S").slice(0, 2).toUpperCase();
}

export const DEFAULT_SERVER_ID = "L5cWgow0lmowGcZwUsNC";
export const DEFAULT_SERVER_OWNER_ID = "SAJivfDuvTcdKjIRNBub4zD3GMF3";

export function isDefaultServer(serverOrId) {
  if (!serverOrId) return false;
  if (typeof serverOrId === "string") return serverOrId === DEFAULT_SERVER_ID;
  return serverOrId.id === DEFAULT_SERVER_ID || serverOrId.isDefault === true;
}

export function mergeDefaultServer(defaultServer, userServers = []) {
  const rest = userServers.filter(item => item && item.id !== DEFAULT_SERVER_ID && item.id !== defaultServer?.id);
  return defaultServer ? [defaultServer, ...rest] : rest;
}

export function subscribeDefaultServer(callback, onError) {
  return onSnapshot(
    doc(db, "servers", DEFAULT_SERVER_ID),
    snap => callback(snap.exists() ? { id: snap.id, ...snap.data(), isDefault: true } : null),
    onError
  );
}

export function subscribeMyServers(uid, callback, onError) {
  const q = query(
    collection(db, "servers"),
    where("memberIds", "array-contains", uid),
    orderBy("createdAt", "asc")
  );
  return onSnapshot(
    q,
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    onError
  );
}

export function subscribeChannels(serverId, callback, onError) {
  const q = query(
    collection(db, "servers", serverId, "channels"),
    orderBy("position", "asc")
  );
  return onSnapshot(
    q,
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    onError
  );
}

export function subscribeServerRoles(serverId, callback, onError) {
  return onSnapshot(
    collection(db, "servers", serverId, "roles"),
    snap => callback(
      snap.docs
        .map(roleDoc => ({ id: roleDoc.id, ...roleDoc.data() }))
        .sort((a, b) => (a.position || 0) - (b.position || 0) || a.name.localeCompare(b.name))
    ),
    onError
  );
}

export async function createServer(ownerProfile, { name, description = "", iconURL = "", iconColor = "" }) {
  const cleanName = String(name || "").trim().slice(0, 60);
  if (cleanName.length < 2) throw new Error("Server name must be at least 2 characters.");
  if (iconURL && !/^https?:\/\//i.test(iconURL.trim())) {
    throw new Error("Server icon must be an http(s) image URL.");
  }

  const serverRef = doc(collection(db, "servers"));
  const generalRef = doc(collection(db, "servers", serverRef.id, "channels"));
  const announceRef = doc(collection(db, "servers", serverRef.id, "channels"));
  const randomRef = doc(collection(db, "servers", serverRef.id, "channels"));
  const voiceRef = doc(collection(db, "servers", serverRef.id, "channels"));
  const welcomeMsgRef = doc(
    collection(db, "servers", serverRef.id, "channels", generalRef.id, "messages")
  );

  const inviteCode = generateInviteCode();
  const color = /^#[0-9a-f]{6}$/i.test(iconColor) ? iconColor : randomServerColor();
  const cleanIcon = iconURL.trim();

  const batch = writeBatch(db);
  batch.set(serverRef, {
    name: cleanName,
    description: String(description || "").trim().slice(0, 200),
    welcomeMessage: "",
    iconURL: cleanIcon,
    iconColor: color,
    ownerId: ownerProfile.uid,
    memberIds: [ownerProfile.uid],
    roles: { [ownerProfile.uid]: "owner" },
    nicknames: {},
    inviteCode,
    defaultChannelId: generalRef.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  batch.set(doc(db, "invites", inviteCode), {
    code: inviteCode,
    serverId: serverRef.id,
    serverName: cleanName,
    serverIconURL: cleanIcon,
    serverIconColor: color,
    createdBy: ownerProfile.uid,
    createdAt: serverTimestamp()
  });

  batch.set(generalRef, {
    name: "general",
    type: "text",
    category: "Text Channels",
    topic: `Welcome to ${cleanName}! Say hello and hang out.`,
    position: 0,
    lastMessage: `Welcome to ${cleanName}!`,
    lastSenderId: ownerProfile.uid,
    lastMessageAt: serverTimestamp(),
    activeVoiceUsers: {},
    createdBy: ownerProfile.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  batch.set(announceRef, {
    name: "announcements",
    type: "text",
    category: "Text Channels",
    topic: "Important server updates and news.",
    position: 1,
    lastMessage: "",
    lastSenderId: "",
    activeVoiceUsers: {},
    createdBy: ownerProfile.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  batch.set(randomRef, {
    name: "random",
    type: "text",
    category: "Text Channels",
    topic: "Memes, links, and everything off-topic.",
    position: 2,
    lastMessage: "",
    lastSenderId: "",
    activeVoiceUsers: {},
    createdBy: ownerProfile.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  batch.set(voiceRef, {
    name: "Lobby",
    type: "voice",
    category: "Voice Channels",
    topic: "Drop in to hang out.",
    position: 3,
    lastMessage: "",
    lastSenderId: "",
    activeVoiceUsers: {},
    createdBy: ownerProfile.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  batch.set(welcomeMsgRef, {
    text: `Welcome to **${cleanName}**! Share invite code \`${inviteCode}\` to bring your friends in.`,
    senderId: ownerProfile.uid,
    senderUsername: ownerProfile.username || "orbit",
    senderDisplayName: ownerProfile.displayName || "Server Owner",
    senderPhotoURL: ownerProfile.photoURL || "",
    replyTo: null,
    reactions: {},
    pinned: false,
    editedAt: null,
    imageURL: "",
    createdAt: serverTimestamp()
  });

  await batch.commit();
  return { serverId: serverRef.id, defaultChannelId: generalRef.id, inviteCode };
}

export async function createChannel(
  serverId,
  uid,
  { name, type = "text", topic = "", category = "", position = 10, readOnly = false, slowmodeSeconds = 0 }
) {
  const safeType = type === "voice" ? "voice" : "text";
  const channelName =
    safeType === "voice"
      ? String(name || "").trim().slice(0, 40)
      : slugifyChannelName(name);
  if (!channelName) {
    throw new Error(
      safeType === "voice"
        ? "Enter a voice channel name."
        : "Use letters, numbers, or dashes for a text channel name."
    );
  }
  const ref = doc(collection(db, "servers", serverId, "channels"));
  await setDoc(ref, {
    name: channelName,
    type: safeType,
    category: category.trim() || (safeType === "voice" ? "Voice Channels" : "Text Channels"),
    topic: String(topic || "").trim().slice(0, 160),
    position: Number.isFinite(position) ? position : 10,
    readOnly: safeType === "text" && Boolean(readOnly),
    slowmodeSeconds: safeType === "text" ? Math.max(0, Math.min(3600, Math.round(Number(slowmodeSeconds) || 0))) : 0,
    lastMessage: "",
    lastSenderId: "",
    activeVoiceUsers: {},
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return ref.id;
}

export async function updateChannel(serverId, channelId, { name, topic, type, readOnly, slowmodeSeconds }) {
  const patch = { updatedAt: serverTimestamp() };
  if (typeof name === "string") {
    const clean = type === "voice" ? name.trim().slice(0, 40) : slugifyChannelName(name);
    if (!clean) throw new Error("Channel name cannot be empty.");
    patch.name = clean;
  }
  if (typeof topic === "string") patch.topic = topic.trim().slice(0, 160);
  if (typeof readOnly === "boolean" && type !== "voice") patch.readOnly = readOnly;
  if (typeof slowmodeSeconds === "number" && type !== "voice") {
    patch.slowmodeSeconds = Math.max(0, Math.min(3600, Math.round(slowmodeSeconds)));
  }
  await updateDoc(doc(db, "servers", serverId, "channels", channelId), patch);
}

export async function deleteChannel(serverId, channelId) {
  await deleteDoc(doc(db, "servers", serverId, "channels", channelId));
}

export async function updateServer(serverId, { name, description, iconURL, iconColor, welcomeMessage }) {
  const patch = { updatedAt: serverTimestamp() };
  if (typeof name === "string") {
    const clean = name.trim().slice(0, 60);
    if (clean.length < 2) throw new Error("Server name must be at least 2 characters.");
    patch.name = clean;
  }
  if (typeof description === "string") patch.description = description.trim().slice(0, 200);
  if (typeof iconURL === "string") {
    const clean = iconURL.trim();
    if (clean && !/^https?:\/\//i.test(clean)) {
      throw new Error("Server icon must be an http(s) image URL.");
    }
    patch.iconURL = clean;
  }
  if (typeof iconColor === "string" && /^#[0-9a-f]{6}$/i.test(iconColor)) {
    patch.iconColor = iconColor;
  }
  if (typeof welcomeMessage === "string") {
    patch.welcomeMessage = welcomeMessage.trim().slice(0, 500);
  }
  await updateDoc(doc(db, "servers", serverId), patch);
}

export async function regenerateInviteCode(server, uid) {
  const newCode = generateInviteCode();
  const batch = writeBatch(db);
  if (server.inviteCode) {
    batch.delete(doc(db, "invites", server.inviteCode));
  }
  batch.set(doc(db, "invites", newCode), {
    code: newCode,
    serverId: server.id,
    serverName: server.name,
    serverIconURL: server.iconURL || "",
    serverIconColor: server.iconColor || "#5865f2",
    createdBy: uid,
    createdAt: serverTimestamp()
  });
  batch.update(doc(db, "servers", server.id), {
    inviteCode: newCode,
    updatedAt: serverTimestamp()
  });
  await batch.commit();
  return newCode;
}

export async function joinServerByCode(rawCode, uid) {
  const code = String(rawCode || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (code.length < 4) throw new Error("Enter a valid invite code.");

  const inviteSnap = await getDoc(doc(db, "invites", code));
  if (!inviteSnap.exists()) throw new Error("Invite code not found or expired.");
  const invite = inviteSnap.data();
  const serverRef = doc(db, "servers", invite.serverId);

  // Add user to memberIds + roles atomically (rule verifies matching invite code exists).
  await updateDoc(
    serverRef,
    "memberIds",
    arrayUnion(uid),
    new FieldPath("roles", uid),
    "member",
    "updatedAt",
    serverTimestamp()
  );

  return invite.serverId;
}

export async function leaveServer(server, uid) {
  if (isDefaultServer(server)) {
    throw new Error("You cannot leave the default server.");
  }
  if (server.ownerId === uid) {
    throw new Error("Transfer ownership or delete the server before leaving.");
  }
  await updateDoc(
    doc(db, "servers", server.id),
    "memberIds",
    arrayRemove(uid),
    new FieldPath("roles", uid),
    deleteField(),
    new FieldPath("nicknames", uid),
    deleteField(),
    "updatedAt",
    serverTimestamp()
  );
}

export async function updateMemberRole(serverId, targetUid, role) {
  if (typeof role !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(role) || role === "owner") {
    throw new Error("Invalid role.");
  }
  await updateDoc(
    doc(db, "servers", serverId),
    new FieldPath("roles", targetUid),
    role,
    "updatedAt",
    serverTimestamp()
  );
}

export async function listServerRoles(serverId) {
  const snapshot = await getDocs(collection(db, "servers", serverId, "roles"));
  return snapshot.docs
    .map(roleDoc => ({ id: roleDoc.id, ...roleDoc.data() }))
    .sort((a, b) => (a.position || 0) - (b.position || 0) || a.name.localeCompare(b.name));
}

export async function createServerRole(serverId, uid, input, position = 0) {
  const role = normalizeServerRoleInput(input);
  const ref = doc(collection(db, "servers", serverId, "roles"));
  await setDoc(ref, {
    ...role,
    position,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return ref.id;
}

export async function updateServerRole(serverId, roleId, input) {
  const role = normalizeServerRoleInput(input);
  await updateDoc(doc(db, "servers", serverId, "roles", roleId), {
    ...role,
    updatedAt: serverTimestamp()
  });
}

export async function deleteServerRole(serverId, roleId) {
  await deleteDoc(doc(db, "servers", serverId, "roles", roleId));
}

export async function setServerNickname(serverId, uid, nickname) {
  const cleanNickname = String(nickname || "").trim().slice(0, 32);
  await updateDoc(
    doc(db, "servers", serverId),
    new FieldPath("nicknames", uid),
    cleanNickname,
    "updatedAt",
    serverTimestamp()
  );
}

export async function kickMember(server, targetUid) {
  if (isDefaultServer(server)) {
    throw new Error("Members cannot be removed from the default server.");
  }
  if (targetUid === server.ownerId) throw new Error("You cannot kick the server owner.");
  await updateDoc(
    doc(db, "servers", server.id),
    "memberIds",
    arrayRemove(targetUid),
    new FieldPath("roles", targetUid),
    deleteField(),
    new FieldPath("nicknames", targetUid),
    deleteField(),
    "updatedAt",
    serverTimestamp()
  );
}

export async function deleteServer(server) {
  if (isDefaultServer(server)) {
    throw new Error("The default server cannot be deleted.");
  }
  const batch = writeBatch(db);
  if (server.inviteCode) {
    batch.delete(doc(db, "invites", server.inviteCode));
  }
  batch.delete(doc(db, "servers", server.id));
  await batch.commit();
}

export async function joinVoiceChannel(serverId, channelId, userProfile, muted = false) {
  await updateDoc(doc(db, "servers", serverId, "channels", channelId), {
    [`activeVoiceUsers.${userProfile.uid}`]: {
      displayName: userProfile.displayName || userProfile.username || "User",
      photoURL: userProfile.photoURL || "",
      muted: !!muted,
      joinedAt: Date.now()
    }
  });
}

export async function updateVoiceState(serverId, channelId, uid, userProfile, muted) {
  await updateDoc(doc(db, "servers", serverId, "channels", channelId), {
    [`activeVoiceUsers.${uid}`]: {
      displayName: userProfile.displayName || userProfile.username || "User",
      photoURL: userProfile.photoURL || "",
      muted: !!muted,
      joinedAt: Date.now()
    }
  });
}

export async function leaveVoiceChannel(serverId, channelId, uid) {
  await updateDoc(doc(db, "servers", serverId, "channels", channelId), {
    [`activeVoiceUsers.${uid}`]: deleteField()
  });
}
