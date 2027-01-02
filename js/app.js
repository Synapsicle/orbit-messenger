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
  subscribeDefaultServer,
  subscribeMyServers,
  isDefaultServer,
  mergeDefaultServer,
  subscribeChannels,
  subscribeServerRoles,
  createServer,
  createServerRole,
  listServerRoles,
  updateServerRole,
  deleteServerRole,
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
  setServerNickname,
  joinVoiceChannel,
  updateVoiceState,
  leaveVoiceChannel,
  serverMonogram,
  randomServerColor,
  SERVER_COLOR_PRESETS
} from "./servers.js";
import { SERVER_ROLE_PERMISSIONS } from "./server-roles.mjs";
import { SLASH_COMMANDS, parseSlashCommand } from "./slash-commands.mjs";
import {
  MUTE_DURATIONS,
  SLOWMODE_OPTIONS,
  isMuteActive,
  formatMuteExpiry,
  subscribeMyMute,
  getMemberMute,
  muteMember,
  unmuteMember,
  logAuditEvent,
  subscribeAuditLog,
  submitMessageReport,
  subscribeReports,
  updateReportStatus
} from "./moderation.js";
import { createAmbientAudio, normalizeAmbientVolume } from "./ambient-audio.mjs";
import {
  subscribeConversations,
  subscribeMessages,
  subscribePinnedMessages,
  getMessage,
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
import { applyTheme, normalizeThemeSettings, THEME_CATALOG } from "./themes.mjs";
import {
  DEFAULT_DEVICE_PREFERENCES,
  normalizeDevicePreferences,
  readDevicePreferences,
  targetPreferenceKey,
  writeDevicePreferences
} from "./preferences.mjs";
import {
  DEFAULT_PRIVATE_PREFERENCES,
  isPrivateBookmarkForTarget,
  normalizePrivatePreferences,
  rememberPrivateTarget,
  togglePrivateId
} from "./private-data.mjs";
import {
  deletePrivateDataEntry,
  getPrivateDraft,
  readPrivatePreferencesEntry,
  savePrivateDraft,
  savePrivatePreferences as persistPrivatePreferences,
  setPrivateBookmark,
  subscribePrivateData
} from "./private-data.js";
import { subscribeFriendRequests, sendFriendRequest, updateFriendRequest } from "./friends.js";
import {
  startCall,
  watchIncomingCalls,
  acceptCall,
  declineCall,
  endCall,
  currentCallId,
  toggleMic,
  toggleCamera,
  toggleScreenShare,
  listMediaDevices,
  getSelectedDevices,
  setSelectedDevices,
  switchAudioInput,
  switchVideoInput
} from "./calls.js";
import {
  connectVoiceChannelAudio,
  disconnectVoiceChannelAudio,
  setVoiceChannelDeafened,
  setVoiceChannelMuted
} from "./voice-channel.js";
import {
  createCallTones,
  createSpeakingMonitor,
  formatCallDuration
} from "./call-ui.mjs";
import { renderMarkdown, validateImageUrl } from "./markdown.js";
import { getGiphyApiKey, searchGiphyGifs, setGiphyApiKey } from "./gifs.mjs";
import { initOrbitSocialUI } from "./orbit-social-ui.js";
import { openCommunityDashboardModal } from "./community-dashboard.js";
import { openEngagementHubModal } from "./engagement-hub.js";
import { openCreationHubModal } from "./showcase.js";
import { openEconomyModal } from "./economy.js";
import { openGovernanceModal } from "./governance.js";
import { awardMessageXp } from "./progression.js";
import {
  createMessagePermalink,
  createPageRouteUrl,
  parseMessagePermalink,
  resolveMessageRouteTarget
} from "./message-links.mjs";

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
let serverRolesCache = new Map();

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
let ambientAudio = null;
let ambientPlaying = false;
let ambientVolume = initialAmbientVolume();
let devicePreferences = normalizeDevicePreferences();
let privatePreferences = normalizePrivatePreferences(DEFAULT_PRIVATE_PREFERENCES);
let privateEntries = [];
let privateDataLoaded = false;
let privatePreferencesDirty = false;
let pendingPrivatePreferencePatches = [];
let draftRestoreGeneration = 0;
let savedMessagesRenderGeneration = 0;
const draftCache = new Map();
const pendingDraftWrites = new Map();
let friendRequests = [];
let messageSnapshotLoaded = false;
let messageUnreadCount = 0;
let newMessageDividerId = null;
let failedSend = null;
let sendingMessage = false;
let pendingChannelId = null;
let jumpToMessageId = null;
let pendingMessagePermalink = parseMessagePermalink(location.href);
let profileHoverCard = null;
let profileHoverTimer = null;
let conversationSnapshotLoaded = false;
let previousConversationMessages = new Map();
let previousChannelMessages = new Map();
const channelSnapshotsLoaded = new Set();
let messagesContextMenu = null;
let profileHoverAnchor = null;

// Unsubscribers & timers
let defaultServer = null;
let userServers = [];
let defaultServerUnsub = null;
let serversUnsub = null;
let myMute = null;
let myMuteUnsub = null;
let channelsUnsub = null;
let serverRolesUnsub = null;
let conversationUnsub = null;
let messageUnsub = null;
let pinsUnsub = null;
let typingUnsub = null;
let incomingUnsub = null;
let friendRequestsUnsub = null;
let privateDataUnsub = null;
let searchTimer = null;
let typingTimer = null;
let heartbeatTimer = null;
let privatePreferencesSaveTimer = null;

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

function hasServerPermission(permission, server = activeServer) {
  if (!server || !currentUser) return false;
  const role = myRoleInServer(server);
  if (role === "owner" || role === "admin") return true;
  const customRole = (serverRolesCache.get(server.id) || []).find(item => item.id === role);
  return customRole?.permissions?.includes(permission) || false;
}

function canPostInActiveChannel() {
  if (viewMode !== "server" || !activeServer || !activeChannel) return true;
  if (isMuteActive(myMute)) return false;
  if (activeChannel.readOnly !== true) return true;
  return hasServerPermission("manageMessages", activeServer);
}

function syncComposerState() {
  const input = $("message-input");
  const sendBtn = $("send-button");
  if (!input || !sendBtn) return;
  const muted = viewMode === "server" && isMuteActive(myMute);
  const locked = !canPostInActiveChannel();
  input.disabled = locked;
  sendBtn.disabled = locked || sendingMessage;
  if (viewMode === "server" && activeChannel) {
    if (muted) {
      const reasonPart = myMute.reason ? ` — ${myMute.reason}` : "";
      input.placeholder = `You are muted ${formatMuteExpiry(myMute)}${reasonPart}`;
    } else if (locked) {
      input.placeholder = `Only staff can post in #${activeChannel.name}.`;
    } else if ((activeChannel.slowmodeSeconds || 0) > 0 && !hasServerPermission("manageMessages", activeServer)) {
      input.placeholder = `Message #${activeChannel.name} (${activeChannel.slowmodeSeconds}s slowmode)`;
    } else {
      input.placeholder = `Message #${activeChannel.name}`;
    }
  }
}

function serverMemberCountLabel(server) {
  if (!server) return "";
  if (isDefaultServer(server)) return "Official server";
  const count = server.memberIds?.length || 0;
  return `${count} ${count === 1 ? "member" : "members"}`;
}

function applyMergedServers() {
  servers = mergeDefaultServer(defaultServer, userServers);
  openPendingMessagePermalink("channel");
  if (activeServer) {
    const updated = servers.find(s => s.id === activeServer.id);
    if (updated) {
      activeServer = updated;
      $("active-server-name").textContent = updated.name;
      $("active-server-count").textContent = serverMemberCountLabel(updated);
      renderChannels();
      renderMemberList();
      renderMessages();
      syncComposerState();
    } else {
      openHome();
    }
  }
  renderServerRail();
}

function serverRoleName(roleId, server = activeServer) {
  if (roleId === "owner" || roleId === "admin" || roleId === "member") return roleId;
  return (serverRolesCache.get(server?.id) || []).find(item => item.id === roleId)?.name || "member";
}

function serverMemberName(uid, fallback, server = activeServer) {
  return server?.nicknames?.[uid] || fallback || "User";
}

function currentTarget() {
  return activeTarget();
}

function saveDevicePreferences(next) {
  try {
    devicePreferences = writeDevicePreferences(currentUser.uid, next);
    applyDevicePreferences();
    return true;
  } catch (error) {
    console.warn("Could not save device preferences:", error);
    toast("Could not save this preference on this device.", "error");
    return false;
  }
}

function savePrivatePreferences(next, immediate = false) {
  const previous = privatePreferences;
  privatePreferences = normalizePrivatePreferences(next);
  if (!privateDataLoaded) {
    pendingPrivatePreferencePatches.push({ previous, next: privatePreferences });
  } else {
    privatePreferencesDirty = true;
  }
  renderChannels();
  renderConversationList();
  clearTimeout(privatePreferencesSaveTimer);
  const persist = async () => {
    if (!currentUser || !privateDataLoaded || !privatePreferencesDirty) return;
    try {
      await persistPrivatePreferences(currentUser.uid, privatePreferences);
      privatePreferencesDirty = false;
    } catch (error) {
      console.warn("Could not save private account preferences:", error);
      toast("Private preferences could not be saved. They remain only in memory until reconnected.", "error");
    }
  };
  if (immediate) void persist();
  else privatePreferencesSaveTimer = setTimeout(persist, 350);
}

function applyDevicePreferences() {
  const root = document.documentElement;
  root.style.setProperty("--sidebar-width", `${devicePreferences.sidebarWidth}px`);
  root.style.setProperty("--app-font-scale", String(devicePreferences.fontScale));
  root.dataset.density = devicePreferences.density;
  memberListOpen = devicePreferences.memberListOpen;
  renderMemberList();
}

function saveDraft(target = currentTarget(), immediate = false) {
  if (!target || !currentUser) return;
  const key = targetPreferenceKey(target);
  const draft = {
    text: $("message-input").value,
    imageURL: pendingImageURL
  };
  draftCache.set(key, draft);
  const previousPending = pendingDraftWrites.get(key);
  clearTimeout(previousPending?.timer);
  const pending = { target, draft, timer: null };
  pendingDraftWrites.set(key, pending);
  if (immediate) void persistPendingDraft(key, pending);
  else {
    pending.timer = setTimeout(() => persistPendingDraft(key, pending), 450);
    pendingDraftWrites.set(key, pending);
  }
}

async function persistPendingDraft(key, pending) {
  if (pendingDraftWrites.get(key) !== pending || !currentUser) return;
  try {
    await savePrivateDraft(currentUser.uid, pending.target, pending.draft);
    if (pendingDraftWrites.get(key) === pending) pendingDraftWrites.delete(key);
  } catch (error) {
    console.warn("Could not save private message draft:", error);
    toast("Draft could not be saved securely. It remains only in memory until reconnected.", "error");
  }
}

async function restoreDraft(target) {
  if (!target) return;
  const key = targetPreferenceKey(target);
  const restoreId = ++draftRestoreGeneration;
  $("message-input").value = "";
  pendingImageURL = "";
  $("message-input").style.height = "auto";
  renderReplyBanner();
  renderAttachPreview();
  updateCharacterCounter();
  const draftBeforeLoad = draftCache.get(key);
  let draft = draftBeforeLoad || { text: "", imageURL: "" };
  if (!draftBeforeLoad) {
    try {
      draft = await getPrivateDraft(currentUser.uid, target) || draft;
      draftCache.set(key, draft);
    } catch (error) {
      console.warn("Could not load private message draft:", error);
      toast("Draft is unavailable while offline. No message content was saved on this device.", "error");
    }
  }
  if (
    restoreId !== draftRestoreGeneration ||
    !activeTarget() ||
    targetPreferenceKey(activeTarget()) !== key ||
    $("message-input").value !== ""
  ) return;
  $("message-input").value = draft.text;
  pendingImageURL = draft.imageURL;
  $("message-input").style.height = "auto";
  $("message-input").style.height = `${Math.min($("message-input").scrollHeight, 160)}px`;
  renderReplyBanner();
  renderAttachPreview();
  updateCharacterCounter();
}

function isFavoriteChannel(serverId, channelId) {
  return privatePreferences.favoriteChannels.includes(`${serverId}:${channelId}`);
}

function copyText(text, successMessage = "Copied to clipboard.") {
  const value = String(text || "");
  return (async () => {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const helper = document.createElement("textarea");
      helper.value = value;
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.append(helper);
      helper.select();
      const copied = document.execCommand("copy");
      helper.remove();
      if (!copied) throw new Error("Clipboard access is unavailable.");
    }
    toast(successMessage, "success");
  })();
}

function confirmAction(title, description, label, onConfirm) {
  openModal(title, description, (modal, close) => {
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "btn btn-danger";
    confirm.textContent = label;
    confirm.onclick = async () => {
      confirm.disabled = true;
      try {
        await onConfirm();
        close();
      } catch (error) {
        showError(error, `${label} failed`);
        confirm.disabled = false;
      }
    };
    actions.append(cancel, confirm);
    modal.append(actions);
  });
}

function updateCharacterCounter() {
  const input = $("message-input");
  const counter = $("message-character-counter");
  if (!input || !counter) return;
  const length = input.value.length;
  counter.textContent = `${length.toLocaleString()} / 4,000`;
  counter.classList.toggle("near-limit", length >= 3600 && length < 4000);
  counter.classList.toggle("at-limit", length >= 4000);
}

function targetLabel(target) {
  if (target.kind === "channel") return `#${activeChannel?.name || "channel"}`;
  return activeConversation?.type === "group"
    ? activeConversation.name
    : selectedPeer?.displayName || selectedPeer?.username || "Direct message";
}

function initialAmbientVolume() {
  try {
    return normalizeAmbientVolume(localStorage.getItem("orbit-ambient-volume"));
  } catch {
    return 0.15;
  }
}

function saveAmbientVolume(value) {
  ambientVolume = normalizeAmbientVolume(value);
  try {
    localStorage.setItem("orbit-ambient-volume", String(ambientVolume));
  } catch (error) {
    console.warn("Could not save ambient sound volume:", error);
  }
  ambientAudio?.setVolume(ambientVolume);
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
  $("saved-messages-popover").classList.add("hidden");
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
  let onKey;
  let onCloseCallback = null;
  let beforeCloseCallback = null;
  const close = () => {
    if (beforeCloseCallback && beforeCloseCallback() === false) return false;
    if (onKey) document.removeEventListener("keydown", onKey);
    $("modal-root").replaceChildren();
    const callback = onCloseCallback;
    onCloseCallback = null;
    callback?.();
    return true;
  };
  const setCloseHandler = callback => {
    onCloseCallback = typeof callback === "function" ? callback : null;
  };
  const setCloseGuard = callback => {
    beforeCloseCallback = typeof callback === "function" ? callback : null;
  };
  backdrop.addEventListener("click", event => {
    if (event.target === backdrop) close();
  });
  onKey = event => {
    if (event.key === "Escape") {
      close();
    }
  };
  document.addEventListener("keydown", onKey);
  contentBuilder(modal, close, setCloseHandler, setCloseGuard);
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
    const countLabel = serverMemberCountLabel(server);
    const btn = document.createElement("button");
    btn.className = `rail-item${viewMode === "server" && activeServer?.id === server.id ? " active" : ""}`;
    btn.dataset.tooltip = `${server.name} · ${countLabel}`;
    btn.setAttribute("aria-label", `${server.name}, ${countLabel}`);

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

function addServerColorPresets(container, input) {
  const group = document.createElement("div");
  group.className = "server-color-presets";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Server icon color presets");
  SERVER_COLOR_PRESETS.forEach(color => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "server-color-swatch";
    button.style.backgroundColor = color;
    button.dataset.color = color;
    button.setAttribute("aria-label", `Use ${color} server color`);
    button.setAttribute("aria-pressed", String(input.value.toLowerCase() === color));
    button.addEventListener("click", () => {
      input.value = color;
      group.querySelectorAll(".server-color-swatch").forEach(swatch =>
        swatch.setAttribute("aria-pressed", String(swatch === button))
      );
    });
    group.append(button);
  });
  input.addEventListener("input", () => {
    group.querySelectorAll(".server-color-swatch").forEach(swatch =>
      swatch.setAttribute(
        "aria-pressed",
        String(swatch.dataset.color === input.value.toLowerCase())
      )
    );
  });
  container.append(group);
}

