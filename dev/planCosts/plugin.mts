import { execFile } from "node:child_process";
import type { Plugin } from "vite";

// Only the loopback development app can reach this isolated Docker database.
// The local clone has an older plan catalog, so keys are the dashboard's UUIDs.
export function localPlanCosts(): Plugin {
  return {
    name: "local-plan-costs",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__plan_costs", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        const fail = (code: number) => res.writeHead(code).end("{}");
        if (
          req.headers.host !== "127.0.0.1:8080" ||
          req.socket.remoteAddress !== "127.0.0.1" ||
          req.headers["sec-fetch-site"] !== "same-origin" ||
          req.headers["x-plan-costs"] !== "local"
        ) {
          fail(403);
          return;
        }
        let statement = "select coalesce(json_object_agg(plan_id,monthly_cents),'{}') from private.plan_costs";
        if (req.method === "POST") {
          if (req.headers.origin !== "http://127.0.0.1:8080") {
            fail(403);
            return;
          }
          try {
            let body = "";
            for await (const chunk of req) {
              body += chunk;
              if (body.length > 256) throw Error();
            }
            const { id, amount, previous } = JSON.parse(body);
            const valid = (n: unknown) =>
              n === null || (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 999999999999);
            if (
              typeof id !== "string" ||
              !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ||
              !valid(amount) ||
              !valid(previous)
            )
              throw Error();
            const change =
              amount === null
                ? `delete from private.plan_costs where plan_id='${id}' and monthly_cents=${previous}`
                : previous === null
                  ? `insert into private.plan_costs(plan_id,monthly_cents) values ('${id}',${amount}) on conflict do nothing`
                  : `update private.plan_costs set monthly_cents=${amount},updated_at=now() where plan_id='${id}' and monthly_cents=${previous}`;
            statement = `with changed as (${change} returning plan_id) select count(*) from changed`;
          } catch {
            fail(400);
            return;
          }
        } else if (req.method !== "GET") {
          fail(405);
          return;
        }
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
            "set role local_plan_cost_editor;" + statement,
          ],
          { timeout: 5000 },
          (err, out) => {
            if (err) {
              fail(503);
              return;
            }
            if (req.method === "POST" && out.trim() !== "1") {
              fail(409);
              return;
            }
            res.end(out);
          },
        );
      });
    },
  };
}
