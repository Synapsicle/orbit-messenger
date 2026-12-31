import assert from "node:assert/strict";
import test from "node:test";
import {
  filterAndSortCommunities,
  formatRelativeTime,
  normalizeFeaturedProjects,
  normalizeInterests,
  normalizeProfileExtras,
  normalizeTags,
  validatePostDraft
} from "./social.mjs";

test("normalizeInterests trims, deduplicates, and caps at 12", () => {
  const result = normalizeInterests(" Gaming, coding, gaming, Music, a, " + "x,".repeat(20));
  assert.deepEqual(result, ["Gaming", "coding", "Music"]);
});

test("normalizeTags strips symbols, lowercases, and caps at 6", () => {
  const result = normalizeTags("#Art, Indie-Dev, art, c++, a1, b2, c3, d4, e5");
  assert.deepEqual(result, ["art", "indie-dev", "a1", "b2", "c3", "d4"]);
});

test("normalizeFeaturedProjects filters invalid entries and limits to 6", () => {
  const result = normalizeFeaturedProjects([
    { title: "Orbit", description: "Chat app", url: "https://example.com" },
    { title: "", description: "Missing title" },
    { title: "Local", description: "Bad link", url: "javascript:alert(1)" }
  ]);
  assert.deepEqual(result, [
    { title: "Orbit", description: "Chat app", url: "https://example.com" },
    { title: "Local", description: "Bad link", url: "" }
  ]);
});

test("normalizeProfileExtras enforces safe defaults", () => {
  const result = normalizeProfileExtras({
    decoration: "invalid",
    profileLayout: "weird",
    backgroundURL: "data:image/png;base64,abc",
    interests: ["Space", "JS"]
  });
  assert.equal(result.decoration, "");
  assert.equal(result.profileLayout, "classic");
  assert.equal(result.backgroundURL, "");
  assert.deepEqual(result.interests, ["Space", "JS"]);
});

test("filterAndSortCommunities filters by category/query and sorts properly", () => {
  const items = [
    { id: "1", name: "Pixel Makers", category: "Art", tags: ["pixel"], memberCount: 12, featured: false, createdAt: { toMillis: () => 200 } },
    { id: "2", name: "Orbit Devs", category: "Tech", tags: ["firebase"], memberCount: 5, featured: true, createdAt: { toMillis: () => 300 } },
    { id: "3", name: "Retro Arcade", category: "Gaming", tags: ["pixel"], memberCount: 40, featured: false, createdAt: { toMillis: () => 100 } }
  ];
  assert.deepEqual(
    filterAndSortCommunities(items, { search: "pixel" }).map(c => c.id),
    ["3", "1"]
  );
  assert.deepEqual(
    filterAndSortCommunities(items, { category: "Tech" }).map(c => c.id),
    ["2"]
  );
  assert.deepEqual(
    filterAndSortCommunities(items, { sort: "recent" }).map(c => c.id),
    ["2", "1", "3"]
  );
  assert.deepEqual(
    filterAndSortCommunities(items, { sort: "featured" }).map(c => c.id),
    ["2", "3", "1"]
  );
});

test("validatePostDraft validates text, image, and media links", () => {
  assert.throws(() => validatePostDraft({ text: "   " }), /Write something/);
  assert.throws(() => validatePostDraft({ imageURL: "ftp://bad" }), /http/);
  assert.throws(() => validatePostDraft({ mediaLink: "javascript:x" }), /http/);
  assert.throws(() => validatePostDraft({ text: "a".repeat(2001) }), /2,000/);
  assert.deepEqual(validatePostDraft({ text: " Hello orbit " }), {
    text: "Hello orbit",
    imageURL: "",
    mediaLink: ""
  });
});

test("formatRelativeTime returns readable labels", () => {
  const now = 1_000_000_000;
  assert.equal(formatRelativeTime(now - 5_000, now), "Just now");
  assert.equal(formatRelativeTime(now - 180_000, now), "3m ago");
  assert.equal(formatRelativeTime(now - 7_200_000, now), "2h ago");
  assert.equal(formatRelativeTime(now - 259_200_000, now), "3d ago");
});