// ===== Rendering: Conversations (DMs & Group DMs) =====
function renderConversationList() {
  const list = $("conversation-list");
  list.replaceChildren();
  if (!conversations.length) {
    list.innerHTML = '<div class="sidebar-empty">No conversations yet. Search for someone in Friends &amp; People.</div>';
    return;
  }

  const orderedConversations = [...conversations].sort((a, b) => {
    const peerA = a.type === "group" ? "" : a.participantIds.find(id => id !== currentUser.uid);
    const peerB = b.type === "group" ? "" : b.participantIds.find(id => id !== currentUser.uid);
    const favoriteA = peerA && privatePreferences.favoriteUsers.includes(peerA) ? 1 : 0;
    const favoriteB = peerB && privatePreferences.favoriteUsers.includes(peerB) ? 1 : 0;
    return favoriteB - favoriteA;
  });

  orderedConversations.forEach(conv => {
    const isGroup = conv.type === "group";
    const peerId = !isGroup ? conv.participantIds.find(id => id !== currentUser.uid) : null;
    const person = peerId ? usersCache.get(peerId) : null;
    const name = isGroup ? conv.name : (person?.displayName || person?.username || "Direct message");
    const unread = conv.unreadCounts?.[currentUser.uid] || 0;

    const btn = document.createElement("button");
    const muted = privatePreferences.mutedConversations.includes(conv.id);
    btn.className = `dm-item${viewMode === "dm" && activeConversation?.id === conv.id ? " active" : ""}${unread > 0 ? " unread" : ""}`;
    if (muted) btn.title = "Notifications muted";

    const wrap = document.createElement("div");
    wrap.className = "avatar-status-wrap";
    const img = document.createElement("img");
    img.className = "avatar sm";
    img.src = isGroup ? fallbackAvatar(conv.name || "G", "#5865f2") : avatar(person);
    img.alt = "";
    if (!isGroup && peerId) img.dataset.profileUid = peerId;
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
      if (
        profile?.username &&
        (conv.lastMessage || "").toLowerCase().includes(`@${profile.username}`.toLowerCase())
      ) {
        const mention = document.createElement("span");
        mention.className = "mention-badge";
        mention.textContent = "@";
        mention.setAttribute("aria-label", "Mention");
        btn.append(mention);
      }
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

  const canManageChannels = hasServerPermission("manageChannels", activeServer);
  const canManageServer = hasServerPermission("manageServer", activeServer);
  $("add-text-channel-btn").classList.toggle("hidden", !canManageChannels);
  $("add-voice-channel-btn").classList.toggle("hidden", !canManageChannels);
  $("menu-create-channel-btn").classList.toggle("hidden", !canManageChannels);
  $("menu-server-settings-btn").classList.toggle("hidden", !canManageServer);
  $("menu-discover-publish-btn")?.classList.toggle("hidden", !canManageServer);
  const canViewReports = hasServerPermission("manageMessages", activeServer) || hasServerPermission("manageMembers", activeServer);
  const canViewModLog = canViewReports || hasServerPermission("manageServer", activeServer);
  $("menu-manage-roles-btn").classList.toggle("hidden", activeServer?.ownerId !== currentUser?.uid);
  $("menu-reports-btn").classList.toggle("hidden", !canViewReports);
  $("menu-mod-log-btn").classList.toggle("hidden", !canViewModLog);
  const isDefault = isDefaultServer(activeServer);
  $("menu-invite-btn").classList.toggle("hidden", isDefault || !activeServer?.memberIds?.includes(currentUser?.uid));
  $("menu-leave-server-btn").classList.toggle("hidden", isDefault || activeServer?.ownerId === currentUser?.uid);
  $("menu-delete-server-btn").classList.toggle("hidden", isDefault || activeServer?.ownerId !== currentUser?.uid);

  const hashSvg =
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>';
  const voiceSvg =
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';

  const orderedChannels = [...channels].sort((a, b) => {
    const favoriteA = isFavoriteChannel(activeServer?.id, a.id) ? 1 : 0;
    const favoriteB = isFavoriteChannel(activeServer?.id, b.id) ? 1 : 0;
    if (favoriteA !== favoriteB) return favoriteB - favoriteA;
    if (devicePreferences.channelSort === "name") return a.name.localeCompare(b.name);
    return (a.position || 0) - (b.position || 0);
  });

  orderedChannels.forEach(ch => {
    const isVoice = ch.type === "voice";
    const shell = document.createElement("div");
    shell.className = "channel-item-shell";
    const row = document.createElement("button");
    row.type = "button";
    row.className = `channel-item${viewMode === "server" && activeChannel?.id === ch.id ? " active" : ""}`;
    row.title = ch.topic || ch.name;
    row.setAttribute("aria-label", ch.topic ? `${ch.name}: ${ch.topic}` : ch.name);

    const icon = document.createElement("span");
    icon.className = "ch-icon";
    icon.innerHTML = isVoice ? voiceSvg : hashSvg;

    const name = document.createElement("span");
    name.className = "ch-name";
    name.textContent = ch.name;

    row.append(icon, name);
    if (ch.readOnly) {
      const lockBadge = document.createElement("span");
      lockBadge.className = "ch-readonly-badge";
      lockBadge.textContent = "RO";
      lockBadge.title = "Read-only channel (staff only)";
      lockBadge.setAttribute("aria-label", "Read-only channel");
      row.append(lockBadge);
    }
    const channelPreferenceKey = `channel:${activeServer.id}:${ch.id}`;
    const channelUnread =
      ch.lastSenderId !== currentUser?.uid &&
      (ch.lastMessageAt?.toMillis?.() || 0) >
        (privatePreferences.channelReadTimes[channelPreferenceKey] || 0);
    if (
      ch.type === "text" &&
      channelUnread &&
      profile?.username &&
      (ch.lastMessage || "").toLowerCase().includes(`@${profile.username}`.toLowerCase())
    ) {
      const mention = document.createElement("span");
      mention.className = "mention-badge";
      mention.textContent = "@";
      mention.setAttribute("aria-label", "Mention in latest channel message");
      row.append(mention);
    }

    const favoriteButton = document.createElement("button");
    favoriteButton.type = "button";
    const favorite = isFavoriteChannel(activeServer.id, ch.id);
    favoriteButton.className = `channel-favorite-btn${favorite ? " active" : ""}`;
    favoriteButton.textContent = favorite ? "★" : "☆";
    favoriteButton.title = favorite ? "Remove from favorites" : "Add to favorites";
    favoriteButton.setAttribute("aria-label", favoriteButton.title);
    favoriteButton.addEventListener("click", event => {
      event.stopPropagation();
      const next = togglePrivateId(
        privatePreferences.favoriteChannels,
        `${activeServer.id}:${ch.id}`
      );
      savePrivatePreferences({ ...privatePreferences, favoriteChannels: next });
    });

    if (canManageChannels) {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "ch-action-btn";
      editBtn.title = "Edit Channel";
      editBtn.setAttribute("aria-label", `Edit ${ch.name}`);
      editBtn.textContent = "⚙";
      editBtn.addEventListener("click", e => {
        e.stopPropagation();
        openEditChannelModal(ch);
      });
      shell.append(row, favoriteButton, editBtn);
    } else {
      shell.append(row, favoriteButton);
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
      voiceList.append(shell);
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
          img.dataset.profileUid = uid;
          img.tabIndex = 0;
          const label = document.createElement("span");
          label.className = "voice-occupant-name";
          label.textContent = serverMemberName(uid, info.displayName);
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
      textList.append(shell);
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

  let members = [];
  if (viewMode === "server" && isDefaultServer(activeServer)) {
    const staffIds = [...new Set([activeServer.ownerId, ...Object.keys(activeServer.roles || {}), currentUser?.uid].filter(Boolean))];
    const [staff, recent] = await Promise.all([
      getUsersByIds(staffIds, usersCache),
      listRecentUsers(currentUser?.uid, 50)
    ]);
    const unique = new Map();
    [...staff, ...recent].forEach(item => {
      if (item?.uid) unique.set(item.uid, item);
    });
    members = [...unique.values()];
  } else {
    const ids =
      viewMode === "server"
        ? activeServer.memberIds || []
        : activeConversation.participantIds || [];
    members = await getUsersByIds(ids, usersCache);
  }
  container.replaceChildren();

  const buckets = {
    owner: [],
    admin: [],
    online: [],
    offline: [],
    custom: new Map()
  };

  const ownerId = viewMode === "server" ? activeServer.ownerId : activeConversation.ownerId;
  const roles = viewMode === "server" ? activeServer.roles || {} : {};
  const roleDefinitions = viewMode === "server" ? serverRolesCache.get(activeServer.id) || [] : [];

  members.forEach(m => {
    const status = effectiveStatus(m);
    const role = m.uid === ownerId ? "owner" : roles[m.uid] || "member";
    const roleDefinition = roleDefinitions.find(item => item.id === role);
    m._role = role;
    m._roleDefinition = roleDefinition;
    m._status = status;
    m._nickname = viewMode === "server" ? activeServer.nicknames?.[m.uid] || "" : "";
    if (status === "offline") {
      buckets.offline.push(m);
    } else if (role === "owner") {
      buckets.owner.push(m);
    } else if (role === "admin") {
      buckets.admin.push(m);
    } else if (roleDefinition) {
      if (!buckets.custom.has(role)) buckets.custom.set(role, []);
      buckets.custom.get(role).push(m);
    } else {
      buckets.online.push(m);
    }
  });

  const sections = [
    ["Owner", buckets.owner],
    ["Admins", buckets.admin],
    ...roleDefinitions.map(role => [role.name, buckets.custom.get(role.id) || []]),
    ["Online", buckets.online],
    ["Offline", buckets.offline]
  ];

  sections.forEach(([label, items]) => {
    if (!items.length) return;
    items.sort((a, b) =>
      (a._nickname || a.displayName || a.username || "")
        .localeCompare(b._nickname || b.displayName || b.username || "")
    );
    const header = document.createElement("div");
    header.className = "member-group-title";
    header.textContent = `${label} — ${items.length}`;
    container.append(header);

    items.forEach(member => {
      const row = document.createElement("button");
      row.className = `member-row${member._status === "offline" ? " offline" : ""}`;
      row.dataset.profileUid = member.uid;

      const wrap = document.createElement("div");
      wrap.className = "avatar-status-wrap";
      const img = document.createElement("img");
      img.className = "avatar sm";
      img.src = avatar(member);
      img.alt = "";
      img.dataset.profileUid = member.uid;
      img.tabIndex = 0;
      const dot = document.createElement("span");
      dot.className = `status-dot ${member._status}`;
      wrap.append(img, dot);

      const meta = document.createElement("div");
      meta.className = "member-meta";
      const nameEl = document.createElement("strong");
      if (member._role === "owner") nameEl.className = "role-owner";
      else if (member._role === "admin") nameEl.className = "role-admin";
      if (member._roleDefinition) nameEl.style.color = member._roleDefinition.color;
      nameEl.textContent = `${member.statusEmoji ? `${member.statusEmoji} ` : ""}${member._nickname || member.displayName || member.username}`;
      row.title = member.lastSeen?.toDate
        ? `Last seen ${member.lastSeen.toDate().toLocaleString()}`
        : statusLabel(member._status);
      if (member._role === "owner") {
        const crown = document.createElement("span");
        crown.className = "crown-tag";
        crown.textContent = "♛";
        crown.title = "Owner";
        nameEl.append(crown);
      }

      const sub = document.createElement("small");
      sub.textContent = member._nickname
        ? `${member.displayName || member.username} · @${member.username}`
        : member.statusText || `@${member.username}`;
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
      leaveBtn.addEventListener("click", () => {
        const conversation = activeConversation;
        confirmAction(
          "Leave group?",
          "You will stop receiving messages from this group unless someone adds you again.",
          "Leave Group",
          async () => {
          await leaveGroup(conversation, currentUser.uid);
          toast("You left the group.");
          openHome();
          }
        );
      });
      actionsWrap.append(leaveBtn);
    }

    container.append(actionsWrap);
  }
}

function renderMessageSkeletons() {
  const container = $("messages");
  container.replaceChildren();
  for (let index = 0; index < 4; index++) {
    const row = document.createElement("div");
    row.className = "message-skeleton";
    const avatarSkeleton = document.createElement("span");
    avatarSkeleton.className = "message-skeleton-avatar";
    const copy = document.createElement("div");
    copy.className = "message-skeleton-copy";
    const first = document.createElement("span");
    first.className = "message-skeleton-line short";
    const second = document.createElement("span");
    second.className = "message-skeleton-line";
    copy.append(first, second);
    row.append(avatarSkeleton, copy);
    container.append(row);
  }
}

function updateJumpToLatestButton() {
  const button = $("jump-to-latest-btn");
  const count = $("unread-message-count");
  const messages = $("messages");
  const awayFromLatest =
    messages.scrollHeight - messages.scrollTop - messages.clientHeight > 120;
  const show = messageUnreadCount > 0 || awayFromLatest;
  button.classList.toggle("hidden", !show);
  count.classList.toggle("hidden", messageUnreadCount === 0);
  count.textContent = messageUnreadCount > 99 ? "99+" : String(messageUnreadCount);
}

function persistReadMarker(target, message) {
  if (!target || !message) return;
  const key = targetPreferenceKey(target);
  const next = {
    ...privatePreferences,
    readMarkers: { ...privatePreferences.readMarkers, [key]: message.id }
  };
  if (target.kind === "channel") {
    next.channelReadTimes = {
      ...privatePreferences.channelReadTimes,
      [key]: message.createdAt?.toMillis?.() || Date.now()
    };
  }
  savePrivatePreferences(next);
}

function markCurrentMessagesRead() {
  const target = currentTarget();
  const latest = currentMessages[currentMessages.length - 1];
  if (!target || !latest) return;
  persistReadMarker(target, latest);
  messageUnreadCount = 0;
  newMessageDividerId = null;
  if (target.kind === "dm") {
    markConversationRead(target.id, currentUser.uid).catch(() => {});
  } else {
    renderChannels();
  }
  updateJumpToLatestButton();
}

function toggleMessageBookmark(message) {
  const target = currentTarget();
  if (!target) return;
  const existing = privateEntries.find(item =>
    isPrivateBookmarkForTarget(item, target, message.id)
  );
  setPrivateBookmark(currentUser.uid, target, message.id, {
    serverName: activeServer?.name || "",
    channelName: activeChannel?.name || "",
    conversationName: activeConversation?.type === "group"
      ? activeConversation.name
      : selectedPeer?.displayName || selectedPeer?.username || ""
  }, !existing).then(() => {
    toast(existing ? "Message removed from saved messages." : "Message saved.", "success");
    renderSavedMessages();
  }).catch(error => {
    showError(error, "Could not save bookmark securely");
  });
}

function isMessageBookmarked(target, messageId) {
  return !!target && privateEntries.some(item =>
    isPrivateBookmarkForTarget(item, target, messageId)
  );
}

async function renderSavedMessages() {
  const list = $("saved-messages-list");
  if (!list) return;
  const generation = ++savedMessagesRenderGeneration;
  list.replaceChildren();
  const items = privateEntries
    .filter(item => item.kind === "bookmark")
    .sort((a, b) => (b.savedAt?.toMillis?.() || 0) - (a.savedAt?.toMillis?.() || 0));
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "sidebar-empty";
    empty.textContent = "Saved messages will appear here.";
    list.append(empty);
    return;
  }
  const entries = await Promise.all(items.map(async item => {
    const target = item.targetKind === "channel"
      ? { kind: "channel", serverId: item.serverId, id: item.targetId }
      : { kind: "dm", id: item.targetId };
    try {
      return { item, target, message: await getMessage(target, item.messageId) };
    } catch (error) {
      console.warn("Could not fetch bookmarked message:", error);
      return { item, target, unavailable: true };
    }
  }));
  if (generation !== savedMessagesRenderGeneration) return;
  entries.forEach(({ item, target, message, unavailable }) => {
    const card = document.createElement("div");
    card.className = "pin-card saved-message-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    const head = document.createElement("div");
    head.className = "pin-card-head";
    const location = document.createElement("strong");
    location.textContent = item.targetKind === "channel"
      ? `${item.serverName} · #${item.channelName}`
      : item.conversationName || "Direct message";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "reply-cancel";
    remove.textContent = "Remove";
    remove.addEventListener("click", async event => {
      event.stopPropagation();
      remove.disabled = true;
      try {
        await deletePrivateDataEntry(currentUser.uid, item.id);
        toast("Saved message removed.", "success");
        renderSavedMessages();
      } catch (error) {
        showError(error, "Could not remove saved message");
        remove.disabled = false;
      }
    });
    head.append(location, remove);
    const content = document.createElement("div");
    content.className = "msg-text";
    if (message) {
      const author = document.createElement("small");
      author.textContent = message.senderDisplayName || message.senderUsername || "User";
      content.append(renderMarkdown(message.text || (message.imageURL ? "Image attachment" : "")));
      card.append(head, author, content);
    } else {
      content.textContent = unavailable
        ? "Message preview is unavailable while offline. Reconnect to load it."
        : "This message is no longer available.";
      card.append(head, content);
    }
    const open = () => message && navigateToSavedMessage(item);
    card.addEventListener("click", open);
    card.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (message) open();
      }
    });
    list.append(card);
  });
}

function navigateToSavedMessage(item) {
  $("saved-messages-popover").classList.add("hidden");
  if (item.targetKind === "channel") {
    const server = servers.find(entry => entry.id === item.serverId);
    if (!server) {
      toast("That server is no longer available.", "error");
      return;
    }
    pendingChannelId = item.targetId;
    jumpToMessageId = item.messageId;
    openServer(server);
  } else {
    const conversation = conversations.find(entry => entry.id === item.targetId);
    if (!conversation) {
      toast("That conversation is no longer available.", "error");
      return;
    }
    jumpToMessageId = item.messageId;
    openConversation(conversation);
  }
}

function openMessageContextMenu(event, message, linkUrl = "") {
  event.preventDefault();
  closeMessageContextMenu();
  const menu = document.createElement("div");
  menu.className = "message-context-menu";
  menu.setAttribute("role", "menu");
  const actions = [];
  actions.push([
    "Copy message link",
    () => copyText(createMessagePermalink(location.href, currentTarget(), message.id), "Message link copied.")
  ]);
  if (linkUrl) actions.push(["Copy linked URL", () => copyText(linkUrl, "Link copied.")]);
  actions.push(["Copy message", () => copyText(message.text || message.imageURL || "", "Message copied.")]);
  actions.push([
    isMessageBookmarked(currentTarget(), message.id) ? "Remove saved message" : "Save message",
    () => toggleMessageBookmark(message)
  ]);
  actions.push(["Reply", () => {
    replyToMessage = message;
    renderReplyBanner();
    $("message-input").focus();
  }]);
  if (message.senderId === currentUser.uid) {
    actions.push(["Edit", () => {
      editingMessageId = message.id;
      renderMessages();
    }]);
  }
  const canDelete = message.senderId === currentUser.uid ||
    (viewMode === "server" && hasServerPermission("manageMessages", activeServer));
  if (canDelete) {
    actions.push(["Delete", () => deleteMessageWithConfirmation(message), true]);
  }
  actions.forEach(([label, action, danger]) => {
    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    if (danger) item.classList.add("danger");
    item.textContent = label;
    item.addEventListener("click", async () => {
      closeMessageContextMenu();
      try {
        await action();
      } catch (error) {
        showError(error, "Message action failed");
      }
    });
    menu.append(item);
  });
  document.body.append(menu);
  const left = Math.min(event.clientX, window.innerWidth - menu.offsetWidth - 8);
  const top = Math.min(event.clientY, window.innerHeight - menu.offsetHeight - 8);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;
  menu.querySelector("button")?.focus();
  messagesContextMenu = menu;
}

function closeMessageContextMenu() {
  messagesContextMenu?.remove();
  messagesContextMenu = null;
}

function deleteMessageWithConfirmation(message) {
  const target = currentTarget();
  if (!target) return;
  confirmAction("Delete message?", "This message will be removed for everyone in this conversation.", "Delete Message", async () => {
    await deleteMessage(target, message.id);
  });
}

function notifyIncomingMessage(message, target) {
  const key = targetPreferenceKey(target);
  if (
    target.kind === "dm" &&
    privatePreferences.mutedConversations.includes(target.id)
  ) return;
  if (target.kind === "channel" && privatePreferences.notificationChannels[key] === false) return;
  if (devicePreferences.notifications.respectDnd && profile?.status === "dnd") return;
  const isMention = (message.text || "").toLowerCase().includes(`@${profile?.username || ""}`.toLowerCase());
  if (devicePreferences.notifications.mentionsOnly && !isMention) return;
  if (devicePreferences.notifications.desktop && "Notification" in window &&
      Notification.permission === "granted" && document.hidden) {
    const notification = new Notification(
      message.senderDisplayName || message.senderUsername || "New message",
      { body: String(message.text || "Shared an image").slice(0, 160), tag: key }
    );
    notification.onclick = () => {
      window.focus();
      notification.close();
      if (target.kind === "dm") {
        const conversation = conversations.find(item => item.id === target.id);
        if (conversation) openConversation(conversation);
      } else {
        const server = servers.find(item => item.id === target.serverId);
        const channel = channels.find(item => item.id === target.id);
        if (server && activeServer?.id === server.id && channel) {
          selectTextChannel(channel);
        } else if (server) {
          pendingChannelId = target.id;
          openServer(server);
        }
      }
    };
  }
  if (devicePreferences.notifications.sound) playNotificationSound();
}

function onPrivateDataSnapshot(entries) {
  privateEntries = entries.filter(entry => entry.kind !== "preferences");
  const remoteDraftKeys = new Set();
  const draftEntries = new Map(privateEntries
    .filter(entry => entry.kind === "draft")
    .map(entry => [
      targetPreferenceKey(entry.targetKind === "channel"
        ? { kind: "channel", serverId: entry.serverId, id: entry.targetId }
        : { kind: "dm", id: entry.targetId }),
      { text: entry.text || "", imageURL: entry.imageURL || "" }
    ]));
  draftEntries.forEach((draft, key) => {
    remoteDraftKeys.add(key);
    if (!pendingDraftWrites.has(key)) draftCache.set(key, draft);
  });
  [...draftCache.keys()].forEach(key => {
    if (!remoteDraftKeys.has(key) && !pendingDraftWrites.has(key)) draftCache.delete(key);
  });
  const preferenceEntry = entries.find(entry => entry.id === "preferences");
  if (!privatePreferencesDirty) {
    let remotePreferences = preferenceEntry
      ? readPrivatePreferencesEntry(preferenceEntry)
      : normalizePrivatePreferences(DEFAULT_PRIVATE_PREFERENCES);
    pendingPrivatePreferencePatches.forEach(({ previous, next }) => {
      Object.keys(next).forEach(key => {
        if (JSON.stringify(previous[key]) !== JSON.stringify(next[key])) {
          remotePreferences = { ...remotePreferences, [key]: next[key] };
        }
      });
    });
    if (pendingPrivatePreferencePatches.length) {
      privatePreferencesDirty = true;
      pendingPrivatePreferencePatches = [];
    }
    privatePreferences = normalizePrivatePreferences(remotePreferences);
  }
  privateDataLoaded = true;
  if (privatePreferencesDirty) savePrivatePreferences(privatePreferences, true);
  if (!$("saved-messages-popover").classList.contains("hidden")) renderSavedMessages();
  renderChannels();
  renderConversationList();
}

async function showProfileHoverCard(uid, anchor) {
  const [person] = await getUsersByIds([uid], usersCache);
  if (!person || !anchor.isConnected || profileHoverAnchor !== anchor) return;
  profileHoverCard?.remove();
  const card = document.createElement("div");
  card.className = "profile-hover-card";
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", `Open ${person.displayName || person.username}'s profile`);
  card.style.borderLeftColor = person.accentColor || "var(--brand)";
  const name = document.createElement("strong");
  name.textContent = `${person.statusEmoji ? `${person.statusEmoji} ` : ""}${person.displayName || person.username}`;
  const handle = document.createElement("small");
  handle.textContent = `@${person.username} · ${statusLabel(effectiveStatus(person))}`;
  card.append(name, handle);
  if (person.statusText) {
    const status = document.createElement("span");
    status.textContent = person.statusText;
    card.append(status);
  }
  const mutualServers = servers.filter(server =>
    server.memberIds?.includes(currentUser.uid) && server.memberIds.includes(uid)
  );
  if (mutualServers.length) {
    const mutual = document.createElement("small");
    const names = mutualServers.slice(0, 2).map(server => server.name.slice(0, 40));
    const additional = mutualServers.length - names.length;
    mutual.className = "profile-mutual-servers";
    mutual.textContent = `Mutual servers: ${names.join(", ")}${additional ? ` +${additional} more` : ""}`;
    card.append(mutual);
  }
  document.body.append(card);
  const rect = anchor.getBoundingClientRect();
  card.style.left = `${Math.max(8, Math.min(window.innerWidth - card.offsetWidth - 8, rect.right + 4))}px`;
  card.style.top = `${Math.max(8, Math.min(window.innerHeight - card.offsetHeight - 8, rect.top))}px`;
  card.addEventListener("pointerenter", () => clearTimeout(profileHoverTimer));
  card.addEventListener("pointerleave", event => {
    const next = event.relatedTarget?.closest?.("[data-profile-uid]");
    if (next?.dataset.profileUid === person.uid) {
      profileHoverAnchor = next;
      clearTimeout(profileHoverTimer);
      return;
    }
    scheduleProfileCardDismiss();
  });
  card.addEventListener("click", () => openUserProfileCard(person));
  card.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openUserProfileCard(person);
    }
  });
  profileHoverCard = card;
}

