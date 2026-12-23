import { auth, db, isFirebaseConfigured, persistenceReady } from "./firebase.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  ensureUserProfile,
  updateProfile,
  searchUsers,
  listRecentUsers,
  setPresence,
  heartbeatPresence,
  effectiveStatus,
  statusLabel,
  fallbackAvatar
} from "./users.js";
import {
  subscribeMyServers,
  subscribeChannels,
  createServer,
  updateServer,
  deleteServer,
  createChannel,
  updateChannel,
  deleteChannel,
  regenerateInviteCode,
  joinServerByCode,
  leaveServer,
  updateMemberRole,
  kickMember,
  joinVoiceChannel,
  updateVoiceState,
  leaveVoiceChannel,
  serverMonogram,
  randomServerColor
} from "./servers.js";
import {
  subscribeConversations,
  subscribeMessages,
  subscribePinnedMessages,
  openDirectConversation,
  sendMessage,
  editMessage,
  deleteMessage,
  toggleReaction,
  togglePinMessage,
  setTyping,
  subscribeTyping,
  markConversationRead,
  createGroupConversation
} from "./messages.js";
import { getUsersByIds, changeGroupMembers, leaveGroup, renameGroup } from "./groups.js";
import {
  startCall,
  watchIncomingCalls,
  acceptCall,
  declineCall,
  endCall,
  toggleMic,
  toggleCamera,
  configureTurnServers
} from "./calls.js";
import { renderMarkdown, validateImageUrl } from "./markdown.js";

// Optional TURN servers can be attached via window.ORBIT_TURN_SERVERS before module load.
configureTurnServers(window.ORBIT_TURN_SERVERS || []);

const $ = id => document.getElementById(id);

const QUICK_EMOJIS = [
  "👍", "❤️", "😂", "🔥", "🎉", "👀", "😮", "😢",
  "🙏", "💯", "✨", "🚀", "😎", "🤔", "👏", "💀",
  "🥳", "😍", "😅", "🤯", "🤝", "⚡", "🎮", "🎵"
];

// Global state
let currentUser = null;
let profile = null;
let servers = [];
let channels = [];
let conversations = [];
let usersCache = new Map();

// Active view: { mode: "home" } | { mode: "dm", conversationId } | { mode: "server", serverId, channelId }
let viewMode = "home";
let activeServer = null;
let activeChannel = null;
let activeConversation = null;
let selectedPeer = null;

// Voice state
let connectedVoice = null; // { serverId, serverName, channelId, channelName }
let isLocalMuted = false;
let isLocalDeafened = false;

// Messaging state
let currentMessages = [];
let messageSearchQuery = "";
let replyToMessage = null;
let pendingImageURL = "";
let editingMessageId = null;
let memberListOpen = true;
let activeIncomingCall = null;
let emojiPickerContext = null; // { mode: "composer" } | { mode: "reaction", messageId }

// Unsubscribers & timers
let serversUnsub = null;
let channelsUnsub = null;
let conversationUnsub = null;
let messageUnsub = null;
let pinsUnsub = null;
let typingUnsub = null;
let incomingUnsub = null;
let searchTimer = null;
let typingTimer = null;
let heartbeatTimer = null;

const avatar = user => user?.photoURL || fallbackAvatar(user?.displayName || user?.username || "U");

function activeTarget() {
  if (viewMode === "server" && activeServer && activeChannel && activeChannel.type === "text") {
    return { kind: "channel", serverId: activeServer.id, id: activeChannel.id };
  }
  if (viewMode === "dm" && activeConversation) {
    return { kind: "dm", id: activeConversation.id };
  }
  return null;
}

function myRoleInServer(server = activeServer) {
  if (!server || !currentUser) return "member";
  if (server.ownerId === currentUser.uid) return "owner";
  return server.roles?.[currentUser.uid] || "member";
}

function isServerMod(server = activeServer) {
  const role = myRoleInServer(server);
  return role === "owner" || role === "admin";
}

function toast(message, type = "info") {
  const node = document.createElement("div");
  node.className = `toast${type === "error" ? " error" : type === "success" ? " success" : ""}`;
  node.textContent = message;
  $("toast-region").append(node);
  setTimeout(() => node.remove(), 4200);
}

function showError(error, prefix = "Something went wrong") {
  console.error(prefix + ":", error);
  toast(`${prefix}: ${error?.message || error}`, "error");
}

function formatTime(timestamp) {
  if (!timestamp?.toDate) return "just now";
  const date = timestamp.toDate();
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatMessageHeaderTime(timestamp) {
  if (!timestamp?.toDate) return "just now";
  const date = timestamp.toDate();
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const timeStr = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Today at ${timeStr}`;
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday at ${timeStr}`;
  return `${date.toLocaleDateString()} ${timeStr}`;
}

function formatDayDivider(timestamp) {
  if (!timestamp?.toDate) return "Today";
  return timestamp.toDate().toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric"
  });
}

function closePopovers() {
  $("server-dropdown").classList.add("hidden");
  $("server-menu-btn").setAttribute("aria-expanded", "false");
  $("status-popover").classList.add("hidden");
  $("emoji-popover").classList.add("hidden");
  $("pins-popover").classList.add("hidden");
}

function setMobileNav(open) {
  $("app").classList.toggle("mobile-nav-open", !!open);
  $("mobile-backdrop").classList.toggle("hidden", !open);
}

function openModal(title, description, contentBuilder) {
  closePopovers();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  const modal = document.createElement("div");
  modal.className = "modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  if (title) {
    const h = document.createElement("h2");
    h.textContent = title;
    modal.append(h);
  }
  if (description) {
    const p = document.createElement("p");
    p.textContent = description;
    modal.append(p);
  }
  backdrop.append(modal);
  $("modal-root").replaceChildren(backdrop);
  const close = () => $("modal-root").replaceChildren();
  backdrop.addEventListener("click", event => {
    if (event.target === backdrop) close();
  });
  const onKey = event => {
    if (event.key === "Escape") {
      close();
      document.removeEventListener("keydown", onKey);
    }
  };
  document.addEventListener("keydown", onKey);
  contentBuilder(modal, () => {
    document.removeEventListener("keydown", onKey);
    close();
  });
  return close;
}

// ===== Rendering: Profile / User Panel =====
function renderMyPanel() {
  if (!profile) return;
  $("my-name").textContent = profile.displayName || profile.username;
  $("my-handle").textContent = profile.statusText || `@${profile.username}`;
  $("my-avatar").src = avatar(profile);
  const st = profile.status || "online";
  $("my-status-dot").className = `status-dot ${st}`;
}

function renderVoiceConnectedStrip() {
  const panel = $("voice-connected-panel");
  if (!connectedVoice) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");
  $("voice-connected-room").textContent = `${connectedVoice.channelName} / ${connectedVoice.serverName}`;
}

// ===== Rendering: Server Rail =====
function renderServerRail() {
  const homeBtn = $("home-server-btn");
  homeBtn.classList.toggle("active", viewMode === "home" || viewMode === "dm");

  const totalUnread = conversations.reduce(
    (sum, c) => sum + (c.unreadCounts?.[currentUser?.uid] || 0),
    0
  );
  const badge = $("home-unread-badge");
  badge.classList.toggle("hidden", totalUnread <= 0);
  badge.textContent = totalUnread > 99 ? "99+" : String(totalUnread);

  const list = $("server-list");
  list.replaceChildren();
  servers.forEach(server => {
    const btn = document.createElement("button");
    btn.className = `rail-item${viewMode === "server" && activeServer?.id === server.id ? " active" : ""}`;
    btn.dataset.tooltip = server.name;
    btn.setAttribute("aria-label", server.name);

    const pill = document.createElement("span");
    pill.className = "rail-pill";

    const icon = document.createElement("span");
    icon.className = "rail-icon";
    if (server.iconURL) {
      const img = document.createElement("img");
      img.src = server.iconURL;
      img.alt = "";
      icon.append(img);
    } else {
      icon.style.background = server.iconColor || "#5865f2";
      icon.textContent = serverMonogram(server.name);
    }

    btn.append(pill, icon);
    btn.addEventListener("click", () => {
      openServer(server);
      setMobileNav(false);
    });
    list.append(btn);
  });
}

