const STORAGE_KEY = "orbit-device-preferences-v1";
const LEGACY_STORAGE_PREFIX = "orbit-preferences-v1:";

export const DEFAULT_DEVICE_PREFERENCES = Object.freeze({
  fontScale: 1,
  density: "comfortable",
  sidebarWidth: 248,
  memberListOpen: true,
  channelSort: "position",
  notifications: {
    desktop: false,
    sound: false,
    mentionsOnly: false,
    respectDnd: true
  }
});

export function targetPreferenceKey(target) {
  if (target?.kind === "channel" && target.serverId && target.id) {
    return `channel:${target.serverId}:${target.id}`;
  }
  if (target?.kind === "dm" && target.id) return `dm:${target.id}`;
  throw new Error("A valid conversation or channel is required.");
}

export function normalizeDevicePreferences(value = {}) {
  const input = value && typeof value === "object" ? value : {};
  const notifications = input.notifications && typeof input.notifications === "object"
    ? input.notifications
    : {};
  return {
    fontScale: [0.9, 1, 1.1, 1.2].includes(input.fontScale) ? input.fontScale : 1,
    density: input.density === "compact" ? "compact" : "comfortable",
    sidebarWidth: Number.isFinite(input.sidebarWidth)
      ? Math.round(Math.min(380, Math.max(190, input.sidebarWidth)))
      : DEFAULT_DEVICE_PREFERENCES.sidebarWidth,
    memberListOpen: typeof input.memberListOpen === "boolean"
      ? input.memberListOpen
      : DEFAULT_DEVICE_PREFERENCES.memberListOpen,
    channelSort: input.channelSort === "name" ? "name" : "position",
    notifications: {
      desktop: notifications.desktop === true,
      sound: notifications.sound === true,
      mentionsOnly: notifications.mentionsOnly === true,
      respectDnd: notifications.respectDnd !== false
    }
  };
}

function deviceOnlyPreferences(preferences) {
  const normalized = normalizeDevicePreferences(preferences);
  return {
    fontScale: normalized.fontScale,
    density: normalized.density,
    sidebarWidth: normalized.sidebarWidth,
    memberListOpen: normalized.memberListOpen,
    channelSort: normalized.channelSort,
    notifications: {
      desktop: normalized.notifications.desktop,
      sound: normalized.notifications.sound,
      mentionsOnly: normalized.notifications.mentionsOnly,
      respectDnd: normalized.notifications.respectDnd
    }
  };
}

function removeDevicePreferenceRecords(storage, currentLegacyKey = "", includeCurrentKey = false) {
  if (typeof storage.removeItem !== "function") return;
  const keys = new Set(currentLegacyKey ? [currentLegacyKey] : []);
  if (includeCurrentKey) keys.add(STORAGE_KEY);
  if (typeof storage.key === "function") {
    try {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key?.startsWith(LEGACY_STORAGE_PREFIX)) keys.add(key);
      }
    } catch {
      // Still try removing the known keys if storage enumeration is unavailable.
    }
  }
  keys.forEach(key => {
    try {
      storage.removeItem(key);
    } catch {
      // A read-only storage implementation may prevent best-effort cleanup.
    }
  });
}

export function readDevicePreferences(uid, storage = globalThis.localStorage) {
  if (!storage) return normalizeDevicePreferences();
  const legacyKey = uid ? `${LEGACY_STORAGE_PREFIX}${uid}` : "";
  try {
    const raw = storage.getItem(STORAGE_KEY);
    const legacyRaw = !raw && legacyKey ? storage.getItem(legacyKey) : null;
    const normalized = normalizeDevicePreferences(
      raw || legacyRaw ? JSON.parse(raw || legacyRaw) : {}
    );
    storage.setItem(STORAGE_KEY, JSON.stringify(deviceOnlyPreferences(normalized)));
    removeDevicePreferenceRecords(storage, legacyKey);
    return normalized;
  } catch {
    removeDevicePreferenceRecords(storage, legacyKey, true);
    return normalizeDevicePreferences();
  }
}

export function writeDevicePreferences(uid, preferences, storage = globalThis.localStorage) {
  if (!storage) throw new Error("Device preferences are unavailable.");
  const normalized = normalizeDevicePreferences(preferences);
  storage.setItem(STORAGE_KEY, JSON.stringify(deviceOnlyPreferences(normalized)));
  return normalized;
}

