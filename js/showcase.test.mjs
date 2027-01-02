import assert from "node:assert/strict";
import test from "node:test";
import { filterAndSortShowcases, groupMomentsByCollection } from "./showcase.mjs";

test("filterAndSortShowcases filters by category/server and sorts properly", () => {
  const items = [
    { id: "1", category: "Art", serverId: "s1", votes: ["a"], featured: false, createdAt: { toMillis: () => 200 } },
    { id: "2", category: "Code", serverId: "s2", votes: ["a", "b", "c"], featured: true, createdAt: { toMillis: () => 100 } },
    { id: "3", category: "Art", serverId: "s1", votes: ["a", "b"], featured: false, createdAt: { toMillis: () => 300 } }
  ];
  assert.deepEqual(filterAndSortShowcases(items, { category: "Art", sort: "top" }).map(x => x.id), ["3", "1"]);
  assert.deepEqual(filterAndSortShowcases(items, { sort: "recent" }).map(x => x.id), ["3", "1", "2"]);
  assert.deepEqual(filterAndSortShowcases(items, { sort: "featured" }).map(x => x.id), ["2", "3", "1"]);
  assert.deepEqual(filterAndSortShowcases(items, { serverId: "s2" }).map(x => x.id), ["2"]);
});

test("groupMomentsByCollection groups moments cleanly", () => {
  const grouped = groupMomentsByCollection([
    { id: "m1", collection: "Launch" },
    { id: "m2", collection: "" },
    { id: "m3", collection: "Launch" }
  ]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].name, "Launch");
  assert.equal(grouped[0].items.length, 2);
  assert.equal(grouped[1].name, "Highlights");
});
