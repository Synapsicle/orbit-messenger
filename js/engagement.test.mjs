import assert from "node:assert/strict";
import test from "node:test";
import {
  challengePercent,
  formatCountdown,
  sortForumThreads,
  tallyPollVotes
} from "./engagement.mjs";

test("formatCountdown produces clean relative labels", () => {
  const now = 1_000_000_000;
  assert.equal(formatCountdown(now - 1000, now), "Started");
  assert.equal(formatCountdown(now + 20_000, now), "starting now");
  assert.equal(formatCountdown(now + 12 * 60_000, now), "in 12m");
  assert.equal(formatCountdown(now + 3 * 3_600_000 + 15 * 60_000, now), "in 3h 15m");
  assert.equal(formatCountdown(now + 2 * 86_400_000 + 5 * 3_600_000, now), "in 2d 5h");
});

test("tallyPollVotes computes counts and percentages accurately", () => {
  const result = tallyPollVotes(["Yes", "No", "Maybe"], { u1: 0, u2: 0, u3: 1, u4: 0, bad: 9 });
  assert.equal(result.total, 4);
  assert.equal(result.options[0].count, 3);
  assert.equal(result.options[0].percent, 75);
  assert.equal(result.options[1].count, 1);
  assert.equal(result.options[1].percent, 25);
  assert.equal(result.options[2].count, 0);
});

test("sortForumThreads puts pinned first and respects sort mode", () => {
  const threads = [
    { id: "a", pinned: false, upvotes: ["1", "2", "3"], createdAt: { toMillis: () => 100 } },
    { id: "b", pinned: true, upvotes: [], createdAt: { toMillis: () => 50 } },
    { id: "c", pinned: false, upvotes: ["1"], createdAt: { toMillis: () => 200 } }
  ];
  assert.deepEqual(sortForumThreads(threads, "recent").map(t => t.id), ["b", "c", "a"]);
  assert.deepEqual(sortForumThreads(threads, "top").map(t => t.id), ["b", "a", "c"]);
});

test("challengePercent clamps cleanly between 0 and 100", () => {
  assert.equal(challengePercent(0, 10), 0);
  assert.equal(challengePercent(5, 10), 50);
  assert.equal(challengePercent(15, 10), 100);
});
