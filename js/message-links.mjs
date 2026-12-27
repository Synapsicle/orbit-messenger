const VALID_ID = /^[A-Za-z0-9_-]{1,128}$/;

function validateMessageRoute(target, messageId) {
  if (!messageId || !VALID_ID.test(messageId)) {
    throw new Error("A valid message ID is required.");
  }
  if (target?.kind === "channel") {
    if (!VALID_ID.test(target.serverId || "") || !VALID_ID.test(target.id || "")) {
      throw new Error("A valid channel target is required.");
    }
    return { target: { kind: "channel", serverId: target.serverId, id: target.id }, messageId };
  }
  if (target?.kind === "dm" && VALID_ID.test(target.id || "")) {
    return { target: { kind: "dm", id: target.id }, messageId };
  }
  throw new Error("A valid message target is required.");
}

function applyMessageRoute(url, route) {
  url.searchParams.delete("server");
  url.searchParams.delete("channel");
  url.searchParams.delete("conversation");
  if (route.target.kind === "channel") {
    url.searchParams.set("server", route.target.serverId);
    url.searchParams.set("channel", route.target.id);
  } else {
    url.searchParams.set("conversation", route.target.id);
  }
  url.hash = `message-${route.messageId}`;
  return url;
}

export function parseMessagePermalink(href) {
  let url;
  try {
    url = new URL(href, "https://orbit.invalid");
  } catch {
    return null;
  }
  const match = url.hash.match(/^#message-([A-Za-z0-9_-]{1,128})$/);
  if (!match) return null;
  const serverId = url.searchParams.get("server");
  const channelId = url.searchParams.get("channel");
  const conversationId = url.searchParams.get("conversation");
  try {
    if (serverId && channelId && !conversationId) {
      return validateMessageRoute(
        { kind: "channel", serverId, id: channelId },
        match[1]
      );
    }
    if (conversationId && !serverId && !channelId) {
      return validateMessageRoute({ kind: "dm", id: conversationId }, match[1]);
    }
  } catch {
    return null;
  }
  return null;
}

export function createMessagePermalink(href, target, messageId) {
  const route = validateMessageRoute(target, messageId);
  const source = new URL(href);
  const url = new URL("./index.html", source);
  if (source.searchParams.get("emulator") === "true") {
    url.searchParams.set("emulator", "true");
  }
  applyMessageRoute(url, route);
  return url.href;
}

export function resolveMessageRouteTarget(route, { servers = [], conversations = [] } = {}) {
  if (!route) return null;
  if (route.target.kind === "channel") {
    const server = servers.find(item => item.id === route.target.serverId);
    return server
      ? { kind: "channel", server, channelId: route.target.id, messageId: route.messageId }
      : null;
  }
  if (route.target.kind === "dm") {
    const conversation = conversations.find(item => item.id === route.target.id);
    return conversation
      ? { kind: "dm", conversation, messageId: route.messageId }
      : null;
  }
  return null;
}

export function createPageRouteUrl(href, page) {
  if (!["index.html", "login.html"].includes(page)) {
    throw new Error("The requested Orbit page is invalid.");
  }
  const source = new URL(href);
  const url = new URL(`./${page}`, source);
  if (source.searchParams.get("emulator") === "true") {
    url.searchParams.set("emulator", "true");
  }
  const route = parseMessagePermalink(source.href);
  if (route) applyMessageRoute(url, route);
  return url.href;
}
