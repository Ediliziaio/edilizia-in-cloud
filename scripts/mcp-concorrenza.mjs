// Solo cluster temporaneo. Nessun URL, database o ruolo dalla configurazione dell'app.
import { execFile, execFileSync, spawn } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
const run = promisify(execFile);
const bin = process.env.MCP_PGBIN ||
  (existsSync("/opt/homebrew/opt/postgresql@17/bin/postgres")
    ? "/opt/homebrew/opt/postgresql@17/bin"
    : "");
const pg = (name) => bin ? join(bin, name) : name;

export async function concorrenza(
  schema,
  { ordine, righe, rate, fasi, quote },
) {
  const dir = mkdtempSync("/tmp/mcp-pg-");
  const data = join(dir, "data");
  const env = {
    PATH: process.env.PATH,
    LC_ALL: "C",
    PGCONNECT_TIMEOUT: "4",
    PGOPTIONS:
      "-c statement_timeout=15000 -c idle_in_transaction_session_timeout=20000",
  };
  const cli = [
    "-X",
    "-qAt",
    "-w",
    "-h",
    dir,
    "-p",
    "5432",
    "-U",
    "mcp_test",
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
  ];
  const ctl = (...args) =>
    execFileSync(pg("pg_ctl"), ["-D", data, "-w", ...args], {
      env,
      stdio: "pipe",
    });
  const sql = async (q, app = "controllo") =>
    (await run(pg("psql"), [...cli, "-c", q], {
      env: { ...env, PGAPPNAME: app },
      timeout: 22000,
    })).stdout.trim();
  const json = (v) =>
    "'" + JSON.stringify(v).replaceAll("'", "''") + "'::jsonb";
  const salva = (code, req) =>
    "select public.mcp_commessa_completa(" +
    [{ ...ordine, order_code: code }, righe, rate, fasi].map(json).join(",") +
    ",'" + req + "')->>'verificata';";
  const converti = (code, version = 4) =>
    "select public.crea_commessa_preventivo_atomic('" + quote + "'," +
    json({
      ...ordine,
      order_code: code,
      description: "T07",
      deposit_amount: 1808.04,
      balance_amount: 4218.76,
    }) +
    ",'[]'," +
    json([{ position: 0, type: "deposit", label: "Acconto", amount: 1808.04 }, {
      position: 1,
      type: "balance",
      label: "Saldo",
      amount: 4218.76,
    }]) +
    ",null," + version + ")->>'order_id';";
  async function attendi(query) {
    for (let n = 0; n < 100; n++) {
      if (await sql(query) === "t") return;
      await wait(35);
    }
    throw new Error("Due sessioni concorrenti non osservate");
  }
  async function prova(code, stessaRichiesta, annulla, revoca = false) {
    const contratto = code === "T07";
    const req = randomUUID();
    const prima = spawn(pg("psql"), cli, {
      env: { ...env, PGAPPNAME: "prima" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let messaggio = "";
    prima.stderr.on("data", (s) => messaggio += s);
    const uscita = new Promise((resolve) => prima.once("close", resolve));
    try {
      prima.stdin.write(
        "begin; set local role authenticated; " +
          (contratto ? converti("T07-A") : salva(code, req)) + "\n",
      );
      await attendi(
        "select exists(select from pg_stat_activity where application_name='prima' and state='idle in transaction' and query like '%commessa%')",
      );
      const seconda = sql(
        "set role authenticated; " +
          (contratto
            ? converti("T07-B")
            : salva(code, stessaRichiesta ? req : randomUUID())),
        "seconda",
      ).catch((e) => e);
      await attendi(
        "select exists(select from pg_stat_activity a join pg_stat_activity b on b.pid=any(pg_blocking_pids(a.pid)) where a.application_name='seconda' and b.application_name='prima' and a.wait_event_type='Lock')",
      );
      if (revoca) await sql("update staff_permissions set sola_lettura=true");
      prima.stdin.end(annulla ? "rollback;\n" : "commit;\n");
      assert.equal(await uscita, 0, messaggio);
      const risposta = await seconda;
      if (contratto) {
        assert.match(
          risposta.stderr ?? "",
          /deve essere accettato|già una commessa/,
        );
        const stato = await sql(
          `select q.status,o.order_code,o.total_amount::int,o.vat_rate::int,
         (select array_agg(round(amount*100)::int order by position) from order_installments where order_id=o.id),
         (select count(*) from order_work_phases where order_id=o.id),
         (select count(*) from order_status_history where order_id=o.id)
         from quotes q join orders o on o.quote_id=q.id and q.company_id=o.company_id where q.id='${quote}'`,
        );
        assert.equal(stato, "convertita|T07-A|4940|22|{180804,421876}|1|1");
        console.log(
          "OK T07 PostgreSQL due conversioni simultanee, un solo ordine, una fase, due rate, 6026,80",
        );
        return;
      }
      if (revoca) {
        assert.match(risposta.stderr ?? "", /Commessa non autorizzata/);
        assert.equal(
          await sql(
            "select count(*) from orders where order_code='" + code + "'",
          ),
          "0",
        );
        assert.equal(
          await sql(
            "select count(*) from private.order_creation_requests where request_id='" +
              req + "'",
          ),
          "0",
        );
        console.log(
          "OK PostgreSQL revoca durante attesa, nessuna commessa o ricevuta",
        );
        return;
      }
      if (annulla) assert.equal(risposta, "true");
      else assert.match(risposta.stderr ?? "", /Anteprima superata/);
      const stato = await sql(
        `select count(*),sum(total_amount),sum((select count(*) from order_items where order_id=o.id)),sum((select count(*) from order_installments where order_id=o.id)),sum((select sum(amount) from order_installments where order_id=o.id))::int,sum((select count(*) from order_work_phases where order_id=o.id)),sum((select count(*) from private.order_creation_requests where order_id=o.id)),sum((select count(*) from order_status_history where order_id=o.id)) from orders o where order_code='${code}'`,
      );
      assert.equal(stato, "1|12000|3|3|14640|4|1|1");
      console.log(
        "OK PostgreSQL",
        code,
        stessaRichiesta ? "stesso ID" : "ID diversi",
        annulla ? "rollback e subentro" : "commit e secondo tentativo bloccato",
      );
    } finally {
      if (!prima.stdin.writableEnded) prima.stdin.end("rollback;\n");
      await uscita;
      if (messaggio) console.error(messaggio.slice(-300));
    }
  }
  try {
    execFileSync(pg("initdb"), [
      "-D",
      data,
      "-U",
      "mcp_test",
      "--auth-local=trust",
      "--auth-host=reject",
      "--no-sync",
      "--no-locale",
      "-E",
      "UTF8",
    ], { env, stdio: "pipe" });
    ctl(
      "-l",
      join(dir, "log"),
      "-o",
      `-c listen_addresses='' -k ${dir} -p 5432`,
      "start",
    );
    execFileSync(pg("psql"), cli, {
      env,
      input: "begin;\n" + schema + "\nreset role; commit;\n",
      stdio: "pipe",
    });
    assert.equal(await sql("show listen_addresses"), "");
    await prova("O-0001", true, false);
    await prova("O-0002", false, false);
    await prova("O-0003", true, true);
    await assert.rejects(
      sql("set role authenticated; " + converti("T07-X")),
      /deve essere accettato/,
    );
    await sql("update quotes set status='accettata'");
    await assert.rejects(
      sql("set role authenticated; " + converti("T07-X", 3)),
      /cambiato/,
    );
    await prova("T07", false, false);
    await prova("O-0004", true, true, true);
    assert.equal(
      await sql(
        "select count(*) from orders where company_id<>'" + ordine.company_id +
          "' and description='T22'",
      ),
      "0",
    );
  } finally {
    if (existsSync(join(data, "postmaster.pid"))) ctl("stop", "-m", "fast");
    if (!existsSync(join(data, "postmaster.pid"))) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
