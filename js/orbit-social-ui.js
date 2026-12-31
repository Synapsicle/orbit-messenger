import {
  COMMUNITY_CATEGORIES,
  FEED_KINDS,
  FEED_REACTIONS,
  PROFILE_DECORATIONS,
  PROFILE_LAYOUTS,
  filterAndSortCommunities,
  formatRelativeTime
} from "./social.mjs";
import {
  followUser,
  getFollowCounts,
  getFollowerIds,
  getFollowingIds,
  isFollowingUser,
  saveProfileExtras,
  unfollowUser
} from "./social.js";
import {
  getPublicCommunity,
  listPublicCommunities,
  publishCommunity,
  unpublishCommunity
} from "./discover.js";
import {
  addPostComment,
  createFeedPost,
  deleteFeedPost,
  deletePostComment,
  listPostComments,
  listPostsByAuthors,
  listPublicPosts,
  togglePostReaction,
  updateFeedPost
} from "./feed.js";

const $ = id => document.getElementById(id);

export function initOrbitSocialUI(ctx) {
  let discoverItems = [];
  let discoverCategory = "All";
  let discoverSort = "trending";
  let discoverQuery = "";
  let discoverLoaded = false;

  let feedMode = "all"; // all | following
  let feedPosts = [];
  let feedLastDoc = null;
  let feedHasMore = false;
  let feedLoading = false;
  const feedKindLabels = Object.fromEntries(FEED_KINDS.map(k => [k.id, k.label]));

  let activeProfileUid = null;

  const avatarSrc = user =>
    user?.photoURL || ctx.fallbackAvatar(user?.displayName || user?.username || "U");

  // ===== DISCOVER =====
  function renderDiscoverCategories() {
    const bar = $("discover-categories");
    if (!bar) return;
    bar.replaceChildren();
    ["All", ...COMMUNITY_CATEGORIES].forEach(cat => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `orbit-chip${discoverCategory === cat ? " active" : ""}`;
      btn.textContent = cat;
      btn.addEventListener("click", () => {
        discoverCategory = cat;
        renderDiscoverCategories();
        renderDiscoverGrid();
      });
      bar.append(btn);
    });
  }

  function renderDiscoverGrid() {
    const grid = $("discover-grid");
    if (!grid) return;
    grid.replaceChildren();
    const myServerIds = new Set((ctx.getServers() || []).map(s => s.id));
    const filtered = filterAndSortCommunities(discoverItems, {
      search: discoverQuery,
      category: discoverCategory,
      sort: discoverSort
    });
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "orbit-empty";
      empty.textContent = discoverItems.length
        ? "No public communities match your filters yet."
        : "No public communities have been published yet. Server owners can list a community from Server Settings.";
      grid.append(empty);
      return;
    }

    filtered.forEach(item => {
      const card = document.createElement("article");
      card.className = "community-card";

      const head = document.createElement("div");
      head.className = "community-card-head";
      const icon = document.createElement("div");
      icon.className = "community-icon";
      icon.style.background = item.iconColor || "#5865f2";
      if (item.iconURL) {
        const img = document.createElement("img");
        img.src = item.iconURL;
        img.alt = "";
        icon.append(img);
      } else {
        icon.textContent = String(item.name || "C").slice(0, 2).toUpperCase();
      }
      const copy = document.createElement("div");
      copy.className = "community-card-title";
      const name = document.createElement("h3");
      name.textContent = item.name || "Community";
      const meta = document.createElement("small");
      meta.textContent = `${item.category || "General"} · ${item.memberCount || 1} member${item.memberCount === 1 ? "" : "s"}`;
      copy.append(name, meta);
      if (item.featured) {
        const badge = document.createElement("span");
        badge.className = "orbit-badge featured";
        badge.textContent = "Featured";
        head.append(icon, copy, badge);
      } else {
        head.append(icon, copy);
      }

      const desc = document.createElement("p");
      desc.className = "community-card-desc";
      desc.textContent = item.description || "A public community on Orbit.";

      const tags = document.createElement("div");
      tags.className = "community-card-tags";
      (Array.isArray(item.tags) ? item.tags : []).forEach(tag => {
        const chip = document.createElement("span");
        chip.className = "orbit-tag";
        chip.textContent = `#${tag}`;
        tags.append(chip);
      });

      const actions = document.createElement("div");
      actions.className = "community-card-actions";
      const isMember = myServerIds.has(item.serverId || item.id);
      const previewBtn = document.createElement("button");
      previewBtn.type = "button";
      previewBtn.className = "btn btn-secondary";
      previewBtn.textContent = "Preview";
      previewBtn.addEventListener("click", () => openCommunityPreview(item, isMember));

      const joinBtn = document.createElement("button");
      joinBtn.type = "button";
      joinBtn.className = isMember ? "btn btn-secondary" : "btn btn-primary";
      joinBtn.textContent = isMember ? "Open" : "Join";
      joinBtn.addEventListener("click", async () => {
        if (isMember) {
          const target = (ctx.getServers() || []).find(s => s.id === (item.serverId || item.id));
          if (target) ctx.openServer(target);
          return;
        }
        joinBtn.disabled = true;
        try {
          await ctx.joinByInviteCode(item.inviteCode);
          ctx.toast(`Joined ${item.name}!`, "success");
          renderDiscoverGrid();
        } catch (err) {
          ctx.showError(err, "Could not join community");
        } finally {
          joinBtn.disabled = false;
        }
      });
      actions.append(previewBtn, joinBtn);
      card.append(head, desc, tags, actions);
      grid.append(card);
    });
  }

  function openCommunityPreview(item, isMember) {
    ctx.openModal(item.name || "Community", `${item.category || "General"} · ${item.memberCount || 1} members`, (modal, close) => {
      const desc = document.createElement("p");
      desc.className = "muted-note";
      desc.textContent = item.description || "A public community on Orbit.";
      modal.append(desc);

      if (Array.isArray(item.tags) && item.tags.length) {
        const tags = document.createElement("div");
        tags.className = "community-card-tags";
        item.tags.forEach(t => {
          const span = document.createElement("span");
          span.className = "orbit-tag";
          span.textContent = `#${t}`;
          tags.append(span);
        });
        modal.append(tags);
      }

      const actions = document.createElement("div");
      actions.className = "modal-actions";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "btn btn-link";
      cancel.textContent = "Close";
      cancel.onclick = close;

      const primary = document.createElement("button");
      primary.type = "button";
      primary.className = "btn btn-primary";
      primary.textContent = isMember ? "Open Community" : "Join Community";
      primary.onclick = async () => {
        if (isMember) {
          const target = (ctx.getServers() || []).find(s => s.id === (item.serverId || item.id));
          if (target) ctx.openServer(target);
          close();
          return;
        }
        primary.disabled = true;
        try {
          await ctx.joinByInviteCode(item.inviteCode);
          ctx.toast(`Joined ${item.name}!`, "success");
          close();
          renderDiscoverGrid();
        } catch (err) {
          ctx.showError(err, "Could not join community");
          primary.disabled = false;
        }
      };
      actions.append(cancel, primary);
      modal.append(actions);
    });
  }

  async function loadDiscover(force = false) {
    const grid = $("discover-grid");
    if (!grid) return;
    if (discoverLoaded && !force) {
      renderDiscoverGrid();
      return;
    }
    grid.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "orbit-empty";
    loading.textContent = "Loading public communities…";
    grid.append(loading);
    try {
      discoverItems = await listPublicCommunities(60);
      discoverLoaded = true;
      renderDiscoverCategories();
      renderDiscoverGrid();
    } catch (err) {
      grid.replaceChildren();
      const empty = document.createElement("div");
      empty.className = "orbit-empty";
      empty.textContent = err?.message || "Could not load public communities.";
      grid.append(empty);
    }
  }

  async function openPublishCommunityModal(server) {
    if (!server) return;
    let existing = null;
    try {
      existing = await getPublicCommunity(server.id);
    } catch {
      existing = null;
    }
    ctx.openModal(
      existing ? "Update Discover Listing" : "Publish to Discover",
      "Only public metadata is shared in Discover. Channels, members, and private roles stay hidden.",
      (modal, close) => {
        const form = document.createElement("form");
        form.innerHTML = `
          <label>Category
            <select id="pub-cat" class="field">
              ${COMMUNITY_CATEGORIES.map(c => `<option value="${c}"${(existing?.category || "General") === c ? " selected" : ""}>${c}</option>`).join("")}
            </select>
          </label>
          <label>Public Description
            <textarea id="pub-desc" class="field" maxlength="240" rows="3" placeholder="Tell people what your community is about…"></textarea>
          </label>
          <label>Tags (comma-separated, up to 6)
            <input id="pub-tags" class="field" maxlength="120" placeholder="indie, javascript, cozy">
          </label>
        `;
        form.querySelector("#pub-desc").value = existing?.description || server.description || "";
        form.querySelector("#pub-tags").value = Array.isArray(existing?.tags) ? existing.tags.join(", ") : "";

        const actions = document.createElement("div");
        actions.className = "modal-actions";
        if (existing) {
          const removeBtn = document.createElement("button");
          removeBtn.type = "button";
          removeBtn.className = "btn btn-danger";
          removeBtn.style.marginRight = "auto";
          removeBtn.textContent = "Remove Listing";
          removeBtn.onclick = async () => {
            try {
              await unpublishCommunity(server.id);
              discoverLoaded = false;
              ctx.toast("Removed from Discover.");
              close();
            } catch (err) {
              ctx.showError(err, "Could not remove listing");
            }
          };
          actions.append(removeBtn);
        }
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "btn btn-link";
        cancel.textContent = "Cancel";
        cancel.onclick = close;
        const submit = document.createElement("button");
        submit.type = "submit";
        submit.className = "btn btn-primary";
        submit.textContent = existing ? "Save Listing" : "Publish";
        actions.append(cancel, submit);
        form.append(actions);

        form.addEventListener("submit", async e => {
          e.preventDefault();
          submit.disabled = true;
          try {
            await publishCommunity(server, {
              category: form.querySelector("#pub-cat").value,
              description: form.querySelector("#pub-desc").value,
              tags: form.querySelector("#pub-tags").value
            });
            discoverLoaded = false;
            ctx.toast("Community listed in Discover!", "success");
            close();
          } catch (err) {
            ctx.showError(err, "Could not publish community");
            submit.disabled = false;
          }
        });
        modal.append(form);
      }
    );
  }

  // ===== FEED =====
  function renderFeedPosts() {
    const list = $("feed-list");
    const moreBtn = $("feed-load-more-btn");
    if (!list) return;
    list.replaceChildren();
    moreBtn?.classList.toggle("hidden", !feedHasMore || feedMode !== "all");

    if (!feedPosts.length) {
      const empty = document.createElement("div");
      empty.className = "orbit-empty";
      empty.textContent =
        feedMode === "following"
          ? "No posts from people you follow yet. Follow creators from Discover or Profiles!"
          : "No posts yet. Share the first update with the Orbit universe!";
      list.append(empty);
      return;
    }

    const me = ctx.getCurrentUser();
    feedPosts.forEach(post => {
      const card = document.createElement("article");
      card.className = "feed-post";

      const head = document.createElement("div");
      head.className = "feed-post-head";
      const authorBtn = document.createElement("button");
      authorBtn.type = "button";
      authorBtn.className = "feed-author-btn";
      authorBtn.addEventListener("click", () => openProfileView(post.authorId));
      const img = document.createElement("img");
      img.className = "avatar sm";
      img.src = avatarSrc({ photoURL: post.authorPhotoURL, displayName: post.authorDisplayName, username: post.authorUsername });
      img.alt = "";
      const meta = document.createElement("div");
      meta.className = "feed-author-meta";
      const strong = document.createElement("strong");
      strong.textContent = post.authorDisplayName || post.authorUsername || "User";
      const sub = document.createElement("small");
      sub.textContent = `@${post.authorUsername || "user"} · ${formatRelativeTime(post.createdAt)}${post.editedAt ? " (edited)" : ""}`;
      meta.append(strong, sub);
      authorBtn.append(img, meta);

      const badges = document.createElement("div");
      badges.className = "feed-post-badges";
      if (post.kind && post.kind !== "post") {
        const badge = document.createElement("span");
        badge.className = "orbit-badge";
        badge.textContent = feedKindLabels[post.kind] || post.kind;
        badges.append(badge);
      }
      if (post.visibility === "followers") {
        const vis = document.createElement("span");
        vis.className = "orbit-badge subtle";
        vis.textContent = "Followers";
        badges.append(vis);
      }
      head.append(authorBtn, badges);
      card.append(head);

      if (post.text) {
        const body = document.createElement("div");
        body.className = "feed-post-body";
        body.append(ctx.renderMarkdown(post.text));
        card.append(body);
      }
      if (post.imageURL && /^https?:\/\//i.test(post.imageURL)) {
        const media = document.createElement("img");
        media.className = "feed-post-image";
        media.src = post.imageURL;
        media.alt = "Post media";
        media.loading = "lazy";
        media.addEventListener("click", () => ctx.openImageLightbox(post.imageURL));
        card.append(media);
      }
      if (post.mediaLink && /^https?:\/\//i.test(post.mediaLink)) {
        const link = document.createElement("a");
        link.className = "feed-media-link";
        link.href = post.mediaLink;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = post.mediaLink;
        card.append(link);
      }

      const actions = document.createElement("div");
      actions.className = "feed-post-actions";
      FEED_REACTIONS.slice(0, 4).forEach(emoji => {
        const rBtn = document.createElement("button");
        rBtn.type = "button";
        rBtn.className = "feed-action-btn";
        rBtn.textContent = emoji;
        rBtn.title = `React with ${emoji}`;
        rBtn.addEventListener("click", async () => {
          try {
            const res = await togglePostReaction(post.id, me.uid, emoji);
            ctx.toast(res.active ? `Reacted ${emoji}` : "Reaction removed.");
          } catch (err) {
            ctx.showError(err, "Could not react to post");
          }
        });
        actions.append(rBtn);
      });

      const countSpan = document.createElement("span");
      countSpan.className = "feed-counts";
      countSpan.textContent = `${post.reactionCount || 0} reactions · ${post.commentCount || 0} comments`;

      const commentToggle = document.createElement("button");
      commentToggle.type = "button";
      commentToggle.className = "btn btn-link";
      commentToggle.textContent = "Comments";

      const commentsWrap = document.createElement("div");
      commentsWrap.className = "feed-comments hidden";
      commentToggle.addEventListener("click", async () => {
        const opening = commentsWrap.classList.contains("hidden");
        commentsWrap.classList.toggle("hidden", !opening);
        if (opening) await loadAndRenderComments(post, commentsWrap);
      });

      actions.append(countSpan, commentToggle);

      if (post.authorId === me?.uid) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-link";
        editBtn.textContent = "Edit";
        editBtn.addEventListener("click", () => openEditPostModal(post));

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-link danger-text";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", () => {
          ctx.confirmAction("Delete post?", "This removes your post from the Orbit feed.", "Delete", async () => {
            await deleteFeedPost(post.id);
            feedPosts = feedPosts.filter(p => p.id !== post.id);
            renderFeedPosts();
            ctx.toast("Post deleted.");
          });
        });
        actions.append(editBtn, delBtn);
      }

      card.append(actions, commentsWrap);
      list.append(card);
    });
  }

  async function loadAndRenderComments(post, wrap) {
    wrap.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "sidebar-empty";
    loading.textContent = "Loading comments…";
    wrap.append(loading);
    try {
      const comments = await listPostComments(post.id);
      wrap.replaceChildren();
      const me = ctx.getCurrentUser();
      comments.forEach(c => {
        const row = document.createElement("div");
        row.className = "feed-comment-row";
        const body = document.createElement("div");
        body.className = "feed-comment-body";
        const who = document.createElement("strong");
        who.textContent = c.authorDisplayName || c.authorUsername || "User";
        const when = document.createElement("small");
        when.textContent = ` · ${formatRelativeTime(c.createdAt)}`;
        const text = document.createElement("p");
        text.textContent = c.text;
        body.append(who, when, text);
        row.append(body);
        if (c.authorId === me?.uid) {
          const del = document.createElement("button");
          del.type = "button";
          del.className = "reply-cancel";
          del.textContent = "✕";
          del.title = "Delete comment";
          del.onclick = async () => {
            await deletePostComment(post.id, c.id).catch(err => ctx.showError(err, "Could not delete comment"));
            await loadAndRenderComments(post, wrap);
          };
          row.append(del);
        }
        wrap.append(row);
      });

      const form = document.createElement("form");
      form.className = "feed-comment-form";
      const input = document.createElement("input");
      input.className = "field";
      input.maxLength = 600;
      input.placeholder = "Write a comment…";
      const send = document.createElement("button");
      send.type = "submit";
      send.className = "btn btn-primary";
      send.textContent = "Reply";
      form.append(input, send);
      form.addEventListener("submit", async e => {
        e.preventDefault();
        send.disabled = true;
        try {
          const profile = ctx.getProfile();
          await addPostComment(post.id, { ...profile, uid: me.uid }, input.value);
          post.commentCount = (post.commentCount || 0) + 1;
          await loadAndRenderComments(post, wrap);
        } catch (err) {
          ctx.showError(err, "Could not post comment");
        } finally {
          send.disabled = false;
        }
      });
      wrap.append(form);
    } catch (err) {
      wrap.textContent = err?.message || "Could not load comments.";
    }
  }

  function openEditPostModal(post) {
    ctx.openModal("Edit Post", "Update your post text, media, or visibility.", (modal, close) => {
      const form = document.createElement("form");
      form.innerHTML = `
        <label>Post<textarea id="edit-post-text" class="field" rows="4" maxlength="2000"></textarea></label>
        <label>Image / GIF URL<input id="edit-post-image" class="field" type="url" placeholder="https://..."></label>
        <label>External Link<input id="edit-post-link" class="field" type="url" placeholder="https://..."></label>
        <label>Visibility
          <select id="edit-post-vis" class="field">
            <option value="public"${post.visibility !== "followers" ? " selected" : ""}>Public</option>
            <option value="followers"${post.visibility === "followers" ? " selected" : ""}>Followers only</option>
          </select>
        </label>
      `;
      form.querySelector("#edit-post-text").value = post.text || "";
      form.querySelector("#edit-post-image").value = post.imageURL || "";
      form.querySelector("#edit-post-link").value = post.mediaLink || "";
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
      save.textContent = "Save";
      actions.append(cancel, save);
      form.append(actions);
      form.addEventListener("submit", async e => {
        e.preventDefault();
        save.disabled = true;
        try {
          await updateFeedPost(post.id, {
            text: form.querySelector("#edit-post-text").value,
            imageURL: form.querySelector("#edit-post-image").value,
            mediaLink: form.querySelector("#edit-post-link").value,
            visibility: form.querySelector("#edit-post-vis").value
          });
          ctx.toast("Post updated!", "success");
          close();
          await loadFeed(true);
        } catch (err) {
          ctx.showError(err, "Could not update post");
          save.disabled = false;
        }
      });
      modal.append(form);
    });
  }

  async function loadFeed(reset = false) {
    if (feedLoading) return;
    feedLoading = true;
    const list = $("feed-list");
    if (reset) {
      feedPosts = [];
      feedLastDoc = null;
      feedHasMore = false;
      if (list) list.innerHTML = '<div class="orbit-empty">Loading feed…</div>';
    }
    try {
      if (feedMode === "following") {
        const me = ctx.getCurrentUser();
        const following = await getFollowingIds(me.uid, 30);
        feedPosts = await listPostsByAuthors([me.uid, ...following]);
        feedHasMore = false;
      } else {
        const page = await listPublicPosts({ pageSize: 15, afterDoc: reset ? null : feedLastDoc });
        feedPosts = reset ? page.posts : [...feedPosts, ...page.posts];
        feedLastDoc = page.lastDoc;
        feedHasMore = page.hasMore;
      }
      renderFeedPosts();
    } catch (err) {
      if (list) list.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load feed."}</div>`;
    } finally {
      feedLoading = false;
    }
  }

  // ===== GLOBAL PROFILE 2.0 =====
  async function openProfileView(uid = ctx.getCurrentUser()?.uid) {
    if (!uid) return;
    activeProfileUid = uid;
    ctx.showPanel("profile");
    const container = $("profile-view-body");
    if (!container) return;
    container.innerHTML = '<div class="orbit-empty">Loading profile…</div>';

    const me = ctx.getCurrentUser();
    const isMe = uid === me?.uid;
    try {
      let person = isMe ? ctx.getProfile() : ctx.getUsersCache().get(uid);
      if (!person) {
        const { getPublicProfile } = await import("./users.js");
        person = await getPublicProfile(uid);
        if (person) ctx.getUsersCache().set(uid, person);
      }
      if (!person) {
        container.innerHTML = '<div class="orbit-empty">Profile not found.</div>';
        return;
      }

      const [counts, followingNow, myPosts] = await Promise.all([
        getFollowCounts(uid).catch(() => ({ following: 0, followers: 0 })),
        isMe ? Promise.resolve(false) : isFollowingUser(me.uid, uid).catch(() => false),
        listPostsByAuthors([uid], 1, 10).catch(() => [])
      ]);

      container.replaceChildren();
      const layoutClass = ["classic", "compact", "showcase"].includes(person.profileLayout)
        ? `layout-${person.profileLayout}`
        : "layout-classic";
      const wrap = document.createElement("div");
      wrap.className = `profile-page-inner ${layoutClass}`;

      const hero = document.createElement("div");
      hero.className = "profile-hero";
      if (person.backgroundURL && /^https?:\/\//i.test(person.backgroundURL)) {
        hero.style.backgroundImage = `linear-gradient(180deg, rgba(17,18,20,0.35), rgba(17,18,20,0.88)), url("${person.backgroundURL}")`;
      } else {
        hero.style.background = `linear-gradient(135deg, ${person.bannerColor || "#5865f2"}, #1e1f22)`;
      }

      const avatarWrap = document.createElement("div");
      avatarWrap.className = `profile-avatar-frame${person.decoration ? ` deco-${person.decoration}` : ""}`;
      const avatarImg = document.createElement("img");
      avatarImg.className = "avatar xl";
      avatarImg.src = avatarSrc(person);
      avatarImg.alt = "";
      avatarWrap.append(avatarImg);

      const heroMeta = document.createElement("div");
      heroMeta.className = "profile-hero-meta";
      const name = document.createElement("h2");
      name.textContent = person.displayName || person.username || "User";
      const handle = document.createElement("p");
      handle.textContent = `@${person.username || "user"} · ${counts.followers} followers · ${counts.following} following`;
      const about = document.createElement("p");
      about.className = "profile-about";
      about.textContent = person.about || "Explorer of the Orbit universe.";
      heroMeta.append(name, handle, about);

      const heroActions = document.createElement("div");
      heroActions.className = "profile-hero-actions";
      if (isMe) {
        const editExtrasBtn = document.createElement("button");
        editExtrasBtn.type = "button";
        editExtrasBtn.className = "btn btn-primary";
        editExtrasBtn.textContent = "Customize Orbit Profile";
        editExtrasBtn.addEventListener("click", () => openProfileExtrasModal(person));
        heroActions.append(editExtrasBtn);
      } else {
        let state = followingNow;
        const followBtn = document.createElement("button");
        followBtn.type = "button";
        followBtn.className = state ? "btn btn-secondary" : "btn btn-primary";
        followBtn.textContent = state ? "Following" : "Follow";
        followBtn.addEventListener("click", async () => {
          followBtn.disabled = true;
          try {
            if (state) {
              await unfollowUser(me.uid, uid);
              state = false;
              ctx.toast(`Unfollowed ${person.displayName}.`);
            } else {
              await followUser(me.uid, uid);
              state = true;
              ctx.toast(`Following ${person.displayName}!`, "success");
            }
            followBtn.className = state ? "btn btn-secondary" : "btn btn-primary";
            followBtn.textContent = state ? "Following" : "Follow";
          } catch (err) {
            ctx.showError(err, "Could not update follow");
          } finally {
            followBtn.disabled = false;
          }
        });
        heroActions.append(followBtn);
      }
      hero.append(avatarWrap, heroMeta, heroActions);
      wrap.append(hero);

      if (Array.isArray(person.interests) && person.interests.length) {
        const sec = document.createElement("section");
        sec.className = "profile-section";
        sec.innerHTML = "<h3>Interests</h3>";
        const row = document.createElement("div");
        row.className = "community-card-tags";
        person.interests.forEach(interest => {
          const chip = document.createElement("span");
          chip.className = "orbit-chip";
          chip.textContent = interest;
          row.append(chip);
        });
        sec.append(row);
        wrap.append(sec);
      }

      if (Array.isArray(person.featuredProjects) && person.featuredProjects.length) {
        const sec = document.createElement("section");
        sec.className = "profile-section";
        sec.innerHTML = "<h3>Featured Projects</h3>";
        const grid = document.createElement("div");
        grid.className = "project-grid";
        person.featuredProjects.forEach(proj => {
          const card = document.createElement("div");
          card.className = "project-card";
          const title = document.createElement("strong");
          title.textContent = proj.title;
          const desc = document.createElement("p");
          desc.textContent = proj.description || "";
          card.append(title, desc);
          if (proj.url) {
            const link = document.createElement("a");
            link.href = proj.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "View project ↗";
            card.append(link);
          }
          grid.append(card);
        });
        sec.append(grid);
        wrap.append(sec);
      }

      const activitySec = document.createElement("section");
      activitySec.className = "profile-section";
      activitySec.innerHTML = "<h3>Recent Posts</h3>";
      if (!myPosts.length) {
        const empty = document.createElement("p");
        empty.className = "muted-note";
        empty.textContent = "No public posts yet.";
        activitySec.append(empty);
      } else {
        myPosts.forEach(p => {
          const item = document.createElement("div");
          item.className = "profile-activity-item";
          const text = document.createElement("p");
          text.textContent = p.text || "(media post)";
          const time = document.createElement("small");
          time.textContent = formatRelativeTime(p.createdAt);
          item.append(text, time);
          activitySec.append(item);
        });
      }
      wrap.append(activitySec);
      container.append(wrap);
    } catch (err) {
      container.innerHTML = `<div class="orbit-empty">${err?.message || "Could not load profile."}</div>`;
    }
  }

  function openProfileExtrasModal(person) {
    ctx.openModal("Customize Orbit Profile", "Add a background, decoration ring, layout, interests, and featured projects.", (modal, close) => {
      const form = document.createElement("form");
      form.innerHTML = `
        <label>Profile Background URL (optional)
          <input id="px-bg" class="field" type="url" placeholder="https://example.com/banner.jpg">
        </label>
        <label>Avatar Decoration
          <select id="px-deco" class="field">
            ${PROFILE_DECORATIONS.map(d => `<option value="${d.id}"${(person.decoration || "") === d.id ? " selected" : ""}>${d.label}</option>`).join("")}
          </select>
        </label>
        <label>Profile Layout
          <select id="px-layout" class="field">
            ${PROFILE_LAYOUTS.map(l => `<option value="${l.id}"${(person.profileLayout || "classic") === l.id ? " selected" : ""}>${l.label}</option>`).join("")}
          </select>
        </label>
        <label>Interests (comma-separated, up to 12)
          <input id="px-interests" class="field" maxlength="240" placeholder="Gaming, Web Dev, Music, Art">
        </label>
        <label>Featured Project Title (optional)
          <input id="px-proj-title" class="field" maxlength="48" placeholder="My cool project">
        </label>
        <label>Featured Project Link (optional)
          <input id="px-proj-url" class="field" type="url" placeholder="https://...">
        </label>
      `;
      form.querySelector("#px-bg").value = person.backgroundURL || "";
      form.querySelector("#px-interests").value = Array.isArray(person.interests) ? person.interests.join(", ") : "";
      const firstProj = Array.isArray(person.featuredProjects) ? person.featuredProjects[0] : null;
      if (firstProj) {
        form.querySelector("#px-proj-title").value = firstProj.title || "";
        form.querySelector("#px-proj-url").value = firstProj.url || "";
      }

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
      save.textContent = "Save Profile";
      actions.append(cancel, save);
      form.append(actions);

      form.addEventListener("submit", async e => {
        e.preventDefault();
        save.disabled = true;
        try {
          const title = form.querySelector("#px-proj-title").value.trim();
          const url = form.querySelector("#px-proj-url").value.trim();
          const featuredProjects = title ? [{ title, description: "", url }] : [];
          const updated = await saveProfileExtras(ctx.getCurrentUser().uid, {
            backgroundURL: form.querySelector("#px-bg").value,
            decoration: form.querySelector("#px-deco").value,
            profileLayout: form.querySelector("#px-layout").value,
            interests: form.querySelector("#px-interests").value,
            featuredProjects
          });
          ctx.onProfileUpdated(updated);
          ctx.toast("Profile updated!", "success");
          close();
          openProfileView(ctx.getCurrentUser().uid);
        } catch (err) {
          ctx.showError(err, "Could not save profile");
          save.disabled = false;
        }
      });
      modal.append(form);
    });
  }

  // ===== Wire Static Controls =====
  $("discover-search-input")?.addEventListener("input", e => {
    discoverQuery = e.target.value;
    renderDiscoverGrid();
  });
  $("discover-sort-select")?.addEventListener("change", e => {
    discoverSort = e.target.value;
    renderDiscoverGrid();
  });
  $("discover-refresh-btn")?.addEventListener("click", () => loadDiscover(true));

  $("feed-mode-all")?.addEventListener("click", () => {
    feedMode = "all";
    $("feed-mode-all").classList.add("active");
    $("feed-mode-following").classList.remove("active");
    loadFeed(true);
  });
  $("feed-mode-following")?.addEventListener("click", () => {
    feedMode = "following";
    $("feed-mode-following").classList.add("active");
    $("feed-mode-all").classList.remove("active");
    loadFeed(true);
  });
  $("feed-load-more-btn")?.addEventListener("click", () => loadFeed(false));

  $("feed-composer-form")?.addEventListener("submit", async e => {
    e.preventDefault();
    const submitBtn = $("feed-submit-btn");
    submitBtn.disabled = true;
    try {
      const me = ctx.getCurrentUser();
      const profile = ctx.getProfile();
      await createFeedPost(
        { ...profile, uid: me.uid },
        {
          text: $("feed-post-text").value,
          imageURL: $("feed-post-image").value,
          mediaLink: $("feed-post-link").value,
          kind: $("feed-post-kind").value,
          visibility: $("feed-post-visibility").value
        }
      );
      $("feed-post-text").value = "";
      $("feed-post-image").value = "";
      $("feed-post-link").value = "";
      ctx.toast("Posted to Orbit Feed!", "success");
      await loadFeed(true);
    } catch (err) {
      ctx.showError(err, "Could not publish post");
    } finally {
      submitBtn.disabled = false;
    }
  });

  return {
    openDiscover() {
      ctx.showPanel("discover");
      loadDiscover(false);
    },
    openFeed() {
      ctx.showPanel("feed");
      loadFeed(true);
    },
    openProfile: openProfileView,
    openPublishCommunityModal,
    refreshFollowIds: () => ({
      getFollowingIds,
      getFollowerIds
    })
  };
}
