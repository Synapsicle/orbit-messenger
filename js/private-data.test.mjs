import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  createPrivateBookmark,
  createPrivateDraft,
  isPrivateBookmarkForTarget,
  normalizePrivatePreferences,
  privateDataEntryId,
  rememberPrivateTarget,
  togglePrivateId
} from "./private-data.mjs";

test("private draft writes retain content only in the private store payload", () => {
  const target = { kind: "channel", serverId: "srv/one", id: "general" };
  assert.deepEqual(createPrivateDraft(target, {
    text: "private draft",
    imageURL: "https://example.test/secret.png"
  }), {
    kind: "draft",
    targetKind: "channel",
    targetId: "general",
    serverId: "srv/one",
    text: "private draft",
    imageURL: "https://example.test/secret.png"
  });
  assert.match(privateDataEntryId("draft", target), /^draft_/);
  assert.equal(privateDataEntryId("draft", target).includes("/"), false);
});

test("bookmarks store only a target/message reference, never message content", () => {
  const target = { kind: "dm", id: "dm_a_b" };
  const entry = createPrivateBookmark(target, "message-1", {
    conversationName: "Group"
  });
  assert.deepEqual(entry, {
    kind: "bookmark",
    targetKind: "dm",
    targetId: "dm_a_b",
    messageId: "message-1",
    serverName: "",
    channelName: "",
    conversationName: "Group"
  });
  assert.equal(Object.hasOwn(entry, "text"), false);
  assert.equal(Object.hasOwn(entry, "imageURL"), false);
  assert.equal(isPrivateBookmarkForTarget(entry, target, "message-1"), true);
  assert.equal(isPrivateBookmarkForTarget(entry, target, "other"), false);
  assert.match(privateDataEntryId("bookmark", target, "message-1"), /^bookmark_/);
});

test("private preferences normalize and update recent/favorite metadata", () => {
  let preferences = normalizePrivatePreferences({
    favoriteUsers: ["u1", "u1", 2],
    notificationChannels: { "channel:s:c": false, invalid: "yes" },
    recentTargets: [{ kind: "dm", id: "dm_a_b", key: "dm:dm_a_b", label: "Chat" }]
  });
  assert.deepEqual(preferences.favoriteUsers, ["u1"]);
  assert.deepEqual(preferences.notificationChannels, { "channel:s:c": false });
  preferences = rememberPrivateTarget(preferences, {
    kind: "dm", id: "dm_a_b", label: "Updated chat"
  });
  assert.equal(preferences.recentTargets.length, 1);
  assert.equal(preferences.recentTargets[0].label, "Updated chat");
  assert.deepEqual(togglePrivateId(preferences.favoriteUsers, "u1"), []);
});

test("client private-data path matches an explicit owner-only rules path", async () => {
  const [client, rules] = await Promise.all([
    readFile(new URL("./private-data.js", import.meta.url), "utf8"),
    readFile(new URL("../firestore.rules", import.meta.url), "utf8")
  ]);
  assert.match(client, /collection\(db,\s*"privateUserData",\s*uid,\s*"entries"\)/);
  assert.match(rules, /match\s+\/privateUserData\/\{uid\}\/entries\/\{entryId\}/);
  const privateRules = rules.slice(
    rules.indexOf("match /privateUserData/{uid}/entries/{entryId}"),
    rules.indexOf("// 2. Username Reservations")
  );
  assert.match(privateRules, /allow get,\s*list:\s*if isOwner\(uid\)/);
  assert.match(privateRules, /allow create,\s*update:\s*if isOwner\(uid\)/);
  assert.match(privateRules, /allow delete:\s*if isOwner\(uid\)/);
  const bookmarkValidator = rules.slice(
    rules.indexOf(": data.kind == 'bookmark'"),
    rules.indexOf(": data.kind == 'preferences'")
  );
  assert.match(bookmarkValidator, /'messageId'/);
  assert.doesNotMatch(bookmarkValidator, /'text'|'imageURL'/);
  assert.doesNotMatch(client, /collection\(db,\s*"users",\s*uid,\s*"privateData"/);
});
