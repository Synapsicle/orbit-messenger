import assert from "node:assert/strict";
import test from "node:test";
import { parseSlashCommand, SLASH_COMMANDS } from "./slash-commands.mjs";

test("non-slash messages return null", () => {
  assert.equal(parseSlashCommand("hello world"), null);
  assert.equal(parseSlashCommand("/unknown test"), null);
  assert.equal(parseSlashCommand(""), null);
});

test("shrug, tableflip, and unflip format with and without args", () => {
  assert.deepEqual(parseSlashCommand("/shrug"), { type: "message", text: "¯\\_(ツ)_/¯" });
  assert.deepEqual(parseSlashCommand("/shrug idk"), { type: "message", text: "idk ¯\\_(ツ)_/¯" });
  assert.deepEqual(parseSlashCommand("/tableflip"), { type: "message", text: "(╯°□°)╯︵ ┻━┻" });
  assert.deepEqual(parseSlashCommand("/unflip"), { type: "message", text: "┬─┬ノ( º _ ºノ)" });
});

test("me wraps action in italics and rejects empty input", () => {
  assert.deepEqual(parseSlashCommand("/me waves"), { type: "message", text: "*waves*" });
  assert.equal(parseSlashCommand("/me").type, "error");
});

test("roll and flip use deterministic RNG and validate bounds", () => {
  assert.deepEqual(
    parseSlashCommand("/roll 20", { random: () => 0.99 }),
    { type: "message", text: "🎲 Rolled **20** (1–20)" }
  );
  assert.equal(parseSlashCommand("/roll 1").type, "error");
  assert.equal(parseSlashCommand("/roll abc").type, "error");
  assert.deepEqual(
    parseSlashCommand("/flip", { random: () => 0.1 }),
    { type: "message", text: "🪙 Coinflip: **Heads**" }
  );
  assert.deepEqual(
    parseSlashCommand("/flip", { random: () => 0.9 }),
    { type: "message", text: "🪙 Coinflip: **Tails**" }
  );
});

test("nick trims to 32 chars and help returns command list", () => {
  assert.deepEqual(
    parseSlashCommand("/nick " + "a".repeat(40)),
    { type: "nick", nickname: "a".repeat(32) }
  );
  assert.equal(parseSlashCommand("/nick").type, "error");
  assert.deepEqual(parseSlashCommand("/help"), { type: "help" });
  assert.ok(SLASH_COMMANDS.length >= 6);
});