// ===== Rendering: Conversations (DMs & Group DMs) =====
function renderConversationList() {
  const list = $("conversation-list");
  list.replaceChildren();
  if (!conversations.length) {
    list.innerHTML = '<div class="sidebar-empty">No conversations yet. Search for someone in Friends &amp; People.</div>';
    return;
  }

  conversations.forEach(conv => {
    const isGroup = conv.type === "group";
    const peerId = !isGroup ? conv.participantIds.find(id => id !== currentUser.uid) : null;
    const person = peerId ? usersCache.get(peerId) : null;
    const name = isGroup ? conv.name : (person?.displayName || person?.username || "Direct message");
    const unread = conv.unreadCounts?.[currentUser.uid] || 0;

    const btn = document.createElement("button");
    btn.className = `dm-item${viewMode === "dm" && activeConversation?.id === conv.id ? " active" : ""}${unread > 0 ? " unread" : ""}`;

    const wrap = document.createElement("div");
    wrap.className = "avatar-status-wrap";
    const img = document.createElement("img");
    img.className = "avatar sm";
    img.src = isGroup ? fallbackAvatar(conv.name || "G", "#5865f2") : avatar(person);
    img.alt = "";
    wrap.append(img);
    if (!isGroup) {
      const dot = document.createElement("span");
      dot.className = `status-dot ${effectiveStatus(person)}`;
      wrap.append(dot);
    }

    const copy = document.createElement("div");
    copy.className = "dm-copy";
    const strong = document.createElement("strong");
    strong.textContent = name;
    const small = document.createElement("small");
    small.textContent =
      isGroup
        ? `${conv.participantIds.length} Members`
        : person?.statusText || conv.lastMessage || "Say hello";
    copy.append(strong, small);

    btn.append(wrap, copy);
    if (unread > 0) {
      const pill = document.createElement("span");
      pill.className = "unread-pill";
      pill.textContent = unread > 99 ? "99+" : String(unread);
      btn.append(pill);
    }
    btn.addEventListener("click", () => {
      openConversation(conv);
      setMobileNav(false);
    });
    list.append(btn);
  });
}

// ===== Rendering: Server Channels =====
function renderChannels() {
  const textList = $("text-channel-list");
  const voiceList = $("voice-channel-list");
  textList.replaceChildren();
  voiceList.replaceChildren();

  const canManage = isServerMod(activeServer);
  $("add-text-channel-btn").classList.toggle("hidden", !canManage);
  $("add-voice-channel-btn").classList.toggle("hidden", !canManage);
  $("menu-create-channel-btn").classList.toggle("hidden", !canManage);
  $("menu-server-settings-btn").classList.toggle("hidden", !canManage);
  $("menu-leave-server-btn").classList.toggle("hidden", activeServer?.ownerId === currentUser?.uid);
  $("menu-delete-server-btn").classList.toggle("hidden", activeServer?.ownerId !== currentUser?.uid);

  const hashSvg =
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>';
  const voiceSvg =
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';

  channels.forEach(ch => {
    const isVoice = ch.type === "voice";
    const row = document.createElement("button");
    row.className = `channel-item${viewMode === "server" && activeChannel?.id === ch.id ? " active" : ""}`;

    const icon = document.createElement("span");
    icon.className = "ch-icon";
    icon.innerHTML = isVoice ? voiceSvg : hashSvg;

    const name = document.createElement("span");
    name.className = "ch-name";
    name.textContent = ch.name;

    row.append(icon, name);

    if (canManage) {
      const actions = document.createElement("span");
      actions.className = "ch-actions";
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "ch-action-btn";
      editBtn.title = "Edit Channel";
      editBtn.textContent = "⚙";
      editBtn.addEventListener("click", e => {
        e.stopPropagation();
        openEditChannelModal(ch);
      });
      actions.append(editBtn);
      row.append(actions);
    }

    row.addEventListener("click", () => {
      if (isVoice) {
        toggleJoinVoiceChannel(ch);
      } else {
        selectTextChannel(ch);
      }
      setMobileNav(false);
    });

    if (isVoice) {
      voiceList.append(row);
      const occupants = Object.entries(ch.activeVoiceUsers || {});
      if (occupants.length) {
        const occWrap = document.createElement("div");
        occWrap.className = "voice-occupants";
        occupants.forEach(([uid, info]) => {
          const item = document.createElement("div");
          item.className = "voice-occupant";
          const img = document.createElement("img");
          img.className = "avatar";
          img.src = info.photoURL || fallbackAvatar(info.displayName || "U");
          img.alt = "";
          const label = document.createElement("span");
          label.className = "voice-occupant-name";
          label.textContent = info.displayName || "User";
          item.append(img, label);
          if (info.muted) {
            const muteTag = document.createElement("span");
            muteTag.textContent = "🔇";
            muteTag.style.fontSize = "11px";
            item.append(muteTag);
          }
          occWrap.append(item);
        });
        voiceList.append(occWrap);
      }
    } else {
      textList.append(row);
    }
  });

  if (!textList.children.length) {
    textList.innerHTML = '<div class="sidebar-empty">No text channels yet.</div>';
  }
  if (!voiceList.children.length) {
    voiceList.innerHTML = '<div class="sidebar-empty">No voice channels yet.</div>';
  }
}

// ===== Rendering: Right Member Sidebar =====
async function renderMemberList() {
  const sidebar = $("member-sidebar");
  const container = $("member-list");

  const shouldShow =
    memberListOpen &&
    ((viewMode === "server" && activeServer) ||
      (viewMode === "dm" && activeConversation?.type === "group"));

  sidebar.classList.toggle("hidden", !shouldShow);
  $("members-toggle-btn").classList.toggle("active", shouldShow);
  if (!shouldShow) return;

  const ids =
    viewMode === "server"
      ? activeServer.memberIds || []
      : activeConversation.participantIds || [];

  const members = await getUsersByIds(ids, usersCache);
  container.replaceChildren();

  const buckets = {
    owner: [],
    admin: [],
    online: [],
    offline: []
  };

  const ownerId = viewMode === "server" ? activeServer.ownerId : activeConversation.ownerId;
  const roles = viewMode === "server" ? activeServer.roles || {} : {};

  members.forEach(m => {
    const status = effectiveStatus(m);
    const role = m.uid === ownerId ? "owner" : roles[m.uid] || "member";
    m._role = role;
    m._status = status;
    if (status === "offline") {
      buckets.offline.push(m);
    } else if (role === "owner") {
      buckets.owner.push(m);
    } else if (role === "admin") {
      buckets.admin.push(m);
    } else {
      buckets.online.push(m);
    }
  });

  const sections = [
    ["Owner", buckets.owner],
    ["Admins", buckets.admin],
    ["Online", buckets.online],
    ["Offline", buckets.offline]
  ];

  sections.forEach(([label, items]) => {
    if (!items.length) return;
    items.sort((a, b) => (a.displayName || "").localeCompare(b.displayName || ""));
    const header = document.createElement("div");
    header.className = "member-group-title";
    header.textContent = `${label} — ${items.length}`;
    container.append(header);

    items.forEach(member => {
      const row = document.createElement("button");
      row.className = `member-row${member._status === "offline" ? " offline" : ""}`;

      const wrap = document.createElement("div");
      wrap.className = "avatar-status-wrap";
      const img = document.createElement("img");
      img.className = "avatar sm";
      img.src = avatar(member);
      img.alt = "";
      const dot = document.createElement("span");
      dot.className = `status-dot ${member._status}`;
      wrap.append(img, dot);

      const meta = document.createElement("div");
      meta.className = "member-meta";
      const nameEl = document.createElement("strong");
      if (member._role === "owner") nameEl.className = "role-owner";
      else if (member._role === "admin") nameEl.className = "role-admin";
      nameEl.textContent = member.displayName || member.username;
      if (member._role === "owner") {
        const crown = document.createElement("span");
        crown.className = "crown-tag";
        crown.textContent = "♛";
        crown.title = "Owner";
        nameEl.append(crown);
      }

      const sub = document.createElement("small");
      sub.textContent = member.statusText || `@${member.username}`;
      meta.append(nameEl, sub);

      row.append(wrap, meta);
      row.addEventListener("click", () => openUserProfileCard(member));
      container.append(row);
    });
  });

  if (viewMode === "dm" && activeConversation?.type === "group") {
    const actionsWrap = document.createElement("div");
    actionsWrap.style.padding = "12px 8px";
    actionsWrap.style.display = "grid";
    actionsWrap.style.gap = "6px";

    if (activeConversation.ownerId === currentUser.uid) {
      const addBtn = document.createElement("button");
      addBtn.className = "btn btn-secondary";
      addBtn.textContent = "Add People";
      addBtn.addEventListener("click", () => openAddGroupMembersModal());
      actionsWrap.append(addBtn);

      const renameBtn = document.createElement("button");
      renameBtn.className = "btn btn-secondary";
      renameBtn.textContent = "Rename Group";
      renameBtn.addEventListener("click", () => openRenameGroupModal());
      actionsWrap.append(renameBtn);
    }

    if (activeConversation.ownerId !== currentUser.uid) {
      const leaveBtn = document.createElement("button");
      leaveBtn.className = "btn btn-danger";
      leaveBtn.textContent = "Leave Group";
      leaveBtn.addEventListener("click", async () => {
        try {
          await leaveGroup(activeConversation, currentUser.uid);
          toast("You left the group.");
          openHome();
        } catch (err) {
          showError(err, "Could not leave group");
        }
      });
      actionsWrap.append(leaveBtn);
    }

    container.append(actionsWrap);
  }
}

