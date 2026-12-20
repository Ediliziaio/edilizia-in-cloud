import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { execFile } from "node:child_process";
const host = "127.0.0.1:49198",
  origin = "http://" + host;
const root = resolve("work/ce23-build");
const tipi = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};
export async function avvia(id, login, container) {
  const url = "/azienda/ordini/" + id + "?tab=finanza&vista_economia=margini";
  const server = createServer(async (req, res) => {
    const fine = (s, t = "") => {
      res.statusCode = s;
      res.end(t);
    };
    try {
      if (
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== origin) ||
        req.headers["sec-fetch-site"] === "cross-site"
      )
        return fine(403);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' blob: data:; worker-src 'none'; frame-ancestors 'none'; form-action 'self'",
      );
      const { pathname, search } = new URL(req.url, origin);
      if (pathname === "/") {
        res.writeHead(302, { Location: url });
        return res.end();
      }
      const route = pathname.match(/^\/(rest|auth)\/v1(\/.*)$/);
      if (route) {
        const args = [
          "exec",
          "-i",
          container,
          "curl",
          "-gsS",
          "--max-time",
          "20",
          "-i",
          "-X",
          req.method,
        ];
        for (const k of [
          "authorization",
          "accept",
          "content-type",
          "prefer",
          "range",
          "range-unit",
          "accept-profile",
          "content-profile",
        ])
          if (req.headers[k]) args.push("-H", k + ": " + req.headers[k]);
        if (!["GET", "HEAD"].includes(req.method))
          args.push("--data-binary", "@-");
        args.push(
          "http://127.0.0.1:" +
            (route[1] === "rest" ? 3002 : 9999) +
            route[2] +
            search,
        );
        const child = execFile(
          "docker",
          args,
          { maxBuffer: 10e6 },
          (err, data) => {
            if (err) return fine(502);
            const idx = data.indexOf("\r\n\r\n");
            const headers = data.slice(0, idx).split("\r\n");
            for (const h of headers.slice(1))
              if (/^(content-type|content-range|preference-applied):/i.test(h))
                res.setHeader(
                  h.split(":")[0],
                  h.slice(h.indexOf(":") + 1).trim(),
                );
            fine(Number(headers[0].split(" ")[1]), data.slice(idx + 4));
          },
        );
        child.stdin.on("error", () => {});
        req.pipe(child.stdin);
        return;
      }
      if (
        req.method !== "GET" ||
        /^\/(functions|storage|realtime)\/|^\/sw.js/.test(pathname)
      )
        return fine(404);
      const f = resolve(root, "." + decodeURIComponent(pathname));
      if (!f.startsWith(root + "/")) return fine(403);
      if (tipi[extname(f)] && (await stat(f).catch(() => null))?.isFile()) {
        res.setHeader("Content-Type", tipi[extname(f)]);
        return fine(200, await readFile(f));
      }
      if (!req.headers.accept?.includes("text/html")) return fine(404);
      const html = await readFile(root + "/index.html", "utf8");
      const session = login();
      const init = `if(localStorage.getItem('ce24')!=='${id}'||!localStorage.getItem('sb-127-auth-token')){localStorage.setItem('sb-127-auth-token',${JSON.stringify(JSON.stringify(session)).replaceAll("<", "\\u003c")});localStorage.setItem('ce24','${id}');localStorage.removeItem('auth_profile_v2')}`;
      res.setHeader("Content-Type", "text/html;charset=utf-8");
      fine(
        200,
        html
          .replace(/<link[^>]+(?:preconnect|dns-prefetch)[^>]*>/gi, "")
          .replace("<head>", "<head><script>" + init + "</script>"),
      );
    } catch {
      fine(500);
    }
  });
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(49198, "127.0.0.1", () => console.log(origin + url));
    const stop = () => server.close(ok);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}
