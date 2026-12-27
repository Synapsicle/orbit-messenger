import { targetPreferenceKey } from "./preferences.mjs";

export const DEFAULT_PRIVATE_PREFERENCES = Object.freeze({
  favoriteChannels: [],
  favoriteUsers: [],
  mutedConversations: [],
  notificationChannels: {},
  recentTargets: [],
  readMarkers: {},
  channelReadTimes: {}
});

const cleanIds = value =>
  [...new Set(Array.isArray(value)
    ? value.filter(item => typeof item === "string" && item.length > 0 && item.length <= 256)
    : [])].slice(0, 500);

export function normalizePrivatePreferences(value = {}) {
  const input = value && typeof value === "object" ? value : {};
  const notificationChannels = input.notificationChannels && typeof input.notificationChannels === "object"
    ? Object.fromEntries(Object.entries(input.notificationChannels)
        .filter(([key, enabled]) => key.length <= 300 && typeof enabled === "boolean")
        .slice(0, 500))
    : {};
  const recentTargets = Array.isArray(input.recentTargets)
    ? input.recentTargets
        .filter(item =>
          item &&
          typeof item.key === "string" &&
          typeof item.kind === "string" &&
          typeof item.label === "string"
        )
        .slice(0, 12)
        .map(item => ({
          key: item.key.slice(0, 300),
          kind: item.kind === "channel" ? "channel" : "dm",
          label: item.label.slice(0, 80),
          id: typeof item.id === "string" ? item.id.slice(0, 128) : "",
          serverId: typeof item.serverId === "string" ? item.serverId.slice(0, 128) : "",
          serverName: typeof item.serverName === "string" ? item.serverName.slice(0, 80) : ""
        }))
    : [];
  const readMarkers = input.readMarkers && typeof input.readMarkers === "object"
    ? Object.fromEntries(Object.entries(input.readMarkers)
        .filter(([key, id]) => key.length <= 300 && typeof id === "string" && id.length <= 128)
        .slice(0, 100))
    : {};
  const channelReadTimes = input.channelReadTimes && typeof input.channelReadTimes === "object"
    ? Object.fromEntries(Object.entries(input.channelReadTimes)
        .filter(([key, value]) => key.length <= 300 && Number.isFinite(value) && value >= 0)
        .slice(0, 500))
    : {};
  return {
    favoriteChannels: cleanIds(input.favoriteChannels),
    favoriteUsers: cleanIds(input.favoriteUsers),
    mutedConversations: cleanIds(input.mutedConversations),
    notificationChannels,
    recentTargets,
    readMarkers,
    channelReadTimes
  };
}

export function rememberPrivateTarget(preferences, target) {
  const normalized = normalizePrivatePreferences(preferences);
  const key = targetPreferenceKey(target);
  const entry = {
    key,
    kind: target.kind,
    label: String(target.label || "Conversation").slice(0, 80),
    id: String(target.id || "").slice(0, 128),
    serverId: String(target.serverId || "").slice(0, 128),
    serverName: String(target.serverName || "").slice(0, 80)
  };
  return normalizePrivatePreferences({
    ...normalized,
    recentTargets: [entry, ...normalized.recentTargets.filter(item => item.key !== key)]
      .slice(0, 12)
  });
}

export function togglePrivateId(values, id) {
  if (typeof id !== "string" || !id || id.length > 256) {
    throw new Error("A valid preference ID is required.");
  }
  const list = cleanIds(values);
  return list.includes(id) ? list.filter(item => item !== id) : [...list, id].slice(0, 500);
}

export function createPrivatePreferencesEntry(preferences) {
  return {
    kind: "preferences",
    ...normalizePrivatePreferences(preferences)
  };
}

export function privateDataEntryId(kind, target, messageId = "") {
  if (!["draft", "bookmark", "preferences"].includes(kind)) {
    throw new Error("Private data type is invalid.");
  }
  if (kind === "preferences") {
    if (target || messageId) throw new Error("Preferences do not use a target.");
    return "preferences";
  }
  const targetKey = targetPreferenceKey(target);
  if (kind === "bookmark" && (!messageId || messageId.length > 128)) {
    throw new Error("A valid message ID is required for a bookmark.");
  }
  return kind === "draft"
    ? `draft_${encodeURIComponent(targetKey)}`
    : `bookmark_${encodeURIComponent(targetKey)}_${encodeURIComponent(messageId)}`;
}

export function createPrivateDraft(target, draft) {
  const entry = {
    kind: "draft",
    targetKind: target.kind,
    targetId: String(target.id),
    text: String(draft?.text || "").slice(0, 4000),
    imageURL: String(draft?.imageURL || "").slice(0, 2048)
  };
  if (target.kind === "channel") entry.serverId = String(target.serverId);
  return entry;
}

export function createPrivateBookmark(target, messageId, context = {}) {
  const entry = {
    kind: "bookmark",
    targetKind: target.kind,
    targetId: String(target.id),
    messageId: String(messageId),
    serverName: String(context.serverName || "").slice(0, 80),
    channelName: String(context.channelName || "").slice(0, 80),
    conversationName: String(context.conversationName || "").slice(0, 80)
  };
  if (target.kind === "channel") entry.serverId = String(target.serverId);
  return entry;
}

export function privatePreferencesFromEntry(entry) {
  return normalizePrivatePreferences(entry?.kind === "preferences" ? entry : {});
}

export function isPrivateBookmarkForTarget(entry, target, messageId) {
  return Boolean(
    entry?.kind === "bookmark" &&
    entry.targetKind === target.kind &&
    entry.targetId === target.id &&
    (target.kind !== "channel" || entry.serverId === target.serverId) &&
    entry.messageId === messageId
  );
}
