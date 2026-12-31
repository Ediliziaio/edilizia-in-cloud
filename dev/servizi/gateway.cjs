const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path");
const privato = path.join(
  require("node:os").homedir(),
  "EIC-Piano-Servizi/lab/work/qa5",
);
const read = (k) => fs.readFileSync(path.join(privato, k), "utf8").trim();
const frontend = new http.Agent({
  keepAlive: true,
  maxSockets: 32,
  maxFreeSockets: 12,
  timeout: 4000,
});
const ordinary = new http.Agent({ keepAlive: true, maxSockets: 3 });
// Le letture di profilo e ruoli non devono aspettare i contatori della sidebar.
const accesso = new http.Agent({
  keepAlive: true,
  maxSockets: 2,
  timeout: 60000,
});
const servizi = new http.Agent({ keepAlive: true, maxSockets: 2 });
const allow = [58984, 58985, 58986, 58988, 58989, 58990].map(
  (p) => "http://127.0.0.1:" + p,
);
const admin = fs
  .readFileSync(
    path.resolve(__dirname, "../../src/config/superAdmin.ts"),
    "utf8",
  )
  .match(/"([^"]+@[^"]+)"/)[1];
if (
  process.env.NODE_ENV === "production" ||
  !fs.existsSync(path.join(privato, "pass"))
)
  throw Error("Avviare solo nel laboratorio locale configurato");
for (const port of [58980, 58984, 58985, 58986, 58988, 58989, 58990]) {
  http
    .createServer(async (req, res) => {
      const end = (status, body = "") => {
        res.writeHead(status);
        res.end(body);
      };
      const u = new URL(req.url, "http://127.0.0.1:" + port);
      if (req.headers.host !== "127.0.0.1:" + port) return end(403);
      if (req.headers.origin && !allow.includes(req.headers.origin))
        return end(403);
      if (req.headers.origin)
        res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
      res.setHeader(
        "Access-Control-Allow-Headers",
        req.headers["access-control-request-headers"] || "*",
      );
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET,POST,OPTIONS,PATCH,DELETE,HEAD,PUT",
      );
      res.setHeader(
        "Access-Control-Expose-Headers",
        "Content-Range, X-Total-Count, X-Supabase-Api-Version",
      );
      if (req.method === "OPTIONS") return end(204);
      if (port === 58980 && u.pathname === "/functions/v1/visura-test")
        return require("./visura.cjs").handler(req, res, read);
      if (u.pathname === "/openapi-sandbox") return end(404);
      if (port === 58985 && u.pathname === "/credenziali-partner")
        return require("./credenziali.cjs")(req, res, read);
      if (port === 58990 && u.pathname === "/sessione") return end(403);
      if (port === 58990 && ["/", "/entra"].includes(u.pathname)) {
        res.writeHead(302, { Location: "/dev/servizi/partner.html" });
        return res.end();
      }
      if (port !== 58980 && u.pathname === "/entra") {
        res.setHeader("Content-Type", "text/html;charset=utf-8");
        return end(
          200,
          `<!doctype html><meta charset=utf-8><title>Edilizia in Cloud · Accesso locale</title><p>Accesso al gestionale locale…</p><script>fetch('/sessione',{method:'POST'}).then(async r=>{if(!r.ok)throw Error(r.status);const s=await r.json();localStorage.setItem('sb-127-auth-token',JSON.stringify(s));location.replace('${port >= 58988 ? "/dev/servizi/partner.html" : port === 58985 ? "/admin/servizi-imprese" : "/azienda/servizi"}')}).catch(e=>document.body.textContent='Accesso locale non riuscito '+e)</script>`,
        );
      }
      if (port !== 58980 && u.pathname === "/sessione") {
        if (
          req.method !== "POST" ||
          req.headers.origin !== "http://127.0.0.1:" + port
        )
          return end(403);
        const email =
          port >= 58988
            ? "partner-" + (port - 58988) + "@local.invalid"
            : port === 58985
              ? admin
              : "titolare-" + (port === 58984 ? "a" : "b") + "@local.invalid";
        try {
          for (let i = 0; i < 3; i++) {
            const r = await fetch(
              "http://127.0.0.1:58981/token?grant_type=password",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password: read("pass") }),
              },
            );
            if (r.status === 504 && i < 2) {
              await r.text();
              continue;
            }
            res.setHeader("Cache-Control", "no-store");
            return end(r.status, await r.text());
          }
        } catch {
          return end(502);
        }
      }
      const fn = u.pathname.match(
        /^\/functions\/v1\/(manage-totp|track-user-session)$/,
      );
      if (port === 58980 && fn)
        return require("./funzioni-locali.cjs")(req, res, read, fn[1]);
      const m = u.pathname.match(/^\/(auth|rest)\/v1(\/.*)$/);
      if (
        port === 58980 &&
        (!m || (m[1] === "auth" && m[2].startsWith("/admin")))
      )
        return end(404, "{}");
      const h = { ...req.headers };
      delete h.host;
      delete h.origin;
      delete h.connection;
      if (port !== 58980)
        res.setHeader(
          "Content-Security-Policy",
          "connect-src 'self' http://127.0.0.1:58980 blob: data:; frame-src 'self' blob: data:; img-src 'self' blob: data:; font-src 'self' data:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline';",
        );
      const agent =
        port === 58980 && m[1] === "rest"
          ? m[2].startsWith("/rpc/servizi_")
            ? servizi
            : ["/profiles", "/user_roles"].includes(m[2])
              ? accesso
              : ordinary
          : port === 58980
            ? false
            : frontend;
      // Evita che le richieste annullate continuino ad occupare la coda.
      const prox = http.request(
        {
          agent,
          hostname: "127.0.0.1",
          port: port === 58980 ? (m[1] === "auth" ? 58981 : 58982) : 58983,
          path: port === 58980 ? m[2] + u.search : req.url,
          headers: h,
          method: req.method,
        },
        (r) => {
          for (const [k, v] of Object.entries(r.headers))
            if (
              !k.startsWith("access-control") &&
              k !== "content-security-policy"
            )
              res.setHeader(k, v);
          res.writeHead(r.statusCode);
          r.pipe(res);
        },
      );
      res.once("close", () => {
        if (!res.writableEnded) prox.destroy();
      });
      prox.setTimeout(90000, () => prox.destroy());
      prox.on("error", () => {
        if (!res.destroyed && !res.headersSent) end(502);
        else res.destroy();
      });
      req.pipe(prox);
    })
    .listen(port, "127.0.0.1");
}