// ===== Rendering: Messages (Discord Grouped Stream) =====
function renderMessages() {
  const container = $("messages");
  const stickToBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight < 120;

  container.replaceChildren();

  const headerTitle =
    viewMode === "server" && activeChannel
      ? `# ${activeChannel.name}`
      : viewMode === "dm" && activeConversation
      ? activeConversation.type === "group"
        ? activeConversation.name
        : `@${selectedPeer?.displayName || selectedPeer?.username || "User"}`
      : "Orbit";

  const welcome = document.createElement("div");
  welcome.className = "channel-welcome";
  const badge = document.createElement("div");
  badge.className = "channel-welcome-badge";
  badge.textContent =
    viewMode === "server" ? "#" : activeConversation?.type === "group" ? "G" : "@";
  const h2 = document.createElement("h2");
  h2.textContent =
    viewMode === "server" && activeChannel
      ? `Welcome to #${activeChannel.name}!`
      : headerTitle;
  const p = document.createElement("p");
  p.textContent =
    viewMode === "server" && activeChannel
      ? activeChannel.topic || `This is the start of the #${activeChannel.name} channel.`
      : activeConversation?.type === "group"
      ? `This is the beginning of the ${activeConversation.name} group conversation.`
      : `This is the beginning of your direct message history with ${selectedPeer?.displayName || "this user"}.`;
  welcome.append(badge, h2, p);
  container.append(welcome);

  const q = messageSearchQuery.trim().toLowerCase();
  const visible = q
    ? currentMessages.filter(
        m =>
          (m.text || "").toLowerCase().includes(q) ||
          (m.senderDisplayName || "").toLowerCase().includes(q) ||
          (m.senderUsername || "").toLowerCase().includes(q)
      )
    : currentMessages;

  if (q && !visible.length) {
    const empty = document.createElement("div");
    empty.className = "sidebar-empty";
    empty.style.padding = "20px";
    empty.textContent = `No messages matching "${messageSearchQuery}".`;
    container.append(empty);
    return;
  }

  let prevMsg = null;
  let prevDay = "";

  visible.forEach(msg => {
    const dayStr = formatDayDivider(msg.createdAt);
    if (dayStr !== prevDay) {
      const divider = document.createElement("div");
      divider.className = "day-divider";
      divider.textContent = dayStr;
      container.append(divider);
      prevDay = dayStr;
      prevMsg = null;
    }

    const prevMs = prevMsg?.createdAt?.toMillis ? prevMsg.createdAt.toMillis() : 0;
    const curMs = msg.createdAt?.toMillis ? msg.createdAt.toMillis() : Date.now();
    const isGrouped =
      !msg.replyTo &&
      prevMsg &&
      prevMsg.senderId === msg.senderId &&
      curMs - prevMs < 5 * 60 * 1000;

    const row = document.createElement("div");
    row.className = `msg-row${isGrouped ? " grouped" : ""}${msg.pinned ? " pinned-highlight" : ""}`;
    row.dataset.id = msg.id;

    const gutter = document.createElement("div");
    gutter.className = "msg-gutter";
    if (isGrouped) {
      const t = document.createElement("span");
      t.className = "msg-compact-time";
      t.textContent = formatTime(msg.createdAt);
      gutter.append(t);
    } else {
      const img = document.createElement("img");
      img.className = "avatar";
      const cached = usersCache.get(msg.senderId);
      img.src = msg.senderPhotoURL || avatar(cached || { displayName: msg.senderDisplayName });
      img.alt = "";
      img.addEventListener("click", async () => {
        const list = await getUsersByIds([msg.senderId], usersCache);
        if (list[0]) openUserProfileCard(list[0]);
      });
      gutter.append(img);
    }

    const bodyCol = document.createElement("div");
    bodyCol.className = "msg-body-col";

    if (msg.replyTo) {
      const ref = document.createElement("div");
      ref.className = "msg-reply-ref";
      const authSpan = document.createElement("span");
      authSpan.className = "msg-reply-author";
      authSpan.textContent = `@${msg.replyTo.senderDisplayName || "User"}`;
      const snippet = document.createElement("span");
      snippet.textContent = msg.replyTo.text || "Message";
      ref.append(authSpan, snippet);
      bodyCol.append(ref);
    }

    if (!isGrouped) {
      const header = document.createElement("div");
      header.className = "msg-header";
      const author = document.createElement("span");
      author.className = "msg-author";
      if (viewMode === "server" && activeServer) {
        const r =
          msg.senderId === activeServer.ownerId
            ? "owner"
            : activeServer.roles?.[msg.senderId] || "member";
        if (r === "owner") author.classList.add("role-owner");
        else if (r === "admin") author.classList.add("role-admin");
      }
      author.textContent = msg.senderDisplayName || msg.senderUsername || "User";
      author.addEventListener("click", async () => {
        const list = await getUsersByIds([msg.senderId], usersCache);
        if (list[0]) openUserProfileCard(list[0]);
      });

      const time = document.createElement("span");
      time.className = "msg-time";
      time.textContent = formatMessageHeaderTime(msg.createdAt);
      header.append(author, time);
      bodyCol.append(header);
    }

    if (editingMessageId === msg.id) {
      const editBox = document.createElement("div");
      editBox.className = "msg-edit-box";
      const textarea = document.createElement("textarea");
      textarea.className = "msg-edit-input";
      textarea.rows = 2;
      textarea.value = msg.text || "";
      textarea.addEventListener("keydown", async e => {
        if (e.key === "Escape") {
          editingMessageId = null;
          renderMessages();
        } else if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const target = activeTarget();
          if (!target) return;
          try {
            await editMessage(target, msg.id, textarea.value);
            editingMessageId = null;
          } catch (err) {
            showError(err, "Could not edit message");
          }
        }
      });
      const hint = document.createElement("div");
      hint.className = "msg-edit-hint";
      hint.textContent = "Escape to cancel · Enter to save";
      editBox.append(textarea, hint);
      bodyCol.append(editBox);
      setTimeout(() => textarea.focus(), 0);
    } else {
      if (msg.text) {
        const textEl = document.createElement("div");
        textEl.className = "msg-text";
        textEl.append(renderMarkdown(msg.text));
        if (msg.editedAt) {
          const ed = document.createElement("span");
          ed.className = "msg-edited";
          ed.textContent = "(edited)";
          textEl.append(ed);
        }
        bodyCol.append(textEl);
      }
      if (msg.imageURL && /^https?:\/\//i.test(msg.imageURL)) {
        const img = document.createElement("img");
        img.className = "msg-image";
        img.src = msg.imageURL;
        img.alt = "Attached image";
        img.loading = "lazy";
        img.addEventListener("click", () => window.open(msg.imageURL, "_blank", "noopener,noreferrer"));
        bodyCol.append(img);
      }
    }

    // Reactions
    const reactionEntries = Object.entries(msg.reactions || {}).filter(
      ([, uids]) => Array.isArray(uids) && uids.length > 0
    );
    if (reactionEntries.length) {
      const reactWrap = document.createElement("div");
      reactWrap.className = "msg-reactions";
      reactionEntries.forEach(([emoji, uids]) => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = `reaction-pill${uids.includes(currentUser.uid) ? " active" : ""}`;
        pill.textContent = emoji;
        const count = document.createElement("span");
        count.textContent = String(uids.length);
        pill.append(count);
        pill.addEventListener("click", async () => {
          const target = activeTarget();
          if (!target) return;
          try {
            await toggleReaction(target, msg.id, emoji, currentUser.uid);
          } catch (err) {
            showError(err, "Reaction failed");
          }
        });
        reactWrap.append(pill);
      });
      bodyCol.append(reactWrap);
    }

    // Hover action toolbar
    const actions = document.createElement("div");
    actions.className = "msg-actions";
    const mkBtn = (label, title, onClick, isDanger = false) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `msg-action-btn${isDanger ? " danger" : ""}`;
      b.title = title;
      b.textContent = label;
      b.addEventListener("click", onClick);
      return b;
    };

    actions.append(
      mkBtn("😊", "Add Reaction", e => {
        e.stopPropagation();
        openEmojiPopover(e.currentTarget, { mode: "reaction", messageId: msg.id });
      }),
      mkBtn("↩", "Reply", () => {
        replyToMessage = msg;
        renderReplyBanner();
        $("message-input").focus();
      }),
      mkBtn(msg.pinned ? "📍" : "📌", msg.pinned ? "Unpin Message" : "Pin Message", async () => {
        const target = activeTarget();
        if (!target) return;
        try {
          await togglePinMessage(target, msg.id, !msg.pinned);
          toast(msg.pinned ? "Message unpinned." : "Message pinned.");
        } catch (err) {
          showError(err, "Could not update pin");
        }
      })
    );

    const canEdit = msg.senderId === currentUser.uid;
    const canDelete =
      canEdit || (viewMode === "server" && isServerMod(activeServer));

    if (canEdit) {
      actions.append(
        mkBtn("✎", "Edit Message", () => {
          editingMessageId = msg.id;
          renderMessages();
        })
      );
    }
    if (canDelete) {
      actions.append(
        mkBtn(
          "🗑",
          "Delete Message",
          async () => {
            const target = activeTarget();
            if (!target) return;
            try {
              await deleteMessage(target, msg.id);
            } catch (err) {
              showError(err, "Could not delete message");
            }
          },
          true
        )
      );
    }

    row.append(gutter, bodyCol, actions);
    container.append(row);
    prevMsg = msg;
  });

  if (stickToBottom || !q) {
    container.scrollTop = container.scrollHeight;
  }
}