function scheduleProfileCardDismiss() {
  clearTimeout(profileHoverTimer);
  profileHoverTimer = setTimeout(() => {
    profileHoverCard?.remove();
    profileHoverCard = null;
    profileHoverAnchor = null;
  }, 220);
}

function updateConnectivityIndicator() {
  const indicator = $("connection-status");
  const offline = navigator.onLine === false;
  indicator.classList.toggle("hidden", !offline);
  indicator.textContent = offline ? "Offline — reconnecting" : "";
}

function playNotificationSound() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 660;
    gain.gain.setValueAtTime(0.035, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.14);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.14);
    oscillator.onended = () => context.close();
  } catch (error) {
    console.warn("Could not play notification sound:", error);
  }
}

// ===== Rendering: Messages (Discord Grouped Stream) =====
function renderMessages() {
  const container = $("messages");
  const stickToBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight < 120;
  const previousScrollTop = container.scrollTop;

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
      ? activeChannel.id === activeServer?.defaultChannelId && activeServer.welcomeMessage?.trim()
        ? activeServer.welcomeMessage.trim()
        : activeChannel.topic || `This is the start of the #${activeChannel.name} channel.`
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
          serverMemberName(m.senderId, m.senderDisplayName).toLowerCase().includes(q) ||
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
    if (!q && msg.id === newMessageDividerId) {
      const divider = document.createElement("div");
      divider.className = "new-messages-divider";
      divider.textContent = "New messages";
      container.append(divider);
    }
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
    row.id = `message-${msg.id}`;

    const gutter = document.createElement("div");
    gutter.className = "msg-gutter";
    if (isGrouped) {
      const t = document.createElement("span");
      t.className = "msg-compact-time";
      t.textContent = formatTime(msg.createdAt);
      t.title = msg.createdAt?.toDate
        ? msg.createdAt.toDate().toLocaleString()
        : "Message time unavailable";
      gutter.append(t);
    } else {
      const img = document.createElement("img");
      img.className = "avatar";
      const cached = usersCache.get(msg.senderId);
      img.src = msg.senderPhotoURL || avatar(cached || { displayName: msg.senderDisplayName });
      img.alt = "";
      img.dataset.profileUid = msg.senderId;
      img.tabIndex = 0;
      img.title = msg.senderDisplayName || msg.senderUsername || "View profile";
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
      author.dataset.profileUid = msg.senderId;
      author.tabIndex = 0;
      if (viewMode === "server" && activeServer) {
        const roleId =
          msg.senderId === activeServer.ownerId
            ? "owner"
            : activeServer.roles?.[msg.senderId] || "member";
        if (roleId === "owner") author.classList.add("role-owner");
        else if (roleId === "admin") author.classList.add("role-admin");
        const roleDefinition = (serverRolesCache.get(activeServer.id) || [])
          .find(role => role.id === roleId);
        if (roleDefinition) author.style.color = roleDefinition.color;
      }
      author.textContent = serverMemberName(msg.senderId, msg.senderDisplayName || msg.senderUsername);
      author.addEventListener("click", async () => {
        const list = await getUsersByIds([msg.senderId], usersCache);
        if (list[0]) openUserProfileCard(list[0]);
      });

      const time = document.createElement("span");
      time.className = "msg-time";
      time.textContent = formatMessageHeaderTime(msg.createdAt);
      time.title = msg.createdAt?.toDate
        ? msg.createdAt.toDate().toLocaleString()
        : "Message time unavailable";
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
          ed.title = msg.editedAt?.toDate
            ? `Edited ${msg.editedAt.toDate().toLocaleString()}`
            : "Edited";
          textEl.append(ed);
        }
        bodyCol.append(textEl);
      }
      if (msg.imageURL && /^https?:\/\//i.test(msg.imageURL)) {
        const preview = document.createElement("div");
        preview.className = "msg-image-preview";
        const img = document.createElement("img");
        img.className = "msg-image";
        img.src = msg.imageURL;
        img.alt = "Attached image";
        img.loading = "lazy";
        img.addEventListener("click", () => openImageLightbox(msg.imageURL));
        img.addEventListener("error", () => {
          img.remove();
          const unavailable = document.createElement("span");
          unavailable.className = "msg-image-fallback";
          unavailable.textContent = "Image preview unavailable";
          preview.prepend(unavailable);
        }, { once: true });
        const link = document.createElement("a");
        link.href = msg.imageURL;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = msg.imageURL;
        preview.append(img, link);
        bodyCol.append(preview);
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

    const messageActions = [
      mkBtn("😊", "Add Reaction", e => {
        e.stopPropagation();
        openEmojiPopover(e.currentTarget, { mode: "reaction", messageId: msg.id });
      }),
      mkBtn("↩", "Reply", () => {
        replyToMessage = msg;
        renderReplyBanner();
        $("message-input").focus();
      }),
      mkBtn("⧉", "Copy Message", () => {
        copyText(msg.text || msg.imageURL || "", "Message copied.")
          .catch(error => showError(error, "Could not copy message"));
      }),
      mkBtn(
        isMessageBookmarked(currentTarget(), msg.id) ? "★" : "☆",
        "Save Message",
        () => toggleMessageBookmark(msg)
      )
    ];

    if (viewMode === "server" && msg.senderId !== currentUser.uid) {
      messageActions.push(
        mkBtn("⚑", "Report Message", () => openReportMessageModal(msg))
      );
    }

    if (viewMode !== "server" || hasServerPermission("manageMessages", activeServer)) {
      messageActions.push(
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
    }
    actions.append(...messageActions);

    const canEdit = msg.senderId === currentUser.uid;
    const canDelete =
      canEdit || (viewMode === "server" && hasServerPermission("manageMessages", activeServer));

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
            deleteMessageWithConfirmation(msg);
          },
          true
        )
      );
    }

    row.append(gutter, bodyCol, actions);
    row.addEventListener("contextmenu", event => {
      const link = event.target.closest("a.md-link");
      openMessageContextMenu(event, msg, link?.href || "");
    });
    container.append(row);
    if (jumpToMessageId && msg.id === jumpToMessageId) {
      const targetRow = row;
      requestAnimationFrame(() => targetRow.scrollIntoView({ block: "center" }));
      jumpToMessageId = null;
    }
    prevMsg = msg;
  });

  const renderedTarget = currentTarget();
  if (
    failedSend &&
    renderedTarget &&
    !q &&
    targetPreferenceKey(renderedTarget) === failedSend.targetKey
  ) {
    const failedRow = document.createElement("div");
    failedRow.className = "failed-message-row";
    const copy = document.createElement("span");
    copy.textContent = "Message failed to send.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn btn-secondary";
    retry.textContent = "Retry";
    retry.addEventListener("click", () => retryFailedSend());
    failedRow.append(copy, retry);
    container.append(failedRow);
  }

  if (stickToBottom && !q) {
    container.scrollTop = container.scrollHeight;
  } else if (!q) {
    container.scrollTop = previousScrollTop;
  }
  updateJumpToLatestButton();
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
  const existing = wrap.querySelector(".attach-preview-image");
  existing?.remove();
  const image = document.createElement("img");
  image.className = "attach-preview-image";
  image.src = pendingImageURL;
  image.alt = "Image preview";
  image.addEventListener("error", () => image.remove(), { once: true });
  wrap.prepend(image);
}

async function retryFailedSend(button = null) {
  if (!failedSend) return;
  const attempt = failedSend;
  if (button) button.disabled = true;
  try {
    await sendMessage(
      attempt.target,
      { ...profile, uid: currentUser.uid },
      { ...attempt.payload, messageId: attempt.messageId }
    );
    failedSend = null;
    let draftWarning = false;
    try {
      await savePrivateDraft(currentUser.uid, attempt.target, { text: "", imageURL: "" });
      draftCache.delete(attempt.targetKey);
      pendingDraftWrites.delete(attempt.targetKey);
    } catch (storageError) {
      console.warn("Message sent, but its saved draft could not be cleared:", storageError);
      draftWarning = true;
    }
    const visibleTarget = currentTarget();
    if (visibleTarget && targetPreferenceKey(visibleTarget) === attempt.targetKey) {
      const composerMatchesRetry =
        $("message-input").value === attempt.payload.text &&
        pendingImageURL === attempt.payload.imageURL;
      if (composerMatchesRetry) {
        $("message-input").value = "";
        $("message-input").style.height = "auto";
        pendingImageURL = "";
        replyToMessage = null;
        renderReplyBanner();
        renderAttachPreview();
      }
      if (!draftWarning) saveDraft(attempt.target);
      updateCharacterCounter();
    }
    toast(
      draftWarning ? "Message sent, but its saved draft could not be cleared." : "Message sent.",
      draftWarning ? "error" : "success"
    );
    renderMessages();
  } catch (error) {
    if (error?.messageId) attempt.messageId = error.messageId;
    showError(error, "Message retry failed");
    if (button) button.disabled = false;
  }
}

// ===== Navigation & Subscriptions =====
function openPendingMessagePermalink(kind) {
  const route = pendingMessagePermalink;
  if (!route || route.target.kind !== kind) return;
  pendingMessagePermalink = null;
  const resolved = resolveMessageRouteTarget(route, { servers, conversations });
  if (!resolved) {
    toast("That message link is unavailable or you do not have access.", "error");
    return;
  }
  jumpToMessageId = resolved.messageId;
  if (kind === "channel") {
    pendingChannelId = resolved.channelId;
    openServer(resolved.server);
    return;
  }
  openConversation(resolved.conversation);
}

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
  $("clear-search-btn").classList.add("hidden");
  $("typing-bar").textContent = "";
  messageUnreadCount = 0;
  newMessageDividerId = null;
  renderReplyBanner();
  renderAttachPreview();
  updateJumpToLatestButton();
}

