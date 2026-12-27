import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_DEVICE_PREFERENCES,
  normalizeDevicePreferences,
  readDevicePreferences,
  targetPreferenceKey,
  writeDevicePreferences
} from "./preferences.mjs";

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    get length() { return values.size; },
    getItem: key => values.get(key) || null,
    key: index => [...values.keys()][index] || null,
    removeItem: key => values.delete(key),
    setItem: (key, value) => values.set(key, value)
  };
}

test("normalizes bounded device settings and ignores malformed values", () => {
  const result = normalizeDevicePreferences({
    fontScale: 4,
    density: "tiny",
    sidebarWidth: 900,
    favoriteUsers: ["uid", "uid", 2],
    notifications: { desktop: true, channels: { "server:channel": false, invalid: "yes" } }
  });
  assert.equal(result.fontScale, 1);
  assert.equal(result.density, "comfortable");
  assert.equal(result.sidebarWidth, 380);
  assert.equal(Object.hasOwn(result, "favoriteUsers"), false);
  assert.equal(Object.hasOwn(result.notifications, "channels"), false);
});

test("uses safe defaults and persists only non-content device preferences", () => {
  const storage = createStorage();
  assert.deepEqual(readDevicePreferences("uid", storage), DEFAULT_DEVICE_PREFERENCES);
  const saved = writeDevicePreferences("uid", {
    density: "compact",
    drafts: { dm_secret: { text: "private text", imageURL: "https://private.example/image" } },
    bookmarks: [{ messageId: "private-id", text: "private message" }],
    recentTargets: [{ label: "Private conversation", id: "dm_secret" }],
    favoriteUsers: ["private-user"],
    readMarkers: { "dm_secret": "private-message-id" },
    notifications: {
      desktop: true,
      channels: { "channel:secret": false }
    }
  }, storage);
  assert.equal(readDevicePreferences("uid", storage).density, "compact");
  assert.equal(saved.memberListOpen, true);
  const stored = JSON.parse(storage.values.get("orbit-device-preferences-v1"));
  assert.deepEqual([...storage.values.keys()], ["orbit-device-preferences-v1"]);
  for (const forbidden of [
    "drafts", "bookmarks", "recentTargets", "favoriteUsers", "readMarkers",
    "mutedConversations", "favoriteChannels"
  ]) {
    assert.equal(Object.hasOwn(stored, forbidden), false, `${forbidden} must not be local`);
  }
  assert.equal(Object.hasOwn(stored.notifications, "channels"), false);
  assert.equal(JSON.stringify(stored).includes("private text"), false);
  assert.equal(JSON.stringify(stored).includes("private message"), false);
});

test("migrates legacy private fields and account IDs out of local preferences", () => {
  const storage = createStorage({
    "orbit-preferences-v1:uid": JSON.stringify({
      density: "compact",
      drafts: { "dm:secret": { text: "legacy private draft", imageURL: "" } },
      bookmarks: [{ messageId: "message", text: "legacy private message" }],
      favoriteUsers: ["private-user"],
      recentTargets: [{ key: "dm:secret", kind: "dm", id: "secret", label: "Private chat" }]
    }),
    "orbit-preferences-v1:other-user": JSON.stringify({
      drafts: { "dm:other": { text: "other account private draft" } }
    })
  });
  assert.equal(readDevicePreferences("uid", storage).density, "compact");
  const migrated = storage.values.get("orbit-device-preferences-v1");
  assert.equal(migrated.includes("legacy private"), false);
  assert.equal(migrated.includes("private-user"), false);
  assert.equal(migrated.includes("Private chat"), false);
  assert.equal(migrated.includes("other account private draft"), false);
  assert.deepEqual([...storage.values.keys()], ["orbit-device-preferences-v1"]);
});

test("removes stale private preference records when sanitized writes fail but removal works", () => {
  const storage = createStorage({
    "orbit-device-preferences-v1": JSON.stringify({
      drafts: { "dm:secret": { text: "stale current-key draft" } }
    }),
    "orbit-preferences-v1:uid": JSON.stringify({
      bookmarks: [{ messageId: "private-message", text: "stale legacy bookmark" }]
    })
  });
  storage.setItem = () => {
    throw new Error("Storage is full.");
  };
  const preferences = readDevicePreferences("uid", storage);
  assert.equal(preferences.density, "comfortable");
  assert.deepEqual([...storage.values.keys()], []);
});

test("generates stable keys only for valid local display targets", () => {
  assert.equal(targetPreferenceKey({ kind: "channel", serverId: "server", id: "general" }), "channel:server:general");
  assert.throws(() => targetPreferenceKey({ kind: "dm" }), /valid conversation or channel/);
});
