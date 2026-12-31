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
  increment,
  query,
  orderBy,
  limit,
  Timestamp,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  CHALLENGE_KINDS,
  EVENT_RECURRENCE,
  FORUM_CATEGORIES,
  challengePercent,
  formatCountdown,
  sortForumThreads,
  tallyPollVotes
} from "./engagement.mjs";
import {
  advanceChallengeProgress,
  createChallenge,
  deleteChallenge,
  joinChallenge,
  listChallenges
} from "./challenges.js";
import {
  createEvent,
  deleteEvent,
  listEvents,
  toggleEventRsvp
} from "./events.js";

export function openEngagementHubModal(ctx, server, initialTab = "events") {
  if (!server) return;
  const me = ctx.getCurrentUser();
  const profile = ctx.getProfile();
  const canManageServer = ctx.canManageServer(server);
  const canManageMessages = ctx.canManageMessages(server);

  ctx.openModal(
    `${server.name} · Community Hub`,
    "Events, Challenges, Forums, and Polls for this community.",
    (modal, close) => {
      const tabs = document.createElement("div");
      tabs.className = "orbit-chip-row";
      const body = document.createElement("div");
      body.className = "dashboard-wrap";

      const tabDefs = [
        ["events", "Events"],
        ["challenges", "Challenges"],
        ["forums", "Forums"],
        ["polls", "Polls"]
      ];
      let activeTab = initialTab;

      const setTab = key => {
        activeTab = key;
        [...tabs.children].forEach(btn => {
          btn.classList.toggle("active", btn.dataset.tab === key);
        });
        if (key === "events") renderEvents();
        else if (key === "challenges") renderChallenges();
        else if (key === "forums") renderForums();
        else renderPolls();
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
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn btn-primary";
      closeBtn.textContent = "Close";
      closeBtn.onclick = close;
      actions.append(closeBtn);

      modal.append(tabs, body, actions);

      async function renderEvents() {
        body.innerHTML = '<div class="orbit-empty">Loading events…</div>';
        try {
          const items = await listEvents(server.id);
          body.replaceChildren();

          const form = document.createElement("form");
          form.className = "dashboard-card";
          form.innerHTML = `
            <h4>Schedule Event</h4>
            <input id="ev-title" class="field" maxlength="80" placeholder="Event title" required>
            <input id="ev-desc" class="field" maxlength="500" placeholder="Description (optional)">
            <div class="feed-composer-row">
              <input id="ev-start" class="field" type="datetime-local" required>
              <select id="ev-rec" class="field">
                ${EVENT_RECURRENCE.map(r => `<option value="${r.id}">${r.label}</option>`).join("")}
              </select>
              <button class="btn btn-primary" type="submit">Create</button>
            </div>
          `;
          form.addEventListener("submit", async e => {
            e.preventDefault();
            try {
              const startMs = new Date(form.querySelector("#ev-start").value).getTime();
              await createEvent(server.id, { ...profile, uid: me.uid }, {
                title: form.querySelector("#ev-title").value,
                description: form.querySelector("#ev-desc").value,
                startsAtMs: startMs,
                recurrence: form.querySelector("#ev-rec").value
              });
              ctx.toast("Event scheduled!", "success");
              renderEvents();
            } catch (err) {
              ctx.showError(err, "Could not create event");
            }
          });
          body.append(form);

          if (!items.length) {
            body.innerHTML += '<p class="muted-note">No events scheduled yet.</p>';
            return;
          }
          items.forEach(ev => {
            const card = document.createElement("div");
            card.className = "dashboard-card";
            const startMs = ev.startsAt?.toMillis?.() || 0;
            const attending = Array.isArray(ev.attendees) && ev.attendees.includes(me.uid);
            const head = document.createElement("div");
            head.className = "dashboard-row";
            head.innerHTML = `<strong>${ev.title}</strong><span class="orbit-badge">${formatCountdown(startMs)}</span>`;
            const meta = document.createElement("small");
            meta.className = "muted-note";
            meta.textContent = `Host: ${ev.hostName} · ${(ev.attendees || []).length} going · ${ev.recurrence || "none"}`;
            const desc = document.createElement("p");
            desc.textContent = ev.description || "";
            const row = document.createElement("div");
            row.className = "community-card-actions";
            const rsvpBtn = document.createElement("button");
            rsvpBtn.type = "button";
            rsvpBtn.className = attending ? "btn btn-secondary" : "btn btn-primary";
            rsvpBtn.textContent = attending ? "Going ✓" : "RSVP";
            rsvpBtn.onclick = async () => {
              await toggleEventRsvp(server.id, ev.id, me.uid, attending);
              renderEvents();
            };
            row.append(rsvpBtn);
            if (ev.hostId === me.uid || canManageServer) {
              const delBtn = document.createElement("button");
              delBtn.type = "button";
              delBtn.className = "btn btn-link danger-text";
              delBtn.textContent = "Delete";
              delBtn.onclick = async () => {
                await deleteEvent(server.id, ev.id);
                renderEvents();
              };
              row.append(delBtn);
            }
            card.append(head, meta);
            if (ev.description) card.append(desc);
            card.append(row);
            body.append(card);
          });
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load events."}</div>`;
        }
      }

      async function renderChallenges() {
        body.innerHTML = '<div class="orbit-empty">Loading challenges…</div>';
        try {
          const items = await listChallenges(server.id);
          body.replaceChildren();
          if (canManageServer) {
            const form = document.createElement("form");
            form.className = "dashboard-card";
            form.innerHTML = `
              <h4>New Community Challenge</h4>
              <input id="ch-title" class="field" maxlength="80" placeholder="Challenge title" required>
              <div class="feed-composer-row">
                <select id="ch-kind" class="field">
                  ${CHALLENGE_KINDS.map(k => `<option value="${k.id}">${k.label}</option>`).join("")}
                </select>
                <input id="ch-target" class="field" type="number" min="1" max="10000" value="10" placeholder="Target">
                <button class="btn btn-primary" type="submit">Add</button>
              </div>
            `;
            form.addEventListener("submit", async e => {
              e.preventDefault();
              try {
                await createChallenge(server.id, me.uid, {
                  title: form.querySelector("#ch-title").value,
                  kind: form.querySelector("#ch-kind").value,
                  target: Number(form.querySelector("#ch-target").value)
                });
                ctx.toast("Challenge created!", "success");
                renderChallenges();
              } catch (err) {
                ctx.showError(err, "Could not create challenge");
              }
            });
            body.append(form);
          }
          if (!items.length) {
            const p = document.createElement("p");
            p.className = "muted-note";
            p.textContent = "No active challenges yet.";
            body.append(p);
            return;
          }
          items.forEach(ch => {
            const pct = challengePercent(ch.progress, ch.target);
            const joined = Array.isArray(ch.participants) && ch.participants.includes(me.uid);
            const card = document.createElement("div");
            card.className = "dashboard-card";
            card.innerHTML = `
              <div class="dashboard-row"><strong>${ch.title}</strong><span class="orbit-badge">${ch.kind} · +${ch.xpReward} XP</span></div>
              <small class="muted-note">${ch.progress || 0} / ${ch.target} · ${(ch.participants || []).length} participants</small>
              <div class="xp-bar"><div class="xp-bar-fill" style="width:${pct}%"></div></div>
            `;
            const row = document.createElement("div");
            row.className = "community-card-actions";
            if (!joined) {
              const joinBtn = document.createElement("button");
              joinBtn.type = "button";
              joinBtn.className = "btn btn-secondary";
              joinBtn.textContent = "Join";
              joinBtn.onclick = async () => {
                await joinChallenge(server.id, ch.id, me.uid);
                renderChallenges();
              };
              row.append(joinBtn);
            }
            if ((ch.progress || 0) < (ch.target || 1)) {
              const incBtn = document.createElement("button");
              incBtn.type = "button";
              incBtn.className = "btn btn-primary";
              incBtn.textContent = "+1 Progress";
              incBtn.onclick = async () => {
                await advanceChallengeProgress(server.id, ch.id, me.uid);
                renderChallenges();
              };
              row.append(incBtn);
            }
            if (canManageServer) {
              const delBtn = document.createElement("button");
              delBtn.type = "button";
              delBtn.className = "btn btn-link danger-text";
              delBtn.textContent = "Delete";
              delBtn.onclick = async () => {
                await deleteChallenge(server.id, ch.id);
                renderChallenges();
              };
              row.append(delBtn);
            }
            card.append(row);
            body.append(card);
          });
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load challenges."}</div>`;
        }
      }

      async function renderForums() {
        body.innerHTML = '<div class="orbit-empty">Loading forum threads…</div>';
        try {
          const snap = await getDocs(
            query(collection(db, "servers", server.id, "forums"), orderBy("createdAt", "desc"), limit(30))
          );
          const threads = sortForumThreads(snap.docs.map(d => ({ id: d.id, ...d.data() })), "recent");
          body.replaceChildren();

          const form = document.createElement("form");
          form.className = "dashboard-card";
          form.innerHTML = `
            <h4>Start Discussion</h4>
            <input id="fm-title" class="field" maxlength="100" placeholder="Thread title" required>
            <textarea id="fm-body" class="field" rows="2" maxlength="3000" placeholder="Share details or ask a question…" required></textarea>
            <div class="feed-composer-row">
              <select id="fm-cat" class="field">
                ${FORUM_CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join("")}
              </select>
              <span></span>
              <button class="btn btn-primary" type="submit">Post Thread</button>
            </div>
          `;
          form.addEventListener("submit", async e => {
            e.preventDefault();
            try {
              await addDoc(collection(db, "servers", server.id, "forums"), {
                title: form.querySelector("#fm-title").value.trim().slice(0, 100),
                body: form.querySelector("#fm-body").value.trim().slice(0, 3000),
                category: form.querySelector("#fm-cat").value,
                tags: [],
                authorId: me.uid,
                authorName: String(profile?.displayName || profile?.username || "Member").slice(0, 40),
                upvotes: [],
                replyCount: 0,
                pinned: false,
                acceptedReplyId: "",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
              });
              ctx.toast("Thread posted!", "success");
              renderForums();
            } catch (err) {
              ctx.showError(err, "Could not create thread");
            }
          });
          body.append(form);

          if (!threads.length) {
            const p = document.createElement("p");
            p.className = "muted-note";
            p.textContent = "No forum discussions yet.";
            body.append(p);
            return;
          }
          threads.forEach(t => {
            const upvoted = Array.isArray(t.upvotes) && t.upvotes.includes(me.uid);
            const card = document.createElement("div");
            card.className = "dashboard-card";
            card.innerHTML = `
              <div class="dashboard-row"><strong>${t.pinned ? "📌 " : ""}${t.title}</strong><span class="orbit-badge">${t.category}</span></div>
              <small class="muted-note">By ${t.authorName} · ${(t.upvotes || []).length} upvotes · ${t.replyCount || 0} replies</small>
              <p>${t.body}</p>
            `;
            const row = document.createElement("div");
            row.className = "community-card-actions";
            const upBtn = document.createElement("button");
            upBtn.type = "button";
            upBtn.className = upvoted ? "btn btn-primary" : "btn btn-secondary";
            upBtn.textContent = `▲ ${(t.upvotes || []).length}`;
            upBtn.onclick = async () => {
              await updateDoc(doc(db, "servers", server.id, "forums", t.id), {
                upvotes: upvoted ? arrayRemove(me.uid) : arrayUnion(me.uid)
              });
              renderForums();
            };
            row.append(upBtn);

            if (canManageMessages) {
              const pinBtn = document.createElement("button");
              pinBtn.type = "button";
              pinBtn.className = "btn btn-link";
              pinBtn.textContent = t.pinned ? "Unpin" : "Pin";
              pinBtn.onclick = async () => {
                await updateDoc(doc(db, "servers", server.id, "forums", t.id), {
                  pinned: !t.pinned,
                  updatedAt: serverTimestamp()
                });
                renderForums();
              };
              row.append(pinBtn);
            }

            if (t.authorId === me.uid || canManageMessages) {
              const delBtn = document.createElement("button");
              delBtn.type = "button";
              delBtn.className = "btn btn-link danger-text";
              delBtn.textContent = "Delete";
              delBtn.onclick = async () => {
                await deleteDoc(doc(db, "servers", server.id, "forums", t.id));
                renderForums();
              };
              row.append(delBtn);
            }
            card.append(row);

            const replyForm = document.createElement("form");
            replyForm.className = "feed-comment-form";
            replyForm.innerHTML = '<input class="field" maxlength="1500" placeholder="Quick reply…"><button class="btn btn-secondary" type="submit">Reply</button>';
            replyForm.addEventListener("submit", async e => {
              e.preventDefault();
              const input = replyForm.querySelector("input");
              const text = input.value.trim();
              if (!text) return;
              await addDoc(collection(db, "servers", server.id, "forums", t.id, "replies"), {
                authorId: me.uid,
                authorName: String(profile?.displayName || profile?.username || "Member").slice(0, 40),
                body: text,
                createdAt: serverTimestamp()
              });
              await updateDoc(doc(db, "servers", server.id, "forums", t.id), {
                replyCount: increment(1)
              }).catch(() => {});
              ctx.toast("Reply added!", "success");
              renderForums();
            });
            card.append(replyForm);
            body.append(card);
          });
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load forums."}</div>`;
        }
      }

      async function renderPolls() {
        body.innerHTML = '<div class="orbit-empty">Loading polls…</div>';
        try {
          const snap = await getDocs(
            query(collection(db, "servers", server.id, "polls"), orderBy("createdAt", "desc"), limit(20))
          );
          const polls = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          body.replaceChildren();

          const form = document.createElement("form");
          form.className = "dashboard-card";
          form.innerHTML = `
            <h4>Create Poll</h4>
            <input id="pl-q" class="field" maxlength="160" placeholder="Ask a question…" required>
            <input id="pl-opts" class="field" maxlength="300" placeholder="Options separated by commas (2–6)" required>
            <div class="dashboard-row">
              <label class="toggle-row"><input id="pl-anon" type="checkbox"><span>Anonymous</span></label>
              <button class="btn btn-primary" type="submit">Post Poll</button>
            </div>
          `;
          form.addEventListener("submit", async e => {
            e.preventDefault();
            try {
              const options = form
                .querySelector("#pl-opts")
                .value.split(",")
                .map(s => s.trim())
                .filter(Boolean)
                .slice(0, 6);
              if (options.length < 2) throw new Error("Provide at least 2 poll options.");
              await addDoc(collection(db, "servers", server.id, "polls"), {
                question: form.querySelector("#pl-q").value.trim().slice(0, 160),
                options,
                votes: {},
                anonymous: form.querySelector("#pl-anon").checked,
                status: "open",
                createdBy: me.uid,
                createdAt: serverTimestamp(),
                closesAt: Timestamp.fromMillis(Date.now() + 7 * 86_400_000)
              });
              ctx.toast("Poll created!", "success");
              renderPolls();
            } catch (err) {
              ctx.showError(err, "Could not create poll");
            }
          });
          body.append(form);

          if (!polls.length) {
            const p = document.createElement("p");
            p.className = "muted-note";
            p.textContent = "No polls yet.";
            body.append(p);
            return;
          }
          polls.forEach(poll => {
            const tally = tallyPollVotes(poll.options, poll.votes);
            const myVote = poll.votes?.[me.uid];
            const card = document.createElement("div");
            card.className = "dashboard-card";
            card.innerHTML = `<div class="dashboard-row"><strong>${poll.question}</strong><span class="orbit-badge">${poll.status}</span></div><small class="muted-note">${tally.total} vote${tally.total === 1 ? "" : "s"}${poll.anonymous ? " · anonymous" : ""}</small>`;
            tally.options.forEach(opt => {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = `btn ${myVote === opt.index ? "btn-primary" : "btn-secondary"}`;
              btn.disabled = poll.status !== "open";
              btn.textContent = `${opt.label} — ${opt.percent}% (${opt.count})`;
              btn.onclick = async () => {
                await updateDoc(doc(db, "servers", server.id, "polls", poll.id), {
                  [`votes.${me.uid}`]: opt.index
                });
                renderPolls();
              };
              card.append(btn);
            });
            if ((poll.createdBy === me.uid || canManageServer) && poll.status === "open") {
              const closePollBtn = document.createElement("button");
              closePollBtn.type = "button";
              closePollBtn.className = "btn btn-link";
              closePollBtn.textContent = "Close Poll";
              closePollBtn.onclick = async () => {
                await updateDoc(doc(db, "servers", server.id, "polls", poll.id), { status: "closed" });
                renderPolls();
              };
              card.append(closePollBtn);
            }
            body.append(card);
          });
        } catch (err) {
          body.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load polls."}</div>`;
        }
      }

      setTab(activeTab);
    }
  );
}
