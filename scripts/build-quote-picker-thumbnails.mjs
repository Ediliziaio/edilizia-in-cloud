// Re-encode existing local covers for the chooser; originals stay untouched.
import { createServer } from "vite";
import sharp from "sharp";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const server = await createServer({ configFile: false, root, resolve: { alias: { "@": path.join(root,"src") } }, cacheDir: "node_modules/.vite-quote-thumbnails", optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom" });
try {
  const { FULL_MODULE_COVERS } = await server.ssrLoadModule("/src/lib/moduli-vendita/fullModuleCatalog.ts");
  const destination = path.join(root, "public/quote-picker");
  await mkdir(destination, { recursive: true });
  const { settori } = await server.ssrLoadModule("/src/lib/moduli-vendita/settori.ts");
  const shared = new Set(settori.map(s=>s.id));
  const rendered = new Set();
  let bytes = 0;
  for (const [key, source] of Object.entries(FULL_MODULE_COVERS)) {
    if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(key) || !source.startsWith("/") || source.includes("..")) throw new Error(`Invalid cover: ${key}`);
    if (process.argv.includes("--settori") && !/^\/pdf-stock\/(settori|edizioni|interventi)\//.test(source)) continue;
    const area = key.split("/")[0];
    const file = path.join(destination, shared.has(area) && source.startsWith("/pdf-stock/settori/") ? `area-${area}.webp` : `${key.replace("/", "-")}.webp`);
    if (rendered.has(file)) continue;
    rendered.add(file);
    await sharp(path.join(root, "public", source)).resize({ width: 480, withoutEnlargement: true }).webp({ quality: 70 }).toFile(file);
    bytes += (await stat(file)).size;
  }
  console.log(`${rendered.size} local thumbnails, ${Math.round(bytes / 1024)} KiB total. Original covers unchanged.`);
} finally { await server.close(); }
