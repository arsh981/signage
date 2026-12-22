import { test } from "node:test";
import assert from "node:assert/strict";
import { serveMedia, attachment } from "../cloudflare/signage/media.js";

const file = new TextEncoder().encode("hello");
const env = {
  MEDIA: {
    get: async () => ({
      body: file, size: file.length, httpEtag: '"e"',
      writeHttpMetadata: (h) => h.set("Content-Type", "video/mp4"),
    }),
  },
};
const get = (qs) => serveMedia(new Request("https://hub.test/signage/media/u/1.mp4" + qs), env, "u/1.mp4");

test("media plays in the browser normally and saves with ?download=", async () => {
  assert.equal((await get("")).headers.get("Content-Disposition"), null);
  const res = await get("?download=" + encodeURIComponent("Été menu.mp4"));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "hello");
  assert.equal(res.headers.get("Content-Disposition"), `attachment; filename="_t_ menu.mp4"; filename*=UTF-8''%C3%89t%C3%A9%20menu.mp4`);
});

test("download names can't break the header", () => {
  assert.equal(attachment('a"\r\nX: 1/b.png'), `attachment; filename="a X 1 b.png"; filename*=UTF-8''a%20X%201%20b.png`);
  assert.match(attachment("///"), /filename="media"/);
});
