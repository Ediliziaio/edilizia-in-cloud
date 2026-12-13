import { createServer, loadConfigFromFile, mergeConfig } from "vite";
import { randomBytes } from "node:crypto";
import { database, readDay } from "./database.mjs";
import { localBackend } from "../operations-os360-local/backend.mjs";
import { user } from "../operations-os360-local/fixture.mjs";
const port = 8196,
  origin = "http://127.0.0.1:" + port;
const db = await database();
const access = randomBytes(32).toString("hex");
const session = {
  access_token: access,
  token_type: "bearer",
  refresh_token: randomBytes(32).toString("hex"),
  expires_in: 86400,
  expires_at: Math.floor(Date.now() / 1000) + 86400,
  user,
};
const localPool = {
  connect: async () => ({
    query: async (sql, params) => db.query(sql, params),
    release() {},
  }),
  end: () => db.close(),
};
const api = await localBackend({ access, session, origin, localPool });
let queue = Promise.resolve();
async function request(req, res) {
  if (
    req.headers.host !== new URL(origin).host ||
    (req.headers.origin && req.headers.origin !== origin)
  ) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (req.url.startsWith("/__os360/rest/v1/rpc/attivita_registro_giorno")) {
    res.setHeader("content-type", "application/json");
    if (
      req.headers.authorization !== "Bearer " + access ||
      req.method !== "POST"
    ) {
      res.writeHead(403);
      res.end("{}");
      return;
    }
    let body = "";
    for await (const part of req) {
      body += part;
      if (body.length > 2048) throw Error("Richiesta troppo grande");
    }
    const p = JSON.parse(body);
    const result = await readDay(db, [
      p.p_company,
      p.p_day,
      p.p_person,
      p.p_area,
      p.p_search,
      p.p_offset,
    ]);
    res.end(JSON.stringify(result));
    return;
  }
  return api(req, res);
}
const plugin = {
  name: "registro-local",
  enforce: "pre",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.headers.host !== new URL(origin).host) {
        res.writeHead(403);
        res.end();
        return;
      }
      if (!req.url.startsWith("/__os360/")) return next();
      queue = queue
        .then(() => request(req, res))
        .catch((err) => {
          console.error(err.message);
          res.writeHead(400);
          res.end("{}");
        });
    });
  },
  transformIndexHtml: {
    order: "pre",
    handler(html) {
      const bootstrap = `localStorage.setItem("sb-127-auth-token",JSON.stringify(${JSON.stringify(session)}));sessionStorage.setItem("company_choice_made","1");document.addEventListener("DOMContentLoaded",()=>{const bar=document.createElement("div");bar.style.cssText="position:fixed;bottom:0;left:0;right:0;text-align:center;background:#172554;color:white;font:12px system-ui;padding:6px;z-index:45";bar.textContent="Demo Azienda 2 · Dati sintetici · PostgreSQL locale";document.body.append(bar);document.body.style.paddingBottom="36px"});`;
      return html
        .replace(
          /<link\b[^>]*rel=["'](?:preconnect|dns-prefetch)["'][^>]*>/gi,
          "",
        )
        .replace(
          "<head>",
          `<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self' ws://127.0.0.1:${port}; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; frame-src 'none'; form-action 'self'; base-uri 'self'; object-src 'none'"><script>${bootstrap}</script>`,
        );
    },
  },
};
const { config } = await loadConfigFromFile({
  command: "serve",
  mode: "development",
});
config.server = { proxy: {} };
config.plugins = config.plugins
  .flat(Infinity)
  .filter(
    (p) =>
      p &&
      [
        "prebuilt-browser-assets",
        "prebuilt-browser-package-imports",
        "direct-named-vendor-imports",
        "vite:react-swc:resolve-runtime",
        "vite:react-swc",
        "vite:react-virtual-preamble",
      ].includes(p.name),
  );
const server = await createServer(
  mergeConfig(config, {
    configFile: false,
    plugins: [plugin],
    cacheDir: "work/registro-demo/vite",
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(origin + "/__os360"),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY":
        JSON.stringify("demo-locale"),
    },
    server: {
      fs: {
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem}",
          "**/.git/**",
          "**/work/operations-os360/**",
        ],
      },
      host: "127.0.0.1",
      port,
      strictPort: true,
      cors: false,
      headers: { "Cache-Control": "no-store" },
    },
  }),
);
await server.listen();
console.log(origin + "/azienda/attivita?tab=registro");