function renderReplyBanner() {
  const banner = $("reply-banner");
  if (!replyToMessage) {
    banner.classList.add("hidden");
    return;
  }
  banner.classList.remove("hidden");
  $("reply-banner-text").textContent = `Replying to ${replyToMessage.senderDisplayName || "User"}: "${String(replyToMessage.text || "Attachment").slice(0, 60)}"`;
}

function renderAttachPreview() {
  const wrap = $("attach-preview");
  if (!pendingImageURL) {
    wrap.classList.add("hidden");
    return;
  }
  wrap.classList.remove("hidden");
  $("attach-preview-text").textContent = `Image attached: ${pendingImageURL.slice(0, 64)}`;
}

// ===== Navigation & Subscriptions =====
function teardownChatListeners() {
  if (messageUnsub) { messageUnsub(); messageUnsub = null; }
  if (pinsUnsub) { pinsUnsub(); pinsUnsub = null; }
  if (typingUnsub) { typingUnsub(); typingUnsub = null; }
  currentMessages = [];
  replyToMessage = null;
  pendingImageURL = "";
  editingMessageId = null;
  messageSearchQuery = "";
  $("channel-search-input").value = "";
  $("typing-bar").textContent = "";
  renderReplyBanner();
  renderAttachPreview();
}

function attachChatListeners(target) {
  teardownChatListeners();
  messageUnsub = subscribeMessages(
    target,
    items => {
      currentMessages = items;
      renderMessages();
    },
    err => showError(err, "Could not load messages")
  );
  pinsUnsub = subscribePinnedMessages(
    target,
    items => renderPinsList(items),
    () => renderPinsList([])
  );
  typingUnsub = subscribeTyping(target, currentUser.uid, users => {
    if (!users.length) {
      $("typing-bar").textContent = "";
    } else if (users.length === 1) {
      $("typing-bar").textContent = `${users[0].displayName} is typing…`;
    } else {
      $("typing-bar").textContent = `${users.map(u => u.displayName).slice(0, 2).join(", ")} are typing…`;
    }
  });
}

function openHome() {
  viewMode = "home";
  activeServer = null;
  activeChannel = null;
  activeConversation = null;
  selectedPeer = null;
  if (channelsUnsub) { channelsUnsub(); channelsUnsub = null; }
  teardownChatListeners();
  closePopovers();

  $("dm-sidebar-header").classList.remove("hidden");
  $("server-sidebar-header").classList.add("hidden");
  $("dm-nav-content").classList.remove("hidden");
  $("server-nav-content").classList.add("hidden");
  $("nav-friends-btn").classList.add("active");

  $("welcome-panel").classList.remove("hidden");
  $("chat-panel").classList.add("hidden");
  $("call-actions").classList.add("hidden");
  $("pinned-btn").classList.add("hidden");
  $("members-toggle-btn").classList.add("hidden");
  $("channel-search-wrap").classList.add("hidden");

  $("stage-icon").textContent = "👥";
  $("chat-title").textContent = "Friends & People";
  $("chat-subtitle").textContent = "Find someone to message, or create a server to hang out.";

  renderServerRail();
  renderConversationList();
  renderMemberList();
}

async function openConversation(conv) {
  viewMode = "dm";
  activeServer = null;
  activeChannel = null;
  activeConversation = conv;
  selectedPeer = null;
  if (channelsUnsub) { channelsUnsub(); channelsUnsub = null; }
  closePopovers();

  $("dm-sidebar-header").classList.remove("hidden");
  $("server-sidebar-header").classList.add("hidden");
  $("dm-nav-content").classList.remove("hidden");
  $("server-nav-content").classList.add("hidden");
  $("nav-friends-btn").classList.remove("active");

  const isGroup = conv.type === "group";
  if (!isGroup) {
    const peerId = conv.participantIds.find(id => id !== currentUser.uid);
    const list = await getUsersByIds([peerId], usersCache);
    selectedPeer = list[0];
  }

  $("welcome-panel").classList.add("hidden");
  $("chat-panel").classList.remove("hidden");
  $("call-actions").classList.toggle("hidden", isGroup);
  $("pinned-btn").classList.remove("hidden");
  $("members-toggle-btn").classList.toggle("hidden", !isGroup);
  $("channel-search-wrap").classList.remove("hidden");

  $("stage-icon").textContent = isGroup ? "G" : "@";
  $("chat-title").textContent = isGroup
    ? conv.name
    : selectedPeer?.displayName || selectedPeer?.username || "Direct Message";
  $("chat-subtitle").textContent = isGroup
    ? `${conv.participantIds.length} members`
    : selectedPeer?.statusText || `@${selectedPeer?.username || "user"}`;
  $("message-input").placeholder = `Message ${isGroup ? conv.name : `@${selectedPeer?.username || "user"}`}`;

  attachChatListeners({ kind: "dm", id: conv.id });
  markConversationRead(conv.id, currentUser.uid).catch(() => {});

  renderServerRail();
  renderConversationList();
  renderMemberList();
}

function openServer(server) {
  viewMode = "server";
  activeServer = server;
  activeConversation = null;
  selectedPeer = null;
  closePopovers();

  $("dm-sidebar-header").classList.add("hidden");
  $("server-sidebar-header").classList.remove("hidden");
  $("dm-nav-content").classList.add("hidden");
  $("server-nav-content").classList.remove("hidden");
  $("active-server-name").textContent = server.name;

  if (channelsUnsub) channelsUnsub();
  channelsUnsub = subscribeChannels(
    server.id,
    items => {
      channels = items;
      renderChannels();
      if (activeChannel) {
        const refreshed = channels.find(c => c.id === activeChannel.id);
        if (refreshed) {
          activeChannel = refreshed;
          $("chat-title").textContent = refreshed.name;
          $("chat-subtitle").textContent = refreshed.topic || "";
          return;
        }
      }
      const firstText =
        channels.find(c => c.id === server.defaultChannelId && c.type === "text") ||
        channels.find(c => c.type === "text");
      if (firstText) selectTextChannel(firstText);
    },
    err => showError(err, "Could not load channels")
  );

  renderServerRail();
  renderMemberList();
}

function selectTextChannel(channel) {
  activeChannel = channel;
  $("welcome-panel").classList.add("hidden");
  $("chat-panel").classList.remove("hidden");
  $("call-actions").classList.add("hidden");
  $("pinned-btn").classList.remove("hidden");
  $("members-toggle-btn").classList.remove("hidden");
  $("channel-search-wrap").classList.remove("hidden");

  $("stage-icon").textContent = "#";
  $("chat-title").textContent = channel.name;
  $("chat-subtitle").textContent = channel.topic || `Welcome to #${channel.name}`;
  $("message-input").placeholder = `Message #${channel.name}`;

  attachChatListeners({ kind: "channel", serverId: activeServer.id, id: channel.id });
  renderChannels();
  renderMemberList();
}

async function toggleJoinVoiceChannel(channel) {
  if (!activeServer || !profile) return;
  if (connectedVoice && connectedVoice.channelId === channel.id) {
    return;
  }
  try {
    if (connectedVoice) {
      await leaveVoiceChannel(connectedVoice.serverId, connectedVoice.channelId, currentUser.uid).catch(() => {});
    }
    await joinVoiceChannel(activeServer.id, channel.id, { ...profile, uid: currentUser.uid }, isLocalMuted);
    connectedVoice = {
      serverId: activeServer.id,
      serverName: activeServer.name,
      channelId: channel.id,
      channelName: channel.name
    };
    renderVoiceConnectedStrip();
    toast(`Joined voice channel ${channel.name}`, "success");
  } catch (err) {
    showError(err, "Could not join voice channel");
  }
}

// ===== Popovers =====
function renderPinsList(items) {
  const list = $("pins-list");
  list.replaceChildren();
  if (!items.length) {
    list.innerHTML = '<div class="sidebar-empty">No pinned messages in this channel yet.</div>';
    return;
  }
  items.forEach(msg => {
    const card = document.createElement("div");
    card.className = "pin-card";
    const head = document.createElement("div");
    head.className = "pin-card-head";
    const who = document.createElement("strong");
    who.textContent = msg.senderDisplayName || msg.senderUsername || "User";
    const unpin = document.createElement("button");
    unpin.className = "reply-cancel";
    unpin.textContent = "Unpin";
    unpin.addEventListener("click", async () => {
      const target = activeTarget();
      if (target) await togglePinMessage(target, msg.id, false).catch(() => {});
    });
    head.append(who, unpin);

    const body = document.createElement("div");
    body.className = "msg-text";
    body.append(renderMarkdown(msg.text || ""));
    card.append(head, body);
    list.append(card);
  });
}

