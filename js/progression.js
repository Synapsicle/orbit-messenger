import { db } from "./firebase.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  updateDoc,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  DEFAULT_DASHBOARD_CONFIG,
  XP_COOLDOWN_MS,
  XP_PER_MESSAGE,
  canAwardXp,
  computeUnlockedAchievements,
  currentSeasonKey,
  levelFromXp
} from "./progression.mjs";

export async function getMemberProgression(serverId, uid) {
  if (!serverId || !uid) return null;
  const snap = await getDoc(doc(db, "servers", serverId, "progression", uid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function getServerLeaderboard(serverId, maxCount = 25) {
  if (!serverId) return [];
  const snap = await getDocs(
    query(
      collection(db, "servers", serverId, "progression"),
      orderBy("xp", "desc"),
      limit(maxCount)
    )
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function awardMessageXp(serverId, userProfile, { endorsementCount = 0 } = {}) {
  if (!serverId || !userProfile?.uid) return { awarded: false, leveledUp: false };
  const ref = doc(db, "servers", serverId, "progression", userProfile.uid);
  const seasonKey = currentSeasonKey();
  const displayName = String(userProfile.displayName || userProfile.username || "Member").slice(0, 40);
  const photoURL = /^https?:\/\//i.test(userProfile.photoURL || "") ? userProfile.photoURL : "";

  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      const xp = XP_PER_MESSAGE;
      const level = levelFromXp(xp);
      const achievements = computeUnlockedAchievements({
        xp,
        messageCount: 1,
        endorsements: endorsementCount
      });
      tx.set(ref, {
        uid: userProfile.uid,
        displayName,
        photoURL,
        xp,
        level,
        messageCount: 1,
        achievements,
        title: "",
        seasonKey,
        lastXpAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      return { awarded: true, leveledUp: false, level, xp, achievements };
    }

    const prev = snap.data();
    const lastMs = prev.lastXpAt?.toMillis?.() || 0;
    if (!canAwardXp(lastMs, Date.now(), XP_COOLDOWN_MS)) {
      return { awarded: false, leveledUp: false, level: prev.level || 1, xp: prev.xp || 0 };
    }

    const nextXp = (prev.xp || 0) + XP_PER_MESSAGE;
    const nextMessages = (prev.messageCount || 0) + 1;
    const nextLevel = levelFromXp(nextXp);
    const prevLevel = prev.level || 1;
    const achievements = computeUnlockedAchievements({
      xp: nextXp,
      messageCount: nextMessages,
      endorsements: endorsementCount
    });
    tx.update(ref, {
      displayName,
      photoURL,
      xp: nextXp,
      level: nextLevel,
      messageCount: nextMessages,
      achievements,
      seasonKey,
      lastXpAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return {
      awarded: true,
      leveledUp: nextLevel > prevLevel,
      level: nextLevel,
      xp: nextXp,
      achievements
    };
  });
}

export async function setMemberTitle(serverId, uid, title) {
  const clean = String(title || "").trim().slice(0, 32);
  await updateDoc(doc(db, "servers", serverId, "progression", uid), {
    title: clean,
    updatedAt: serverTimestamp()
  });
}

export async function getDashboardConfig(serverId) {
  if (!serverId) return { ...DEFAULT_DASHBOARD_CONFIG };
  const snap = await getDoc(doc(db, "servers", serverId, "config", "dashboard"));
  return snap.exists()
    ? { ...DEFAULT_DASHBOARD_CONFIG, ...snap.data() }
    : { ...DEFAULT_DASHBOARD_CONFIG };
}

export async function saveDashboardConfig(serverId, config = {}) {
  const ref = doc(db, "servers", serverId, "config", "dashboard");
  const goalTitle = String(config.goalTitle || "").trim().slice(0, 80);
  const goalTarget = Math.max(1, Math.min(1000000, Math.round(Number(config.goalTarget) || 500)));
  const goalCurrent = Math.max(0, Math.min(1000000, Math.round(Number(config.goalCurrent) || 0)));
  const payload = {
    goalTitle,
    goalTarget,
    goalCurrent,
    showStats: Boolean(config.showStats),
    showLeaderboard: Boolean(config.showLeaderboard),
    showReputation: Boolean(config.showReputation),
    showAchievements: Boolean(config.showAchievements),
    updatedAt: serverTimestamp()
  };
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (snap.exists()) tx.update(ref, payload);
    else tx.set(ref, payload);
  });
}
