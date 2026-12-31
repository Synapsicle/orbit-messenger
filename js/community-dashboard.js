import {
  ACHIEVEMENTS,
  REPUTATION_TAGS,
  currentSeasonKey,
  levelProgress,
  unlockedTitles
} from "./progression.mjs";
import {
  getDashboardConfig,
  getMemberProgression,
  getServerLeaderboard,
  saveDashboardConfig,
  setMemberTitle
} from "./progression.js";
import {
  endorseMember,
  getReputationSummary
} from "./reputation.js";

export async function openCommunityDashboardModal(ctx, server) {
  if (!server) return;
  const me = ctx.getCurrentUser();
  const canManage = ctx.canManageServer(server);

  ctx.openModal(
    `${server.name} · Community Dashboard`,
    `Season ${currentSeasonKey()} · Progression, Reputation & Goals`,
    async (modal, close) => {
      const wrap = document.createElement("div");
      wrap.className = "dashboard-wrap";
      wrap.innerHTML = '<div class="orbit-empty">Loading community dashboard…</div>';
      modal.append(wrap);

      try {
        const [config, leaderboard, repData, myProg] = await Promise.all([
          getDashboardConfig(server.id),
          getServerLeaderboard(server.id, 15),
          getReputationSummary(server.id),
          getMemberProgression(server.id, me.uid)
        ]);

        wrap.replaceChildren();
        const totalXp = leaderboard.reduce((sum, entry) => sum + (entry.xp || 0), 0);
        const myProgress = levelProgress(myProg?.xp || 0);
        const goalPct = Math.min(100, Math.round(((config.goalCurrent || totalXp) / Math.max(1, config.goalTarget || 500)) * 100));

        // Welcome & Goal Card
        const welcome = document.createElement("div");
        welcome.className = "dashboard-card";
        welcome.innerHTML = `
          <h4>${server.welcomeMessage || server.description || "Welcome to this community!"}</h4>
          <p class="muted-note">Goal: ${config.goalTitle} (${config.goalCurrent || totalXp} / ${config.goalTarget})</p>
          <div class="xp-bar"><div class="xp-bar-fill" style="width:${goalPct}%"></div></div>
        `;
        wrap.append(welcome);

        // Stats Widget
        if (config.showStats) {
          const stats = document.createElement("div");
          stats.className = "dashboard-stats";
          stats.innerHTML = `
            <div class="stat-pill"><strong>${(server.memberIds || []).length}</strong><span>Members</span></div>
            <div class="stat-pill"><strong>${totalXp}</strong><span>Season XP</span></div>
            <div class="stat-pill"><strong>Lv. ${myProgress.level}</strong><span>Your Level</span></div>
            <div class="stat-pill"><strong>${repData.items.length}</strong><span>Endorsements</span></div>
          `;
          wrap.append(stats);
        }

        // My Progression & Title Picker
        const myCard = document.createElement("div");
        myCard.className = "dashboard-card";
        const myHead = document.createElement("div");
        myHead.className = "dashboard-row";
        myHead.innerHTML = `<strong>Your Progress · Level ${myProgress.level}</strong><small>${myProgress.currentLevelXp} / ${myProgress.nextLevelXp} XP</small>`;
        const xpBar = document.createElement("div");
        xpBar.className = "xp-bar";
        xpBar.innerHTML = `<div class="xp-bar-fill" style="width:${myProgress.percent}%"></div>`;
        myCard.append(myHead, xpBar);

        const titles = unlockedTitles(myProg?.achievements || []);
        if (titles.length && myProg) {
          const titleRow = document.createElement("div");
          titleRow.className = "dashboard-row";
          const sel = document.createElement("select");
          sel.className = "field";
          sel.innerHTML = `<option value="">No title</option>` + titles.map(t => `<option value="${t}"${myProg.title === t ? " selected" : ""}>${t}</option>`).join("");
          const saveTitleBtn = document.createElement("button");
          saveTitleBtn.type = "button";
          saveTitleBtn.className = "btn btn-secondary";
          saveTitleBtn.textContent = "Set Title";
          saveTitleBtn.onclick = async () => {
            await setMemberTitle(server.id, me.uid, sel.value);
            ctx.toast(sel.value ? `Title set to "${sel.value}"!` : "Title cleared.", "success");
          };
          titleRow.append(sel, saveTitleBtn);
          myCard.append(titleRow);
        }
        wrap.append(myCard);

        // Leaderboard Widget
        if (config.showLeaderboard) {
          const lbCard = document.createElement("div");
          lbCard.className = "dashboard-card";
          lbCard.innerHTML = "<h4>Top Members (XP)</h4>";
          if (!leaderboard.length) {
            lbCard.innerHTML += '<p class="muted-note">Send messages to start earning community XP!</p>';
          } else {
            leaderboard.slice(0, 8).forEach((entry, idx) => {
              const row = document.createElement("div");
              row.className = "dashboard-row";
              const titleText = entry.title ? ` · ${entry.title}` : "";
              row.innerHTML = `<span>#${idx + 1} <strong>${entry.displayName || "Member"}</strong><small>${titleText}</small></span><small>Lv. ${entry.level || 1} · ${entry.xp || 0} XP</small>`;
              lbCard.append(row);
            });
          }
          wrap.append(lbCard);
        }

        // Reputation Widget
        if (config.showReputation) {
          const repCard = document.createElement("div");
          repCard.className = "dashboard-card";
          const repHead = document.createElement("div");
          repHead.className = "dashboard-row";
          repHead.innerHTML = "<h4>Helpful Members (Reputation)</h4>";
          const endorseBtn = document.createElement("button");
          endorseBtn.type = "button";
          endorseBtn.className = "btn btn-secondary";
          endorseBtn.textContent = "Endorse Member";
          endorseBtn.onclick = () => openEndorseModal(ctx, server);
          repHead.append(endorseBtn);
          repCard.append(repHead);

          if (!repData.summary.length) {
            const p = document.createElement("p");
            p.className = "muted-note";
            p.textContent = "No endorsements yet. Recognize someone helpful!";
            repCard.append(p);
          } else {
            repData.summary.slice(0, 6).forEach(member => {
              const row = document.createElement("div");
              row.className = "dashboard-row";
              row.innerHTML = `<span><strong>${member.displayName}</strong></span><small>${member.count} endorsement${member.count === 1 ? "" : "s"}</small>`;
              repCard.append(row);
            });
          }
          wrap.append(repCard);
        }

        // Achievements Widget
        if (config.showAchievements) {
          const achCard = document.createElement("div");
          achCard.className = "dashboard-card";
          achCard.innerHTML = "<h4>Achievements</h4>";
          const unlockedSet = new Set(myProg?.achievements || []);
          const grid = document.createElement("div");
          grid.className = "community-card-tags";
          ACHIEVEMENTS.forEach(a => {
            const chip = document.createElement("span");
            chip.className = `orbit-chip${unlockedSet.has(a.id) ? " active" : ""}`;
            chip.title = a.description;
            chip.textContent = `${unlockedSet.has(a.id) ? "★ " : ""}${a.name}`;
            grid.append(chip);
          });
          achCard.append(grid);
          wrap.append(achCard);
        }

        // Admin Widget Controls
        if (canManage) {
          const cfgBtn = document.createElement("button");
          cfgBtn.type = "button";
          cfgBtn.className = "btn btn-secondary";
          cfgBtn.textContent = "Configure Dashboard Widgets";
          cfgBtn.onclick = () => openDashboardConfigModal(ctx, server, config);
          wrap.append(cfgBtn);
        }

        const actions = document.createElement("div");
        actions.className = "modal-actions";
        const done = document.createElement("button");
        done.type = "button";
        done.className = "btn btn-primary";
        done.textContent = "Close";
        done.onclick = close;
        actions.append(done);
        wrap.append(actions);
      } catch (err) {
        wrap.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load dashboard."}</div>`;
      }
    }
  );
}

