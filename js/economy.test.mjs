import assert from "node:assert/strict";
import test from "node:test";
import {
  DAILY_REWARD_COOLDOWN_MS,
  canClaimDaily,
  canPurchaseItem
} from "./economy.mjs";

test("canClaimDaily enforces cooldown", () => {
  const now = 10_000_000;
  assert.equal(canClaimDaily(0, now), true);
  assert.equal(canClaimDaily(now - DAILY_REWARD_COOLDOWN_MS + 1000, now), false);
  assert.equal(canClaimDaily(now - DAILY_REWARD_COOLDOWN_MS, now), true);
});

test("canPurchaseItem checks balance, ownership, and stock", () => {
  const item = { id: "frame1", price: 50, stock: 2 };
  assert.deepEqual(canPurchaseItem(100, item, []), { ok: true, nextBalance: 50 });
  assert.equal(canPurchaseItem(20, item, []).ok, false);
  assert.equal(canPurchaseItem(100, item, ["frame1"]).ok, false);
  assert.equal(canPurchaseItem(100, { id: "sold", price: 10, stock: 0 }, []).ok, false);
});
