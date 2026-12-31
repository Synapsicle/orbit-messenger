export const XP_COOLDOWN_MS = 60 * 1000;
export const XP_PER_MESSAGE = 10;

export const REPUTATION_TAGS = [
  { id: "helpful", label: "Helpful" },
  { id: "creative", label: "Creative" },
  { id: "welcoming", label: "Welcoming" },
  { id: "leader", label: "Leader" }
];

export const ACHIEVEMENTS = [
  { id: "first_signal", name: "First Signal", description: "Earned your first community XP.", minXp: 1, title: "Newcomer" },
  { id: "conversationalist", name: "Conversationalist", description: "Sent 10+ messages in this community.", minMessages: 10, title: "Chatter" },
  { id: "rising_star", name: "Rising Star", description: "Reached Level 3.", minLevel: 3, title: "Rising Star" },
  { id: "pillar", name: "Community Pillar", description: "Reached Level 5.", minLevel: 5, title: "Pillar" },
  { id: "helpful_hand", name: "Helpful Hand", description: "Received 3+ endorsements.", minEndorsements: 3, title: "Guide" }
];

export const DEFAULT_DASHBOARD_CONFIG = {
  goalTitle: "Reach 500 community XP together",
  goalTarget: 500,
  goalCurrent: 0,
  showStats: true,
  showLeaderboard: true,
  showReputation: true,
  showAchievements: true
};

export function currentSeasonKey(date = new Date()) {
  const year = date.getUTCFullYear();
  const quarter = Math.floor(date.getUTCMonth() / 3) + 1;
  return `${year}-Q${quarter}`;
}

export function xpRequiredForLevel(level) {
  const safe = Math.max(1, Math.floor(Number(level) || 1));
  return 100 * (safe - 1) * (safe - 1);
}

export function levelFromXp(xp) {
  const safe = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.min(200, Math.floor(Math.sqrt(safe / 100)) + 1);
}

export function levelProgress(xp) {
  const safe = Math.max(0, Math.floor(Number(xp) || 0));
  const level = levelFromXp(safe);
  const floor = xpRequiredForLevel(level);
  const ceiling = xpRequiredForLevel(level + 1);
  const span = Math.max(1, ceiling - floor);
  return {
    level,
    xp: safe,
    currentLevelXp: safe - floor,
    nextLevelXp: span,
    percent: Math.min(100, Math.max(0, Math.round(((safe - floor) / span) * 100)))
  };
}

export function canAwardXp(lastAwardedMs, now = Date.now(), cooldownMs = XP_COOLDOWN_MS) {
  if (!lastAwardedMs) return true;
  return now - lastAwardedMs >= cooldownMs;
}

export function computeUnlockedAchievements({ xp = 0, messageCount = 0, endorsements = 0 } = {}) {
  const level = levelFromXp(xp);
  return ACHIEVEMENTS.filter(item => {
    if (item.minXp && xp < item.minXp) return false;
    if (item.minMessages && messageCount < item.minMessages) return false;
    if (item.minLevel && level < item.minLevel) return false;
    if (item.minEndorsements && endorsements < item.minEndorsements) return false;
    return true;
  }).map(item => item.id);
}

export function unlockedTitles(achievementIds = []) {
  const set = new Set(achievementIds);
  return ACHIEVEMENTS.filter(a => set.has(a.id)).map(a => a.title);
}

export function aggregateReputation(endorsements = []) {
  const byUser = new Map();
  for (const item of endorsements) {
    if (!item?.toUid) continue;
    const current = byUser.get(item.toUid) || {
      uid: item.toUid,
      displayName: item.toDisplayName || "Member",
      photoURL: item.toPhotoURL || "",
      count: 0,
      tags: {}
    };
    current.count += 1;
    const tag = item.tag || "helpful";
    current.tags[tag] = (current.tags[tag] || 0) + 1;
    byUser.set(item.toUid, current);
  }
  return [...byUser.values()].sort((a, b) => b.count - a.count);
}
