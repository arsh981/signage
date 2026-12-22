// Serves the uploaded videos and images at /signage/media/* from R2.

/** Content-Disposition for a download: plain ASCII name for old browsers, the full name for the rest. */
export function attachment(name) {
  const clean = name.toWellFormed().replace(/[\\/:*?"<>|\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150) || "media";
  const utf8 = encodeURIComponent(clean).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="${clean.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${utf8}`;
}

/** Media files from R2. TVs download them whole; browsers ask for ranges to preview video. */
export async function serveMedia(request, env, rawKey) {
  if (!env.MEDIA) return new Response("Not found", { status: 404 });
  if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed", { status: 405 });
  let key;
  try { key = rawKey.split("/").map(decodeURIComponent).join("/"); } catch { return new Response("Not found", { status: 404 }); }
  if (!key || key.includes("..")) return new Response("Not found", { status: 404 });

  const obj = await env.MEDIA.get(key, { range: request.headers, onlyIf: request.headers });
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("ETag", obj.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=31536000, immutable"); // names never change
  // ?download=<file name>: save the file instead of showing it (the dashboard's Download button).
  const saveAs = new URL(request.url).searchParams.get("download");
  if (saveAs) headers.set("Content-Disposition", attachment(saveAs));
  if (!("body" in obj)) return new Response(null, { status: 304, headers }); // onlyIf matched: not modified
  const r = obj.range;
  if (r && request.headers.has("Range")) {
    const start = r.offset ?? (r.suffix != null ? obj.size - r.suffix : 0);
    const length = r.length ?? (r.suffix != null ? r.suffix : obj.size - start);
    headers.set("Content-Range", `bytes ${start}-${start + length - 1}/${obj.size}`);
    headers.set("Content-Length", String(length));
    return new Response(request.method === "HEAD" ? null : obj.body, { status: 206, headers });
  }
  headers.set("Content-Length", String(obj.size));
  return new Response(request.method === "HEAD" ? null : obj.body, { status: 200, headers });
}
