import { db } from "./firebase.js";
import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  runTransaction,
  serverTimestamp,
  query,
  orderBy,
  limit
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  DEFAULT_ECONOMY_CONFIG,
  SHOP_ITEM_KINDS,
  canClaimDaily,
  canPurchaseItem
} from "./economy.mjs";

export function openEconomyModal(ctx, server) {
  if (!server) return;
  const me = ctx.getCurrentUser();
  const canManage = ctx.canManageServer(server);

  ctx.openModal(
    `${server.name} · Economy & Shop`,
    "Claim daily rewards, browse collectibles, and manage your server inventory.",
    async (modal, close) => {
      const body = document.createElement("div");
      body.className = "dashboard-wrap";
      body.innerHTML = '<div class="orbit-empty">Loading economy…</div>';
      const actions = document.createElement("div");
      actions.className = "modal-actions";
      const done = document.createElement("button");
      done.type = "button";
      done.className = "btn btn-primary";
      done.textContent = "Close";
      done.onclick = close;
      actions.append(done);
      modal.append(body, actions);

      async function render() {
        try {
          const [cfgSnap, walletSnap, shopSnap] = await Promise.all([
            getDoc(doc(db, "servers", server.id, "config", "economy")),
            getDoc(doc(db, "servers", server.id, "economy", me.uid)),
            getDocs(query(collection(db, "servers", server.id, "shopItems"), orderBy("createdAt", "desc"), limit(30)))
          ]);
          const cfg = cfgSnap.exists() ? { ...DEFAULT_ECONOMY_CONFIG, ...cfgSnap.data() } : { ...DEFAULT_ECONOMY_CONFIG };
          const wallet = walletSnap.exists() ? walletSnap.data() : { balance: 0, inventory: [], lastDailyAt: null };
          const items = shopSnap.docs.map(d => ({ id: d.id, ...d.data() }));
          const lastDailyMs = wallet.lastDailyAt?.toMillis?.() || 0;
          const claimable = canClaimDaily(lastDailyMs);

          body.replaceChildren();
          const walletCard = document.createElement("div");
          walletCard.className = "dashboard-card";
          walletCard.innerHTML = `
            <div class="dashboard-row">
              <strong>Balance: ${cfg.currencyIcon} ${wallet.balance || 0} ${cfg.currencyName}</strong>
              <small>${(wallet.inventory || []).length} collectibles owned</small>
            </div>
          `;
          const claimBtn = document.createElement("button");
          claimBtn.type = "button";
          claimBtn.className = claimable ? "btn btn-primary" : "btn btn-secondary";
          claimBtn.disabled = !claimable;
          claimBtn.textContent = claimable
            ? `Claim Daily (+${cfg.dailyAmount} ${cfg.currencyIcon})`
            : "Daily Claimed";
          claimBtn.onclick = async () => {
            claimBtn.disabled = true;
            try {
              const ref = doc(db, "servers", server.id, "economy", me.uid);
              await runTransaction(db, async tx => {
                const snap = await tx.get(ref);
                if (!snap.exists()) {
                  tx.set(ref, {
                    uid: me.uid,
                    balance: cfg.dailyAmount,
                    inventory: [],
                    lastDailyAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                  });
                } else {
                  const prev = snap.data();
                  tx.update(ref, {
                    balance: (prev.balance || 0) + cfg.dailyAmount,
                    lastDailyAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                  });
                }
              });
              ctx.toast(`Claimed +${cfg.dailyAmount} ${cfg.currencyName}!`, "success");
              render();
            } catch (err) {
              ctx.showError(err, "Could not claim daily reward");
              claimBtn.disabled = false;
            }
          };
          walletCard.append(claimBtn);
          body.append(walletCard);

          if (canManage) {
            const addForm = document.createElement("form");
            addForm.className = "dashboard-card";
            addForm.innerHTML = `
              <h4>Add Shop Collectible</h4>
              <input id="sh-name" class="field" maxlength="48" placeholder="Item name" required>
              <input id="sh-desc" class="field" maxlength="160" placeholder="Description">
              <div class="feed-composer-row">
                <select id="sh-kind" class="field">${SHOP_ITEM_KINDS.map(k => `<option value="${k.id}">${k.label}</option>`).join("")}</select>
                <input id="sh-price" class="field" type="number" min="0" max="100000" value="50" placeholder="Price">
                <button class="btn btn-primary" type="submit">Add</button>
              </div>
            `;
            addForm.addEventListener("submit", async e => {
              e.preventDefault();
              try {
                await addDoc(collection(db, "servers", server.id, "shopItems"), {
                  name: addForm.querySelector("#sh-name").value.trim().slice(0, 48),
                  description: addForm.querySelector("#sh-desc").value.trim().slice(0, 160),
                  kind: addForm.querySelector("#sh-kind").value,
                  price: Math.max(0, Math.round(Number(addForm.querySelector("#sh-price").value) || 0)),
                  icon: "✨",
                  stock: 999,
                  createdAt: serverTimestamp()
                });
                ctx.toast("Item added to shop!", "success");
                render();
              } catch (err) {
                ctx.showError(err, "Could not add shop item");
              }
            });
            body.append(addForm);
          }

          const shopCard = document.createElement("div");
          shopCard.className = "dashboard-card";
          shopCard.innerHTML = "<h4>Server Shop</h4>";
          if (!items.length) {
            shopCard.innerHTML += '<p class="muted-note">No shop collectibles yet.</p>';
          } else {
            items.forEach(item => {
              const owned = (wallet.inventory || []).includes(item.id);
              const row = document.createElement("div");
              row.className = "dashboard-row";
              row.innerHTML = `<span>${item.icon || "✨"} <strong>${item.name}</strong> · <small>${item.kind}</small></span>`;
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = owned ? "btn btn-secondary" : "btn btn-primary";
              btn.disabled = owned;
              btn.textContent = owned ? "Owned" : `${cfg.currencyIcon} ${item.price}`;
              btn.onclick = async () => {
                const check = canPurchaseItem(wallet.balance || 0, item, wallet.inventory || []);
                if (!check.ok) {
                  ctx.toast(check.reason, "error");
                  return;
                }
                const ref = doc(db, "servers", server.id, "economy", me.uid);
                await updateDoc(ref, {
                  balance: check.nextBalance,
                  inventory: [...(wallet.inventory || []), item.id],
                  updatedAt: serverTimestamp()
                });
                ctx.toast(`Purchased ${item.name}!`, "success");
                render();
              };
              row.append(btn);
              if (canManage) {
                const del = document.createElement("button");
                del.type = "button";
                del.className = "reply-cancel";
                del.textContent = "✕";
                del.onclick = async () => {
                  await deleteDoc(doc(db, "servers", server.id, "shopItems", item.id));
                  render();
                };
                row.append(del);
              }
              shopCard.append(row);
            });
          }
          body.append(shopCard);
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load economy."}</div>`;
        }
      }

      render();
    }
  );
}