function openEndorseModal(ctx, server) {
  const me = ctx.getCurrentUser();
  const candidates = (server.memberIds || [])
    .filter(uid => uid !== me.uid)
    .map(uid => ctx.getUsersCache().get(uid) || { uid, displayName: uid });

  ctx.openModal("Endorse a Member", "Recognize a helpful contribution (1 endorsement per member per server).", (modal, close) => {
    const form = document.createElement("form");
    form.innerHTML = `
      <label>Member
        <select id="end-member" class="field" required>
          ${candidates.map(m => `<option value="${m.uid}">${m.displayName || m.username || m.uid}</option>`).join("")}
        </select>
      </label>
      <label>Recognition Tag
        <select id="end-tag" class="field">
          ${REPUTATION_TAGS.map(t => `<option value="${t.id}">${t.label}</option>`).join("")}
        </select>
      </label>
      <label>Reason (optional)
        <input id="end-reason" class="field" maxlength="160" placeholder="Helped answer a tricky question">
      </label>
    `;
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "btn btn-primary";
    submit.textContent = "Send Endorsement";
    actions.append(cancel, submit);
    form.append(actions);
    form.addEventListener("submit", async e => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const toUid = form.querySelector("#end-member").value;
        const target = ctx.getUsersCache().get(toUid) || { uid: toUid, displayName: "Member" };
        await endorseMember(server.id, me.uid, target, {
          tag: form.querySelector("#end-tag").value,
          reason: form.querySelector("#end-reason").value
        });
        ctx.toast(`Endorsed ${target.displayName || "member"}!`, "success");
        close();
      } catch (err) {
        ctx.showError(err, "Could not endorse member");
        submit.disabled = false;
      }
    });
    modal.append(form);
  });
}

