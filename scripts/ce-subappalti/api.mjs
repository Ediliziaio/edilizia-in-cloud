import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
const cartella = "work/local-build-dist/assets-cb3";
const css = readFileSync(
  cartella + "/" + readdirSync(cartella).find((k) => /^index-.*\.css$/.test(k)),
  "utf8",
);
const demo = process.argv.includes("--demo-locale");
const name = process.argv[2];
assert.match(name, /^eic-history-[a-f0-9]{10}$/);
delete process.env.DOCKER_CONTEXT;
process.env.DOCKER_HOST =
  "unix://" + process.env.HOME + "/.colima/ce22/docker.sock";
const docker = (args, input) =>
  execFileSync("docker", args, {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 60000,
  }).trim();
assert.equal(
  docker(["inspect", "-f", "{{.HostConfig.NetworkMode}}", name]),
  "none",
);
const token = () => randomBytes(32).toString("hex");
const db = "ce22_" + token().slice(0, 10),
  secret = token(),
  password = token(),
  containers = [];
const sql = (input, database = db) =>
  docker(
    [
      "exec",
      "-i",
      name,
      "psql",
      "-XqAt",
      "-U",
      "supabase_admin",
      "-v",
      "ON_ERROR_STOP=1",
      "-d",
      database,
    ],
    input,
  );
