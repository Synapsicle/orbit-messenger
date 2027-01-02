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
  query,
  orderBy,
  limit,
  Timestamp,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { isProposalOpen, tallyProposalVotes } from "./governance.mjs";

export function openGovernanceModal(ctx, server) {
  if (!server) return;
  const me = ctx.getCurrentUser();
  const profile = ctx.getProfile();
  const canManageServer = ctx.canManageServer(server);
  const canManageMembers = ctx.canManageMembers(server);

  ctx.openModal(
    `${server.name} · Governance & Roles`,
    "Proposals, community voting, volunteer applications, and constitution.",
    (modal, close) => {
      const tabs = document.createElement("div");
      tabs.className = "orbit-chip-row";
      const body = document.createElement("div");
      body.className = "dashboard-wrap";
      const tabDefs = [
        ["proposals", "Proposals"],
        ["applications", "Applications"],
        ["constitution", "Constitution"]
      ];
      let active = "proposals";
      const setTab = key => {
        active = key;
        [...tabs.children].forEach(b => b.classList.toggle("active", b.dataset.tab === key));
        if (key === "proposals") renderProposals();
        else if (key === "applications") renderApplications();
        else renderConstitution();
      };
      tabDefs.forEach(([key, label]) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.tab = key;
        btn.className = `orbit-chip${key === active ? " active" : ""}`;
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

      async function renderProposals() {
        body.innerHTML = '<div class="orbit-empty">Loading proposals…</div>';
        try {
          const snap = await getDocs(
            query(collection(db, "servers", server.id, "proposals"), orderBy("createdAt", "desc"), limit(25))
          );
          const proposals = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          body.replaceChildren();

          const form = document.createElement("form");
          form.className = "dashboard-card";
          form.innerHTML = `
            <h4>Submit Proposal</h4>
            <input id="gp-title" class="field" maxlength="100" placeholder="Proposal title" required>
            <textarea id="gp-desc" class="field" rows="2" maxlength="800" placeholder="Describe the change you're proposing…" required></textarea>
            <button class="btn btn-primary" type="submit">Create Proposal</button>
          `;
          form.addEventListener("submit", async e => {
            e.preventDefault();
            try {
              await addDoc(collection(db, "servers", server.id, "proposals"), {
                title: form.querySelector("#gp-title").value.trim().slice(0, 100),
                description: form.querySelector("#gp-desc").value.trim().slice(0, 800),
                votes: {},
                status: "open",
                authorId: me.uid,
                authorName: String(profile?.displayName || profile?.username || "Member").slice(0, 40),
                createdAt: serverTimestamp(),
                closesAt: Timestamp.fromMillis(Date.now() + 7 * 86_400_000)
              });
              ctx.toast("Proposal created!", "success");
              renderProposals();
            } catch (err) {
              ctx.showError(err, "Could not create proposal");
            }
          });
          body.append(form);

          proposals.forEach(p => {
            const tally = tallyProposalVotes(p.votes);
            const open = isProposalOpen(p);
            const card = document.createElement("div");
            card.className = "dashboard-card";
            card.innerHTML = `
              <div class="dashboard-row"><strong>${p.title}</strong><span class="orbit-badge">${open ? "open" : "closed"}</span></div>
              <small class="muted-note">By ${p.authorName} · For ${tally.forPercent}% · Against ${tally.againstPercent}% · Abstain ${tally.abstainPercent}% (${tally.total} votes)</small>
              <p>${p.description}</p>
            `;
            const row = document.createElement("div");
            row.className = "community-card-actions";
            ["for", "against", "abstain"].forEach(choice => {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.disabled = !open;
              btn.className = p.votes?.[me.uid] === choice ? "btn btn-primary" : "btn btn-secondary";
              btn.textContent = choice.charAt(0).toUpperCase() + choice.slice(1);
              btn.onclick = async () => {
                await updateDoc(doc(db, "servers", server.id, "proposals", p.id), {
                  [`votes.${me.uid}`]: choice
                });
                renderProposals();
              };
              row.append(btn);
            });
            if ((p.authorId === me.uid || canManageServer) && open) {
              const closeBtn = document.createElement("button");
              closeBtn.type = "button";
              closeBtn.className = "btn btn-link";
              closeBtn.textContent = "Close";
              closeBtn.onclick = async () => {
                await updateDoc(doc(db, "servers", server.id, "proposals", p.id), { status: "closed" });
                renderProposals();
              };
              row.append(closeBtn);
            }
            card.append(row);
            body.append(card);
          });
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load proposals."}</div>`;
        }
      }

      async function renderApplications() {
        body.innerHTML = '<div class="orbit-empty">Loading applications…</div>';
        try {
          const snap = await getDocs(
            query(collection(db, "servers", server.id, "applications"), orderBy("createdAt", "desc"), limit(30))
          );
          const apps = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          body.replaceChildren();

          const form = document.createElement("form");
          form.className = "dashboard-card";
          form.innerHTML = `
            <h4>Apply for a Community Role</h4>
            <input id="ap-role" class="field" maxlength="40" placeholder="Role (e.g. Moderator, Event Host)" required>
            <textarea id="ap-stmt" class="field" rows="2" maxlength="500" placeholder="Why would you be a great fit?" required></textarea>
            <button class="btn btn-primary" type="submit">Submit Application</button>
          `;
          form.addEventListener("submit", async e => {
            e.preventDefault();
            try {
              await addDoc(collection(db, "servers", server.id, "applications"), {
                applicantId: me.uid,
                applicantName: String(profile?.displayName || profile?.username || "Member").slice(0, 40),
                roleName: form.querySelector("#ap-role").value.trim().slice(0, 40),
                statement: form.querySelector("#ap-stmt").value.trim().slice(0, 500),
                status: "pending",
                createdAt: serverTimestamp()
              });
              ctx.toast("Application submitted!", "success");
              renderApplications();
            } catch (err) {
              ctx.showError(err, "Could not submit application");
            }
          });
          body.append(form);

          apps.forEach(a => {
            const card = document.createElement("div");
            card.className = "dashboard-card";
            card.innerHTML = `
              <div class="dashboard-row"><strong>${a.applicantName} → ${a.roleName}</strong><span class="orbit-badge">${a.status}</span></div>
              <p>${a.statement}</p>
            `;
            if (canManageMembers && a.status === "pending") {
              const row = document.createElement("div");
              row.className = "community-card-actions";
              ["approved", "rejected"].forEach(status => {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = status === "approved" ? "btn btn-primary" : "btn btn-danger";
                btn.textContent = status === "approved" ? "Approve" : "Reject";
                btn.onclick = async () => {
                  await updateDoc(doc(db, "servers", server.id, "applications", a.id), { status });
                  renderApplications();
                };
                row.append(btn);
              });
              card.append(row);
            }
            body.append(card);
          });
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load applications."}</div>`;
        }
      }

      async function renderConstitution() {
        body.innerHTML = '<div class="orbit-empty">Loading constitution…</div>';
        try {
          const ref = doc(db, "servers", server.id, "config", "constitution");
          const snap = await getDoc(ref);
          const text = snap.exists() ? snap.data().text || "" : "Be kind, respect everyone, and build something awesome together.";
          body.replaceChildren();
          const card = document.createElement("div");
          card.className = "dashboard-card";
          if (canManageServer) {
            const ta = document.createElement("textarea");
            ta.className = "field";
            ta.rows = 8;
            ta.maxLength = 4000;
            ta.value = text;
            const save = document.createElement("button");
            save.type = "button";
            save.className = "btn btn-primary";
            save.textContent = "Save Constitution";
            save.onclick = async () => {
              await setDoc(ref, { text: ta.value.trim(), updatedAt: serverTimestamp() });
              ctx.toast("Constitution saved!", "success");
            };
            card.append(ta, save);
          } else {
            const p = document.createElement("p");
            p.style.whiteSpace = "pre-wrap";
            p.textContent = text;
            card.append(p);
          }
          body.append(card);
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load constitution."}</div>`;
        }
      }

      setTab(active);
    }
  );
}