function attachChatListeners(target) {
  teardownChatListeners();
  messageSnapshotLoaded = false;
  messageUnreadCount = 0;
  newMessageDividerId = null;
  const targetKey = targetPreferenceKey(target);
  const linkedMessageId = jumpToMessageId;
  restoreDraft(target);
  renderMessageSkeletons();
  messageUnsub = subscribeMessages(
    target,
    items => {
      const messagesElement = $("messages");
      const wasAtBottom =
        messagesElement.scrollHeight - messagesElement.scrollTop - messagesElement.clientHeight < 120;
      const previousIds = new Set(currentMessages.map(message => message.id));
      const firstSnapshot = !messageSnapshotLoaded;
      currentMessages = items;
      if (firstSnapshot) {
        messageSnapshotLoaded = true;
        const marker = privatePreferences.readMarkers[targetKey];
        const markerIndex = marker ? items.findIndex(message => message.id === marker) : -1;
        if (markerIndex >= 0) {
          const afterMarker = items.slice(markerIndex + 1);
          const unread = afterMarker.filter(message => message.senderId !== currentUser.uid);
          messageUnreadCount = unread.length;
          newMessageDividerId = unread[0]?.id || null;
          if (target.kind === "channel") persistReadMarker(target, items[markerIndex]);
        } else if (items.length) {
          const latest = items[items.length - 1];
          persistReadMarker(target, latest);
        }
      } else {
        const incoming = items.filter(message =>
          !previousIds.has(message.id) && message.senderId !== currentUser.uid
        );
        if (incoming.length) {
          if (wasAtBottom) {
            messageUnreadCount = 0;
            newMessageDividerId = null;
            const latest = items[items.length - 1];
            persistReadMarker(target, latest);
          } else {
            messageUnreadCount += incoming.length;
            newMessageDividerId ||= incoming[0].id;
          }
          incoming.forEach(message => notifyIncomingMessage(message, target));
        }
      }
      renderMessages();
      if (target.kind === "channel") renderChannels();
    },
    err => {
      messageSnapshotLoaded = true;
      $("messages").replaceChildren();
      const error = document.createElement("div");
      error.className = "sidebar-empty";
      error.textContent = "Messages could not be loaded. Check your connection and try again.";
      $("messages").append(error);
      showError(err, "Could not load messages");
    },
    linkedMessageId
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
  saveDraft();
  viewMode = "home";
  activeServer = null;
  activeChannel = null;
  activeConversation = null;
  selectedPeer = null;
  if (serverRolesUnsub) {
    serverRolesUnsub();
    serverRolesUnsub = null;
  }
  if (channelsUnsub) { channelsUnsub(); channelsUnsub = null; }
  teardownChatListeners();
  closePopovers();

  $("dm-sidebar-header").classList.remove("hidden");
  $("server-sidebar-header").classList.add("hidden");
  $("dm-nav-content").classList.remove("hidden");
  $("server-nav-content").classList.add("hidden");
  $("nav-friends-btn").classList.add("active");

  $("welcome-panel").classList.remove("hidden");
  $("discover-panel")?.classList.add("hidden");
  $("feed-panel")?.classList.add("hidden");
  $("profile-panel")?.classList.add("hidden");
  $("nav-discover-btn")?.classList.remove("active");
  $("nav-feed-btn")?.classList.remove("active");
  $("nav-profile-btn")?.classList.remove("active");
  $("chat-panel").classList.add("hidden");
  $("call-actions").classList.add("hidden");
  $("pinned-btn").classList.add("hidden");
  $("members-toggle-btn").classList.add("hidden");
  $("channel-search-wrap").classList.add("hidden");
  $("saved-messages-btn").classList.add("hidden");
  $("jump-to-latest-btn").classList.add("hidden");

  $("stage-icon").textContent = "👥";
  $("chat-title").textContent = "Friends & People";
  $("chat-subtitle").textContent = "Find someone to message, or create a server to hang out.";

  renderServerRail();
  renderConversationList();
  renderMemberList();
}

async function openConversation(conv) {
  saveDraft();
  viewMode = "dm";
  activeServer = null;
  activeChannel = null;
  activeConversation = conv;
  selectedPeer = null;
  if (channelsUnsub) { channelsUnsub(); channelsUnsub = null; }
  if (serverRolesUnsub) { serverRolesUnsub(); serverRolesUnsub = null; }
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
  $("discover-panel")?.classList.add("hidden");
  $("feed-panel")?.classList.add("hidden");
  $("profile-panel")?.classList.add("hidden");
  $("nav-discover-btn")?.classList.remove("active");
  $("nav-feed-btn")?.classList.remove("active");
  $("nav-profile-btn")?.classList.remove("active");
  $("chat-panel").classList.remove("hidden");
  $("call-actions").classList.toggle("hidden", isGroup);
  $("pinned-btn").classList.remove("hidden");
  $("members-toggle-btn").classList.toggle("hidden", !isGroup);
  $("channel-search-wrap").classList.remove("hidden");
  $("saved-messages-btn").classList.remove("hidden");

  $("stage-icon").textContent = isGroup ? "G" : "@";
  $("chat-title").textContent = isGroup
    ? conv.name
    : selectedPeer?.displayName || selectedPeer?.username || "Direct Message";
  $("chat-subtitle").textContent = isGroup
    ? `${conv.participantIds.length} members`
    : selectedPeer?.statusText || `@${selectedPeer?.username || "user"}`;
  $("message-input").placeholder = `Message ${isGroup ? conv.name : `@${selectedPeer?.username || "user"}`}`;
  syncComposerState();
  savePrivatePreferences(rememberPrivateTarget(privatePreferences, {
    kind: "dm",
    id: conv.id,
    label: isGroup ? conv.name : selectedPeer?.displayName || selectedPeer?.username || "Direct message"
  }));

  attachChatListeners({ kind: "dm", id: conv.id });
  markConversationRead(conv.id, currentUser.uid).catch(() => {});

  renderServerRail();
  renderConversationList();
  renderMemberList();
}

function openServer(server) {
  const previousServerId = activeServer?.id;
  saveDraft();
  viewMode = "server";
  activeServer = server;
  activeConversation = null;
  if (previousServerId !== server.id) {
    activeChannel = null;
    channels = [];
  }
  selectedPeer = null;
  closePopovers();

  $("dm-sidebar-header").classList.add("hidden");
  $("server-sidebar-header").classList.remove("hidden");
  $("dm-nav-content").classList.add("hidden");
  $("server-nav-content").classList.remove("hidden");
  $("active-server-name").textContent = server.name;
  $("active-server-count").textContent = serverMemberCountLabel(server);

  if (myMuteUnsub) myMuteUnsub();
  myMute = null;
  if (currentUser?.uid) {
    myMuteUnsub = subscribeMyMute(
      server.id,
      currentUser.uid,
      mute => {
        myMute = mute;
        if (activeServer?.id === server.id) syncComposerState();
      },
      () => {}
    );
  }

  if (serverRolesUnsub) serverRolesUnsub();
  serverRolesUnsub = subscribeServerRoles(
    server.id,
    roles => {
      serverRolesCache.set(server.id, roles);
      if (activeServer?.id === server.id) {
        renderChannels();
        renderMemberList();
      }
    },
    err => showError(err, "Could not load server roles")
  );

  if (channelsUnsub) channelsUnsub();
  channelsUnsub = subscribeChannels(
    server.id,
    async items => {
      const hasSnapshot = channelSnapshotsLoaded.has(server.id);
      const incomingChannels = [];
      if (hasSnapshot) {
        items.forEach(channel => {
          const key = `${server.id}:${channel.id}`;
          const previous = previousChannelMessages.get(key);
          const lastMessageAt = channel.lastMessageAt?.toMillis?.() || 0;
          if (
            channel.type === "text" &&
            previous &&
            lastMessageAt > previous.lastMessageAt &&
            channel.lastSenderId !== currentUser.uid &&
            channel.lastMessage !== previous.lastMessage &&
            !(viewMode === "server" && activeServer?.id === server.id && activeChannel?.id === channel.id)
          ) incomingChannels.push(channel);
        });
      }
      channels = items;
      items.forEach(channel => previousChannelMessages.set(`${server.id}:${channel.id}`, {
        lastMessageAt: channel.lastMessageAt?.toMillis?.() || 0,
        lastMessage: channel.lastMessage || "",
        lastSenderId: channel.lastSenderId || ""
      }));
      channelSnapshotsLoaded.add(server.id);
      if (incomingChannels.length) {
        await getUsersByIds(
          [...new Set(incomingChannels.map(channel => channel.lastSenderId).filter(Boolean))],
          usersCache
        ).catch(error => console.warn("Could not load channel notification profiles:", error));
        incomingChannels.forEach(channel => notifyIncomingMessage({
          text: channel.lastMessage || "New message",
          senderId: channel.lastSenderId,
          senderDisplayName: usersCache.get(channel.lastSenderId)?.displayName || "New message"
        }, { kind: "channel", serverId: server.id, id: channel.id }));
      }
      renderChannels();
      if (pendingChannelId) {
        const pending = channels.find(channel => channel.id === pendingChannelId);
        if (pending?.type === "text") {
          pendingChannelId = null;
          selectTextChannel(pending);
          return;
        }
        pendingChannelId = null;
        jumpToMessageId = null;
        toast("That channel is no longer available.", "error");
      }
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
  saveDraft();
  activeChannel = channel;
  $("welcome-panel").classList.add("hidden");
  $("discover-panel")?.classList.add("hidden");
  $("feed-panel")?.classList.add("hidden");
  $("profile-panel")?.classList.add("hidden");
  $("nav-discover-btn")?.classList.remove("active");
  $("nav-feed-btn")?.classList.remove("active");
  $("nav-profile-btn")?.classList.remove("active");
  $("chat-panel").classList.remove("hidden");
  $("call-actions").classList.add("hidden");
  $("pinned-btn").classList.remove("hidden");
  $("members-toggle-btn").classList.remove("hidden");
  $("channel-search-wrap").classList.remove("hidden");
  $("saved-messages-btn").classList.remove("hidden");

  $("stage-icon").textContent = "#";
  $("chat-title").textContent = channel.name;
  $("chat-subtitle").textContent = channel.topic || `Welcome to #${channel.name}`;
  syncComposerState();
  savePrivatePreferences(rememberPrivateTarget(privatePreferences, {
    kind: "channel",
    serverId: activeServer.id,
    id: channel.id,
    label: `#${channel.name}`,
    serverName: activeServer.name
  }));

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
      await disconnectVoiceChannelAudio();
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
    await connectVoiceChannelAudio({
      serverId: activeServer.id,
      channelId: channel.id,
      uid: currentUser.uid,
      muted: isLocalMuted,
      deafened: isLocalDeafened
    });
    toast(`Joined voice channel ${channel.name}`, "success");
  } catch (err) {
    await disconnectVoiceChannelAudio();
    if (connectedVoice?.channelId === channel.id) {
      await leaveVoiceChannel(connectedVoice.serverId, connectedVoice.channelId, currentUser.uid).catch(() => {});
      connectedVoice = null;
      renderVoiceConnectedStrip();
    }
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
    who.textContent = serverMemberName(msg.senderId, msg.senderDisplayName || msg.senderUsername);
    const unpin = document.createElement("button");
    unpin.className = "reply-cancel";
    unpin.textContent = "Unpin";
    unpin.addEventListener("click", async () => {
      const target = activeTarget();
      if (target) await togglePinMessage(target, msg.id, false).catch(() => {});
    });
    if (viewMode !== "server" || hasServerPermission("manageMessages", activeServer)) {
      head.append(who, unpin);
    } else {
      head.append(who);
    }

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
          input.dispatchEvent(new Event("input", { bubbles: true }));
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
      addServerColorPresets(form, form.querySelector("#srv-color"));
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
      if (hasServerPermission("manageServer")) {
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
      <label id="ch-readonly-wrap" class="toggle-row${defaultType === "voice" ? " hidden" : ""}">
        <input id="ch-readonly" type="checkbox">
        <span>Read-only (only staff can post)</span>
      </label>
      <label id="ch-slowmode-wrap"${defaultType === "voice" ? ' class="hidden"' : ""}>Slowmode
        <select id="ch-slowmode" class="field">
          ${SLOWMODE_OPTIONS.map(o => `<option value="${o.value}">${o.label}</option>`).join("")}
        </select>
      </label>
    `;
    const typeSelect = form.querySelector("#ch-type");
    const readonlyWrap = form.querySelector("#ch-readonly-wrap");
    const slowmodeWrap = form.querySelector("#ch-slowmode-wrap");
    typeSelect.addEventListener("change", () => {
      const isVoice = typeSelect.value === "voice";
      readonlyWrap.classList.toggle("hidden", isVoice);
      slowmodeWrap.classList.toggle("hidden", isVoice);
    });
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
          readOnly: type === "text" && modal.querySelector("#ch-readonly").checked,
          slowmodeSeconds: type === "text" ? Number(modal.querySelector("#ch-slowmode").value) || 0 : 0,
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
      ${channel.type === "voice" ? "" : `<label class="toggle-row"><input id="edit-ch-readonly" type="checkbox"${channel.readOnly ? " checked" : ""}><span>Read-only (only staff can post)</span></label>`}
      ${channel.type === "voice" ? "" : `<label>Slowmode<select id="edit-ch-slowmode" class="field">${SLOWMODE_OPTIONS.map(o => `<option value="${o.value}"${(channel.slowmodeSeconds || 0) === o.value ? " selected" : ""}>${o.label}</option>`).join("")}</select></label>`}
    `;
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn btn-danger";
    del.style.marginRight = "auto";
    del.textContent = "Delete";
    del.onclick = () => {
      const serverId = activeServer.id;
      const heading = document.createElement("h2");
      heading.textContent = "Delete channel?";
      const description = document.createElement("p");
      description.textContent = `Remove #${channel.name}? Its nested message history may remain stored in Firestore.`;
      const confirmActions = document.createElement("div");
      confirmActions.className = "modal-actions";
      const cancelDelete = document.createElement("button");
      cancelDelete.type = "button";
      cancelDelete.className = "btn btn-link";
      cancelDelete.textContent = "Go Back";
      cancelDelete.onclick = () => modal.replaceChildren(form);
      const confirmDelete = document.createElement("button");
      confirmDelete.type = "button";
      confirmDelete.className = "btn btn-danger";
      confirmDelete.textContent = "Delete Channel";
      confirmDelete.onclick = async () => {
        confirmDelete.disabled = true;
        try {
          await deleteChannel(serverId, channel.id);
          if (activeChannel?.id === channel.id) activeChannel = null;
          close();
          toast("Channel deleted.");
        } catch (error) {
          showError(error, "Could not delete channel");
          confirmDelete.disabled = false;
        }
      };
      confirmActions.append(cancelDelete, confirmDelete);
      modal.replaceChildren(heading, description, confirmActions);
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
        const nextReadOnly = channel.type === "voice" ? undefined : modal.querySelector("#edit-ch-readonly").checked;
        const nextSlowmode = channel.type === "voice" ? undefined : Number(modal.querySelector("#edit-ch-slowmode").value) || 0;
        await updateChannel(activeServer.id, channel.id, {
          name: modal.querySelector("#edit-ch-name").value,
          topic: modal.querySelector("#edit-ch-topic").value,
          type: channel.type,
          ...(channel.type === "voice" ? {} : { readOnly: nextReadOnly, slowmodeSeconds: nextSlowmode })
        });
        if (channel.type !== "voice" && (Boolean(channel.readOnly) !== nextReadOnly || (channel.slowmodeSeconds || 0) !== nextSlowmode)) {
          logAuditEvent(activeServer.id, currentUser.uid, {
            action: "channel_mod_settings",
            targetId: channel.name,
            reason: `readOnly=${nextReadOnly}, slowmode=${nextSlowmode}s`
          }).catch(() => {});
        }
        close();
        toast("Channel updated.", "success");
      } catch (err) {
        showError(err, "Could not update channel");
      }
    });
    modal.append(form);
  });
}

function openServerNicknameModal(member) {
  if (!activeServer || member.uid !== currentUser?.uid) return;
  const serverId = activeServer.id;
  openModal("Server Nickname", `Choose how you appear in ${activeServer.name}.`, (modal, close) => {
    const form = document.createElement("form");
    const label = document.createElement("label");
    label.textContent = "Nickname";
    const input = document.createElement("input");
    input.className = "field";
    input.maxLength = 32;
    input.value = activeServer.nicknames?.[member.uid] || "";
    input.placeholder = member.displayName || member.username || "Nickname";
    label.append(input);
    const help = document.createElement("p");
    help.className = "modal-help";
    help.textContent = "Leave this blank and save to remove your server nickname.";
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
    save.textContent = "Save Nickname";
    actions.append(cancel, save);
    form.append(label, help, actions);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      try {
        const nickname = input.value.trim().slice(0, 32);
        await setServerNickname(serverId, currentUser.uid, nickname);
        activeServer.nicknames = { ...(activeServer.nicknames || {}) };
        if (nickname) activeServer.nicknames[currentUser.uid] = nickname;
        else delete activeServer.nicknames[currentUser.uid];
        close();
        renderMemberList();
        renderMessages();
        toast(nickname ? "Server nickname updated." : "Server nickname removed.", "success");
      } catch (error) {
        showError(error, "Could not update server nickname");
      }
    });
    modal.append(form);
  });
}

function openServerRolesModal() {
  if (!activeServer || activeServer.ownerId !== currentUser?.uid) return;
  const serverId = activeServer.id;
  openModal("Manage Server Roles", "Create server-specific roles and choose their limited permissions.", (modal, close) => {
    const roleList = document.createElement("div");
    roleList.className = "server-role-list";
    const form = document.createElement("form");
    form.className = "server-role-form";
    const nameLabel = document.createElement("label");
    nameLabel.textContent = "Role name";
    const nameInput = document.createElement("input");
    nameInput.className = "field";
    nameInput.required = true;
    nameInput.minLength = 2;
    nameInput.maxLength = 24;
    nameLabel.append(nameInput);
    const colorLabel = document.createElement("label");
    colorLabel.textContent = "Role color";
    const colorInput = document.createElement("input");
    colorInput.className = "field";
    colorInput.type = "color";
    colorInput.value = "#5865f2";
    colorLabel.append(colorInput);
    const permissionsTitle = document.createElement("strong");
    permissionsTitle.className = "server-role-permissions-title";
    permissionsTitle.textContent = "Permissions";
    const permissionInputs = new Map();
    const permissionsList = document.createElement("div");
    permissionsList.className = "server-role-permissions";
    SERVER_ROLE_PERMISSIONS.forEach(permission => {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = permission.id;
      permissionInputs.set(permission.id, checkbox);
      const text = document.createElement("span");
      text.textContent = permission.label;
      label.append(checkbox, text);
      permissionsList.append(label);
    });
    const formActions = document.createElement("div");
    formActions.className = "modal-actions";
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "btn btn-link";
    reset.textContent = "New Role";
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "btn btn-primary";
    save.textContent = "Create Role";
    formActions.append(reset, save);
    form.append(nameLabel, colorLabel, permissionsTitle, permissionsList, formActions);
    modal.append(roleList, form);

    let editingRoleId = null;
    const clearForm = () => {
      editingRoleId = null;
      form.reset();
      colorInput.value = "#5865f2";
      save.textContent = "Create Role";
    };
    const renderRoles = roles => {
      serverRolesCache.set(serverId, roles);
      roleList.replaceChildren();
      if (!roles.length) {
        const empty = document.createElement("p");
        empty.className = "modal-help";
        empty.textContent = "No custom roles yet.";
        roleList.append(empty);
        return;
      }
      roles.forEach(role => {
        const row = document.createElement("div");
        row.className = "server-role-row";
        const details = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = role.name;
        title.style.color = role.color;
        const description = document.createElement("small");
        description.textContent = (role.permissions || []).map(id =>
          SERVER_ROLE_PERMISSIONS.find(permission => permission.id === id)?.label || id
        ).join(" · ") || "No permissions";
        details.append(title, description);
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "btn btn-secondary";
        edit.textContent = "Edit";
        edit.onclick = () => {
          editingRoleId = role.id;
          nameInput.value = role.name;
          colorInput.value = role.color || "#5865f2";
          permissionInputs.forEach((checkbox, id) => {
            checkbox.checked = (role.permissions || []).includes(id);
          });
          save.textContent = "Save Role";
        };
        const assigned = Object.values(activeServer?.roles || {}).includes(role.id);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "btn btn-danger";
        remove.textContent = "Delete";
        remove.disabled = assigned;
        remove.title = assigned ? "Reassign members before deleting this role." : "Delete this role";
        remove.onclick = async () => {
          try {
            await deleteServerRole(serverId, role.id);
            renderRoles((await listServerRoles(serverId)));
            clearForm();
          } catch (error) {
            showError(error, "Could not delete role");
          }
        };
        row.append(details, edit, remove);
        roleList.append(row);
      });
    };
    const reloadRoles = async () => {
      try {
        renderRoles(await listServerRoles(serverId));
      } catch (error) {
        showError(error, "Could not load server roles");
      }
    };
    reset.onclick = clearForm;
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const input = {
        name: nameInput.value,
        color: colorInput.value,
        permissions: [...permissionInputs.values()]
          .filter(checkbox => checkbox.checked)
          .map(checkbox => checkbox.value)
      };
      const duplicate = (serverRolesCache.get(serverId) || []).some(role =>
        role.id !== editingRoleId && role.name.toLowerCase() === input.name.trim().toLowerCase()
      );
      if (duplicate) {
        showError(new Error("Role names must be unique within this server."), "Could not save role");
        return;
      }
      try {
        if (editingRoleId) await updateServerRole(serverId, editingRoleId, input);
        else await createServerRole(serverId, currentUser.uid, input, (serverRolesCache.get(serverId) || []).length);
        clearForm();
        await reloadRoles();
        renderChannels();
        renderMemberList();
        toast("Server role saved.", "success");
      } catch (error) {
        showError(error, "Could not save role");
      }
    });
    reloadRoles();
  });
}

function openAmbientAudioModal() {
  openModal("Ambient Sound", "A quiet, original synth ambience. Playback is off unless you start it.", (modal, close) => {
    const help = document.createElement("p");
    help.className = "modal-help";
    help.textContent = "This sound is generated locally with Web Audio; no music files or third-party tracks are used.";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "btn btn-primary ambient-audio-toggle";
    const volumeLabel = document.createElement("label");
    volumeLabel.textContent = "Volume";
    const volume = document.createElement("input");
    volume.type = "range";
    volume.className = "ambient-volume";
    volume.min = "0";
    volume.max = "1";
    volume.step = "0.01";
    volume.value = String(ambientVolume);
    volume.setAttribute("aria-label", "Ambient sound volume");
    const volumeValue = document.createElement("span");
    volumeValue.className = "ambient-volume-value";
    const updateLabel = () => {
      toggle.textContent = ambientPlaying ? "Pause ambience" : "Play ambience";
      toggle.setAttribute("aria-pressed", String(ambientPlaying));
      volumeValue.textContent = `${Math.round(ambientVolume * 100)}%`;
      $("ambient-audio-btn").classList.toggle("active", ambientPlaying);
      $("ambient-audio-btn").setAttribute("aria-pressed", String(ambientPlaying));
    };
    toggle.onclick = async () => {
      try {
        if (!ambientAudio) {
          ambientAudio = createAmbientAudio();
          ambientAudio.setVolume(ambientVolume);
        }
        if (ambientPlaying) await ambientAudio.pause();
        else await ambientAudio.play();
        ambientPlaying = !ambientPlaying;
        updateLabel();
      } catch (error) {
        showError(error, "Could not play ambient sound");
      }
    };
    volume.addEventListener("input", () => {
      saveAmbientVolume(volume.value);
      updateLabel();
    });
    volumeLabel.append(volume);
    const volumeRow = document.createElement("div");
    volumeRow.className = "ambient-volume-row";
    volumeRow.append(volumeLabel, volumeValue);
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const done = document.createElement("button");
    done.type = "button";
    done.className = "btn btn-link";
    done.textContent = "Done";
    done.onclick = close;
    actions.append(done);
    updateLabel();
    modal.append(help, toggle, volumeRow, actions);
  });
}

