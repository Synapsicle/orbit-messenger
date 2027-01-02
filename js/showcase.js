import { db } from "./firebase.js";
import {
  collection,
  doc,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  arrayUnion,
  arrayRemove,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  MOMENT_KINDS,
  SHOWCASE_CATEGORIES,
  filterAndSortShowcases,
  groupMomentsByCollection
} from "./showcase.mjs";
import { openDrawingStudioModal } from "./drawing-studio.js";

export async function listShowcases(maxCount = 40) {
  const snap = await getDocs(
    query(collection(db, "showcases"), orderBy("createdAt", "desc"), limit(maxCount))
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function listMoments(serverId, maxCount = 40) {
  const snap = await getDocs(
    query(collection(db, "servers", serverId, "moments"), orderBy("createdAt", "desc"), limit(maxCount))
  );
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export function openCreationHubModal(ctx, server = null, initialTab = "showcase") {
  const me = ctx.getCurrentUser();
  const profile = ctx.getProfile();
  const canManageMessages = server ? ctx.canManageMessages(server) : false;

  ctx.openModal(
    server ? `${server.name} · Creation & Moments` : "Orbit Showcase & Studio",
    "Share projects, preserve memorable moments, or sketch in the Drawing Studio.",
    (modal, close) => {
      const tabs = document.createElement("div");
      tabs.className = "orbit-chip-row";
      const body = document.createElement("div");
      body.className = "dashboard-wrap";

      const tabDefs = [["showcase", "Showcase"]];
      if (server) tabDefs.push(["moments", "Moments"]);
      tabDefs.push(["studio", "Drawing Studio"]);

      let activeTab = tabDefs.some(([k]) => k === initialTab) ? initialTab : "showcase";
      const setTab = key => {
        activeTab = key;
        [...tabs.children].forEach(b => b.classList.toggle("active", b.dataset.tab === key));
        if (key === "showcase") renderShowcase();
        else if (key === "moments") renderMoments();
        else {
          close();
          openDrawingStudioModal(ctx);
        }
      };

      tabDefs.forEach(([key, label]) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.tab = key;
        btn.className = `orbit-chip${key === activeTab ? " active" : ""}`;
        btn.textContent = label;
        btn.onclick = () => setTab(key);
        tabs.append(btn);
      });

      const actions = document.createElement("div");
      actions.className = "modal-actions";
      const done = document.createElement("button");
      done.type = "button";
      done.className = "btn btn-primary";
      done.textContent = "Close";
      done.onclick = close;
      actions.append(done);

      modal.append(tabs, body, actions);

      async function renderShowcase() {
        body.innerHTML = '<div class="orbit-empty">Loading showcase projects…</div>';
        try {
          const all = await listShowcases();
          const items = filterAndSortShowcases(all, { sort: "top", serverId: server?.id || "" });
          body.replaceChildren();

          const form = document.createElement("form");
          form.className = "dashboard-card";
          form.innerHTML = `
            <h4>Submit a Project</h4>
            <input id="sc-title" class="field" maxlength="80" placeholder="Project title" required>
            <textarea id="sc-desc" class="field" rows="2" maxlength="800" placeholder="What did you create?"></textarea>
            <div class="feed-composer-row">
              <select id="sc-cat" class="field">
                ${SHOWCASE_CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join("")}
              </select>
              <input id="sc-url" class="field" type="url" placeholder="Project link (https://...)">
              <button class="btn btn-primary" type="submit">Share</button>
            </div>
            <input id="sc-media" class="field" type="url" placeholder="Preview image URL (optional https://...)">
          `;
          form.addEventListener("submit", async e => {
            e.preventDefault();
            try {
              await addDoc(collection(db, "showcases"), {
                title: form.querySelector("#sc-title").value.trim().slice(0, 80),
                description: form.querySelector("#sc-desc").value.trim().slice(0, 800),
                category: form.querySelector("#sc-cat").value,
                mediaURL: form.querySelector("#sc-media").value.trim(),
                externalURL: form.querySelector("#sc-url").value.trim(),
                serverId: server?.id || "",
                creatorId: me.uid,
                creatorName: String(profile?.displayName || profile?.username || "Creator").slice(0, 40),
                votes: [],
                featured: false,
                createdAt: serverTimestamp()
              });
              ctx.toast("Project added to Showcase!", "success");
              renderShowcase();
            } catch (err) {
              ctx.showError(err, "Could not publish project");
            }
          });
          body.append(form);

          if (!items.length) {
            const p = document.createElement("p");
            p.className = "muted-note";
            p.textContent = "No showcase projects yet. Share the first creation!";
            body.append(p);
            return;
          }
          items.forEach(item => {
            const voted = Array.isArray(item.votes) && item.votes.includes(me.uid);
            const card = document.createElement("div");
            card.className = "dashboard-card";
            card.innerHTML = `
              <div class="dashboard-row"><strong>${item.title}</strong><span class="orbit-badge">${item.category}</span></div>
              <small class="muted-note">By ${item.creatorName} · ${(item.votes || []).length} votes</small>
              <p>${item.description || ""}</p>
            `;
            if (item.externalURL && /^https?:\/\//i.test(item.externalURL)) {
              const a = document.createElement("a");
              a.className = "feed-media-link";
              a.href = item.externalURL;
              a.target = "_blank";
              a.rel = "noopener noreferrer";
              a.textContent = "Open project ↗";
              card.append(a);
            }
            const row = document.createElement("div");
            row.className = "community-card-actions";
            const voteBtn = document.createElement("button");
            voteBtn.type = "button";
            voteBtn.className = voted ? "btn btn-primary" : "btn btn-secondary";
            voteBtn.textContent = `▲ ${(item.votes || []).length}`;
            voteBtn.onclick = async () => {
              await updateDoc(doc(db, "showcases", item.id), {
                votes: voted ? arrayRemove(me.uid) : arrayUnion(me.uid)
              });
              renderShowcase();
            };
            row.append(voteBtn);
            if (item.creatorId === me.uid) {
              const delBtn = document.createElement("button");
              delBtn.type = "button";
              delBtn.className = "btn btn-link danger-text";
              delBtn.textContent = "Delete";
              delBtn.onclick = async () => {
                await deleteDoc(doc(db, "showcases", item.id));
                renderShowcase();
              };
              row.append(delBtn);
            }
            card.append(row);
            body.append(card);
          });
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load showcase."}</div>`;
        }
      }

      async function renderMoments() {
        if (!server) return;
        body.innerHTML = '<div class="orbit-empty">Loading moments…</div>';
        try {
          const items = await listMoments(server.id);
          const groups = groupMomentsByCollection(items);
          body.replaceChildren();

          const form = document.createElement("form");
          form.className = "dashboard-card";
          form.innerHTML = `
            <h4>Preserve a Moment</h4>
            <input id="mo-title" class="field" maxlength="80" placeholder="Moment title" required>
            <textarea id="mo-note" class="field" rows="2" maxlength="400" placeholder="Why is this moment memorable?"></textarea>
            <div class="feed-composer-row">
              <select id="mo-kind" class="field">
                ${MOMENT_KINDS.map(k => `<option value="${k.id}">${k.label}</option>`).join("")}
              </select>
              <input id="mo-col" class="field" maxlength="40" placeholder="Collection (e.g. Highlights)">
              <button class="btn btn-primary" type="submit">Save</button>
            </div>
          `;
          form.addEventListener("submit", async e => {
            e.preventDefault();
            try {
              await addDoc(collection(db, "servers", server.id, "moments"), {
                title: form.querySelector("#mo-title").value.trim().slice(0, 80),
                note: form.querySelector("#mo-note").value.trim().slice(0, 400),
                kind: form.querySelector("#mo-kind").value,
                collection: form.querySelector("#mo-col").value.trim().slice(0, 40) || "Highlights",
                authorId: me.uid,
                authorName: String(profile?.displayName || profile?.username || "Member").slice(0, 40),
                mediaURL: "",
                createdAt: serverTimestamp()
              });
              ctx.toast("Moment saved!", "success");
              renderMoments();
            } catch (err) {
              ctx.showError(err, "Could not save moment");
            }
          });
          body.append(form);

          if (!groups.length) {
            const p = document.createElement("p");
            p.className = "muted-note";
            p.textContent = "No Moments saved yet.";
            body.append(p);
            return;
          }
          groups.forEach(group => {
            const sec = document.createElement("div");
            sec.className = "dashboard-card";
            sec.innerHTML = `<h4>${group.name}</h4>`;
            group.items.forEach(m => {
              const row = document.createElement("div");
              row.className = "dashboard-row";
              row.innerHTML = `<span><strong>${m.title}</strong> · <small>${m.kind}</small><br><small class="muted-note">${m.note || ""}</small></span>`;
              if (m.authorId === me.uid || canManageMessages) {
                const del = document.createElement("button");
                del.type = "button";
                del.className = "reply-cancel";
                del.textContent = "✕";
                del.onclick = async () => {
                  await deleteDoc(doc(db, "servers", server.id, "moments", m.id));
                  renderMoments();
                };
                row.append(del);
              }
              sec.append(row);
            });
            body.append(sec);
          });
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load moments."}</div>`;
        }
      }

      setTab(activeTab);
    }
  );
}
