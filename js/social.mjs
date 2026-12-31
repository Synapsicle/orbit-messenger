export const COMMUNITY_CATEGORIES = [
  "General",
  "Gaming",
  "Tech",
  "Art",
  "Music",
  "Education",
  "Creators",
  "Other"
];

export const PROFILE_DECORATIONS = [
  { id: "", label: "None" },
  { id: "aurora", label: "Aurora Glow" },
  { id: "halo", label: "Orbital Halo" },
  { id: "spark", label: "Solar Spark" },
  { id: "sunset", label: "Sunset Drift" },
  { id: "cosmic", label: "Cosmic Dust" },
  { id: "emerald", label: "Emerald Pulse" }
];

export const PROFILE_LAYOUTS = [
  { id: "classic", label: "Classic" },
  { id: "compact", label: "Compact" },
  { id: "showcase", label: "Showcase" }
];

export const FEED_KINDS = [
  { id: "post", label: "Update" },
  { id: "announcement", label: "Announcement" },
  { id: "achievement", label: "Achievement" },
  { id: "showcase", label: "Showcase" },
  { id: "event", label: "Event" }
];

export const FEED_REACTIONS = ["❤️", "🔥", "🚀", "👏", "😂", "✨"];

export function isValidHttpUrl(value) {
  const url = String(value || "").trim();
  return url.length > 0 && url.length <= 2048 && /^https?:\/\//i.test(url);
}

export function normalizeInterests(input) {
  const raw = Array.isArray(input) ? input : String(input || "").split(",");
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const clean = String(item || "").trim().replace(/\s+/g, " ").slice(0, 24);
    const key = clean.toLowerCase();
    if (clean.length >= 2 && !seen.has(key)) {
      seen.add(key);
      out.push(clean);
      if (out.length >= 12) break;
    }
  }
  return out;
}

export function normalizeTags(input) {
  const raw = Array.isArray(input) ? input : String(input || "").split(",");
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const clean = String(item || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-_]/g, "")
      .slice(0, 20);
    if (clean.length >= 2 && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= 6) break;
    }
  }
  return out;
}

export function normalizeFeaturedProjects(projects) {
  if (!Array.isArray(projects)) return [];
  const out = [];
  for (const item of projects) {
    if (!item || typeof item !== "object") continue;
    const title = String(item.title || "").trim().slice(0, 48);
    const description = String(item.description || "").trim().slice(0, 120);
    const url = isValidHttpUrl(item.url) ? String(item.url).trim() : "";
    if (!title) continue;
    out.push({ title, description, url });
    if (out.length >= 6) break;
  }
  return out;
}

export function normalizeProfileExtras(input = {}) {
  const validDecorations = new Set(PROFILE_DECORATIONS.map(d => d.id));
  const validLayouts = new Set(PROFILE_LAYOUTS.map(l => l.id));
  const backgroundURL = isValidHttpUrl(input.backgroundURL)
    ? String(input.backgroundURL).trim()
    : "";
  const decoration = validDecorations.has(input.decoration) ? input.decoration : "";
  const profileLayout = validLayouts.has(input.profileLayout) ? input.profileLayout : "classic";
  return {
    interests: normalizeInterests(input.interests),
    backgroundURL,
    decoration,
    profileLayout,
    featuredProjects: normalizeFeaturedProjects(input.featuredProjects)
  };
}

export function filterAndSortCommunities(
  communities = [],
  { search = "", category = "All", sort = "trending" } = {}
) {
  const term = String(search || "").trim().toLowerCase();
  const filtered = communities.filter(item => {
    if (!item) return false;
    if (category && category !== "All" && item.category !== category) return false;
    if (!term) return true;
    const haystack = [
      item.name || "",
      item.description || "",
      item.category || "",
      ...(Array.isArray(item.tags) ? item.tags : [])
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(term);
  });

  return [...filtered].sort((a, b) => {
    if (sort === "featured") {
      if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
      return (b.memberCount || 0) - (a.memberCount || 0);
    }
    if (sort === "recent") {
      const aMs = a.createdAt?.toMillis?.() || 0;
      const bMs = b.createdAt?.toMillis?.() || 0;
      return bMs - aMs;
    }
    // trending: featured first bias + member count + recency
    const aScore = (a.featured ? 50 : 0) + (a.memberCount || 0);
    const bScore = (b.featured ? 50 : 0) + (b.memberCount || 0);
    return bScore - aScore;
  });
}

export function validatePostDraft({ text = "", imageURL = "", mediaLink = "" } = {}) {
  const cleanText = String(text || "").trim();
  const cleanImage = String(imageURL || "").trim();
  const cleanMedia = String(mediaLink || "").trim();
  if (cleanText.length > 2000) {
    throw new Error("Posts must be 2,000 characters or fewer.");
  }
  if (cleanImage && !isValidHttpUrl(cleanImage)) {
    throw new Error("Image URL must start with http:// or https://.");
  }
  if (cleanMedia && !isValidHttpUrl(cleanMedia)) {
    throw new Error("Media link must start with http:// or https://.");
  }
  if (!cleanText && !cleanImage && !cleanMedia) {
    throw new Error("Write something or attach an image/link before posting.");
  }
  return { text: cleanText, imageURL: cleanImage, mediaLink: cleanMedia };
}

export function formatRelativeTime(timestamp, now = Date.now()) {
  const ms =
    typeof timestamp?.toMillis === "function"
      ? timestamp.toMillis()
      : typeof timestamp === "number"
        ? timestamp
        : 0;
  if (!ms) return "Just now";
  const diffSec = Math.max(0, Math.floor((now - ms) / 1000));
  if (diffSec < 60) return "Just now";
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(ms).toLocaleDateString();
}
