import { execFile } from "node:child_process";
import type { Plugin } from "vite";
export function diagnosiLocale(): Plugin {
  return {
    name: "diagnosi-locale",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__diagnosi_demo", (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Type", "application/json");
        if (
          req.method !== "GET" ||
          req.headers.host !== "127.0.0.1:8080" ||
          req.socket.remoteAddress !== "127.0.0.1" ||
          req.headers["sec-fetch-site"] !== "same-origin" ||
          req.headers["x-diagnosi"] !== "demo"
        ) {
          res.writeHead(403).end("{}");
          return;
        }
        const sql = `begin read only;set local role diagnosi_demo_reader;
 select json_build_object('today',(now() at time zone 'Europe/Rome')::date,'checked',now(),'scenarios',(select json_object_agg(scenario,finestre) from private.diagnosi_simulazioni_demo),'windows',json_object_agg(periodo,serie))
 from (select periodo,json_object_agg(to_char(giorno,'YYYY-MM-DD'),valori) serie from private.diagnosi_demo where giorno >= (now() at time zone 'Europe/Rome')::date-179 group by periodo) s;commit;`;
        execFile(
          "docker",
          [
            "exec",
            "eic-diagnosi-db",
            "psql",
            "-XqAt",
            "-U",
            "supabase_admin",
            "-d",
            "postgres",
            "-v",
            "ON_ERROR_STOP=1",
            "-c",
            sql,
          ],
          { timeout: 5000 },
          (err, out) => {
            if (err) {
              res.writeHead(503).end("{}");
              return;
            }
            res.end(out);
          },
        );
      });
    },
  };
}