function openEmojiPopover(anchorEl, context) {
  emojiPickerContext = context;
  const pop = $("emoji-popover");
  if (!pop.children.length) {
    QUICK_EMOJIS.forEach(emoji => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "emoji-btn";
      btn.textContent = emoji;
      btn.addEventListener("click", async () => {
        pop.classList.add("hidden");
        if (emojiPickerContext?.mode === "composer") {
          const input = $("message-input");
          input.value += emoji;
          input.focus();
        } else if (emojiPickerContext?.mode === "reaction") {
          const target = activeTarget();
          if (target) {
            toggleReaction(target, emojiPickerContext.messageId, emoji, currentUser.uid).catch(err =>
              showError(err, "Reaction failed")
            );
          }
        }
      });
      pop.append(btn);
    });
  }
  const rect = anchorEl.getBoundingClientRect();
  pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 290, rect.left - 120))}px`;
  pop.style.top = `${Math.max(12, rect.top - 132)}px`;
  pop.classList.remove("hidden");
}

// ===== Modals =====
function openCreateServerModal() {
  openModal(
    "Create a server",
    "Give your new server a personality with a name, color, or icon URL. Starter channels are created automatically.",
    (modal, close) => {
      const form = document.createElement("form");
      form.innerHTML = `
        <label>Server Name<input id="srv-name" class="field" required maxlength="60" placeholder="Weekend Squad"></label>
        <label>Description<input id="srv-desc" class="field" maxlength="200" placeholder="A place to hang out and chat"></label>
        <label>Icon URL (optional)<input id="srv-icon" class="field" type="url" placeholder="https://…"></label>
        <label>Accent Color<input id="srv-color" class="field" type="color" value="${randomServerColor()}" style="height:40px;padding:4px"></label>
      `;
      const actions = document.createElement("div");
      actions.className = "modal-actions";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "btn btn-link";
      cancel.textContent = "Cancel";
      cancel.onclick = close;
      const create = document.createElement("button");
      create.type = "submit";
      create.className = "btn btn-primary";
      create.textContent = "Create Server";
      actions.append(cancel, create);
      form.append(actions);

      form.addEventListener("submit", async e => {
        e.preventDefault();
        create.disabled = true;
        try {
          const result = await createServer(
            { ...profile, uid: currentUser.uid },
            {
              name: modal.querySelector("#srv-name").value,
              description: modal.querySelector("#srv-desc").value,
              iconURL: modal.querySelector("#srv-icon").value,
              iconColor: modal.querySelector("#srv-color").value
            }
          );
          close();
          toast(`Server created! Invite code: ${result.inviteCode}`, "success");
        } catch (err) {
          showError(err, "Could not create server");
          create.disabled = false;
        }
      });
      modal.append(form);
    }
  );
}

function openJoinServerModal() {
  openModal("Join a Server", "Enter an invite code shared by a friend to join their server.", (modal, close) => {
    const form = document.createElement("form");
    form.innerHTML = `<label>Invite Code<input id="join-code" class="field" required maxlength="12" placeholder="AB12CD34" style="text-transform:uppercase;letter-spacing:0.12em;font-family:var(--mono)"></label>`;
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
    submit.textContent = "Join Server";
    actions.append(cancel, submit);
    form.append(actions);

    form.addEventListener("submit", async e => {
      e.preventDefault();
      submit.disabled = true;
      try {
        await joinServerByCode(modal.querySelector("#join-code").value, currentUser.uid);
        close();
        toast("Joined server!", "success");
      } catch (err) {
        showError(err, "Could not join server");
        submit.disabled = false;
      }
    });
    modal.append(form);
  });
}

function openInviteModal() {
  if (!activeServer) return;
  openModal(
    `Invite friends to ${activeServer.name}`,
    "Share this code so friends can join from the compass button on the left rail.",
    (modal, close) => {
      const box = document.createElement("div");
      box.className = "invite-code-box";
      const codeEl = document.createElement("code");
      codeEl.textContent = activeServer.inviteCode || "NONE";
      const copyBtn = document.createElement("button");
      copyBtn.className = "btn btn-primary";
      copyBtn.textContent = "Copy";
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(codeEl.textContent);
          toast("Invite code copied!", "success");
        } catch {
          toast("Select and copy the code manually.");
        }
      };
      box.append(codeEl, copyBtn);
      modal.append(box);

      const actions = document.createElement("div");
      actions.className = "modal-actions";
      if (isServerMod(activeServer)) {
        const regen = document.createElement("button");
        regen.className = "btn btn-secondary";
        regen.textContent = "Generate New Code";
        regen.onclick = async () => {
          try {
            const newCode = await regenerateInviteCode(activeServer, currentUser.uid);
            codeEl.textContent = newCode;
            activeServer.inviteCode = newCode;
            toast("New invite code generated.", "success");
          } catch (err) {
            showError(err, "Could not regenerate invite");
          }
        };
        actions.append(regen);
      }
      const done = document.createElement("button");
      done.className = "btn btn-link";
      done.textContent = "Done";
      done.onclick = close;
      actions.append(done);
      modal.append(actions);
    }
  );
}

function openCreateChannelModal(defaultType = "text") {
  if (!activeServer) return;
  openModal("Create Channel", `Add a new channel to ${activeServer.name}.`, (modal, close) => {
    const form = document.createElement("form");
    form.innerHTML = `
      <label>Channel Type
        <select id="ch-type" class="field">
          <option value="text"${defaultType === "text" ? " selected" : ""}># Text Channel</option>
          <option value="voice"${defaultType === "voice" ? " selected" : ""}>🔊 Voice Channel</option>
        </select>
      </label>
      <label>Channel Name<input id="ch-name" class="field" required maxlength="40" placeholder="new-channel"></label>
      <label>Topic (optional)<input id="ch-topic" class="field" maxlength="160" placeholder="What is this channel about?"></label>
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
    submit.textContent = "Create Channel";
    actions.append(cancel, submit);
    form.append(actions);

    form.addEventListener("submit", async e => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const type = modal.querySelector("#ch-type").value;
        const name = modal.querySelector("#ch-name").value;
        const topic = modal.querySelector("#ch-topic").value;
        await createChannel(activeServer.id, currentUser.uid, {
          name,
          type,
          topic,
          position: channels.length
        });
        close();
        toast("Channel created.", "success");
      } catch (err) {
        showError(err, "Could not create channel");
        submit.disabled = false;
      }
    });
    modal.append(form);
  });
}

function openEditChannelModal(channel) {
  openModal(`Edit ${channel.type === "voice" ? "Voice" : "#"}${channel.name}`, "Update channel name or topic.", (modal, close) => {
    const form = document.createElement("form");
    form.innerHTML = `
      <label>Channel Name<input id="edit-ch-name" class="field" required maxlength="40" value="${channel.name.replace(/"/g, "&quot;")}"></label>
      <label>Topic<input id="edit-ch-topic" class="field" maxlength="160" value="${(channel.topic || "").replace(/"/g, "&quot;")}"></label>
    `;
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn btn-danger";
    del.style.marginRight = "auto";
    del.textContent = "Delete";
    del.onclick = async () => {
      try {
        await deleteChannel(activeServer.id, channel.id);
        if (activeChannel?.id === channel.id) activeChannel = null;
        close();
        toast("Channel deleted.");
      } catch (err) {
        showError(err, "Could not delete channel");
      }
    };
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "btn btn-primary";
    save.textContent = "Save";
    actions.append(del, cancel, save);
    form.append(actions);

    form.addEventListener("submit", async e => {
      e.preventDefault();
      try {
        await updateChannel(activeServer.id, channel.id, {
          name: modal.querySelector("#edit-ch-name").value,
          topic: modal.querySelector("#edit-ch-topic").value,
          type: channel.type
        });
        close();
        toast("Channel updated.", "success");
      } catch (err) {
        showError(err, "Could not update channel");
      }
    });
    modal.append(form);
  });
}

function openServerSettingsModal() {
  if (!activeServer) return;
  openModal("Server Settings", `Manage ${activeServer.name}.`, (modal, close) => {
    const form = document.createElement("form");
    form.innerHTML = `
      <label>Server Name<input id="ss-name" class="field" required maxlength="60" value="${activeServer.name.replace(/"/g, "&quot;")}"></label>
      <label>Description<input id="ss-desc" class="field" maxlength="200" value="${(activeServer.description || "").replace(/"/g, "&quot;")}"></label>
      <label>Icon URL<input id="ss-icon" class="field" type="url" value="${(activeServer.iconURL || "").replace(/"/g, "&quot;")}"></label>
      <label>Accent Color<input id="ss-color" class="field" type="color" value="${activeServer.iconColor || "#5865f2"}" style="height:40px;padding:4px"></label>
    `;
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
    save.textContent = "Save Changes";
    actions.append(cancel, save);
    form.append(actions);

    form.addEventListener("submit", async e => {
      e.preventDefault();
      try {
        await updateServer(activeServer.id, {
          name: modal.querySelector("#ss-name").value,
          description: modal.querySelector("#ss-desc").value,
          iconURL: modal.querySelector("#ss-icon").value,
          iconColor: modal.querySelector("#ss-color").value
        });
        close();
        toast("Server updated.", "success");
      } catch (err) {
        showError(err, "Could not update server");
      }
    });
    modal.append(form);
  });
}

