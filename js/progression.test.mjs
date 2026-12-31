import assert from "node:assert/strict";
import test from "node:test";
import {
  XP_COOLDOWN_MS,
  aggregateReputation,
  canAwardXp,
  computeUnlockedAchievements,
  currentSeasonKey,
  levelFromXp,
  levelProgress,
  unlockedTitles
} from "./progression.mjs";

test("levelFromXp and levelProgress compute progression curve cleanly", () => {
  assert.equal(levelFromXp(0), 1);
  assert.equal(levelFromXp(99), 1);
  assert.equal(levelFromXp(100), 2);
  assert.equal(levelFromXp(400), 3);
  const progress = levelProgress(250);
  assert.equal(progress.level, 2);
  assert.equal(progress.currentLevelXp, 150);
  assert.equal(progress.nextLevelXp, 300);
  assert.equal(progress.percent, 50);
});

test("canAwardXp respects anti-spam cooldown window", () => {
  const now = 1_000_000;
  assert.equal(canAwardXp(0, now), true);
  assert.equal(canAwardXp(now - XP_COOLDOWN_MS + 500, now), false);
  assert.equal(canAwardXp(now - XP_COOLDOWN_MS, now), true);
});

test("computeUnlockedAchievements and unlockedTitles unlock expected milestones", () => {
  const ids = computeUnlockedAchievements({ xp: 450, messageCount: 12, endorsements: 3 });
  assert.deepEqual(ids, ["first_signal", "conversationalist", "rising_star", "helpful_hand"]);
  assert.deepEqual(unlockedTitles(ids), ["Newcomer", "Chatter", "Rising Star", "Guide"]);
});

test("aggregateReputation counts endorsements and tags per member", () => {
  const summary = aggregateReputation([
    { toUid: "u1", toDisplayName: "Alice", tag: "helpful" },
    { toUid: "u2", toDisplayName: "Bob", tag: "creative" },
    { toUid: "u1", toDisplayName: "Alice", tag: "helpful" }
  ]);
  assert.equal(summary[0].uid, "u1");
  assert.equal(summary[0].count, 2);
  assert.equal(summary[0].tags.helpful, 2);
  assert.equal(summary[1].uid, "u2");
});

test("currentSeasonKey formats UTC quarter", () => {
  assert.equal(currentSeasonKey(new Date("2026-12-30T00:00:00Z")), "2026-Q4");
  assert.equal(currentSeasonKey(new Date("2026-02-01T00:00:00Z")), "2026-Q1");
});
