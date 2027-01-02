export const DAILY_REWARD_COOLDOWN_MS = 20 * 60 * 60 * 1000;
export const DEFAULT_ECONOMY_CONFIG = {
  currencyName: "Orbits",
  currencyIcon: "🪐",
  dailyAmount: 50
};
export const SHOP_ITEM_KINDS = [
  { id: "frame", label: "Profile Frame" },
  { id: "title", label: "Title" },
  { id: "badge", label: "Badge" },
  { id: "background", label: "Background" }
];

export function canClaimDaily(lastDailyMs, nowMs = Date.now(), cooldownMs = DAILY_REWARD_COOLDOWN_MS) {
  if (!lastDailyMs) return true;
  return nowMs - lastDailyMs >= cooldownMs;
}

export function canPurchaseItem(balance, item, inventory = []) {
  const safeBalance = Number(balance) || 0;
  const price = Math.max(0, Number(item?.price) || 0);
  if (!item?.id) return { ok: false, reason: "Invalid item." };
  if (inventory.includes(item.id)) return { ok: false, reason: "You already own this item." };
  if (typeof item.stock === "number" && item.stock <= 0) return { ok: false, reason: "Out of stock." };
  if (safeBalance < price) return { ok: false, reason: "Not enough balance." };
  return { ok: true, nextBalance: safeBalance - price };
}