function openUserProfileModal() {
  openModal("User Settings", "Customize how others see you across Orbit.", (modal, close) => {
    const form = document.createElement("form");
    form.innerHTML = `
      <label>Display Name<input id="up-name" class="field" required maxlength="40" value="${(profile.displayName || "").replace(/"/g, "&quot;")}"></label>
      <label>Username<input id="up-user" class="field" required maxlength="20" value="${(profile.username || "").replace(/"/g, "&quot;")}"></label>
      <label>Custom Status<input id="up-stext" class="field" maxlength="80" placeholder="Playing, building, vibing…" value="${(profile.statusText || "").replace(/"/g, "&quot;")}"></label>
      <label>Presence
        <select id="up-status" class="field">
          <option value="online"${profile.status === "online" ? " selected" : ""}>Online</option>
          <option value="idle"${profile.status === "idle" ? " selected" : ""}>Idle</option>
          <option value="dnd"${profile.status === "dnd" ? " selected" : ""}>Do Not Disturb</option>
          <option value="offline"${profile.status === "offline" ? " selected" : ""}>Invisible</option>
        </select>
      </label>
      <label>About Me<textarea id="up-about" class="field" rows="2" maxlength="190">${(profile.about || "").replace(/</g, "&lt;")}</textarea></label>
      <label>Avatar URL<input id="up-photo" class="field" type="url" placeholder="https://…" value="${(profile.photoURL || "").replace(/"/g, "&quot;")}"></label>
      <label>Profile Banner Color<input id="up-banner" class="field" type="color" value="${profile.bannerColor || "#5865f2"}" style="height:40px;padding:4px"></label>
    `;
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
        profile = await updateProfile(currentUser.uid, {
          displayName: modal.querySelector("#up-name").value,
          username: modal.querySelector("#up-user").value,
          statusText: modal.querySelector("#up-stext").value,
          status: modal.querySelector("#up-status").value,
          about: modal.querySelector("#up-about").value,
          photoURL: modal.querySelector("#up-photo").value,
          bannerColor: modal.querySelector("#up-banner").value
        });
        usersCache.set(currentUser.uid, profile);
        renderMyPanel();
        renderMemberList();
        close();
        toast("Profile updated.", "success");
      } catch (err) {
        showError(err, "Could not update profile");
        save.disabled = false;
      }
    });
    modal.append(form);
  });
}

function openUserProfileCard(member) {
  openModal("", "", (modal, close) => {
    const banner = document.createElement("div");
    banner.className = "profile-banner";
    banner.style.background = member.bannerColor || member.accentColor || "#5865f2";

    const head = document.createElement("div");
    head.className = "profile-card-head";
    const wrap = document.createElement("div");
    wrap.className = "avatar-status-wrap";
    const img = document.createElement("img");
    img.className = "avatar";
    img.src = avatar(member);
    img.alt = "";
    const dot = document.createElement("span");
    dot.className = `status-dot ${effectiveStatus(member)}`;
    wrap.append(img, dot);
    head.append(wrap);

    const h2 = document.createElement("h2");
    h2.textContent = member.displayName || member.username;
    const handle = document.createElement("p");
    handle.textContent = `@${member.username} · ${statusLabel(effectiveStatus(member))}`;
    modal.append(banner, head, h2, handle);

    if (viewMode === "server" && activeServer) {
      const role =
        member.uid === activeServer.ownerId ? "owner" : activeServer.roles?.[member.uid] || "member";
      const chips = document.createElement("div");
      chips.className = "profile-badge-row";
      const chip = document.createElement("span");
      chip.className = `role-chip ${role}`;
      chip.textContent = role;
      chips.append(chip);
      modal.append(chips);
    }

    if (member.statusText) {
      const st = document.createElement("p");
      st.style.marginTop = "10px";
      st.style.color = "var(--text-normal)";
      st.textContent = member.statusText;
      modal.append(st);
    }
    if (member.about) {
      const about = document.createElement("p");
      about.style.marginTop = "8px";
      about.textContent = member.about;
      modal.append(about);
    }

    const actions = document.createElement("div");
    actions.className = "modal-actions";

    if (member.uid !== currentUser.uid) {
      const msgBtn = document.createElement("button");
      msgBtn.className = "btn btn-primary";
      msgBtn.textContent = "Message";
      msgBtn.onclick = async () => {
        try {
          const id = await openDirectConversation(currentUser.uid, member.uid);
          const snap = await getDoc(doc(db, "conversations", id));
          usersCache.set(member.uid, member);
          close();
          openConversation({ id, ...snap.data() });
        } catch (err) {
          showError(err, "Could not open DM");
        }
      };
      actions.append(msgBtn);

      if (viewMode === "server" && activeServer && activeServer.ownerId === currentUser.uid) {
        const curRole = activeServer.roles?.[member.uid] || "member";
        const roleBtn = document.createElement("button");
        roleBtn.className = "btn btn-secondary";
        roleBtn.textContent = curRole === "admin" ? "Remove Admin" : "Make Admin";
        roleBtn.onclick = async () => {
          try {
            const nextRole = curRole === "admin" ? "member" : "admin";
            await updateMemberRole(activeServer.id, member.uid, nextRole);
            activeServer.roles = { ...(activeServer.roles || {}), [member.uid]: nextRole };
            close();
            renderMemberList();
            toast(`${member.displayName} is now ${nextRole}.`);
          } catch (err) {
            showError(err, "Could not change role");
          }
        };
        actions.append(roleBtn);

        const kickBtn = document.createElement("button");
        kickBtn.className = "btn btn-danger";
        kickBtn.textContent = "Kick";
        kickBtn.onclick = async () => {
          try {
            await kickMember(activeServer, member.uid);
            close();
            toast(`${member.displayName} removed from server.`);
          } catch (err) {
            showError(err, "Could not kick member");
          }
        };
        actions.append(kickBtn);
      }
    }

    const closeBtn = document.createElement("button");
    closeBtn.className = "btn btn-link";
    closeBtn.textContent = "Close";
    closeBtn.onclick = close;
    actions.append(closeBtn);
    modal.append(actions);
  });
}

async function openNewGroupModal() {
  try {
    const people = await listRecentUsers(currentUser.uid, 30);
    openModal(
      "Create Group DM",
      "Name your group and choose at least two people to include.",
      (modal, close) => {
        const nameLabel = document.createElement("label");
        nameLabel.textContent = "Group Name";
        const name = document.createElement("input");
        name.className = "field";
        name.maxLength = 60;
        name.placeholder = "Late night squad";
        nameLabel.append(name);

        const picker = document.createElement("div");
        picker.className = "user-picker";
        if (!people.length) {
          picker.innerHTML = '<div class="sidebar-empty">No other users found yet.</div>';
        }
        people.forEach(person => {
          const label = document.createElement("label");
          label.className = "picker-user";
          const check = document.createElement("input");
          check.type = "checkbox";
          check.value = person.uid;
          const span = document.createElement("span");
          span.textContent = `${person.displayName} · @${person.username}`;
          label.append(check, span);
          picker.append(label);
        });

        const actions = document.createElement("div");
        actions.className = "modal-actions";
        const cancel = document.createElement("button");
        cancel.className = "btn btn-link";
        cancel.textContent = "Cancel";
        cancel.onclick = close;
        const create = document.createElement("button");
        create.className = "btn btn-primary";
        create.textContent = "Create Group";
        create.onclick = async () => {
          try {
            const ids = [...picker.querySelectorAll("input:checked")].map(x => x.value);
            const id = await createGroupConversation(currentUser.uid, name.value, ids);
            close();
            openConversation({
              id,
              type: "group",
              name: name.value.trim(),
              participantIds: [currentUser.uid, ...ids],
              ownerId: currentUser.uid
            });
            toast("Group DM created!", "success");
          } catch (err) {
            showError(err, "Could not create group");
          }
        };
        actions.append(cancel, create);
        modal.append(nameLabel, picker, actions);
      }
    );
  } catch (err) {
    showError(err, "Could not load users");
  }
}

async function openAddGroupMembersModal() {
  if (!activeConversation || activeConversation.type !== "group") return;
  try {
    const people = await listRecentUsers(currentUser.uid, 30);
    const candidates = people.filter(p => !activeConversation.participantIds.includes(p.uid));
    openModal("Add Members", "Select people to add to this group.", (modal, close) => {
      const picker = document.createElement("div");
      picker.className = "user-picker";
      if (!candidates.length) {
        picker.innerHTML = '<div class="sidebar-empty">Everyone available is already in this group.</div>';
      }
      candidates.forEach(p => {
        const label = document.createElement("label");
        label.className = "picker-user";
        const check = document.createElement("input");
        check.type = "checkbox";
        check.value = p.uid;
        const span = document.createElement("span");
        span.textContent = `${p.displayName} · @${p.username}`;
        label.append(check, span);
        picker.append(label);
      });
      const actions = document.createElement("div");
      actions.className = "modal-actions";
      const cancel = document.createElement("button");
      cancel.className = "btn btn-link";
      cancel.textContent = "Cancel";
      cancel.onclick = close;
      const add = document.createElement("button");
      add.className = "btn btn-primary";
      add.textContent = "Add Selected";
      add.onclick = async () => {
        try {
          const ids = [...picker.querySelectorAll("input:checked")].map(x => x.value);
          if (!ids.length) return;
          await changeGroupMembers(activeConversation, currentUser.uid, ids);
          activeConversation.participantIds = [
            ...new Set([...activeConversation.participantIds, ...ids])
          ];
          close();
          renderMemberList();
          toast("Members added.", "success");
        } catch (err) {
          showError(err, "Could not add members");
        }
      };
      actions.append(cancel, add);
      modal.append(picker, actions);
    });
  } catch (err) {
    showError(err, "Could not load users");
  }
}

