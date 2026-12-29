const GIPHY_API_KEY_STORAGE = "orbit_giphy_api_key";

export function getGiphyApiKey(
  override = globalThis.ORBIT_GIPHY_API_KEY,
  storage = globalThis.localStorage
) {
  const fromOverride = typeof override === "string" ? override.trim() : "";
  if (fromOverride) return fromOverride;
  try {
    const stored = storage?.getItem?.(GIPHY_API_KEY_STORAGE);
    return typeof stored === "string" ? stored.trim() : "";
  } catch {
    return "";
  }
}

export function setGiphyApiKey(apiKey, storage = globalThis.localStorage) {
  const clean = String(apiKey || "").trim();
  try {
    if (clean) storage?.setItem?.(GIPHY_API_KEY_STORAGE, clean);
    else storage?.removeItem?.(GIPHY_API_KEY_STORAGE);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return clean;
}

export function isValidGifUrl(value) {
  const url = String(value || "").trim();
  return url.length > 0 && url.length <= 2048 && /^https?:\/\//i.test(url);
}

export function buildGiphyUrl({
  apiKey,
  query = "",
  limit = 18,
  rating = "pg-13"
} = {}) {
  const key = String(apiKey || "").trim();
  if (!key) throw new Error("Add a GIPHY API key to search GIFs.");
  const q = String(query || "").trim();
  const safeLimit = Math.max(1, Math.min(36, Math.round(Number(limit) || 18)));
  const endpoint = q ? "search" : "trending";
  const url = new URL(`https://api.giphy.com/v1/gifs/${endpoint}`);
  url.searchParams.set("api_key", key);
  url.searchParams.set("limit", String(safeLimit));
  url.searchParams.set("rating", rating);
  url.searchParams.set("bundle", "messaging_non_clips");
  if (q) url.searchParams.set("q", q);
  return url.toString();
}

export function normalizeGiphyItem(item) {
  if (!item || typeof item !== "object") return null;
  const images = item.images || {};
  const preview =
    images.fixed_width_small?.url ||
    images.fixed_width?.url ||
    images.downsized_medium?.url ||
    images.original?.url ||
    "";
  const full =
    images.downsized_medium?.url ||
    images.fixed_width?.url ||
    images.original?.url ||
    preview;
  if (!isValidGifUrl(preview) || !isValidGifUrl(full)) return null;
  return {
    id: String(item.id || ""),
    title: String(item.title || "GIF").trim().slice(0, 120) || "GIF",
    previewUrl: preview.trim(),
    url: full.trim()
  };
}

export async function searchGiphyGifs({
  apiKey = getGiphyApiKey(),
  query = "",
  limit = 18,
  rating = "pg-13",
  fetchImpl = globalThis.fetch
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch API is not available in this environment.");
  }
  const url = buildGiphyUrl({ apiKey, query, limit, rating });
  const response = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error("Invalid GIPHY API key. Update your key and try again.");
    }
    if (response.status === 429) {
      throw new Error("GIPHY rate limit reached. Try again in a moment.");
    }
    throw new Error(`Could not load GIFs (HTTP ${response.status}).`);
  }
  const payload = await response.json();
  const list = Array.isArray(payload?.data) ? payload.data : [];
  return list.map(normalizeGiphyItem).filter(Boolean);
}
