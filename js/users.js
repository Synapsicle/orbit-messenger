import { db } from "./firebase.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  runTransaction,
  serverTimestamp,
  updateDoc
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { DEFAULT_CUSTOM_THEME, THEME_PRESETS, normalizeThemeSettings } from "./themes.mjs";

const AVATAR_PALETTE = [
  "#5865f2",
  "#eb459e",
  "#57f287",
  "#fee75c",
  "#ed4245",
  "#3ba55d",
  "#9b59b6",
  "#e67e22",
  "#1abc9c"
];

export const VALID_STATUSES = ["online", "idle", "dnd", "offline"];

const cleanUsername = value =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 20);

function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function fallbackAvatar(name = "U", colorOverride = "") {
  const safeName = String(name || "U").trim() || "U";
  const parts = safeName.split(/\s+/);
  const initials =
    parts.length >= 2
      ? (parts[0][0] + parts[1][0]).toUpperCase()
      : safeName.slice(0, 2).toUpperCase();
  const bg = colorOverride || AVATAR_PALETTE[hashString(safeName) % AVATAR_PALETTE.length];
  const fg = bg === "#fee75c" || bg === "#57f287" ? "#1e1f22" : "#ffffff";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="${fg}" font-family="system-ui,-apple-system,sans-serif" font-size="38" font-weight="700">${initials.replace(/[<>&"']/g, "")}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function isUserRecentlyOnline(user) {
  if (!user) return false;
  if (user.status === "offline") return false;
  const lastSeenMs = user.lastSeen?.toMillis ? user.lastSeen.toMillis() : 0;
  if (!lastSeenMs) return user.status === "online" || user.status === "idle" || user.status === "dnd";
  return Date.now() - lastSeenMs < 5 * 60 * 1000;
}

export function effectiveStatus(user) {
  if (!user) return "offline";
  const raw = VALID_STATUSES.includes(user.status) ? user.status : "online";
  if (raw === "offline") return "offline";
  const lastSeenMs = user.lastSeen?.toMillis ? user.lastSeen.toMillis() : 0;
  if (lastSeenMs && Date.now() - lastSeenMs > 5 * 60 * 1000) return "offline";
  return raw;
}

export function statusLabel(status) {
  switch (status) {
    case "online":
      return "Online";
    case "idle":
      return "Idle";
    case "dnd":
      return "Do Not Disturb";
    default:
      return "Invisible";
  }
}

export async function ensureUserProfile(user) {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);
  if (snap.exists()) {
    // Refresh heartbeat quietly so other users see presence immediately.
    updateDoc(userRef, { lastSeen: serverTimestamp() }).catch(() => {});
    return { uid: user.uid, ...snap.data() };
  }

  let base = cleanUsername(
    (user.displayName || user.email?.split("@")[0] || "user").replace(/\s+/g, "_")
  );
  if (base.length < 3) base = (base + "user").slice(0, 20);

  for (let i = 0; i < 12; i++) {
    const candidate =
      i === 0 ? base : `${base.slice(0, 15)}${Math.floor(1000 + Math.random() * 9000)}`;
    const usernameRef = doc(db, "usernames", candidate);
    try {
      await runTransaction(db, async tx => {
        const [profile, reserved] = await Promise.all([tx.get(userRef), tx.get(usernameRef)]);
        if (profile.exists()) return;
        if (reserved.exists()) throw new Error("USERNAME_TAKEN");
        const displayName = (user.displayName || candidate).trim().slice(0, 40);
        const accentColor = AVATAR_PALETTE[hashString(user.uid) % AVATAR_PALETTE.length];
        tx.set(usernameRef, { uid: user.uid, createdAt: serverTimestamp() });
        tx.set(userRef, {
          uid: user.uid,
          username: candidate,
          displayName,
          displayNameLower: displayName.toLowerCase(),
          photoURL: user.photoURL || "",
          status: "online",
          statusText: "",
          statusEmoji: "",
          about: "",
          bannerColor: accentColor,
          accentColor,
          lastSeen: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      });
      const created = await getDoc(userRef);
      return { uid: user.uid, ...created.data() };
    } catch (error) {
      if (error.message !== "USERNAME_TAKEN") throw error;
    }
  }
  throw new Error("Could not generate a unique username. Please try again.");
}

export async function updateProfile(
  uid,
  {
    username,
    displayName,
    photoURL,
    status,
    statusText,
    statusEmoji,
    about,
    bannerColor,
    accentColor,
    theme,
    customTheme
  }
) {
  const nextUsername = cleanUsername(username || "");
  if (nextUsername.length < 3) {
    throw new Error("Username must be 3–20 characters (letters, numbers, underscores).");
  }
  if (!displayName?.trim()) throw new Error("Please enter a display name.");
  if (photoURL && !/^https?:\/\//i.test(photoURL.trim())) {
    throw new Error("Profile picture must be an http(s) image URL.");
  }
  const safeStatus = VALID_STATUSES.includes(status) ? status : "online";
  const safeBanner = /^#[0-9a-f]{6}$/i.test(bannerColor || "") ? bannerColor : "#5865f2";
  const safeAccent = /^#[0-9a-f]{6}$/i.test(accentColor || "") ? accentColor : "#5865f2";
  if (!THEME_PRESETS.includes(theme)) throw new Error("Select a valid theme.");
  const normalizedTheme = normalizeThemeSettings(theme, customTheme || DEFAULT_CUSTOM_THEME);

  const userRef = doc(db, "users", uid);
  await runTransaction(db, async tx => {
    const currentSnap = await tx.get(userRef);
    if (!currentSnap.exists()) throw new Error("Your profile could not be found.");
    const current = currentSnap.data();
    if (current.username !== nextUsername) {
      const nextRef = doc(db, "usernames", nextUsername);
      const reserved = await tx.get(nextRef);
      if (reserved.exists()) throw new Error("That username is already taken.");
      tx.delete(doc(db, "usernames", current.username));
      tx.set(nextRef, { uid, createdAt: serverTimestamp() });
    }
    const cleanDisplayName = displayName.trim().slice(0, 40);
    tx.update(userRef, {
      username: nextUsername,
      displayName: cleanDisplayName,
      displayNameLower: cleanDisplayName.toLowerCase(),
      photoURL: photoURL?.trim() || "",
      status: safeStatus,
      statusText: String(statusText || "").trim().slice(0, 80),
      statusEmoji: String(statusEmoji || "").trim().slice(0, 16),
      about: String(about || "").trim().slice(0, 190),
      bannerColor: safeBanner,
      accentColor: safeAccent,
      theme: normalizedTheme.theme,
      customTheme: normalizedTheme.customTheme,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });
  const updated = await getDoc(userRef);
  return { uid, ...updated.data() };
}

export async function setPresence(uid, status) {
  const safeStatus = VALID_STATUSES.includes(status) ? status : "online";
  await updateDoc(doc(db, "users", uid), {
    status: safeStatus,
    lastSeen: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
}

export async function heartbeatPresence(uid) {
  await updateDoc(doc(db, "users", uid), {
    lastSeen: serverTimestamp()
  });
}

export async function searchUsers(term, currentUid) {
  const value = term.trim().toLowerCase();
  if (value.length < 2) return [];
  const [byUsername, byName] = await Promise.all([
    getDocs(
      query(
        collection(db, "users"),
        orderBy("username"),
        where("username", ">=", value),
        where("username", "<=", value + "\uf8ff"),
        limit(12)
      )
    ),
    getDocs(
      query(
        collection(db, "users"),
        orderBy("displayNameLower"),
        where("displayNameLower", ">=", value),
        where("displayNameLower", "<=", value + "\uf8ff"),
        limit(12)
      )
    )
  ]);
  const unique = new Map();
  [...byUsername.docs, ...byName.docs].forEach(item => {
    if (item.id !== currentUid) unique.set(item.id, { uid: item.id, ...item.data() });
  });
  return [...unique.values()].slice(0, 16);
}

export async function listRecentUsers(currentUid, maxCount = 30) {
  const snap = await getDocs(query(collection(db, "users"), limit(maxCount)));
  return snap.docs
    .filter(d => d.id !== currentUid)
    .map(d => ({ uid: d.id, ...d.data() }));
}

export async function getPublicProfile(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? { uid, ...snap.data() } : null;
}
