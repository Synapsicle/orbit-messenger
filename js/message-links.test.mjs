import assert from "node:assert/strict";
import test from "node:test";
import {
  createMessagePermalink,
  createPageRouteUrl,
  parseMessagePermalink,
  resolveMessageRouteTarget
} from "./message-links.mjs";

test("creates and parses a channel message link while retaining emulator mode", () => {
  const href = createMessagePermalink(
    "https://orbit.example/index.html?emulator=true",
    { kind: "channel", serverId: "server_1", id: "general" },
    "message_1"
  );
  const url = new URL(href);
  assert.equal(url.pathname, "/index.html");
  assert.equal(url.searchParams.get("emulator"), "true");
  assert.deepEqual(parseMessagePermalink(href), {
    target: { kind: "channel", serverId: "server_1", id: "general" },
    messageId: "message_1"
  });
});

test("creates DM links and preserves their target through authentication redirects", () => {
  const permalink = createMessagePermalink(
    "https://orbit.example/index.html",
    { kind: "dm", id: "dm_user_a_user_b" },
    "message_2"
  );
  assert.deepEqual(parseMessagePermalink(permalink), {
    target: { kind: "dm", id: "dm_user_a_user_b" },
    messageId: "message_2"
  });
  const loginUrl = createPageRouteUrl(permalink, "login.html");
  assert.equal(new URL(loginUrl).pathname, "/login.html");
  assert.deepEqual(parseMessagePermalink(loginUrl), parseMessagePermalink(permalink));
});

test("rejects malformed message routes and unrelated redirect pages", () => {
  assert.equal(parseMessagePermalink("https://orbit.example/index.html?server=one#message-x"), null);
  assert.equal(parseMessagePermalink(
    "https://orbit.example/index.html?server=one&channel=general&conversation=dm#message-x"
  ), null);
  assert.throws(() => createMessagePermalink(
    "https://orbit.example/index.html",
    { kind: "channel", serverId: "../bad", id: "general" },
    "message"
  ));
  assert.throws(() => createPageRouteUrl("https://orbit.example/login.html", "https://evil.example"));
});

test("resolves linked channel and DM targets only from the signed-in user's loaded lists", () => {
  const channelRoute = parseMessagePermalink(createMessagePermalink(
    "https://orbit.example/index.html",
    { kind: "channel", serverId: "server_1", id: "general" },
    "message_1"
  ));
  const dmRoute = parseMessagePermalink(createMessagePermalink(
    "https://orbit.example/index.html",
    { kind: "dm", id: "dm_user_a_user_b" },
    "message_2"
  ));
  const server = { id: "server_1" };
  const conversation = { id: "dm_user_a_user_b" };
  assert.deepEqual(resolveMessageRouteTarget(channelRoute, { servers: [server] }), {
    kind: "channel",
    server,
    channelId: "general",
    messageId: "message_1"
  });
  assert.deepEqual(resolveMessageRouteTarget(dmRoute, { conversations: [conversation] }), {
    kind: "dm",
    conversation,
    messageId: "message_2"
  });
  assert.equal(resolveMessageRouteTarget(channelRoute, { servers: [] }), null);
  assert.equal(resolveMessageRouteTarget(dmRoute, { conversations: [] }), null);
});
