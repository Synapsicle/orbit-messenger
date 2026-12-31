export const CHALLENGE_KINDS = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "group", label: "Group" },
  { id: "server", label: "Server-wide" },
  { id: "seasonal", label: "Seasonal" }
];

export const FORUM_CATEGORIES = ["General", "Help", "Ideas", "Showcase", "Meta"];
export const EVENT_RECURRENCE = [
  { id: "none", label: "One-time" },
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" }
];

export function formatCountdown(targetMs, nowMs = Date.now()) {
  const diff = Number(targetMs) - nowMs;
  if (!Number.isFinite(diff)) return "TBD";
  if (diff <= 0) return "Started";
  const totalMin = Math.floor(diff / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `in ${days}d ${hours}h`;
  if (hours > 0) return `in ${hours}h ${mins}m`;
  return mins > 0 ? `in ${mins}m` : "starting now";
}

export function tallyPollVotes(options = [], votes = {}) {
  const counts = options.map(() => 0);
  let total = 0;
  for (const idx of Object.values(votes || {})) {
    const n = Number(idx);
    if (Number.isInteger(n) && n >= 0 && n < counts.length) {
      counts[n] += 1;
      total += 1;
    }
  }
  return {
    total,
    options: options.map((label, index) => ({
      index,
      label,
      count: counts[index],
      percent: total > 0 ? Math.round((counts[index] / total) * 100) : 0
    }))
  };
}

export function sortForumThreads(threads = [], sort = "recent") {
  return [...threads].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    if (sort === "top") {
      return (b.upvotes?.length || 0) - (a.upvotes?.length || 0);
    }
    const aMs = a.createdAt?.toMillis?.() || 0;
    const bMs = b.createdAt?.toMillis?.() || 0;
    return bMs - aMs;
  });
}

export function challengePercent(progress = 0, target = 1) {
  const safeTarget = Math.max(1, Number(target) || 1);
  return Math.min(100, Math.max(0, Math.round(((Number(progress) || 0) / safeTarget) * 100)));
}
