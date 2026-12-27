import assert from "node:assert/strict";
import test from "node:test";
import { canUpdateFriendRequest } from "./friend-requests.mjs";

test("only the recipient can accept or decline a pending friend request", () => {
  const request = { fromUid: "sender", toUid: "receiver", status: "pending" };
  assert.equal(canUpdateFriendRequest(request, "receiver", "accepted"), true);
  assert.equal(canUpdateFriendRequest(request, "receiver", "declined"), true);
  assert.equal(canUpdateFriendRequest(request, "sender", "accepted"), false);
});

test("only the sender can cancel a pending friend request", () => {
  const request = { fromUid: "sender", toUid: "receiver", status: "pending" };
  assert.equal(canUpdateFriendRequest(request, "sender", "cancelled"), true);
  assert.equal(canUpdateFriendRequest(request, "receiver", "cancelled"), false);
  assert.equal(canUpdateFriendRequest({ ...request, status: "accepted" }, "sender", "cancelled"), false);
});