function openDashboardConfigModal(ctx, server, config) {
  ctx.openModal("Configure Community Dashboard", "Customize goals and visible widgets.", (modal, close) => {
    const form = document.createElement("form");
    form.innerHTML = `
      <label>Community Goal<input id="cfg-goal" class="field" maxlength="80"></label>
      <label>Goal Target<input id="cfg-target" class="field" type="number" min="1" max="1000000"></label>
      <label>Goal Progress<input id="cfg-current" class="field" type="number" min="0" max="1000000"></label>
      <label class="toggle-row"><input id="cfg-stats" type="checkbox"${config.showStats ? " checked" : ""}><span>Show Community Stats</span></label>
      <label class="toggle-row"><input id="cfg-lb" type="checkbox"${config.showLeaderboard ? " checked" : ""}><span>Show XP Leaderboard</span></label>
      <label class="toggle-row"><input id="cfg-rep" type="checkbox"${config.showReputation ? " checked" : ""}><span>Show Helpful Members</span></label>
      <label class="toggle-row"><input id="cfg-ach" type="checkbox"${config.showAchievements ? " checked" : ""}><span>Show Achievements</span></label>
    `;
    form.querySelector("#cfg-goal").value = config.goalTitle || "";
    form.querySelector("#cfg-target").value = config.goalTarget || 500;
    form.querySelector("#cfg-current").value = config.goalCurrent || 0;
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "btn btn-primary";
    save.textContent = "Save Layout";
    actions.append(cancel, save);
    form.append(actions);
    form.addEventListener("submit", async e => {
      e.preventDefault();
      save.disabled = true;
      try {
        await saveDashboardConfig(server.id, {
          goalTitle: form.querySelector("#cfg-goal").value,
          goalTarget: Number(form.querySelector("#cfg-target").value),
          goalCurrent: Number(form.querySelector("#cfg-current").value),
          showStats: form.querySelector("#cfg-stats").checked,
          showLeaderboard: form.querySelector("#cfg-lb").checked,
          showReputation: form.querySelector("#cfg-rep").checked,
          showAchievements: form.querySelector("#cfg-ach").checked
        });
        ctx.toast("Dashboard settings saved!", "success");
        close();
      } catch (err) {
        ctx.showError(err, "Could not save dashboard config");
        save.disabled = false;
      }
    });
    modal.append(form);
  });
}
