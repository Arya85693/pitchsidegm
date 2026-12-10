/**
 * Serve the production build (dist/) the way Vercel will: gzip-compressed text files, ETags,
 * and every unknown path answered with index.html (the single-page app takes over). Used by
 * scripts/perf-mobile.ts. `vite preview` doesn't compress, which makes world.json look
 * nine times bigger than it really is to download.
 *
 *   npx tsx scripts/serve-dist.ts [port=4180]
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const port = Number(process.argv[2] ?? 4180);
const root = resolve("dist");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon",
};
const COMPRESS = new Set([".html", ".js", ".css", ".json", ".svg", ".webmanifest"]);
const cache = new Map<string, Buffer>();

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  let file = normalize(join(root, path));
  if (!file.startsWith(root)) return void res.writeHead(403).end();
  try {
    if (!(await stat(file)).isFile()) throw new Error("not a file");
  } catch {
    file = join(root, "index.html");
  }
  const ext = extname(file);
  // Like Vercel: an ETag, so a repeat request for an unchanged file is a short "304 Not Modified".
  const info = await stat(file);
  const etag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
  if (req.headers["if-none-match"] === etag) return void res.writeHead(304, { etag }).end();
  let body: Buffer = await readFile(file);
  const headers: Record<string, string> = { "content-type": TYPES[ext] ?? "application/octet-stream", etag };
  if (COMPRESS.has(ext) && /gzip/.test(String(req.headers["accept-encoding"] ?? ""))) {
    const key = `${file}:${(await stat(file)).mtimeMs}`;
    const hit = cache.get(key) ?? gzipSync(body, { level: 6 });
    cache.set(key, hit);
    body = hit;
    headers["content-encoding"] = "gzip";
  }
  headers["cache-control"] = path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate";
  res.writeHead(200, headers).end(body);
}).listen(port, () => console.log(`serving dist/ on http://localhost:${port}`));