function openServerSettingsModal() {
  if (!activeServer || !hasServerPermission("manageServer")) return;
  openModal("Server Settings", `Manage ${activeServer.name}.`, (modal, close) => {
    const form = document.createElement("form");
    form.innerHTML = `
      <label>Server Name<input id="ss-name" class="field" required maxlength="60" value="${activeServer.name.replace(/"/g, "&quot;")}"></label>
      <label>Description<input id="ss-desc" class="field" maxlength="200" value="${(activeServer.description || "").replace(/"/g, "&quot;")}"></label>
      <label>Icon URL<input id="ss-icon" class="field" type="url" value="${(activeServer.iconURL || "").replace(/"/g, "&quot;")}"></label>
      <label>Accent Color<input id="ss-color" class="field" type="color" value="${activeServer.iconColor || "#5865f2"}" style="height:40px;padding:4px"></label>
    `;
    addServerColorPresets(form, form.querySelector("#ss-color"));
    const welcomeLabel = document.createElement("label");
    welcomeLabel.textContent = "Welcome Message";
    const welcomeInput = document.createElement("textarea");
    welcomeInput.id = "ss-welcome";
    welcomeInput.className = "field";
    welcomeInput.maxLength = 500;
    welcomeInput.rows = 4;
    welcomeInput.placeholder = "A short message shown at the top of the default channel.";
    welcomeInput.value = activeServer.welcomeMessage || "";
    welcomeLabel.append(welcomeInput);
    form.append(welcomeLabel);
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
          iconColor: modal.querySelector("#ss-color").value,
          welcomeMessage: modal.querySelector("#ss-welcome").value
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
  const initialTheme = normalizeThemeSettings(profile.theme, profile.customTheme);
  openModal("Settings", "Personalize Orbit's appearance, profile, and notifications.", (modal, close, setCloseHandler, setCloseGuard) => {
    modal.classList.add("settings-modal");
    modal.setAttribute("aria-labelledby", "settings-title");
    modal.setAttribute("aria-describedby", "settings-description");
    modal.querySelector("h2").id = "settings-title";
    modal.querySelector("p").id = "settings-description";

    let themeState = normalizeThemeSettings(initialTheme.theme, initialTheme.customTheme);
    let profileSaved = false;
    let isDirty = false;
    let discardButton = null;
    let saveButton = null;
    const markDirty = () => {
      isDirty = true;
      if (discardButton) discardButton.disabled = false;
      if (saveButton) saveButton.disabled = false;
    };
    setCloseGuard(() => !isDirty || window.confirm("Discard your unsaved settings changes?"));

    const form = document.createElement("form");
    form.className = "settings-form";
    form.noValidate = true;
    form.addEventListener("input", markDirty);
    form.addEventListener("change", markDirty);
    const layout = document.createElement("div");
    layout.className = "settings-layout";
    const nav = document.createElement("nav");
    nav.className = "settings-nav";
    nav.setAttribute("aria-label", "Settings sections");
    const tabList = document.createElement("div");
    tabList.className = "settings-tabs";
    tabList.setAttribute("role", "tablist");
    tabList.setAttribute("aria-label", "Settings sections");
    const updateTabOrientation = () => {
      tabList.setAttribute("aria-orientation", window.innerWidth <= 780 ? "horizontal" : "vertical");
    };
    updateTabOrientation();
    window.addEventListener("resize", updateTabOrientation);
    setCloseHandler(() => {
      window.removeEventListener("resize", updateTabOrientation);
      if (!profileSaved) applyTheme(document.documentElement, profile);
    });
    const pages = document.createElement("div");
    pages.className = "settings-pages";
    const tabs = [];
    const pageMap = new Map();

    const sections = [
      ["appearance", "Appearance", "◐"],
      ["profile", "Profile", "◎"],
      ["preferences", "Preferences", "⚙"]
    ];
    const activateSection = (sectionId, focusTab = false) => {
      for (const [id, tab] of tabs) {
        const active = id === sectionId;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        pageMap.get(id).hidden = !active;
        if (active && focusTab) tab.focus();
      }
    };
    for (const [id, labelText, iconText] of sections) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.id = `settings-tab-${id}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", `settings-page-${id}`);
      tab.setAttribute("aria-selected", String(id === "appearance"));
      tab.tabIndex = id === "appearance" ? 0 : -1;
      const icon = document.createElement("span");
      icon.className = "settings-nav-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = iconText;
      const label = document.createElement("span");
      label.textContent = labelText;
      tab.append(icon, label);
      tab.addEventListener("click", () => activateSection(id));
      tabList.append(tab);
      tabs.push([id, tab]);

      const page = document.createElement("section");
      page.className = "settings-page";
      page.id = `settings-page-${id}`;
      page.setAttribute("role", "tabpanel");
      page.setAttribute("aria-labelledby", tab.id);
      page.tabIndex = 0;
      page.hidden = id !== "appearance";
      pageMap.set(id, page);
      pages.append(page);
    }
    tabList.addEventListener("keydown", event => {
      const currentIndex = tabs.findIndex(([, tab]) => tab === document.activeElement);
      if (currentIndex < 0) return;
      let nextIndex = currentIndex;
      if (event.key === "ArrowDown" || event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
      else if (event.key === "ArrowUp" || event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = tabs.length - 1;
      else return;
      event.preventDefault();
      activateSection(tabs[nextIndex][0], true);
    });

    const navMeta = document.createElement("p");
    navMeta.className = "settings-nav-meta";
    navMeta.textContent = "Orbit Messenger is created and maintained by Synapsicle Studios. ";
    const kofiLink = document.createElement("a");
    kofiLink.href = "https://ko-fi.com/synapsicle";
    kofiLink.target = "_blank";
    kofiLink.rel = "noopener noreferrer";
    kofiLink.textContent = "Support on Ko-fi";
    navMeta.append(kofiLink);
    nav.append(tabList, navMeta);

    const addPageHeading = (page, title, description) => {
      const heading = document.createElement("h3");
      heading.textContent = title;
      const intro = document.createElement("p");
      intro.className = "settings-page-intro";
      intro.textContent = description;
      page.append(heading, intro);
    };
    const addField = (parent, id, labelText, type, value, options = {}) => {
      const label = document.createElement("label");
      label.className = `settings-field${options.fullWidth ? " full-width" : ""}`;
      const caption = document.createElement("span");
      caption.textContent = labelText;
      const control = document.createElement(type === "textarea" ? "textarea" : type === "select" ? "select" : "input");
      control.id = id;
      control.className = "field";
      if (type === "select") {
        options.choices.forEach(([choiceValue, choiceLabel]) => {
          const option = document.createElement("option");
          option.value = choiceValue;
          option.textContent = choiceLabel;
          option.selected = String(value) === choiceValue;
          control.append(option);
        });
      } else {
        if (type !== "textarea") control.type = type;
        control.value = value ?? "";
      }
      if (options.required) control.required = true;
      if (options.maxLength) control.maxLength = options.maxLength;
      if (options.placeholder) control.placeholder = options.placeholder;
      if (options.rows) control.rows = options.rows;
      label.append(caption, control);
      parent.append(label);
      return control;
    };

    const appearancePage = pageMap.get("appearance");
    addPageHeading(appearancePage, "Appearance", "Choose a palette for your Orbit workspace. Your selection is previewed now and saved when you apply changes.");
    const themeGrid = document.createElement("div");
    themeGrid.className = "settings-theme-grid";
    const themeButtons = new Map();
    const previewPalette = themeId => {
      if (themeId === "custom") {
        return {
          background: themeState.customTheme.background,
          sidebar: themeState.customTheme.sidebar,
          panel: themeState.customTheme.panel,
          accent: themeState.customTheme.accent,
          text: themeState.customTheme.text
        };
      }
      const theme = THEME_CATALOG.find(item => item.id === themeId);
      const [background, sidebar, panel, accent] = theme.colors;
      const textColors = { light: "#35373c", sakura: "#3f2834" };
      return { background, sidebar, panel, accent, text: textColors[themeId] || "#f2f3f5" };
    };
    const syncThemeCards = () => {
      for (const theme of THEME_CATALOG) {
        const button = themeButtons.get(theme.id);
        button.setAttribute("aria-pressed", String(themeState.theme === theme.id));
        const colors = previewPalette(theme.id);
        button.style.setProperty("--preview-bg", colors.background);
        button.style.setProperty("--preview-sidebar", colors.sidebar);
        button.style.setProperty("--preview-panel", colors.panel);
        button.style.setProperty("--preview-accent", colors.accent);
        button.style.setProperty("--preview-text", colors.text);
      }
    };
    const customColors = document.createElement("div");
    customColors.className = "settings-custom-colors";
    customColors.id = "theme-custom-controls";
    const customHeading = document.createElement("h4");
    customHeading.textContent = "Custom palette";
    customColors.append(customHeading);
    const colorFields = [
      ["background", "App background"], ["sidebar", "Sidebar"], ["panel", "Chat panels"],
      ["accent", "Accent"], ["text", "Main text"]
    ];
    colorFields.forEach(([key, labelText]) => {
      const control = addField(customColors, `up-theme-${key}`, labelText, "color", themeState.customTheme[key]);
      control.addEventListener("input", () => {
        themeState = normalizeThemeSettings(themeState.theme, {
          ...themeState.customTheme,
          [key]: control.value
        });
        syncThemeCards();
        if (themeState.theme === "custom") applyTheme(document.documentElement, themeState);
      });
    });
    customColors.hidden = themeState.theme !== "custom";

    THEME_CATALOG.forEach(theme => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "settings-theme-card";
      button.setAttribute("aria-label", `Select ${theme.label} theme`);
      button.setAttribute("aria-pressed", "false");
      const preview = document.createElement("span");
      preview.className = "theme-preview";
      preview.setAttribute("aria-hidden", "true");
      const rail = document.createElement("span");
      rail.className = "theme-preview-rail";
      const content = document.createElement("span");
      content.className = "theme-preview-content";
      const previewLine = document.createElement("span");
      previewLine.className = "theme-preview-line";
      const previewAccent = document.createElement("span");
      previewAccent.className = "theme-preview-accent";
      content.append(previewLine, previewAccent);
      preview.append(rail, content);
      const meta = document.createElement("span");
      meta.className = "settings-theme-meta";
      const name = document.createElement("span");
      name.className = "settings-theme-name";
      name.textContent = theme.label;
      const check = document.createElement("span");
      check.className = "settings-theme-check";
      check.setAttribute("aria-hidden", "true");
      check.textContent = "✓";
      meta.append(name, check);
      const description = document.createElement("span");
      description.className = "settings-theme-description";
      description.id = `settings-theme-description-${theme.id}`;
      description.textContent = theme.description;
      button.setAttribute("aria-describedby", description.id);
      button.append(preview, meta, description);
      button.addEventListener("click", () => {
        themeState = normalizeThemeSettings(theme.id, themeState.customTheme);
        customColors.hidden = theme.id !== "custom";
        syncThemeCards();
        applyTheme(document.documentElement, themeState);
        markDirty();
      });
      themeButtons.set(theme.id, button);
      themeGrid.append(button);
    });
    appearancePage.append(themeGrid, customColors);
    syncThemeCards();

    const profilePage = pageMap.get("profile");
    addPageHeading(profilePage, "Profile", "Update the name, status, and details other people see across Orbit.");
    const profileFields = document.createElement("div");
    profileFields.className = "settings-field-grid";
    addField(profileFields, "up-name", "Display name", "text", profile.displayName, { required: true, maxLength: 40 });
    addField(profileFields, "up-user", "Username", "text", profile.username, { required: true, maxLength: 20 });
    addField(profileFields, "up-stext", "Custom status", "text", profile.statusText, { maxLength: 80, placeholder: "Playing, building, vibing…" });
    addField(profileFields, "up-status-emoji", "Status emoji", "text", profile.statusEmoji, { maxLength: 16, placeholder: "🎧" });
    addField(profileFields, "up-status", "Presence", "select", profile.status, {
      choices: [["online", "Online"], ["idle", "Idle"], ["dnd", "Do Not Disturb"], ["offline", "Invisible"]]
    });
    addField(profileFields, "up-photo", "Avatar URL", "url", profile.photoURL, { placeholder: "https://…", fullWidth: true });
    addField(profileFields, "up-about", "About me", "textarea", profile.about, { maxLength: 190, rows: 3, fullWidth: true });
    addField(profileFields, "up-banner", "Profile banner color", "color", profile.bannerColor || "#5865f2");
    addField(profileFields, "up-accent", "Profile accent color", "color", profile.accentColor || "#5865f2");
    profilePage.append(profileFields);

    const preferencesPage = pageMap.get("preferences");
    addPageHeading(preferencesPage, "Preferences", "Fine-tune message display and notification behavior on this device.");
    const preferenceList = document.createElement("div");
    preferenceList.className = "settings-preference-list";
    const displayGroup = document.createElement("section");
    displayGroup.className = "settings-preference-group";
    const displayHeading = document.createElement("h4");
    displayHeading.textContent = "Display";
    displayGroup.append(displayHeading);
    addField(displayGroup, "pref-font-scale", "Message text size", "select", devicePreferences.fontScale, {
      choices: [["0.9", "Small"], ["1", "Default"], ["1.1", "Large"], ["1.2", "Extra large"]]
    });
    addField(displayGroup, "pref-density", "Message layout", "select", devicePreferences.density, {
      choices: [["comfortable", "Comfortable"], ["compact", "Compact"]]
    });
    addField(displayGroup, "pref-channel-sort", "Channel order", "select", devicePreferences.channelSort, {
      choices: [["position", "Server order"], ["name", "Alphabetical"]]
    });
    preferenceList.append(displayGroup);

    const notificationGroup = document.createElement("section");
    notificationGroup.className = "settings-preference-group";
    const notificationHeading = document.createElement("h4");
    notificationHeading.textContent = "Notifications";
    notificationGroup.append(notificationHeading);
    const addCheckbox = (parent, id, labelText, checked) => {
      const label = document.createElement("label");
      label.className = "settings-checkbox";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.id = id;
      input.checked = checked;
      const text = document.createElement("span");
      text.textContent = labelText;
      label.append(input, text);
      parent.append(label);
    };
    addCheckbox(notificationGroup, "pref-desktop-notifications", "Desktop notifications", devicePreferences.notifications.desktop);
    addCheckbox(notificationGroup, "pref-notification-sound", "Play a local notification sound", devicePreferences.notifications.sound);
    addCheckbox(notificationGroup, "pref-mentions-only", "Only notify for mentions", devicePreferences.notifications.mentionsOnly);
    addCheckbox(notificationGroup, "pref-respect-dnd", "Respect Do Not Disturb status", devicePreferences.notifications.respectDnd);
    const activePreferenceTarget = currentTarget();
    if (activePreferenceTarget?.kind === "channel") {
      const key = targetPreferenceKey(activePreferenceTarget);
      addCheckbox(notificationGroup, "pref-channel-notifications", "Notifications for this channel", privatePreferences.notificationChannels[key] !== false);
    }
    if (activeConversation) {
      addCheckbox(notificationGroup, "pref-mute-conversation", "Mute this conversation", privatePreferences.mutedConversations.includes(activeConversation.id));
    }
    preferenceList.append(notificationGroup);
    preferencesPage.append(preferenceList);

    layout.append(nav, pages);
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    discardButton = document.createElement("button");
    discardButton.type = "button";
    discardButton.className = "btn btn-link";
    discardButton.textContent = "Discard";
    discardButton.disabled = true;
    discardButton.addEventListener("click", () => {
      isDirty = false;
      close();
    });
    saveButton = document.createElement("button");
    saveButton.type = "submit";
    saveButton.className = "btn btn-primary";
    saveButton.textContent = "Save changes";
    saveButton.disabled = true;
    actions.append(discardButton, saveButton);
    form.append(layout, actions);
    modal.append(form);

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const invalidControl = Array.from(form.elements).find(control => control.willValidate && !control.checkValidity());
      if (invalidControl) {
        const invalidPage = invalidControl.closest(".settings-page");
        const section = tabs.find(([id]) => pageMap.get(id) === invalidPage);
        if (section) activateSection(section[0]);
        invalidControl.reportValidity();
        return;
      }
      saveButton.disabled = true;
      try {
        profile = await updateProfile(currentUser.uid, {
          displayName: modal.querySelector("#up-name").value,
          username: modal.querySelector("#up-user").value,
          statusText: modal.querySelector("#up-stext").value,
          statusEmoji: modal.querySelector("#up-status-emoji").value,
          status: modal.querySelector("#up-status").value,
          about: modal.querySelector("#up-about").value,
          photoURL: modal.querySelector("#up-photo").value,
          bannerColor: modal.querySelector("#up-banner").value,
          accentColor: modal.querySelector("#up-accent").value,
          theme: themeState.theme,
          customTheme: themeState.customTheme
        });
        let desktopNotifications = modal.querySelector("#pref-desktop-notifications").checked;
        if (desktopNotifications) {
          if (!("Notification" in window)) {
            desktopNotifications = false;
            toast("Desktop notifications are not supported by this browser.", "error");
          } else if (Notification.permission !== "granted") {
            desktopNotifications = (await Notification.requestPermission()) === "granted";
            if (!desktopNotifications) toast("Notification permission was not granted.");
          }
        }
        const nextPreferences = normalizeDevicePreferences({
          ...devicePreferences,
          fontScale: Number(modal.querySelector("#pref-font-scale").value),
          density: modal.querySelector("#pref-density").value,
          channelSort: modal.querySelector("#pref-channel-sort").value,
          notifications: {
            ...devicePreferences.notifications,
            desktop: desktopNotifications,
            sound: modal.querySelector("#pref-notification-sound").checked,
            mentionsOnly: modal.querySelector("#pref-mentions-only").checked,
            respectDnd: modal.querySelector("#pref-respect-dnd").checked
          }
        });
        let nextPrivatePreferences = privatePreferences;
        if (activePreferenceTarget?.kind === "channel") {
          nextPrivatePreferences = {
            ...nextPrivatePreferences,
            notificationChannels: {
              ...nextPrivatePreferences.notificationChannels,
              [targetPreferenceKey(activePreferenceTarget)]: modal.querySelector("#pref-channel-notifications").checked
            }
          };
        }
        if (activeConversation) {
          const muted = modal.querySelector("#pref-mute-conversation").checked;
          nextPrivatePreferences = {
            ...nextPrivatePreferences,
            mutedConversations: muted
              ? [...new Set([...nextPrivatePreferences.mutedConversations, activeConversation.id])]
              : nextPrivatePreferences.mutedConversations.filter(id => id !== activeConversation.id)
          };
        }
        if (activeConversation && modal.querySelector("#pref-mute-conversation").checked) {
          savePrivatePreferences(nextPrivatePreferences);
        } else if (activePreferenceTarget?.kind === "channel" || activeConversation) {
          savePrivatePreferences(nextPrivatePreferences);
        }
        saveDevicePreferences(nextPreferences);
        applyTheme(document.documentElement, profile);
        usersCache.set(currentUser.uid, profile);
        renderMyPanel();
        renderMemberList();
        renderChannels();
        renderConversationList();
        profileSaved = true;
        isDirty = false;
        close();
        toast("Settings saved.", "success");
      } catch (err) {
        showError(err, "Could not save settings");
        saveButton.disabled = false;
      }
    });
    tabs[0][1].focus();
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
    img.dataset.profileUid = member.uid;
    const dot = document.createElement("span");
    dot.className = `status-dot ${effectiveStatus(member)}`;
    wrap.append(img, dot);
    head.append(wrap);

    const h2 = document.createElement("h2");
    h2.textContent = `${member.statusEmoji ? `${member.statusEmoji} ` : ""}${member.displayName || member.username}`;
    const handle = document.createElement("p");
    handle.textContent = `@${member.username} · ${statusLabel(effectiveStatus(member))}`;
    modal.append(banner, head, h2, handle);

    if (viewMode === "server" && activeServer) {
      const roleId =
        member.uid === activeServer.ownerId ? "owner" : activeServer.roles?.[member.uid] || "member";
      const chips = document.createElement("div");
      chips.className = "profile-badge-row";
      const chip = document.createElement("span");
      chip.className = `role-chip${roleId === "owner" || roleId === "admin" ? ` ${roleId}` : ""}`;
      chip.textContent = serverRoleName(roleId);
      const roleDefinition = (serverRolesCache.get(activeServer.id) || []).find(item => item.id === roleId);
      if (roleDefinition) {
        chip.style.color = roleDefinition.color;
        chip.style.background = `${roleDefinition.color}22`;
      }
      chips.append(chip);
      modal.append(chips);
      if (activeServer.nicknames?.[member.uid]) {
        const nickname = document.createElement("p");
        nickname.className = "server-nickname-note";
        nickname.textContent = `Server nickname: ${activeServer.nicknames[member.uid]}`;
        modal.append(nickname);
      }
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
    if (member.lastSeen?.toDate) {
      const lastSeen = document.createElement("p");
      lastSeen.className = "profile-last-seen";
      lastSeen.textContent = `Last seen ${member.lastSeen.toDate().toLocaleString()}`;
      modal.append(lastSeen);
    }
    if (member.createdAt?.toDate) {
      const created = document.createElement("p");
      created.className = "profile-created-at";
      created.textContent = `On Orbit since ${member.createdAt.toDate().toLocaleDateString(undefined, {
        month: "long",
        year: "numeric"
      })}`;
      modal.append(created);
    }
    if (member.uid !== currentUser.uid) {
      const mutualServers = servers.filter(server => server.memberIds?.includes(member.uid));
      if (mutualServers.length) {
        const mutual = document.createElement("p");
        mutual.className = "profile-mutual-servers";
        mutual.textContent = `Mutual servers: ${mutualServers.map(server => server.name).join(", ")}`;
        modal.append(mutual);
      }
    }

    const actions = document.createElement("div");
    actions.className = "modal-actions";

    if (viewMode === "server" && activeServer && member.uid === currentUser.uid) {
      const nicknameBtn = document.createElement("button");
      nicknameBtn.className = "btn btn-secondary";
      nicknameBtn.textContent = "Set Server Nickname";
      nicknameBtn.onclick = () => {
        close();
        openServerNicknameModal(member);
      };
      actions.append(nicknameBtn);
    }

    if (member.uid !== currentUser.uid) {
      const copyUsername = document.createElement("button");
      copyUsername.type = "button";
      copyUsername.className = "btn btn-secondary";
      copyUsername.textContent = "Copy Username";
      copyUsername.onclick = () => copyText(`@${member.username}`, "Username copied.")
        .catch(error => showError(error, "Could not copy username"));
      actions.append(copyUsername);

      const isFavorite = privatePreferences.favoriteUsers.includes(member.uid);
      const favoriteButton = document.createElement("button");
      favoriteButton.type = "button";
      favoriteButton.className = "btn btn-secondary";
      favoriteButton.textContent = isFavorite ? "Remove Favorite" : "Add Favorite";
      favoriteButton.onclick = () => {
        const favorites = togglePrivateId(privatePreferences.favoriteUsers, member.uid);
        savePrivatePreferences({ ...privatePreferences, favoriteUsers: favorites });
        renderConversationList();
        close();
      };
      actions.append(favoriteButton);

      const existingRequest = friendRequests.find(request =>
        ((request.fromUid === currentUser.uid && request.toUid === member.uid) ||
         (request.fromUid === member.uid && request.toUid === currentUser.uid)) &&
        (request.status === "pending" || request.status === "accepted")
      );
      if (existingRequest?.status === "accepted") {
        const status = document.createElement("span");
        status.className = "friend-request-status";
        status.textContent = "Friends";
        actions.append(status);
      } else if (existingRequest?.direction === "received") {
        const accept = document.createElement("button");
        accept.type = "button";
        accept.className = "btn btn-primary";
        accept.textContent = "Accept Request";
        accept.onclick = async () => {
          try {
            await updateFriendRequest(existingRequest, currentUser.uid, "accepted");
            toast("Friend request accepted.", "success");
            close();
          } catch (error) {
            showError(error, "Could not accept friend request");
          }
        };
        actions.append(accept);
      } else if (existingRequest) {
        const pending = document.createElement("span");
        pending.className = "friend-request-status";
        pending.textContent = "Request sent";
        actions.append(pending);
      } else {
        const addFriend = document.createElement("button");
        addFriend.type = "button";
        addFriend.className = "btn btn-secondary";
        addFriend.textContent = "Add Friend";
        addFriend.onclick = async () => {
          addFriend.disabled = true;
          try {
            await sendFriendRequest(currentUser.uid, member.uid);
            toast("Friend request sent.", "success");
            close();
          } catch (error) {
            showError(error, "Could not send friend request");
            addFriend.disabled = false;
          }
        };
        actions.append(addFriend);
      }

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

      if (
        viewMode === "server" &&
        activeServer &&
        activeServer.ownerId === currentUser.uid &&
        member.uid !== activeServer.ownerId
      ) {
        const roleLabel = document.createElement("label");
        roleLabel.className = "server-role-assignment";
        roleLabel.textContent = "Server role";
        const roleSelect = document.createElement("select");
        roleSelect.className = "field";
        roleSelect.setAttribute("aria-label", "Server role");
        const currentRole = activeServer.roles?.[member.uid] || "member";
        const options = [
          { id: "member", name: "Member" },
          { id: "admin", name: "Admin" },
          ...(serverRolesCache.get(activeServer.id) || [])
        ];
        options.forEach(role => {
          const option = document.createElement("option");
          option.value = role.id;
          option.textContent = role.name;
          option.selected = role.id === currentRole;
          roleSelect.append(option);
        });
        roleLabel.append(roleSelect);
        modal.append(roleLabel);
        const roleBtn = document.createElement("button");
        roleBtn.className = "btn btn-secondary";
        roleBtn.textContent = "Save Role";
        roleBtn.disabled = true;
        listServerRoles(activeServer.id).then(roles => {
          serverRolesCache.set(activeServer.id, roles);
          roles.forEach(role => {
            if ([...roleSelect.options].some(option => option.value === role.id)) return;
            const option = document.createElement("option");
            option.value = role.id;
            option.textContent = role.name;
            option.selected = role.id === currentRole;
            roleSelect.append(option);
          });
          roleBtn.disabled = false;
        }).catch(error => showError(error, "Could not load server roles"));
        roleBtn.onclick = async () => {
          try {
            await updateMemberRole(activeServer.id, member.uid, roleSelect.value);
            activeServer.roles = { ...(activeServer.roles || {}), [member.uid]: roleSelect.value };
            logAuditEvent(activeServer.id, currentUser.uid, {
              action: "role_change",
              targetId: member.uid,
              reason: `Set role to ${serverRoleName(roleSelect.value)}`
            }).catch(() => {});
            close();
            renderMemberList();
            toast(`${member.displayName || member.username} is now ${serverRoleName(roleSelect.value)}.`);
          } catch (err) {
            showError(err, "Could not change role");
          }
        };
        actions.append(roleBtn);
      }

      if (
        viewMode === "server" &&
        activeServer &&
        member.uid !== activeServer.ownerId &&
        member.uid !== currentUser.uid &&
        hasServerPermission("manageMembers")
      ) {
        const muteBtn = document.createElement("button");
        muteBtn.className = "btn btn-secondary";
        muteBtn.textContent = "Mute / Unmute";
        muteBtn.onclick = () => {
          close();
          openMuteMemberModal(member);
        };
        actions.append(muteBtn);
      }

      if (
        viewMode === "server" &&
        activeServer &&
        !isDefaultServer(activeServer) &&
        member.uid !== activeServer.ownerId &&
        hasServerPermission("manageMembers")
      ) {
        const kickBtn = document.createElement("button");
        kickBtn.className = "btn btn-danger";
        kickBtn.textContent = "Kick";
        kickBtn.onclick = async () => {
          try {
            await kickMember(activeServer, member.uid);
            close();
            toast(`${member.displayName || member.username} removed from server.`);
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

async function openFriendRequestsModal() {
  const visibleRequests = friendRequests.filter(request =>
    request.status === "pending" || request.status === "accepted"
  );
  const otherIds = [...new Set(visibleRequests.map(request =>
    request.direction === "received" ? request.fromUid : request.toUid
  ))];
  const people = await getUsersByIds(otherIds, usersCache);
  const peopleById = new Map(people.map(person => [person.uid, person]));
  openModal("Friends & Requests", "Manage the friend requests you have sent and received.", (modal, close) => {
    const list = document.createElement("div");
    list.className = "friend-request-list";
    if (!visibleRequests.length) {
      const empty = document.createElement("div");
      empty.className = "sidebar-empty";
      empty.textContent = "No friend requests yet. Open a profile and choose Add Friend.";
      list.append(empty);
    }
    visibleRequests.forEach(request => {
      const personId = request.direction === "received" ? request.fromUid : request.toUid;
      const person = peopleById.get(personId) || {
        uid: personId,
        displayName: "Unknown user",
        username: "unknown"
      };
      const row = document.createElement("div");
      row.className = "friend-request-row";
      const avatarImg = document.createElement("img");
      avatarImg.className = "avatar sm";
      avatarImg.src = avatar(person);
      avatarImg.alt = "";
      const identity = document.createElement("div");
      identity.className = "friend-request-identity";
      const name = document.createElement("strong");
      name.textContent = person.displayName || person.username;
      const handle = document.createElement("small");
      handle.textContent = `@${person.username}`;
      identity.append(name, handle);
      row.append(avatarImg, identity);
      if (request.status === "accepted") {
        const status = document.createElement("span");
        status.className = "friend-request-status";
        status.textContent = "Friends";
        row.append(status);
      } else {
        const actionGroup = document.createElement("div");
        actionGroup.className = "friend-request-actions";
        const action = (label, status, className) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = `btn ${className}`;
          button.textContent = label;
          button.addEventListener("click", async () => {
            button.disabled = true;
            try {
              await updateFriendRequest(request, currentUser.uid, status);
              toast(status === "accepted" ? "Friend request accepted." : "Friend request updated.", "success");
            } catch (error) {
              showError(error, "Could not update friend request");
              button.disabled = false;
            }
          });
          return button;
        };
        if (request.direction === "received") {
          actionGroup.append(
            action("Accept", "accepted", "btn-primary"),
            action("Decline", "declined", "btn-secondary")
          );
        } else {
          const pending = document.createElement("small");
          pending.className = "friend-request-status";
          pending.textContent = "Request sent";
          actionGroup.append(pending, action("Cancel", "cancelled", "btn-secondary"));
        }
        row.append(actionGroup);
      }
      list.append(row);
    });
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const done = document.createElement("button");
    done.type = "button";
    done.className = "btn btn-link";
    done.textContent = "Done";
    done.onclick = close;
    actions.append(done);
    modal.append(list, actions);
  });
}

function openQuickSwitchModal() {
  const items = privatePreferences.recentTargets;
  openModal("Quick Switch", "Jump to a recent channel or conversation. Shortcut: Ctrl+K.", (modal, close) => {
    const list = document.createElement("div");
    list.className = "quick-switch-list";
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "sidebar-empty";
      empty.textContent = "Your recently visited channels and conversations will appear here.";
      list.append(empty);
    }
    items.forEach(item => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quick-switch-item";
      button.textContent = item.kind === "channel"
        ? `${item.serverName} · ${item.label}`
        : item.label;
      button.addEventListener("click", () => {
        close();
        if (item.kind === "channel") {
          const server = servers.find(entry => entry.id === item.serverId);
          if (!server) return toast("That server is no longer available.", "error");
          pendingChannelId = item.id;
          openServer(server);
        } else {
          const conversation = conversations.find(entry => entry.id === item.id);
          if (!conversation) return toast("That conversation is no longer available.", "error");
          openConversation(conversation);
        }
      });
      list.append(button);
    });
    modal.append(list);
  });
}

function openWhatsNewModal() {
  openModal("What's New", "Small quality-of-life improvements in this Orbit update.", modal => {
    const list = document.createElement("ul");
    list.className = "whats-new-list";
    [
      "Save messages, recover drafts, and retry failed sends.",
      "Tune text size and message density, favorite channels and people, and use Ctrl+K to switch quickly.",
      "Configure browser notifications, mentions-only alerts, sound, DND behavior, and channel mutes.",
      "Copy messages and links, inspect exact timestamps, and track unread messages while catching up."
    ].forEach(text => {
      const item = document.createElement("li");
      item.textContent = text;
      list.append(item);
    });
    modal.append(list);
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
$("friend-requests-btn").addEventListener("click", () =>
  openFriendRequestsModal().catch(error => showError(error, "Could not open friend requests"))
);
$("quick-switch-btn").addEventListener("click", openQuickSwitchModal);
$("whats-new-btn").addEventListener("click", openWhatsNewModal);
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
$("menu-community-dashboard-btn")?.addEventListener("click", () => {
  closePopovers();
  if (!activeServer) return;
  openCommunityDashboardModal({
    getCurrentUser: () => currentUser,
    getUsersCache: () => usersCache,
    canManageServer: server => hasServerPermission("manageServer", server),
    openModal,
    toast,
    showError
  }, activeServer);
});
$("menu-community-hub-btn")?.addEventListener("click", () => {
  closePopovers();
  if (!activeServer) return;
  openEngagementHubModal({
    getCurrentUser: () => currentUser,
    getProfile: () => profile,
    canManageServer: server => hasServerPermission("manageServer", server),
    canManageMessages: server => hasServerPermission("manageMessages", server),
    openModal,
    toast,
    showError
  }, activeServer);
});
$("menu-creation-btn")?.addEventListener("click", () => {
  closePopovers();
  if (!activeServer) return;
  openCreationHubModal({
    getCurrentUser: () => currentUser,
    getProfile: () => profile,
    canManageMessages: server => hasServerPermission("manageMessages", server),
    openModal,
    toast,
    showError
  }, activeServer, "showcase");
});
$("menu-economy-btn")?.addEventListener("click", () => {
  closePopovers();
  if (!activeServer) return;
  openEconomyModal({
    getCurrentUser: () => currentUser,
    canManageServer: server => hasServerPermission("manageServer", server),
    openModal,
    toast,
    showError
  }, activeServer);
});
$("menu-governance-btn")?.addEventListener("click", () => {
  closePopovers();
  if (!activeServer) return;
  openGovernanceModal({
    getCurrentUser: () => currentUser,
    getProfile: () => profile,
    canManageServer: server => hasServerPermission("manageServer", server),
    canManageMembers: server => hasServerPermission("manageMembers", server),
    openModal,
    toast,
    showError
  }, activeServer);
});
$("menu-discover-publish-btn")?.addEventListener("click", () => {
  closePopovers();
  if (activeServer) orbitSocial.openPublishCommunityModal(activeServer);
});
$("menu-create-channel-btn").addEventListener("click", () => { closePopovers(); openCreateChannelModal("text"); });
$("menu-server-settings-btn").addEventListener("click", () => { closePopovers(); openServerSettingsModal(); });
$("menu-manage-roles-btn").addEventListener("click", () => {
  closePopovers();
  openServerRolesModal();
});
$("menu-reports-btn").addEventListener("click", () => {
  closePopovers();
  openReportsModal();
});
$("menu-mod-log-btn").addEventListener("click", () => {
  closePopovers();
  openModLogModal();
});

function openMuteMemberModal(member) {
  if (!activeServer) return;
  const serverId = activeServer.id;
  const label = member.displayName || member.username || member.uid;
  openModal(`Moderation · ${label}`, "Temporarily or indefinitely mute this member in this server.", (modal, close) => {
    const status = document.createElement("p");
    status.className = "muted-note";
    status.textContent = "Checking current mute status…";
    modal.append(status);

    const form = document.createElement("form");
    form.innerHTML = `
      <label>Duration
        <select id="mute-duration" class="field">
          ${MUTE_DURATIONS.map((d, i) => `<option value="${i}">${d.label}</option>`).join("")}
        </select>
      </label>
      <label>Reason (optional)
        <input id="mute-reason" class="field" maxlength="200" placeholder="Spam, harassment, etc.">
      </label>
    `;
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const unmuteBtn = document.createElement("button");
    unmuteBtn.type = "button";
    unmuteBtn.className = "btn btn-secondary hidden";
    unmuteBtn.style.marginRight = "auto";
    unmuteBtn.textContent = "Unmute";
    unmuteBtn.onclick = async () => {
      try {
        await unmuteMember(serverId, currentUser.uid, member.uid);
        close();
        toast(`${label} unmuted.`, "success");
      } catch (err) {
        showError(err, "Could not unmute member");
      }
    };
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "btn btn-danger";
    submit.textContent = "Mute Member";
    actions.append(unmuteBtn, cancel, submit);
    form.append(actions);
    form.addEventListener("submit", async e => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const picked = MUTE_DURATIONS[Number(modal.querySelector("#mute-duration").value) || 0];
        const reason = modal.querySelector("#mute-reason").value;
        await muteMember(serverId, currentUser.uid, member.uid, {
          reason,
          durationMs: picked.ms
        });
        close();
        toast(`${label} muted (${picked.label}).`);
      } catch (err) {
        showError(err, "Could not mute member");
        submit.disabled = false;
      }
    });
    modal.append(form);

    getMemberMute(serverId, member.uid).then(existing => {
      if (isMuteActive(existing)) {
        status.textContent = `Currently muted ${formatMuteExpiry(existing)}${existing.reason ? ` — ${existing.reason}` : ""}.`;
        unmuteBtn.classList.remove("hidden");
      } else {
        status.textContent = "Not currently muted.";
      }
    }).catch(() => {
      status.textContent = "";
    });
  });
}

function openReportMessageModal(msg) {
  if (!activeServer || !activeChannel) return;
  const serverId = activeServer.id;
  const channelId = activeChannel.id;
  openModal("Report Message", "Flag this message for server moderators.", (modal, close) => {
    const preview = document.createElement("blockquote");
    preview.className = "mod-preview";
    preview.textContent = `${msg.senderDisplayName || "User"}: ${(msg.text || "(image)").slice(0, 180)}`;
    const form = document.createElement("form");
    form.innerHTML = `<label>Reason<textarea id="report-reason" class="field" required maxlength="300" rows="3" placeholder="Why are you reporting this message?"></textarea></label>`;
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "btn btn-danger";
    submit.textContent = "Submit Report";
    actions.append(cancel, submit);
    form.append(actions);
    form.addEventListener("submit", async e => {
      e.preventDefault();
      submit.disabled = true;
      try {
        await submitMessageReport(serverId, currentUser.uid, {
          messageId: msg.id,
          channelId,
          reportedUid: msg.senderId,
          reason: modal.querySelector("#report-reason").value
        });
        close();
        toast("Report submitted to moderators.", "success");
      } catch (err) {
        showError(err, "Could not submit report");
        submit.disabled = false;
      }
    });
    modal.append(preview, form);
  });
}

function openReportsModal() {
  if (!activeServer) return;
  const serverId = activeServer.id;
  let stop = null;
  openModal("Message Reports", "Review flagged messages in this server.", (modal, close) => {
    const list = document.createElement("div");
    list.className = "mod-list";
    list.textContent = "Loading reports…";
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "Close";
    closeBtn.onclick = () => {
      if (stop) stop();
      close();
    };
    actions.append(closeBtn);
    modal.append(list, actions);

    stop = subscribeReports(
      serverId,
      items => {
        list.replaceChildren();
        if (!items.length) {
          const empty = document.createElement("p");
          empty.className = "muted-note";
          empty.textContent = "No reports yet.";
          list.append(empty);
          return;
        }
        items.forEach(report => {
          const row = document.createElement("div");
          row.className = `mod-row mod-status-${report.status}`;
          const meta = document.createElement("div");
          meta.className = "mod-row-meta";
          const title = document.createElement("strong");
          title.textContent = `${report.status.toUpperCase()} · ${report.reportedUid}`;
          const reason = document.createElement("p");
          reason.textContent = report.reason;
          const sub = document.createElement("small");
          const when = report.createdAt?.toDate ? report.createdAt.toDate().toLocaleString() : "";
          sub.textContent = `By ${report.reporterId}${when ? ` · ${when}` : ""}`;
          meta.append(title, reason, sub);
          row.append(meta);
          if (report.status === "open") {
            const btns = document.createElement("div");
            btns.className = "mod-row-actions";
            const resolve = document.createElement("button");
            resolve.type = "button";
            resolve.className = "btn btn-secondary";
            resolve.textContent = "Resolve";
            resolve.onclick = () => updateReportStatus(serverId, currentUser.uid, report.id, "resolved").catch(err => showError(err, "Could not update report"));
            const dismiss = document.createElement("button");
            dismiss.type = "button";
            dismiss.className = "btn btn-link";
            dismiss.textContent = "Dismiss";
            dismiss.onclick = () => updateReportStatus(serverId, currentUser.uid, report.id, "dismissed").catch(err => showError(err, "Could not update report"));
            btns.append(resolve, dismiss);
            row.append(btns);
          }
          list.append(row);
        });
      },
      err => {
        list.textContent = err?.message || "Could not load reports.";
      }
    );
  });
}

function openModLogModal() {
  if (!activeServer) return;
  const serverId = activeServer.id;
  let stop = null;
  openModal("Mod Log", "Recent moderation actions (append-only).", (modal, close) => {
    const list = document.createElement("div");
    list.className = "mod-list";
    list.textContent = "Loading audit log…";
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-primary";
    closeBtn.textContent = "Close";
    closeBtn.onclick = () => {
      if (stop) stop();
      close();
    };
    actions.append(closeBtn);
    modal.append(list, actions);

    stop = subscribeAuditLog(
      serverId,
      items => {
        list.replaceChildren();
        if (!items.length) {
          const empty = document.createElement("p");
          empty.className = "muted-note";
          empty.textContent = "No moderation events yet.";
          list.append(empty);
          return;
        }
        items.forEach(entry => {
          const row = document.createElement("div");
          row.className = "mod-row";
          const meta = document.createElement("div");
          meta.className = "mod-row-meta";
          const title = document.createElement("strong");
          title.textContent = `${entry.action}${entry.targetId ? ` → ${entry.targetId}` : ""}`;
          const sub = document.createElement("small");
          const when = entry.createdAt?.toDate ? entry.createdAt.toDate().toLocaleString() : "";
          sub.textContent = `By ${entry.actorId}${when ? ` · ${when}` : ""}${entry.reason ? ` · ${entry.reason}` : ""}`;
          meta.append(title, sub);
          row.append(meta);
          list.append(row);
        });
      },
      err => {
        list.textContent = err?.message || "Could not load mod log.";
      }
    );
  });
}
$("ambient-audio-btn").addEventListener("click", openAmbientAudioModal);
$("menu-leave-server-btn").addEventListener("click", () => {
  closePopovers();
  if (!activeServer) return;
  const server = activeServer;
  confirmAction(
    "Leave server?",
    `You will leave ${server.name} and lose access to its channels until you rejoin.`,
    "Leave Server",
    async () => {
      await leaveServer(server, currentUser.uid);
      toast(`Left ${server.name}.`);
      openHome();
    }
  );
});
$("menu-delete-server-btn").addEventListener("click", () => {
  closePopovers();
  if (!activeServer) return;
  const server = activeServer;
  confirmAction(
    "Delete server?",
    `Remove ${server.name} and its invite from the app? Nested Firestore data may remain stored.`,
    "Delete Server",
    async () => {
      await deleteServer(server);
      toast(`Deleted ${server.name}.`);
      openHome();
    }
  );
});

document.querySelectorAll(".category-toggle").forEach(btn => {
  btn.addEventListener("click", () => {
    const target = $(btn.dataset.target);
    const expanded = btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-expanded", String(!expanded));
    target.classList.toggle("hidden", expanded);
  });
});

document.addEventListener("keydown", event => {
  const target = event.target;
  const typing = target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    openQuickSwitchModal();
  } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "m") {
    event.preventDefault();
    if (!$("chat-panel").classList.contains("hidden")) $("message-input").focus();
    else $("people-search").focus();
  } else if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    if (activeTarget()) $("channel-search-input").focus();
    else $("people-search").focus();
  } else if (event.key === "Escape") {
    $("gif-popover")?.classList.add("hidden");
    $("gif-picker-btn")?.setAttribute("aria-expanded", "false");
    closeMessageContextMenu();
    profileHoverCard?.remove();
    profileHoverCard = null;
    profileHoverAnchor = null;
    clearTimeout(profileHoverTimer);
  }
});

window.addEventListener("online", () => {
  updateConnectivityIndicator();
  pendingDraftWrites.forEach((pending, key) => {
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => persistPendingDraft(key, pending), 0);
  });
  if (privatePreferencesDirty) savePrivatePreferences(privatePreferences, true);
});
window.addEventListener("offline", updateConnectivityIndicator);

document.addEventListener("pointerover", event => {
  const anchor = event.target.closest?.("[data-profile-uid]");
  if (!anchor) return;
  if (anchor === profileHoverAnchor) {
    clearTimeout(profileHoverTimer);
    return;
  }
  profileHoverAnchor = anchor;
  clearTimeout(profileHoverTimer);
  profileHoverTimer = setTimeout(() => {
    showProfileHoverCard(anchor.dataset.profileUid, anchor).catch(error =>
      console.warn("Could not show profile preview:", error)
    );
  }, 360);
});

document.addEventListener("pointerout", event => {
  const anchor = event.target.closest?.("[data-profile-uid]");
  if (!anchor) return;
  const nextAnchor = event.relatedTarget?.closest?.("[data-profile-uid]");
  if (
    anchor.contains(event.relatedTarget) ||
    (nextAnchor && nextAnchor.dataset.profileUid === anchor.dataset.profileUid) ||
    event.relatedTarget?.closest?.(".profile-hover-card")
  ) return;
  scheduleProfileCardDismiss();
});

document.addEventListener("focusin", event => {
  const anchor = event.target.closest?.("[data-profile-uid]");
  if (!anchor) return;
  profileHoverAnchor = anchor;
  clearTimeout(profileHoverTimer);
  showProfileHoverCard(anchor.dataset.profileUid, anchor).catch(error =>
    console.warn("Could not show profile preview:", error)
  );
});

document.addEventListener("focusout", event => {
  if (
    event.target.closest?.("[data-profile-uid]") &&
    !event.relatedTarget?.closest?.(".profile-hover-card")
  ) scheduleProfileCardDismiss();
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
  setVoiceChannelMuted(isLocalMuted);
  if (connectedVoice && profile) {
    updateVoiceState(connectedVoice.serverId, connectedVoice.channelId, currentUser.uid, { ...profile, uid: currentUser.uid }, isLocalMuted).catch(() => {});
  }
  toast(isLocalMuted ? "Microphone muted." : "Microphone unmuted.");
});

$("deafen-toggle-btn").addEventListener("click", () => {
  isLocalDeafened = !isLocalDeafened;
  $("deafen-toggle-btn").classList.toggle("active-danger", isLocalDeafened);
  if ($("remote-audio")) $("remote-audio").muted = isLocalDeafened;
  setVoiceChannelDeafened(isLocalDeafened);
  toast(isLocalDeafened ? "Audio deafened." : "Audio undeafened.");
});

$("voice-disconnect-btn").addEventListener("click", async () => {
  if (!connectedVoice) return;
  try {
    await disconnectVoiceChannelAudio();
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
      await disconnectVoiceChannelAudio();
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
  saveDevicePreferences({ ...devicePreferences, memberListOpen });
  renderMemberList();
});

const sidebarResizeHandle = $("sidebar-resize-handle");
let resizingSidebarPointer = null;
const setSidebarWidth = width => {
  const maxWidth = Math.max(190, Math.min(380, window.innerWidth - 74 - 32 - 300));
  const clamped = Math.round(Math.min(maxWidth, Math.max(190, width)));
  document.documentElement.style.setProperty("--sidebar-width", `${clamped}px`);
  sidebarResizeHandle.setAttribute("aria-valuemin", "190");
  sidebarResizeHandle.setAttribute("aria-valuemax", String(maxWidth));
  sidebarResizeHandle.setAttribute("aria-valuenow", String(clamped));
  return clamped;
};
sidebarResizeHandle.addEventListener("pointerdown", event => {
  if (window.innerWidth <= 780 || (event.pointerType === "mouse" && event.button !== 0)) return;
  event.preventDefault();
  event.stopPropagation();
  resizingSidebarPointer = event.pointerId;
  sidebarResizeHandle.setPointerCapture?.(event.pointerId);
  document.body.classList.add("resizing-sidebar");
});
sidebarResizeHandle.addEventListener("pointermove", event => {
  if (event.pointerId !== resizingSidebarPointer) return;
  setSidebarWidth(event.clientX - $("nav-sidebar").getBoundingClientRect().left);
});
const finishSidebarResize = event => {
  if (event.pointerId !== resizingSidebarPointer) return;
  resizingSidebarPointer = null;
  document.body.classList.remove("resizing-sidebar");
  const width = Number.parseInt(
    getComputedStyle(document.documentElement).getPropertyValue("--sidebar-width"),
    10
  );
  saveDevicePreferences({ ...devicePreferences, sidebarWidth: width });
};
sidebarResizeHandle.addEventListener("pointerup", finishSidebarResize);
sidebarResizeHandle.addEventListener("pointercancel", finishSidebarResize);
sidebarResizeHandle.addEventListener("keydown", event => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const current = Number.parseInt(
    getComputedStyle(document.documentElement).getPropertyValue("--sidebar-width"),
    10
  );
  const next = event.key === "Home"
    ? 190
    : event.key === "End"
      ? 380
      : current + (event.key === "ArrowRight" ? 16 : -16);
  const width = setSidebarWidth(next);
  saveDevicePreferences({ ...devicePreferences, sidebarWidth: width });
});

$("pinned-btn").addEventListener("click", e => {
  e.stopPropagation();
  $("pins-popover").classList.toggle("hidden");
});
$("close-pins-btn").addEventListener("click", () => $("pins-popover").classList.add("hidden"));

$("channel-search-input").addEventListener("input", e => {
  messageSearchQuery = e.target.value;
  $("clear-search-btn").classList.toggle("hidden", !messageSearchQuery);
  renderMessages();
});
$("clear-search-btn").addEventListener("click", () => {
  $("channel-search-input").value = "";
  messageSearchQuery = "";
  $("clear-search-btn").classList.add("hidden");
  renderMessages();
  $("channel-search-input").focus();
});
const saveMessagesBtn = $("saved-messages-btn");
saveMessagesBtn.addEventListener("click", event => {
  event.stopPropagation();
  renderSavedMessages();
  $("saved-messages-popover").classList.toggle("hidden");
});
$("close-saved-messages-btn").addEventListener("click", () =>
  $("saved-messages-popover").classList.add("hidden")
);
$("jump-to-latest-btn").addEventListener("click", () => {
  $("messages").scrollTop = $("messages").scrollHeight;
  markCurrentMessagesRead();
});
$("messages").addEventListener("scroll", () => {
  const element = $("messages");
  updateJumpToLatestButton();
  if (element.scrollHeight - element.scrollTop - element.clientHeight < 80 && messageUnreadCount) {
    markCurrentMessagesRead();
    renderMessages();
  }
});

$("cancel-reply-btn").addEventListener("click", () => {
  replyToMessage = null;
  renderReplyBanner();
});

$("cancel-attach-btn").addEventListener("click", () => {
  pendingImageURL = "";
  renderAttachPreview();
  saveDraft();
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
        saveDraft();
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
  $("gif-popover")?.classList.add("hidden");
  $("gif-picker-btn")?.setAttribute("aria-expanded", "false");
  openEmojiPopover(e.currentTarget, { mode: "composer" });
});

let gifSearchTimer = null;
let gifRequestSeq = 0;

function closeGifPopover() {
  $("gif-popover")?.classList.add("hidden");
  $("gif-picker-btn")?.setAttribute("aria-expanded", "false");
}

function renderGifEmpty(message) {
  const results = $("gif-results");
  if (!results) return;
  results.replaceChildren();
  const empty = document.createElement("div");
  empty.className = "sidebar-empty";
  empty.textContent = message;
  results.append(empty);
}

async function loadGifs(query = "") {
  const key = getGiphyApiKey();
  const keyForm = $("gif-key-form");
  if (!key) {
    keyForm?.classList.remove("hidden");
    renderGifEmpty("Add your free GIPHY API key above to browse and search GIFs.");
    return;
  }
  const reqId = ++gifRequestSeq;
  renderGifEmpty(query.trim() ? "Searching GIFs…" : "Loading trending GIFs…");
  try {
    const items = await searchGiphyGifs({ apiKey: key, query, limit: 18 });
    if (reqId !== gifRequestSeq) return;
    const results = $("gif-results");
    results.replaceChildren();
    if (!items.length) {
      renderGifEmpty("No GIFs found. Try a different search.");
      return;
    }
    items.forEach(gif => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gif-tile";
      btn.title = gif.title;
      btn.setAttribute("aria-label", `Send GIF: ${gif.title}`);
      const img = document.createElement("img");
      img.src = gif.previewUrl;
      img.alt = gif.title;
      img.loading = "lazy";
      btn.append(img);
      btn.addEventListener("click", () => {
        try {
          pendingImageURL = validateImageUrl(gif.url);
          renderAttachPreview();
          saveDraft();
          closeGifPopover();
          if (!$("message-input").value.trim() && activeTarget() && canPostInActiveChannel()) {
            $("message-form").requestSubmit();
          } else {
            $("message-input").focus();
          }
        } catch (err) {
          showError(err, "Could not attach GIF");
        }
      });
      results.append(btn);
    });
  } catch (err) {
    if (reqId !== gifRequestSeq) return;
    renderGifEmpty(err?.message || "Could not load GIFs.");
  }
}

$("gif-picker-btn")?.addEventListener("click", e => {
  e.stopPropagation();
  const popover = $("gif-popover");
  if (!popover) return;
  $("emoji-popover").classList.add("hidden");
  const opening = popover.classList.contains("hidden");
  popover.classList.toggle("hidden", !opening);
  $("gif-picker-btn").setAttribute("aria-expanded", String(opening));
  if (opening) {
    const hasKey = Boolean(getGiphyApiKey());
    $("gif-key-form")?.classList.toggle("hidden", hasKey);
    $("gif-key-input").value = getGiphyApiKey();
    loadGifs($("gif-search-input").value || "");
    setTimeout(() => (hasKey ? $("gif-search-input") : $("gif-key-input")).focus(), 0);
  }
});

$("gif-close-btn")?.addEventListener("click", closeGifPopover);

$("gif-key-toggle-btn")?.addEventListener("click", () => {
  const form = $("gif-key-form");
  if (!form) return;
  const opening = form.classList.contains("hidden");
  form.classList.toggle("hidden", !opening);
  if (opening) {
    $("gif-key-input").value = getGiphyApiKey();
    $("gif-key-input").focus();
  }
});

$("gif-key-form")?.addEventListener("submit", e => {
  e.preventDefault();
  const key = setGiphyApiKey($("gif-key-input").value);
  if (key) {
    $("gif-key-form").classList.add("hidden");
    toast("GIPHY API key saved.", "success");
    loadGifs($("gif-search-input").value || "");
  } else {
    toast("GIPHY API key cleared.");
    renderGifEmpty("Add your free GIPHY API key above to browse and search GIFs.");
  }
});

$("gif-search-input")?.addEventListener("input", e => {
  clearTimeout(gifSearchTimer);
  const query = e.target.value;
  gifSearchTimer = setTimeout(() => loadGifs(query), 280);
});

$("message-input").addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("message-form").requestSubmit();
  }
});

$("message-input").addEventListener("input", () => {
  draftRestoreGeneration += 1;
  const el = $("message-input");
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  updateCharacterCounter();
  saveDraft();

  const target = activeTarget();
  if (!target || !profile) return;
  clearTimeout(typingTimer);
  setTyping(target, { ...profile, uid: currentUser.uid }, el.value.trim().length > 0).catch(() => {});
  typingTimer = setTimeout(() => {
    setTyping(target, { ...profile, uid: currentUser.uid }, false).catch(() => {});
  }, 4500);
});

function openImageLightbox(url) {
  if (!url || !/^https?:\/\//i.test(url)) return;
  const overlay = document.createElement("div");
  overlay.className = "image-lightbox";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Image preview");

  const img = document.createElement("img");
  img.src = url;
  img.alt = "Full size image preview";
  img.className = "image-lightbox-img";

  const bar = document.createElement("div");
  bar.className = "image-lightbox-bar";
  const openLink = document.createElement("a");
  openLink.href = url;
  openLink.target = "_blank";
  openLink.rel = "noopener noreferrer";
  openLink.className = "image-lightbox-link";
  openLink.textContent = "Open original";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "btn btn-secondary";
  closeBtn.textContent = "Close";

  const cleanup = () => {
    window.removeEventListener("keydown", onKeyDown);
    overlay.remove();
  };
  const onKeyDown = event => {
    if (event.key === "Escape") cleanup();
  };
  overlay.addEventListener("click", event => {
    if (event.target === overlay) cleanup();
  });
  closeBtn.addEventListener("click", cleanup);
  window.addEventListener("keydown", onKeyDown);

  bar.append(openLink, closeBtn);
  overlay.append(img, bar);
  document.body.append(overlay);
}

function openSlashCommandsModal() {
  openModal("Slash Commands", "Type any of these right in the message box.", (modal, close) => {
    const list = document.createElement("div");
    list.className = "mod-list";
    SLASH_COMMANDS.forEach(cmd => {
      const row = document.createElement("div");
      row.className = "mod-row";
      const meta = document.createElement("div");
      meta.className = "mod-row-meta";
      const title = document.createElement("strong");
      title.textContent = cmd.usage;
      const desc = document.createElement("small");
      desc.textContent = cmd.description;
      meta.append(title, desc);
      row.append(meta);
      list.append(row);
    });
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "btn btn-primary";
    ok.textContent = "Got it";
    ok.onclick = close;
    actions.append(ok);
    modal.append(list, actions);
  });
}

$("message-form").addEventListener("submit", async e => {
  e.preventDefault();
  const target = activeTarget();
  if (!target || sendingMessage) return;
  if (!canPostInActiveChannel()) {
    toast("Only staff can post in this channel.");
    return;
  }
  const input = $("message-input");
  const text = input.value;
  let outgoingText = text;
  const imageURL = pendingImageURL;
  const submittedReply = replyToMessage;
  if (!text.trim() && !pendingImageURL) return;

  if (!pendingImageURL) {
    const parsed = parseSlashCommand(text);
    if (parsed) {
      if (parsed.type === "error") {
        toast(parsed.message);
        return;
      }
      if (parsed.type === "help") {
        input.value = "";
        input.style.height = "auto";
        openSlashCommandsModal();
        return;
      }
      if (parsed.type === "nick") {
        if (viewMode !== "server" || !activeServer) {
          toast("Use /nick inside a server.");
          return;
        }
        try {
          await setServerNickname(activeServer.id, currentUser.uid, parsed.nickname);
          input.value = "";
          input.style.height = "auto";
          toast(`Nickname updated to ${parsed.nickname}.`, "success");
        } catch (err) {
          showError(err, "Could not update nickname");
        }
        return;
      }
      if (parsed.type === "message") {
        outgoingText = parsed.text;
      }
    }
  }

  sendingMessage = true;
  $("send-button").disabled = true;
  try {
    await sendMessage(target, { ...profile, uid: currentUser.uid }, {
      text: outgoingText,
      replyTo: submittedReply,
      imageURL,
      slowmodeSeconds: target.kind === "channel" ? activeChannel?.slowmodeSeconds || 0 : 0
    });
    if (target.kind === "channel" && activeServer) {
      awardMessageXp(activeServer.id, { ...profile, uid: currentUser.uid })
        .then(res => {
          if (res?.leveledUp) {
            toast(`Level up! You reached Level ${res.level} in ${activeServer.name}!`, "success");
          }
        })
        .catch(() => {});
    }
    const visibleTarget = activeTarget();
    const sameTarget = visibleTarget &&
      targetPreferenceKey(visibleTarget) === targetPreferenceKey(target);
    if (sameTarget) {
      const composerMatchesSubmission =
        input.value === text &&
        pendingImageURL === imageURL &&
        (replyToMessage?.id || null) === (submittedReply?.id || null);
      if (composerMatchesSubmission) {
        input.value = "";
        input.style.height = "auto";
        replyToMessage = null;
        pendingImageURL = "";
        renderReplyBanner();
        renderAttachPreview();
        updateCharacterCounter();
      }
      saveDraft(target);
    }
    setTyping(target, { ...profile, uid: currentUser.uid }, false).catch(() => {});
  } catch (err) {
    failedSend = {
      target,
      targetKey: targetPreferenceKey(target),
      messageId: err?.messageId || globalThis.crypto?.randomUUID?.() ||
        `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      payload: { text, replyTo: submittedReply, imageURL }
    };
    showError(err, "Message was not sent");
    renderMessages();
  } finally {
    sendingMessage = false;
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
        card.dataset.profileUid = person.uid;
        const wrap = document.createElement("div");
        wrap.className = "avatar-status-wrap";
        const img = document.createElement("img");
        img.className = "avatar";
        img.src = avatar(person);
        img.alt = "";
        img.tabIndex = 0;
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
  if (!e.target.closest("#gif-popover") && !e.target.closest("#gif-picker-btn")) {
    closeGifPopover();
  }
  if (!e.target.closest("#pins-popover") && !e.target.closest("#pinned-btn")) {
    $("pins-popover").classList.add("hidden");
  }
  if (!e.target.closest("#saved-messages-popover") && !e.target.closest("#saved-messages-btn")) {
    $("saved-messages-popover").classList.add("hidden");
  }
  if (!e.target.closest(".message-context-menu")) closeMessageContextMenu();
});

// ===== Calls =====
const callTones = createCallTones();
let callDurationTimer = null;
let callConnectedAt = 0;
let callMinimized = false;
let localSpeakingMonitor = null;
let remoteSpeakingMonitor = null;

function startCallDurationTimer() {
  if (callDurationTimer) return;
  callConnectedAt = Date.now();
  const el = $("call-duration");
  if (!el) return;
  el.textContent = "0:00";
  el.classList.remove("hidden");
  callDurationTimer = setInterval(() => {
    el.textContent = formatCallDuration(Date.now() - callConnectedAt);
  }, 1000);
}

function stopCallDurationTimer() {
  if (callDurationTimer) {
    clearInterval(callDurationTimer);
    callDurationTimer = null;
  }
  callConnectedAt = 0;
  const el = $("call-duration");
  if (el) {
    el.textContent = "0:00";
    el.classList.add("hidden");
  }
}

function stopSpeakingMonitors() {
  localSpeakingMonitor?.stop();
  localSpeakingMonitor = null;
  remoteSpeakingMonitor?.stop();
  remoteSpeakingMonitor = null;
  $("audio-call-img")?.classList.remove("speaking");
  $("local-video")?.classList.remove("speaking");
  document.querySelector(".video-stage")?.classList.remove("remote-speaking");
}

function setCallMinimized(next) {
  callMinimized = !!next;
  $("call-overlay")?.classList.toggle("minimized", callMinimized);
  const btn = $("call-minimize-btn");
  if (btn) {
    btn.title = callMinimized ? "Expand call" : "Minimize call";
    btn.setAttribute("aria-label", btn.title);
    btn.innerHTML = callMinimized
      ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>'
      : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12h14"/></svg>';
  }
}

async function applyAudioOutputDevice(deviceId) {
  const remoteAudio = $("remote-audio");
  if (remoteAudio && typeof remoteAudio.setSinkId === "function") {
    try {
      await remoteAudio.setSinkId(deviceId || "");
    } catch (err) {
      showError(err, "Could not switch speaker output");
    }
  }
}

async function openCallDevicesModal() {
  let devices = { audioInputs: [], videoInputs: [], audioOutputs: [] };
  try {
    devices = await listMediaDevices();
  } catch (err) {
    showError(err, "Could not list media devices");
    return;
  }
  const selected = getSelectedDevices();
  const canSelectOutput = typeof $("remote-audio")?.setSinkId === "function";
  openModal("Audio & Video Devices", "Choose your preferred microphone, camera, and speaker for calls.", (modal, close) => {
    const buildSelect = (id, label, items, currentId) => {
      const wrap = document.createElement("label");
      wrap.textContent = label;
      const select = document.createElement("select");
      select.id = id;
      select.className = "field";
      const defOpt = document.createElement("option");
      defOpt.value = "";
      defOpt.textContent = "System default";
      select.append(defOpt);
      items.forEach(item => {
        const opt = document.createElement("option");
        opt.value = item.deviceId;
        opt.textContent = item.label;
        if (item.deviceId === currentId) opt.selected = true;
        select.append(opt);
      });
      wrap.append(select);
      return { wrap, select };
    };

    const micField = buildSelect("call-mic-select", "Microphone", devices.audioInputs, selected.audioInputId);
    const camField = buildSelect("call-cam-select", "Camera", devices.videoInputs, selected.videoInputId);
    modal.append(micField.wrap, camField.wrap);

    let outField = null;
    if (canSelectOutput) {
      outField = buildSelect("call-speaker-select", "Speaker", devices.audioOutputs, selected.audioOutputId);
      modal.append(outField.wrap);
    }

    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-link";
    cancel.textContent = "Cancel";
    cancel.onclick = close;
    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn btn-primary";
    save.textContent = "Apply";
    save.onclick = async () => {
      save.disabled = true;
      try {
        await switchAudioInput(micField.select.value);
        await switchVideoInput(camField.select.value);
        if (outField) {
          setSelectedDevices({ audioOutputId: outField.select.value });
          await applyAudioOutputDevice(outField.select.value);
        }
        toast("Call devices updated.", "success");
        close();
      } catch (err) {
        showError(err, "Could not switch call devices");
        save.disabled = false;
      }
    };
    actions.append(cancel, save);
    modal.append(actions);
  });
}

$("call-minimize-btn")?.addEventListener("click", () => setCallMinimized(!callMinimized));
$("call-devices-btn")?.addEventListener("click", () => openCallDevicesModal());

$("audio-call-btn").addEventListener("click", () => beginCall(false));
$("video-call-btn").addEventListener("click", () => beginCall(true));

async function beginCall(video) {
  if (viewMode !== "dm" || !activeConversation || activeConversation.type !== "dm" || !selectedPeer) {
    toast("1-to-1 calling is available in Direct Messages.", "error");
    return;
  }
  try {
    setCallMinimized(false);
    await startCall({
      conversationId: activeConversation.id,
      caller: { ...profile, uid: currentUser.uid },
      callee: selectedPeer,
      video
    });
    callTones.startRingback();
    showCallOverlay(video, selectedPeer.displayName || selectedPeer.username, avatar(selectedPeer));
  } catch (err) {
    callTones.stop();
    showError(err, "Could not start call. Check microphone/camera permissions");
  }
}

function showCallOverlay(video, peerName, peerAvatar) {
  $("call-overlay").classList.remove("hidden");
  $("audio-call-avatar").classList.toggle("hidden", !!video);
  $("remote-video").classList.toggle("hidden", !video);
  $("local-video").classList.toggle("hidden", !video);
  $("call-cam-btn").classList.toggle("hidden", !video);
  $("call-screen-btn")?.classList.toggle("hidden", !video);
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
$("call-screen-btn")?.addEventListener("click", async () => {
  try {
    const active = await toggleScreenShare();
    $("call-screen-btn")?.classList.toggle("active-share", active);
  } catch (err) {
    if (err?.name !== "NotAllowedError") {
      showError(err, "Could not share screen");
    }
  }
});
window.addEventListener("orbit:screen-share", e => {
  $("call-screen-btn")?.classList.toggle("active-share", !!e.detail?.active);
});
$("hangup-btn").addEventListener("click", () =>
  endCall().catch(err => showError(err, "Could not end call"))
);

async function playRemoteCallMedia() {
  const remoteAudio = $("remote-audio");
  const remoteVideo = $("remote-video");
  const enableAudioBtn = $("enable-call-audio-btn");
  if (remoteVideo?.srcObject) {
    remoteVideo.play().catch(() => {});
  }
  if (!remoteAudio?.srcObject) return;
  remoteAudio.muted = isLocalDeafened;
  try {
    await remoteAudio.play();
    enableAudioBtn?.classList.add("hidden");
  } catch (err) {
    console.warn("[Orbit] Remote audio autoplay blocked:", err);
    enableAudioBtn?.classList.remove("hidden");
  }
}

$("enable-call-audio-btn")?.addEventListener("click", () => {
  playRemoteCallMedia();
});

window.addEventListener("orbit:local-stream", e => {
  const localVideo = $("local-video");
  localVideo.srcObject = e.detail;
  localVideo.play().catch(() => {});
  localSpeakingMonitor?.stop();
  localSpeakingMonitor = createSpeakingMonitor(e.detail, speaking => {
    $("local-video")?.classList.toggle("speaking", speaking);
  });
});
window.addEventListener("orbit:remote-stream", e => {
  const stream = e.detail;
  const remoteAudio = $("remote-audio");
  const remoteVideo = $("remote-video");
  if (remoteAudio) {
    remoteAudio.srcObject = stream;
    remoteAudio.muted = isLocalDeafened;
    const savedOut = getSelectedDevices().audioOutputId;
    if (savedOut && typeof remoteAudio.setSinkId === "function") {
      remoteAudio.setSinkId(savedOut).catch(() => {});
    }
  }
  remoteVideo.srcObject = stream;
  playRemoteCallMedia();
  remoteSpeakingMonitor?.stop();
  remoteSpeakingMonitor = createSpeakingMonitor(stream, speaking => {
    $("audio-call-img")?.classList.toggle("speaking", speaking);
    document.querySelector(".video-stage")?.classList.toggle("remote-speaking", speaking);
  });
});
window.addEventListener("orbit:call-state", e => {
  const status = e.detail.status;
  $("call-status").textContent = status;
  if (status === "Voice Connected" || status === "Video Connected") {
    callTones.playConnected();
    startCallDurationTimer();
  } else if (status === "Connection failed") {
    callTones.stop();
  }
  showCallOverlay(!!e.detail.video, e.detail.peerName);
});
window.addEventListener("orbit:call-ended", () => {
  callTones.playEnded();
  stopCallDurationTimer();
  stopSpeakingMonitors();
  setCallMinimized(false);
  $("call-overlay").classList.add("hidden");
  $("enable-call-audio-btn")?.classList.add("hidden");
  $("local-video").srcObject = null;
  $("remote-video").srcObject = null;
  if ($("remote-audio")) $("remote-audio").srcObject = null;
  $("call-mute-btn").classList.remove("active-off");
  $("call-cam-btn").classList.remove("active-off");
  $("call-screen-btn")?.classList.remove("active-share");
});
window.addEventListener("orbit:call-error", e => showError(e.detail, "Call error"));

function showIncomingCallCard(call, removedCallId) {
  if (!call) {
    if (activeIncomingCall?.id === removedCallId) {
      callTones.stop();
      activeIncomingCall = null;
      $("incoming-call-card").classList.add("hidden");
    }
    return;
  }
  activeIncomingCall = call;
  $("incoming-call-avatar").src = call.callerPhoto || fallbackAvatar(call.callerName || "U");
  $("incoming-call-name").textContent = call.callerName || "Someone";
  $("incoming-call-kind").textContent = call.video ? "Incoming Video Call" : "Incoming Voice Call";
  $("incoming-call-card").classList.remove("hidden");
  callTones.startIncoming();
}

$("accept-call-btn").addEventListener("click", async () => {
  if (!activeIncomingCall) return;
  const call = activeIncomingCall;
  callTones.stop();
  $("incoming-call-card").classList.add("hidden");
  activeIncomingCall = null;
  try {
    setCallMinimized(false);
    await acceptCall(call);
    showCallOverlay(!!call.video, call.callerName, call.callerPhoto || fallbackAvatar(call.callerName || "U"));
  } catch (err) {
    if (err?.code !== "permission-denied" && err?.code !== "not-found") {
      showIncomingCallCard(call);
    }
    showError(err, "Could not accept call");
  }
});

$("decline-call-btn").addEventListener("click", async () => {
  if (!activeIncomingCall) return;
  const call = activeIncomingCall;
  callTones.stop();
  $("incoming-call-card").classList.add("hidden");
  activeIncomingCall = null;
  await declineCall(call).catch(err => showError(err, "Could not decline call"));
});

// ===== Auth & Bootstrap =====
onAuthStateChanged(auth, async user => {
  if (!user) {
    location.replace(createPageRouteUrl(location.href, "login.html"));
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
    devicePreferences = readDevicePreferences(user.uid);
    privatePreferences = normalizePrivatePreferences(DEFAULT_PRIVATE_PREFERENCES);
    privateEntries = [];
    privateDataLoaded = false;
    privatePreferencesDirty = false;
    pendingPrivatePreferencePatches = [];
    draftCache.clear();
    pendingDraftWrites.forEach(pending => clearTimeout(pending.timer));
    pendingDraftWrites.clear();
    applyDevicePreferences();
    applyTheme(document.documentElement, profile);
    usersCache.set(user.uid, profile);
    renderMyPanel();

    if (privateDataUnsub) privateDataUnsub();
    privateDataUnsub = subscribePrivateData(
      user.uid,
      onPrivateDataSnapshot,
      err => showError(err, "Could not load your private preferences and saved data")
    );

    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
      if (currentUser) heartbeatPresence(currentUser.uid).catch(() => {});
    }, 60 * 1000);

    if (defaultServerUnsub) defaultServerUnsub();
    defaultServerUnsub = subscribeDefaultServer(
      item => {
        defaultServer = item;
        applyMergedServers();
      },
      err => console.warn("[Orbit] Default server unavailable:", err?.message || err)
    );

    if (serversUnsub) serversUnsub();
    serversUnsub = subscribeMyServers(
      user.uid,
      items => {
        userServers = items;
        applyMergedServers();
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
        if (conversationSnapshotLoaded) {
          items.forEach(conversation => {
            const previous = previousConversationMessages.get(conversation.id);
            const updatedAt = conversation.updatedAt?.toMillis?.() || 0;
            if (
              previous &&
              updatedAt > previous.updatedAt &&
              conversation.lastSenderId !== user.uid &&
              conversation.lastMessage !== previous.lastMessage &&
              !(viewMode === "dm" && activeConversation?.id === conversation.id)
            ) {
              notifyIncomingMessage({
                text: conversation.lastMessage || "New message",
                senderId: conversation.lastSenderId,
                senderDisplayName:
                  usersCache.get(conversation.lastSenderId)?.displayName || "New message"
              }, { kind: "dm", id: conversation.id });
            }
          });
        }
        previousConversationMessages = new Map(items.map(conversation => [
          conversation.id,
          {
            updatedAt: conversation.updatedAt?.toMillis?.() || 0,
            lastMessage: conversation.lastMessage || "",
            lastSenderId: conversation.lastSenderId || ""
          }
        ]));
        conversationSnapshotLoaded = true;
        renderConversationList();
        renderServerRail();
        openPendingMessagePermalink("dm");
        if (activeConversation) {
          const updated = conversations.find(c => c.id === activeConversation.id);
          if (updated) activeConversation = updated;
        }
      },
      err => showError(err, "Could not load conversations")
    );

    if (friendRequestsUnsub) friendRequestsUnsub();
    friendRequestsUnsub = subscribeFriendRequests(
      user.uid,
      items => {
        friendRequests = items;
        const pendingCount = items.filter(item =>
          item.direction === "received" && item.status === "pending"
        ).length;
        const badge = $("friend-request-badge");
        badge.textContent = pendingCount > 99 ? "99+" : String(pendingCount);
        badge.classList.toggle("hidden", pendingCount === 0);
      },
      err => showError(err, "Could not load friend requests")
    );

    updateConnectivityIndicator();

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

window.addEventListener("orbit:voice-error", e => showError(e.detail, "Voice channel error"));

function showOrbitStagePanel(panel) {
  const isHome = panel === "home";
  const isDiscover = panel === "discover";
  const isFeed = panel === "feed";
  const isProfile = panel === "profile";
  const isChat = panel === "chat";

  $("welcome-panel")?.classList.toggle("hidden", !isHome);
  $("discover-panel")?.classList.toggle("hidden", !isDiscover);
  $("feed-panel")?.classList.toggle("hidden", !isFeed);
  $("profile-panel")?.classList.toggle("hidden", !isProfile);
  $("chat-panel")?.classList.toggle("hidden", !isChat);
  $("member-sidebar")?.classList.toggle("hidden", !isChat || viewMode !== "server" || !memberListOpen);

  $("nav-friends-btn")?.classList.toggle("active", isHome);
  $("nav-discover-btn")?.classList.toggle("active", isDiscover);
  $("nav-feed-btn")?.classList.toggle("active", isFeed);
  $("nav-profile-btn")?.classList.toggle("active", isProfile);

  if (isDiscover) {
    $("chat-title").textContent = "Discover";
    $("chat-subtitle").textContent = "Explore public communities across Orbit.";
    $("call-actions")?.classList.add("hidden");
    $("pinned-btn")?.classList.add("hidden");
    $("members-toggle-btn")?.classList.add("hidden");
    $("channel-search-wrap")?.classList.add("hidden");
    setMobileNav(false);
  } else if (isFeed) {
    $("chat-title").textContent = "Feed";
    $("chat-subtitle").textContent = "Updates, showcases, and community moments.";
    $("call-actions")?.classList.add("hidden");
    $("pinned-btn")?.classList.add("hidden");
    $("members-toggle-btn")?.classList.add("hidden");
    $("channel-search-wrap")?.classList.add("hidden");
    setMobileNav(false);
  } else if (isProfile) {
    $("chat-title").textContent = "Profile";
    $("chat-subtitle").textContent = "Global Orbit identity and public activity.";
    $("call-actions")?.classList.add("hidden");
    $("pinned-btn")?.classList.add("hidden");
    $("members-toggle-btn")?.classList.add("hidden");
    $("channel-search-wrap")?.classList.add("hidden");
    setMobileNav(false);
  }
}

const orbitSocial = initOrbitSocialUI({
  getCurrentUser: () => currentUser,
  getProfile: () => profile,
  getServers: () => servers,
  getUsersCache: () => usersCache,
  openServer,
  joinByInviteCode: code => joinServerByInvite(code, currentUser.uid),
  leaveCommunity: server => leaveServer(server, currentUser.uid),
  showPanel: showOrbitStagePanel,
  toast,
  showError,
  openModal,
  confirmAction,
  fallbackAvatar,
  renderMarkdown,
  openImageLightbox,
  onProfileUpdated: extras => {
    if (profile) {
      profile = { ...profile, ...extras };
      usersCache.set(currentUser.uid, profile);
    }
  }
});

$("nav-discover-btn")?.addEventListener("click", () => orbitSocial.openDiscover());
$("nav-feed-btn")?.addEventListener("click", () => orbitSocial.openFeed());
$("nav-profile-btn")?.addEventListener("click", () => orbitSocial.openProfile(currentUser?.uid));
$("nav-showcase-btn")?.addEventListener("click", () => {
  openCreationHubModal({
    getCurrentUser: () => currentUser,
    getProfile: () => profile,
    canManageMessages: () => false,
    openModal,
    toast,
    showError
  }, null, "showcase");
});

window.addEventListener("beforeunload", () => {
  saveDraft(currentTarget(), true);
  if (privatePreferencesDirty) savePrivatePreferences(privatePreferences, true);
  if (currentCallId()) endCall().catch(() => {});
  if (connectedVoice && currentUser) {
    disconnectVoiceChannelAudio().catch(() => {});
    leaveVoiceChannel(connectedVoice.serverId, connectedVoice.channelId, currentUser.uid).catch(() => {});
  }
});
