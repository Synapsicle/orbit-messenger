import assert from "node:assert/strict";
import test from "node:test";
import { normalizeServerRoleInput } from "./server-roles.mjs";

test("normalizes custom server roles and removes unsupported permissions", () => {
  assert.deepEqual(
    normalizeServerRoleInput({
      name: "  Event Host  ",
      color: "#123abc",
      permissions: ["manageChannels", "manageChannels", "deleteServer"]
    }),
    { name: "Event Host", color: "#123abc", permissions: ["manageChannels"] }
  );
});

test("rejects role names that are too short and falls back from invalid colors", () => {
  assert.throws(() => normalizeServerRoleInput({ name: " ", color: "#fff" }));
  assert.deepEqual(
    normalizeServerRoleInput({ name: "Helper", color: "red", permissions: [] }),
    { name: "Helper", color: "#5865f2", permissions: [] }
  );
});