function service(image, env) {
  const cmd = [
    "run",
    "--rm",
    "--pull=never",
    "-d",
    "--network",
    "container:" + name,
  ];
  for (const [k, v] of Object.entries(env)) cmd.push("-e", k + "=" + v);
  containers.push(docker([...cmd, "public.ecr.aws/supabase/" + image]));
}
function http(port, path, method = "GET", body, headers = {}) {
  assert.match(path, /^\/(?!\/)/);
  const raw = docker(
    [
      "exec",
      "-i",
      name,
      "curl",
      "-gsS",
      "--max-time",
      "15",
      "-w",
      "\n%{http_code}",
      "-X",
      method,
      ...Object.entries(headers).flatMap(([k, v]) => ["-H", k + ":" + v]),
      ...(body ? ["--data-binary", "@-"] : []),
      "http://127.0.0.1:" + port + path,
    ],
    body || "",
  );
  return {
    status: Number(raw.slice(-3)),
    body: raw.slice(0, -3).trim(),
    contentType: "application/json",
  };
}
let browser;
try {
  docker([
    "exec",
    name,
    "createdb",
    "-U",
    "supabase_admin",
    "-T",
    "postgres",
    db,
  ]);
  try {
    sql(
      readFileSync(
        "scripts/operations-os360/native-platform-ownership.sql",
        "utf8",
      ),
    );
    sql(readFileSync("supabase/migrations/20291224203000_sal_squadra_multi_sal.sql", "utf8"));
    sql(readFileSync("supabase/migrations/20291224204000_ce_consuntivo_quote_attive.sql", "utf8"));
    sql(readFileSync("supabase/migrations/20291224205000_ce_conti_righe_miste.sql", "utf8"));
    sql(readFileSync("supabase/migrations/20291224210000_ce_allinea_riparto_vista.sql", "utf8"));
    sql(readFileSync("supabase/migrations/20291224220000_ce_riconcilia_eventi.sql", "utf8"));
    let source = readFileSync("scripts/ce-subappalti/ciclo.sql", "utf8");
    if (demo)
      source = source
        .replace(
          "gen_random_uuid() azienda",
          "'d2000000-0000-4000-a000-000000000002'::uuid azienda",
        )
        .replace("CE22 sintetica", "Demo Azienda 2 S.r.l.")
        .replace("CE22 ristrutturazione", "Ristrutturazione completa · CE22");
    assert.ok(source.endsWith("rollback;\n"));
    sql(
      source.slice(0, -10) +
        (demo
          ? readFileSync("scripts/ce-subappalti/demo-locale.sql", "utf8") +
            readFileSync("scripts/ce-subappalti/venduto-demo.sql", "utf8") +
            readFileSync("scripts/ce-subappalti/allineamento.sql", "utf8") +
            readFileSync("scripts/ce-subappalti/storico-demo.sql", "utf8")
          : "") +
        "commit;",
    );
    if (demo) {
      sql(readFileSync("scripts/ce-subappalti/fattura-mista.sql", "utf8"));
      sql(readFileSync("scripts/ce-subappalti/cantiere-misto.sql", "utf8"));
      sql(readFileSync("scripts/ce-subappalti/cedolini-misto.sql", "utf8"));
      sql(readFileSync("scripts/ce-subappalti/budget-misto.sql", "utf8"));
    }
    sql(
      "update auth.users set instance_id='00000000-0000-0000-0000-000000000000',aud='authenticated',role='authenticated',encrypted_password=extensions.crypt('" +
        password +
        "',extensions.gen_salt('bf')),email_confirmed_at=now(),created_at=now(),updated_at=now(),confirmation_token='',recovery_token='',email_change='',email_change_token_new='' where email='ce22-admin@example.invalid';",
    );
    const uri = (role) =>
      "postgresql://" + role + ":offline-fixture-only@127.0.0.1:5432/" + db;
    service("gotrue:v2.197.0", {
      GOTRUE_API_HOST: "127.0.0.1",
      GOTRUE_API_PORT: "9999",
      API_EXTERNAL_URL: "http://127.0.0.1:9999",
      GOTRUE_SITE_URL: "http://127.0.0.1",
      GOTRUE_DB_DRIVER: "postgres",
      GOTRUE_DB_DATABASE_URL: uri("supabase_auth_admin"),
      GOTRUE_DISABLE_SIGNUP: "true",
      GOTRUE_JWT_SECRET: secret,
      GOTRUE_JWT_AUD: "authenticated",
      GOTRUE_EXTERNAL_EMAIL_ENABLED: "true",
    });
    service("postgrest:v14.4", {
      PGRST_DB_URI: uri("authenticator"),
      PGRST_DB_ANON_ROLE: "anon",
      PGRST_JWT_SECRET: secret,
      PGRST_SERVER_HOST: "127.0.0.1",
      PGRST_SERVER_PORT: "3002",
      PGRST_DB_EXTRA_SEARCH_PATH: "public,extensions",
    });
    let auth;
    for (let i = 0; i < 30; i++) {
      try {
        auth = http(
          9999,
          "/token?grant_type=password",
          "POST",
          JSON.stringify({ email: "ce22-admin@example.invalid", password }),
          { "Content-Type": "application/json" },
        );
        if (auth.status === 200) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.equal(
      auth?.status,
      200,
      "Login sintetico non riuscito " + auth?.status,
    );
    const jwt = JSON.parse(auth.body).access_token;
    const headers = { Authorization: "Bearer " + jwt };
    let list;
    for (let i = 0; i < 35; i++) {
      list = http(
        3002,
        "/contratti_subappalto?select=id,order_id,company_id,descrizione_lavori,importo_contrattuale&numero_contratto=like.CE22*",
        "GET",
        null,
        headers,
      );
      if (list.status !== 503) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.equal(
      list.status,
      200,
      "Contratti HTTP " + list.status + " " + list.body.slice(0, 90),
    );
    const contratti = JSON.parse(list.body);
    assert.equal(contratti.length, 6);
    const quoteOda = http(
      3002,
      "/fattura_ricevuta_ordini?select=purchase_order_id,importo,fattura:fatture_ricevute!inner(stato,company_cost_id,costo:company_costs!fatture_ricevute_company_cost_id_fkey!inner(id))&fattura.costo.annullato_il=is.null&limit=1",
      "GET", null, headers,
    );
    assert.equal(quoteOda.status, 200, "Quote ODA HTTP " + quoteOda.status + " " + quoteOda.body.slice(0, 150));
    console.log("GoTrue e PostgREST · 6 contratti e lettura quote ODA");
    if (process.argv.includes("--concorrenza")) {
      // Il clone viene distrutto nel finally. Due editor salvano la stessa versione.
      for (const d of contratti) {
        const path = "/subappalto_confronti?select=versione,budget,offerta&contratto_id=eq." + d.id + "&order=versione";
        const prima = JSON.parse(http(3002, path, "GET", null, headers).body);
        assert.equal(prima.length, 1);
        const richiesta = (offerta) => [
          "-sS", "--max-time", "15", "-o", "/dev/null", "-w", "%{http_code}\n",
          "-H", "Authorization: Bearer " + jwt, "-H", "Content-Type: application/json",
          "--data-binary", JSON.stringify({
            company_id: d.company_id, order_id: d.order_id, contratto_id: d.id,
            versione: 2, budget: prima[0].budget, offerta, motivo: "Due modifiche simultanee",
          }),
          "http://127.0.0.1:3002/subappalto_confronti",
        ];
        const risposte = docker(["exec", name, "curl", "--parallel", "--parallel-immediate",
          ...richiesta(1234), "--next", ...richiesta(2345)]);
        assert.deepEqual(risposte.split(/\s+/).sort(), ["201", "409"]);
        const dopo = JSON.parse(http(3002, path, "GET", null, headers).body);
        assert.equal(dopo.length, 2);
        assert.deepEqual(dopo[0], prima[0]);
        assert.equal(dopo[1].versione, 2);
        assert.ok([1234, 2345].includes(Number(dopo[1].offerta)));
      }
      console.log("OK · sei coppie di richieste parallele, una revisione per contratto");
    } else if (demo) {
      const { avvia } = await import("./locale.mjs");
      // Ogni browser della demo riceve la propria sessione sintetica.
      await avvia(contratti[0].order_id, () => {
        const login = http(9999, "/token?grant_type=password", "POST",
          JSON.stringify({ email: "ce22-admin@example.invalid", password }),
          { "Content-Type": "application/json" });
        assert.equal(login.status,200);
        return JSON.parse(login.body);
      }, name);
    } else {
      const result = await build({
        stdin: {
          resolveDir: process.cwd(),
          loader: "tsx",
          contents: `import {createRoot} from "react-dom/client";
 import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
 import {caricaDossierEconomico} from "./src/lib/orders/dossierEconomico";
 import {supabase} from "./src/integrations/supabase/client";
 import {leggiLotti} from "./src/lib/subappaltatori/quadroCantiere";
 import {carica} from "./src/hooks/useConfrontoSubappalto";
 window.leggi=async d=>({lotti:await leggiLotti(supabase,d.company_id,d.order_id),conto:(await caricaDossierEconomico(supabase,d.order_id)).conto});
 window.dettaglio=d=>carica({companyId:d.company_id,orderId:d.order_id,contrattoId:d.id});
 window.verificaConto=async id=>{const x=await caricaDossierEconomico(supabase,id);return {costo:x.conto.costiConsuntivo, margine:x.margineDiretto.importo,righe:x.conto.righe.map(r=>[r.key,r.consuntivo]),quadro:x.totaliQuadro}};
 import {ConfrontoSubappalto} from "./src/components/orders/ConfrontoSubappalto";
 const d=window.contratto;
 createRoot(document.getElementById("root")).render(<QueryClientProvider client={new QueryClient()}><ConfrontoSubappalto titolo={d.descrizione_lavori} modifica companyId={d.company_id} orderId={d.order_id} contrattoId={d.id} chiudi={()=>{}}/></QueryClientProvider>);`,
        },
        bundle: true,
        jsx: "automatic",
        write: false,
        outdir: "work/ce-preview",
        define: {
          "import.meta.env": JSON.stringify({
            VITE_SUPABASE_URL: "http://127.0.0.1:49198",
            VITE_SUPABASE_PUBLISHABLE_KEY: "test",
          }),
          "import.meta.hot": "false",
          "process.env.NODE_ENV": '"production"',
        },
      });
      browser = await chromium.launch();
      let quadro;
      const schede = {};
      for (const d of contratti) {
        const page = await browser.newPage({
          viewport: { width: 1440, height: 1550 },
        });
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.route("**/*", (route) => {
          const req = route.request(),
            u = new URL(req.url());
          if (u.origin !== "http://127.0.0.1:49198") return route.abort();
          if (u.pathname === "/")
            return route.fulfill({
              contentType: "text/html",
              body: '<div id="root"></div>',
            });
          if (!u.pathname.startsWith("/rest/v1/")) return route.abort();
          const h = { ...headers };
          for (const k of [
            "accept",
            "prefer",
            "content-type",
            "range",
            "range-unit",
          ])
            if (req.headers()[k]) h[k] = req.headers()[k];
          const res = http(
            3002,
            u.pathname.slice(8) + u.search,
            req.method(),
            req.postData(),
            h,
          );
          if (res.status >= 400)
            errors.push(
              u.pathname + " " + res.status + " " + res.body.slice(0, 85),
            );
          return route.fulfill(res);
        });
        await page.goto("http://127.0.0.1:49198");
        await page.addStyleTag({ content: css });
        await page.evaluate((x) => (window.contratto = x), d);
        for (const f of result.outputFiles.filter((x) =>
          x.path.endsWith(".css"),
        ))
          await page.addStyleTag({ content: f.text });
        await page.addScriptTag({
          content: result.outputFiles.find((f) => f.path.endsWith(".js")).text,
        });
        try {
          await page.getByText(/Documenti · 2 SAL/).click({ timeout: 8000 });
          const cells = page
            .getByRole("region", { name: "Quantità e costi per lavorazione" })
            .locator("tbody tr")
            .first()
            .locator("td");
          const euro = async (index) =>
            Number(
              (await cells.nth(index).innerText({ timeout: 3000 }))
                .replace(/[^0-9,-]/g, "")
                .replace(",", "."),
            );
          const totale = Number(d.importo_contrattuale);
          assert.equal(await euro(3), totale);
          assert.equal(await euro(7), totale * 0.02);
          assert.equal(await euro(9), totale);
          await page.waitForTimeout(300);
          await page.screenshot({
            path: "/tmp/ce22-" + d.descrizione_lavori + ".png",
            fullPage: true,
          });
          if (!quadro) {
            quadro = await page.evaluate((x) => window.leggi(x), d);
            assert.equal(quadro.lotti.length, 6);
            for (const [key, n] of Object.entries({
              budget: 47800,
              offerta: 48850,
              contratto: 50000,
              approvato: 50000,
              fatturato: 50000,
              pagato: 50000,
              delta: 2200,
            }))
              assert.equal(
                quadro.lotti.reduce((a, b) => a + b[key], 0),
                n,
              );
          }
          schede[d.id] = await page.evaluate((x) => window.dettaglio(x), d);
          await page.getByText(/Budget e offerta/).click({ timeout: 3000 });
          await page
            .getByLabel(/Documento di riferimento/)
            .fill("Riconferma CE22", { timeout: 3000 });
          await page.getByText("Salva versione").click({ timeout: 3000 });
          await page
            .getByText(/versione 2/i)
            .first()
            .waitFor({ timeout: 5000 });
          assert.equal(
            JSON.parse(
              http(
                3002,
                "/subappalto_confronti?select=versione&contratto_id=eq." + d.id,
                "GET",
                null,
                headers,
              ).body,
            ).length,
            2,
          );
          assert.equal(
            http(
              3002,
              "/subappalto_confronti",
              "POST",
              JSON.stringify({
                company_id: d.company_id,
                order_id: d.order_id,
                contratto_id: d.id,
                versione: 2,
                budget: 1,
                offerta: 1,
                motivo: "Modifica concorrente",
              }),
              { ...headers, "Content-Type": "application/json" },
            ).status,
            409,
          );
          if (d.id === contratti.at(-1).id) {
            const dati = await page.evaluate(async (id) => {
              try {
                return await window.verificaConto(id);
              } catch (e) {
                return { errore: e.message };
              }
            }, d.order_id);
            console.log(JSON.stringify(dati).slice(0, 600));
            assert.equal(dati.costo, 50000);
            assert.equal(dati.margine, 35000);
            assert.equal(Object.fromEntries(dati.righe).subappalti, 50000);
            assert.equal(dati.quadro.pagato, 50000);
            assert.equal(dati.quadro.daPagare, 0);
            assert.equal(dati.quadro.cassa, -50000);
            // Solo nel clone CE22 da eliminare. Riproduci la vecchia classificazione
            // automatica e verifica che emerga senza raddoppiare il consuntivo.
            assert.equal(quadro.lotti.flatMap((x) => x.avvisi).length, 0);
            sql(
              "update public.company_costs set category='materiali',supplier_id=null,conto_generale_id=null,ripartizione_categorie=null where id in (select company_cost_id from public.fatture_ricevute where numero_fattura='CE22-Posa1');",
            );
            const anomalia = await page.evaluate((x) => window.leggi(x), d);
            assert.equal(anomalia.conto.costiConsuntivo, 50000);
            assert.equal(
              anomalia.lotti.filter((x) =>
                x.avvisi.some((a) => a.includes("CE22-Posa1")),
              ).length,
              1,
            );
          }
          assert.deepEqual(errors, []);
          console.log(
            d.descrizione_lavori,
            "· lettura, documenti, versione 2 OK",
          );
        } catch (e) {
          console.error(
            errors.slice(0, 3),
            (await page.locator("body").innerText()).slice(0, 230),
          );
          throw e;
        }
        await page.close();
      }
      if (process.env.CE_ANTEPRIMA)
        writeFileSync("work/ce22.json", JSON.stringify({ ...quadro, schede }));
    }
  } finally {
    if (browser) await browser.close();
    for (const id of containers)
      try {
        docker(["stop", "-t", "2", id]);
      } catch {}
    docker(["exec", name, "dropdb", "-U", "supabase_admin", "--force", db]);
  }
} catch (e) {
  console.error(e.stderr?.toString().split("\n").filter(l=>!l.startsWith("NOTICE:")).join("\n").slice(-900) || e.message.slice(0, 220));
  process.exitCode = 1;
}
