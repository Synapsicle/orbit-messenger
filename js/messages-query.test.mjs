import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("default message subscription keeps the newest 300 messages in ascending display order", async () => {
  const source = await readFile(new URL("./messages.js", import.meta.url), "utf8");
  assert.match(source, /orderBy\("createdAt",\s*"asc"\),\s*limitToLast\(300\)/);
  assert.match(source, /limitToLast,/);
  assert.doesNotMatch(source, /orderBy\("createdAt",\s*"asc"\),\s*limit\(300\)/);
});

test("linked-message subscriptions retain bounded windows around the target", async () => {
  const source = await readFile(new URL("./messages.js", import.meta.url), "utf8");
  assert.match(source, /where\("createdAt",\s*"<",\s*targetTime\)[\s\S]*?limit\(150\)/);
  assert.match(source, /where\("createdAt",\s*">",\s*targetTime\)[\s\S]*?limit\(150\)/);
});