function openRenameGroupModal() {
  if (!activeConversation || activeConversation.type !== "group") return;
  openModal("Rename Group", "Enter a new name for this group DM.", (modal, close) => {
    const input = document.createElement("input");
    input.className = "field";
    input.maxLength = 60;
    input.value = activeConversation.name || "";
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const save = document.createElement("button");
    save.className = "btn btn-primary";
    save.textContent = "Save";
    save.onclick = async () => {
      try {
        await renameGroup(activeConversation.id, currentUser.uid, input.value);
        activeConversation.name = input.value.trim();
        $("chat-title").textContent = activeConversation.name;
        close();
        toast("Group renamed.", "success");
      } catch (err) {
        showError(err, "Could not rename group");
      }
    };
    actions.append(cancel, save);
    modal.append(input, actions);
  });
}

// ===== Event Wiring =====
$("home-server-btn").addEventListener("click", () => { openHome(); setMobileNav(false); });
$("nav-friends-btn").addEventListener("click", () => { openHome(); setMobileNav(false); });
$("find-conversation-btn").addEventListener("click", () => { openHome(); $("people-search").focus(); });
$("add-server-btn").addEventListener("click", openCreateServerModal);
$("join-server-btn").addEventListener("click", openJoinServerModal);
$("home-create-server-btn").addEventListener("click", openCreateServerModal);
$("home-join-server-btn").addEventListener("click", openJoinServerModal);
$("home-new-group-btn").addEventListener("click", openNewGroupModal);
$("new-group-btn").addEventListener("click", openNewGroupModal);
$("new-dm-btn").addEventListener("click", () => { openHome(); $("people-search").focus(); });
$("add-text-channel-btn").addEventListener("click", () => openCreateChannelModal("text"));
$("add-voice-channel-btn").addEventListener("click", () => openCreateChannelModal("voice"));
$("profile-button").addEventListener("click", openUserProfileModal);
$("popover-edit-profile").addEventListener("click", openUserProfileModal);

$("mobile-menu-btn").addEventListener("click", () => setMobileNav(true));
$("mobile-backdrop").addEventListener("click", () => setMobileNav(false));

$("server-menu-btn").addEventListener("click", e => {
  e.stopPropagation();
  const dd = $("server-dropdown");
  const open = dd.classList.toggle("hidden") === false;
  $("server-menu-btn").setAttribute("aria-expanded", String(open));
});

$("menu-invite-btn").addEventListener("click", () => { closePopovers(); openInviteModal(); });
$("menu-create-channel-btn").addEventListener("click", () => { closePopovers(); openCreateChannelModal("text"); });
$("menu-server-settings-btn").addEventListener("click", () => { closePopovers(); openServerSettingsModal(); });
$("menu-leave-server-btn").addEventListener("click", async () => {
  closePopovers();
  if (!activeServer) return;
  try {
    await leaveServer(activeServer, currentUser.uid);
    toast(`Left ${activeServer.name}.`);
    openHome();
  } catch (err) {
    showError(err, "Could not leave server");
  }
});
$("menu-delete-server-btn").addEventListener("click", () => {
  closePopovers();
  if (!activeServer) return;
  openModal("Delete Server", `Are you sure you want to permanently delete ${activeServer.name}?`, (modal, close) => {
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const del = document.createElement("button");
    del.className = "btn btn-danger";
    del.textContent = "Delete Server";
    del.onclick = async () => {
      try {
        const srv = activeServer;
        await deleteServer(srv);
        close();
        toast(`Deleted ${srv.name}.`);
        openHome();
      } catch (err) {
        showError(err, "Could not delete server");
      }
    };
    actions.append(cancel, del);
    modal.append(actions);
  });
});

document.querySelectorAll(".category-toggle").forEach(btn => {
  btn.addEventListener("click", () => {
    const target = $(btn.dataset.target);
    const expanded = btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-expanded", String(!expanded));
    target.classList.toggle("hidden", expanded);
  });
});

$("user-panel-profile-btn").addEventListener("click", e => {
  e.stopPropagation();
  $("status-popover").classList.toggle("hidden");
});

document.querySelectorAll(".status-option[data-status]").forEach(btn => {
  btn.addEventListener("click", async () => {
    const nextStatus = btn.dataset.status;
    closePopovers();
    try {
      await setPresence(currentUser.uid, nextStatus);
      profile = { ...profile, status: nextStatus };
      usersCache.set(currentUser.uid, profile);
      renderMyPanel();
      renderMemberList();
    } catch (err) {
      showError(err, "Could not update status");
    }
  });
});

$("mic-toggle-btn").addEventListener("click", () => {
  isLocalMuted = !isLocalMuted;
  $("mic-toggle-btn").classList.toggle("active-danger", isLocalMuted);
  if (connectedVoice && profile) {
    updateVoiceState(connectedVoice.serverId, connectedVoice.channelId, currentUser.uid, { ...profile, uid: currentUser.uid }, isLocalMuted).catch(() => {});
  }
  toast(isLocalMuted ? "Microphone muted." : "Microphone unmuted.");
});

$("deafen-toggle-btn").addEventListener("click", () => {
  isLocalDeafened = !isLocalDeafened;
  $("deafen-toggle-btn").classList.toggle("active-danger", isLocalDeafened);
  toast(isLocalDeafened ? "Audio deafened." : "Audio undeafened.");
});

$("voice-disconnect-btn").addEventListener("click", async () => {
  if (!connectedVoice) return;
  try {
    await leaveVoiceChannel(connectedVoice.serverId, connectedVoice.channelId, currentUser.uid);
    connectedVoice = null;
    renderVoiceConnectedStrip();
    toast("Disconnected from voice.");
  } catch (err) {
    showError(err, "Could not disconnect");
  }
});

$("signout-button").addEventListener("click", async () => {
  try {
    if (connectedVoice) {
      await leaveVoiceChannel(connectedVoice.serverId, connectedVoice.channelId, currentUser.uid).catch(() => {});
    }
    await setPresence(currentUser.uid, "offline").catch(() => {});
    await signOut(auth);
    location.href = "./login.html";
  } catch (err) {
    showError(err, "Could not sign out");
  }
});

$("members-toggle-btn").addEventListener("click", () => {
  memberListOpen = !memberListOpen;
  renderMemberList();
});

$("pinned-btn").addEventListener("click", e => {
  e.stopPropagation();
  $("pins-popover").classList.toggle("hidden");
});
$("close-pins-btn").addEventListener("click", () => $("pins-popover").classList.add("hidden"));

$("channel-search-input").addEventListener("input", e => {
  messageSearchQuery = e.target.value;
  renderMessages();
});

$("cancel-reply-btn").addEventListener("click", () => {
  replyToMessage = null;
  renderReplyBanner();
});

$("cancel-attach-btn").addEventListener("click", () => {
  pendingImageURL = "";
  renderAttachPreview();
});

$("attach-image-btn").addEventListener("click", () => {
  openModal("Attach Image URL", "Paste a direct http:// or https:// image link to embed with your message.", (modal, close) => {
    const input = document.createElement("input");
    input.className = "field";
    input.type = "url";
    input.placeholder = "https://example.com/image.png";
    input.value = pendingImageURL;
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const ok = document.createElement("button");
    ok.className = "btn btn-primary";
    ok.textContent = "Attach";
    ok.onclick = () => {
      try {
        pendingImageURL = validateImageUrl(input.value);
        renderAttachPreview();
        close();
      } catch (err) {
        showError(err, "Invalid URL");
      }
    };
    actions.append(cancel, ok);
    modal.append(input, actions);
    setTimeout(() => input.focus(), 0);
  });
});

$("emoji-picker-btn").addEventListener("click", e => {
  e.stopPropagation();
  openEmojiPopover(e.currentTarget, { mode: "composer" });
});

$("message-input").addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("message-form").requestSubmit();
  }
});

$("message-input").addEventListener("input", () => {
  const el = $("message-input");
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;

  const target = activeTarget();
  if (!target || !profile) return;
  clearTimeout(typingTimer);
  setTyping(target, { ...profile, uid: currentUser.uid }, el.value.trim().length > 0).catch(() => {});
  typingTimer = setTimeout(() => {
    setTyping(target, { ...profile, uid: currentUser.uid }, false).catch(() => {});
  }, 4500);
});

