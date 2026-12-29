import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGiphyUrl,
  isValidGifUrl,
  normalizeGiphyItem,
  searchGiphyGifs
} from "./gifs.mjs";

test("buildGiphyUrl chooses trending or search endpoint properly", () => {
  const trending = new URL(buildGiphyUrl({ apiKey: "test-key", query: "   ", limit: 20 }));
  assert.equal(trending.origin, "https://api.giphy.com");
  assert.equal(trending.pathname, "/v1/gifs/trending");
  assert.equal(trending.searchParams.get("api_key"), "test-key");
  assert.equal(trending.searchParams.get("limit"), "20");
  assert.equal(trending.searchParams.get("q"), null);

  const search = new URL(buildGiphyUrl({ apiKey: "test-key", query: "cats", limit: 100 }));
  assert.equal(search.pathname, "/v1/gifs/search");
  assert.equal(search.searchParams.get("q"), "cats");
  assert.equal(search.searchParams.get("limit"), "36");
  assert.throws(() => buildGiphyUrl({ apiKey: "" }), /API key/);
});

test("isValidGifUrl accepts http(s) URLs up to 2048 chars", () => {
  assert.equal(isValidGifUrl("https://media.giphy.com/media/123/giphy.gif"), true);
  assert.equal(isValidGifUrl("http://example.com/cat.gif"), true);
  assert.equal(isValidGifUrl("javascript:alert(1)"), false);
  assert.equal(isValidGifUrl(""), false);
  assert.equal(isValidGifUrl("https://example.com/" + "a".repeat(2050)), false);
});

test("normalizeGiphyItem picks preview and full URLs safely", () => {
  assert.equal(normalizeGiphyItem(null), null);
  assert.equal(normalizeGiphyItem({ id: "1", images: {} }), null);
  assert.deepEqual(
    normalizeGiphyItem({
      id: "abc",
      title: "Happy Cat",
      images: {
        fixed_width_small: { url: "https://media.giphy.com/small.gif" },
        downsized_medium: { url: "https://media.giphy.com/medium.gif" }
      }
    }),
    {
      id: "abc",
      title: "Happy Cat",
      previewUrl: "https://media.giphy.com/small.gif",
      url: "https://media.giphy.com/medium.gif"
    }
  );
});

test("searchGiphyGifs parses API responses and handles HTTP errors", async () => {
  const results = await searchGiphyGifs({
    apiKey: "demo",
    query: "orbit",
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return {
          data: [
            {
              id: "1",
              title: "Orbiting Planet",
              images: {
                fixed_width_small: { url: "https://media.giphy.com/1-s.gif" },
                original: { url: "https://media.giphy.com/1.gif" }
              }
            },
            { id: "bad", images: { original: { url: "data:text/html,hi" } } }
          ]
        };
      }
    })
  });
  assert.equal(results.length, 1);
  assert.equal(results[0].url, "https://media.giphy.com/1.gif");

  await assert.rejects(
    () =>
      searchGiphyGifs({
        apiKey: "bad",
        fetchImpl: async () => ({ ok: false, status: 403 })
      }),
    /Invalid GIPHY API key/
  );
});
