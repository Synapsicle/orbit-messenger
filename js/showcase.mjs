export const SHOWCASE_CATEGORIES = ["Art", "Games", "Code", "Video", "Music", "Other"];
export const MOMENT_KINDS = [
  { id: "message", label: "Message" },
  { id: "event", label: "Event" },
  { id: "achievement", label: "Achievement" },
  { id: "project", label: "Project" },
  { id: "milestone", label: "Milestone" }
];

export function filterAndSortShowcases(items = [], { category = "All", sort = "top", serverId = "" } = {}) {
  const filtered = items.filter(item => {
    if (!item) return false;
    if (category && category !== "All" && item.category !== category) return false;
    if (serverId && item.serverId !== serverId) return false;
    return true;
  });
  return [...filtered].sort((a, b) => {
    if (sort === "featured" && Boolean(a.featured) !== Boolean(b.featured)) {
      return a.featured ? -1 : 1;
    }
    if (sort === "recent") {
      return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
    }
    return (b.votes?.length || 0) - (a.votes?.length || 0);
  });
}

export function groupMomentsByCollection(moments = []) {
  const groups = new Map();
  for (const m of moments) {
    const key = String(m?.collection || "Highlights").trim() || "Highlights";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  return [...groups.entries()].map(([name, items]) => ({ name, items }));
}