$("message-form").addEventListener("submit", async e => {
  e.preventDefault();
  const target = activeTarget();
  if (!target) return;
  const input = $("message-input");
  const text = input.value;
  if (!text.trim() && !pendingImageURL) return;

  $("send-button").disabled = true;
  try {
    await sendMessage(target, { ...profile, uid: currentUser.uid }, {
      text,
      replyTo: replyToMessage,
      imageURL: pendingImageURL
    });
    input.value = "";
    input.style.height = "auto";
    replyToMessage = null;
    pendingImageURL = "";
    renderReplyBanner();
    renderAttachPreview();
    setTyping(target, { ...profile, uid: currentUser.uid }, false).catch(() => {});
  } catch (err) {
    showError(err, "Message was not sent");
  } finally {
    $("send-button").disabled = false;
    input.focus();
  }
});

$("people-search").addEventListener("input", e => {
  clearTimeout(searchTimer);
  const term = e.target.value.trim();
  searchTimer = setTimeout(async () => {
    const results = $("people-results");
    results.replaceChildren();
    if (term.length < 2) {
      results.innerHTML = '<div class="sidebar-empty">Start typing at least 2 characters to search users.</div>';
      return;
    }
    results.innerHTML = '<div class="sidebar-empty">Searching…</div>';
    try {
      const users = await searchUsers(term, currentUser.uid);
      results.replaceChildren();
      if (!users.length) {
        results.innerHTML = '<div class="sidebar-empty">No users matched your search.</div>';
        return;
      }
      users.forEach(person => {
        usersCache.set(person.uid, person);
        const card = document.createElement("button");
        card.className = "person-card";
        const wrap = document.createElement("div");
        wrap.className = "avatar-status-wrap";
        const img = document.createElement("img");
        img.className = "avatar";
        img.src = avatar(person);
        img.alt = "";
        const dot = document.createElement("span");
        dot.className = `status-dot ${effectiveStatus(person)}`;
        wrap.append(img, dot);

        const copy = document.createElement("div");
        copy.className = "person-card-meta";
        const strong = document.createElement("strong");
        strong.textContent = person.displayName;
        const small = document.createElement("small");
        small.textContent = person.statusText || `@${person.username}`;
        copy.append(strong, small);

        card.append(wrap, copy);
        card.addEventListener("click", async () => {
          try {
            const id = await openDirectConversation(currentUser.uid, person.uid);
            const snap = await getDoc(doc(db, "conversations", id));
            openConversation({ id, ...snap.data() });
          } catch (err) {
            showError(err, "Could not open DM");
          }
        });
        results.append(card);
      });
    } catch (err) {
      showError(err, "Search failed");
      results.innerHTML = '<div class="sidebar-empty">Search failed. Please try again.</div>';
    }
  }, 220);
});

document.addEventListener("click", e => {
  if (!e.target.closest("#server-sidebar-header")) {
    $("server-dropdown").classList.add("hidden");
    $("server-menu-btn").setAttribute("aria-expanded", "false");
  }
  if (!e.target.closest(".user-panel")) {
    $("status-popover").classList.add("hidden");
  }
  if (!e.target.closest("#emoji-popover") && !e.target.closest("#emoji-picker-btn") && !e.target.closest(".msg-action-btn")) {
    $("emoji-popover").classList.add("hidden");
  }
  if (!e.target.closest("#pins-popover") && !e.target.closest("#pinned-btn")) {
    $("pins-popover").classList.add("hidden");
  }
});

// ===== Calls =====
$("audio-call-btn").addEventListener("click", () => beginCall(false));
$("video-call-btn").addEventListener("click", () => beginCall(true));

async function beginCall(video) {
  if (viewMode !== "dm" || !activeConversation || activeConversation.type !== "dm" || !selectedPeer) {
    toast("1-to-1 calling is available in Direct Messages.", "error");
    return;
  }
  try {
    await startCall({
      conversationId: activeConversation.id,
      caller: { ...profile, uid: currentUser.uid },
      callee: selectedPeer,
      video
    });
    showCallOverlay(video, selectedPeer.displayName || selectedPeer.username, avatar(selectedPeer));
  } catch (err) {
    showError(err, "Could not start call. Check microphone/camera permissions");
  }
}

function showCallOverlay(video, peerName, peerAvatar) {
  $("call-overlay").classList.remove("hidden");
  $("audio-call-avatar").classList.toggle("hidden", !!video);
  $("remote-video").classList.toggle("hidden", !video);
  $("local-video").classList.toggle("hidden", !video);
  $("call-cam-btn").classList.toggle("hidden", !video);
  if (peerName) $("audio-call-name").textContent = peerName;
  if (peerAvatar) $("audio-call-img").src = peerAvatar;
}

$("call-mute-btn").addEventListener("click", () => {
  const muted = toggleMic();
  $("call-mute-btn").classList.toggle("active-off", muted);
});
$("call-cam-btn").addEventListener("click", () => {
  const off = toggleCamera();
  $("call-cam-btn").classList.toggle("active-off", off);
});
$("hangup-btn").addEventListener("click", () =>
  endCall().catch(err => showError(err, "Could not end call"))
);

window.addEventListener("orbit:local-stream", e => { $("local-video").srcObject = e.detail; });
window.addEventListener("orbit:remote-stream", e => { $("remote-video").srcObject = e.detail; });
window.addEventListener("orbit:call-state", e => {
  $("call-status").textContent = e.detail.status;
  showCallOverlay(!!e.detail.video, e.detail.peerName);
});
window.addEventListener("orbit:call-ended", () => {
  $("call-overlay").classList.add("hidden");
  $("local-video").srcObject = null;
  $("remote-video").srcObject = null;
  $("call-mute-btn").classList.remove("active-off");
  $("call-cam-btn").classList.remove("active-off");
});
window.addEventListener("orbit:call-error", e => showError(e.detail, "Call error"));

function showIncomingCallCard(call) {
  activeIncomingCall = call;
  $("incoming-call-avatar").src = call.callerPhoto || fallbackAvatar(call.callerName || "U");
  $("incoming-call-name").textContent = call.callerName || "Someone";
  $("incoming-call-kind").textContent = call.video ? "Incoming Video Call" : "Incoming Voice Call";
  $("incoming-call-card").classList.remove("hidden");
}

$("accept-call-btn").addEventListener("click", async () => {
  if (!activeIncomingCall) return;
  const call = activeIncomingCall;
  $("incoming-call-card").classList.add("hidden");
  activeIncomingCall = null;
  try {
    await acceptCall(call);
    showCallOverlay(!!call.video, call.callerName, call.callerPhoto || fallbackAvatar(call.callerName || "U"));
  } catch (err) {
    showError(err, "Could not accept call");
  }
});

$("decline-call-btn").addEventListener("click", async () => {
  if (!activeIncomingCall) return;
  const call = activeIncomingCall;
  $("incoming-call-card").classList.add("hidden");
  activeIncomingCall = null;
  await declineCall(call).catch(err => showError(err, "Could not decline call"));
});

// ===== Auth & Bootstrap =====
onAuthStateChanged(auth, async user => {
  if (!user) {
    location.replace("./login.html");
    return;
  }
  if (!isFirebaseConfigured) {
    toast("Add Firebase config in js/firebase.js.", "error");
    return;
  }
  try {
    await persistenceReady;
    currentUser = user;
    profile = await ensureUserProfile(user);
    usersCache.set(user.uid, profile);
    renderMyPanel();

    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
      if (currentUser) heartbeatPresence(currentUser.uid).catch(() => {});
    }, 60 * 1000);

    if (serversUnsub) serversUnsub();
    serversUnsub = subscribeMyServers(
      user.uid,
      items => {
        servers = items;
        if (activeServer) {
          const updated = servers.find(s => s.id === activeServer.id);
          if (updated) {
            activeServer = updated;
            $("active-server-name").textContent = updated.name;
            renderMemberList();
          } else {
            openHome();
          }
        }
        renderServerRail();
      },
      err => showError(err, "Could not load servers")
    );

    if (conversationUnsub) conversationUnsub();
    conversationUnsub = subscribeConversations(
      user.uid,
      async items => {
        conversations = items;
        const peerIds = [...new Set(items.flatMap(c => c.participantIds).filter(id => id !== user.uid))];
        await getUsersByIds(peerIds, usersCache);
        renderConversationList();
        renderServerRail();
        if (activeConversation) {
          const updated = conversations.find(c => c.id === activeConversation.id);
          if (updated) activeConversation = updated;
        }
      },
      err => showError(err, "Could not load conversations")
    );

    if (incomingUnsub) incomingUnsub();
    incomingUnsub = watchIncomingCalls(
      user.uid,
      showIncomingCallCard,
      err => showError(err, "Incoming call listener failed")
    );
  } catch (err) {
    showError(err, "Could not initialize your account");
  }
});

window.addEventListener("beforeunload", () => {
  if (connectedVoice && currentUser) {
    leaveVoiceChannel(connectedVoice.serverId, connectedVoice.channelId, currentUser.uid).catch(() => {});
  }
});
