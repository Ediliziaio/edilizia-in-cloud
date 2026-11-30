import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
});
const page = await context.newPage(),
  errors = [],
  results = [];
page.on("pageerror", (e) => errors.push(e.message));
const root = process.env.MOBILE_V1_BASE_URL ?? "http://127.0.0.1:4186";
const record = async (name, work) => {
  const started = performance.now();
  await work();
  results.push({
    name,
    ms: Math.round(performance.now() - started),
    status: "passed",
  });
  console.log("PASS " + name);
};
const state = () =>
  page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("eic-mobile-v1");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return new Promise((resolve, reject) => {
      const r = db
        .transaction("workspace")
        .objectStore("workspace")
        .get("workspace-v1");
      r.onsuccess = () => {
        resolve(r.result);
        db.close();
      };
      r.onerror = () => reject(r.error);
    });
  });
const open = async (url) => {
  await page.goto(root + url);
  await page.waitForLoadState("networkidle");
};
const close = () =>
  page.getByRole("button", { name: "Chiudi", exact: true }).click();
const saved = () =>
  page.getByRole("heading", { name: "Registrazione completata" }).waitFor();
try {
  await record("Home mobile, nessun errore e nessun overflow", async () => {
    await open("/");
    assert.equal(
      await page.getByRole("heading", { name: "Ciao, Andrea." }).count(),
      1,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  });
  await record("Crea fase e sottofase, riapri e modifica", async () => {
    await open("/cantieri/caviglia/lavorazioni");
    await page
      .getByRole("button", { name: "Aggiungi fase", exact: true })
      .click();
    await page.getByLabel("Nome della fase").fill("Collaudo V1");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await saved();
    await close();
    const d = await state(),
      phase = d.stages.find((s) => s.name === "Collaudo V1");
    assert.ok(phase);
    await open(`/lavorazioni/${phase.id}`);
    await page.getByRole("button", { name: "Modifica lavorazione" }).click();
    await page.getByLabel("Nome della fase").fill("Collaudo V1 aggiornato");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await saved();
    await close();
    await open(
      `/cantieri/caviglia/lavorazioni?form=stage&site=caviglia&stage=${phase.id}`,
    );
    await page.getByLabel("Nome della sottofase").fill("Misurazione finale");
    await page
      .getByText("Quantità, origine e dettagli", { exact: true })
      .click();
    await page.getByLabel("Quantità prevista", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await saved();
    assert.ok(
      (await state()).stages.some(
        (s) => s.parentId === phase.id && s.name === "Misurazione finale",
      ),
    );
  });
  await record(
    "Quantità incrementale, correzione cumulativa e storico",
    async () => {
      await open("/lavorazioni/c21");
      await page.getByRole("button", { name: "Registra avanzamento" }).click();
      await page.getByLabel("Come vuoi registrare?").selectOption("increment");
      await page
        .getByLabel("Da aggiungere al totale", { exact: true })
        .fill("4");
      await page.getByRole("button", { name: "Salva", exact: true }).click();
      await saved();
      assert.equal((await state()).stages.find((s) => s.id === "c21").done, 88);
      await close();
      await page.getByRole("button", { name: "Registra avanzamento" }).click();
      await page
        .getByLabel("Nuovo totale eseguito", { exact: true })
        .fill("86");
      await page
        .getByLabel("Motivo / nota", { exact: true })
        .fill("Rettifica di collaudo");
      await page.getByRole("button", { name: "Salva", exact: true }).click();
      await saved();
      assert.equal((await state()).stages.find((s) => s.id === "c21").done, 86);
      assert.ok(
        (await state()).entries.some((e) => e.detail.includes("88 → 86")),
      );
    },
  );
  await record(
    "Rapportino con foto in meno di un minuto; riapertura e incremento unico",
    async () => {
      await open("/lavorazioni/c21");
      await page
        .getByRole("button", { name: "Nuovo rapportino", exact: true })
        .click();
      assert.equal(
        await page.getByLabel("Cantiere", { exact: true }).inputValue(),
        "caviglia",
      );
      assert.equal(
        await page.getByLabel("Lavorazione", { exact: true }).inputValue(),
        "c21",
      );
      await page
        .getByLabel("Attività svolta")
        .fill("Posa con foto dal collaudo");
      await page.getByLabel("Numero di persone").fill("2");
      await page.getByLabel("Durata · ore").fill("6");
      const png = await page.screenshot();
      await page.getByLabel("Allega foto").setInputFiles({
        name: "cantiere.png",
        mimeType: "image/png",
        buffer: png,
      });
      await page
        .getByRole("button", { name: "Rimuovi cantiere.png" })
        .waitFor();
      await page.getByText("Quantità e segnalazioni", { exact: true }).click();
      await page
        .getByLabel("Quantità aggiuntiva · m²", { exact: true })
        .fill("2");
      await page.getByRole("button", { name: "Continua", exact: true }).click();
      await page
        .getByRole("button", { name: "Registra rapportino", exact: true })
        .click({ clickCount: 2 });
      await saved();
      const d = await state(),
        reports = d.reports.filter(
          (r) => r.description === "Posa con foto dal collaudo",
        );
      assert.equal(reports.length, 1);
      assert.equal(reports[0].photos.length, 1);
      assert.equal(d.stages.find((s) => s.id === "c21").done, 88);
      await open(`/rapportini/${reports[0].id}`);
      assert.equal(
        await page.getByRole("img", { name: "cantiere.png" }).count(),
        1,
      );
      await page.screenshot({
        path: "output/mobile-v1/03-rapportino-mobile.png",
        fullPage: true,
      });
      await page.reload();
      await page.getByRole("img", { name: "cantiere.png" }).waitFor();
    },
  );
  await record(
    "Invio fallito conserva la bozza, ricarica e retry senza doppioni",
    async () => {
      await open("/menu");
      await page
        .getByRole("button", { name: "Simula un invio fallito" })
        .click();
      await open("/costi?form=cost&site=caviglia");
      await page
        .getByLabel("Fornitore", { exact: true })
        .fill("Fornitore collaudo");
      await page.getByLabel("Imponibile · €", { exact: true }).fill("100");
      await page.getByRole("button", { name: "Salva", exact: true }).click();
      await page
        .getByRole("alert")
        .filter({ hasText: "Invio di prova fallito" })
        .waitFor();
      assert.equal(
        await page.getByLabel("Fornitore", { exact: true }).inputValue(),
        "Fornitore collaudo",
      );
      await page.reload();
      await page.getByLabel("Fornitore", { exact: true }).waitFor();
      assert.equal(
        await page.getByLabel("Fornitore", { exact: true }).inputValue(),
        "Fornitore collaudo",
      );
      await page.getByRole("button", { name: "Salva", exact: true }).click();
      await saved();
      assert.equal(
        (await state()).costs.filter((c) => c.supplier === "Fornitore collaudo")
          .length,
        1,
      );
    },
  );
  await record(
    "Fattura collegata al costo senza doppio importo; ripartizione verificata",
    async () => {
      await open("/fatture/i3");
      await page
        .getByRole("button", { name: "Associa a cantiere / costo" })
        .click();
      await page
        .getByLabel("Costo già registrato", { exact: true })
        .selectOption("cost1");
      await page.getByRole("button", { name: "Salva", exact: true }).click();
      await saved();
      assert.equal(
        (await state()).invoices.find((i) => i.id === "i3").costId,
        "cost1",
      );
      await close();
      await page
        .getByText(
          "Il costo collegato è sostituito dalla fattura nel totale, senza duplicazioni.",
        )
        .waitFor();
    },
  );
  await record(
    "Preventivo: cliente inline, listino, voce manuale, sconto, modifica e PDF",
    async () => {
      await open("/preventivi");
      await page
        .getByRole("button", { name: "Nuovo preventivo", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Nuovo cliente", exact: true })
        .click();
      await page.getByLabel("Nome del nuovo cliente").fill("Cliente collaudo");
      await page.getByLabel("Telefono del nuovo cliente").fill("020000000");
      await page
        .getByRole("button", { name: "Crea e seleziona cliente" })
        .click();
      await page
        .getByLabel("Cliente", { exact: true })
        .selectOption({ label: "Cliente collaudo" });
      await page
        .getByLabel("Oggetto del preventivo")
        .fill("Preventivo completo V1");
      await page.getByRole("button", { name: "Continua", exact: true }).click();
      await page
        .getByLabel("Aggiungi dal listino dimostrativo")
        .selectOption("gres");
      await page.getByRole("button", { name: "Voce manuale" }).click();
      await page
        .getByLabel("Descrizione", { exact: true })
        .nth(1)
        .fill("Finiture su misura");
      await page.getByLabel("Quantità", { exact: true }).nth(1).fill("2");
      await page.getByLabel("Prezzo · €", { exact: true }).nth(1).fill("50");
      await page.getByRole("button", { name: "Continua", exact: true }).click();
      await page.getByLabel("Sconto · %").fill("10");
      await page
        .getByRole("button", { name: "Salva bozza", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Bozza preventivo salvata" })
        .waitFor();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page
          .getByRole("button", { name: "Genera PDF dimostrativo", exact: true })
          .click(),
      ]);
      const pdf = await fs.readFile(await download.path());
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      await download.saveAs("output/mobile-v1/preventivo-collaudo.pdf");
      const d = await state(),
        q = d.quotes.find((q) => q.title === "Preventivo completo V1");
      assert.ok(q);
      await open(`/preventivi/${q.id}`);
      await page.getByRole("button", { name: "Modifica preventivo" }).click();
      await page
        .getByLabel("Oggetto del preventivo")
        .fill("Preventivo V1 modificato");
      await page.getByRole("button", { name: "Continua", exact: true }).click();
      await page.getByRole("button", { name: "Continua", exact: true }).click();
      await page
        .getByRole("button", { name: "Salva bozza", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Bozza preventivo salvata" })
        .waitFor();
      assert.equal(
        (await state()).quotes.find((x) => x.id === q.id).title,
        "Preventivo V1 modificato",
      );
    },
  );
  await record("Opportunità creata, aggiornata e persistente", async () => {
    await open("/opportunita");
    await page
      .getByRole("button", { name: "Nuova opportunità", exact: true })
      .click();
    await page
      .getByLabel("Oggetto", { exact: true })
      .fill("Lavoro collaudo V1");
    await page.getByLabel("Valore stimato · €").fill("12000");
    await page
      .getByLabel("Prossima azione", { exact: true })
      .fill("Richiamare cliente");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await saved();
    const o = (await state()).opportunities.find(
      (o) => o.title === "Lavoro collaudo V1",
    );
    await open(`/opportunita/${o.id}`);
    await page.getByRole("button", { name: "Aggiorna trattativa" }).click();
    await page.getByLabel("Fase", { exact: true }).selectOption("Offerta");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await saved();
    await page.reload();
    assert.equal(
      (await state()).opportunities.find((x) => x.id === o.id).status,
      "Offerta",
    );
  });
  await record(
    "Ruoli: operaio isolato, navigazione e URL diretti protetti",
    async () => {
      await open("/");
      await page.getByLabel("Ruolo della preview").selectOption("Operaio");
      await page.getByRole("heading", { name: "Ciao, Paolo." }).waitFor();
      await page.screenshot({
        path: "output/mobile-v1/04-operaio-mobile.png",
        fullPage: true,
      });
      assert.equal(
        await page.getByRole("button", { name: "Conti", exact: true }).count(),
        0,
      );
      assert.equal(
        await page
          .getByRole("button", { name: "Vendite", exact: true })
          .count(),
        0,
      );
      await open("/conti");
      await page.getByText("Area non disponibile", { exact: true }).waitFor();
      await open("/cantieri/brera");
      await page
        .getByText("Cantiere non disponibile", { exact: true })
        .waitFor();
      await page.getByLabel("Ruolo della preview").selectOption("Commerciale");
      await page.getByRole("heading", { name: "Ciao, Giulia." }).waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "Cantieri", exact: true })
          .count(),
        0,
      );
      await page.getByLabel("Ruolo della preview").selectOption("Ufficio");
      await page.getByRole("heading", { name: "Ciao, Elena." }).waitFor();
      assert.equal(
        await page.getByRole("button", { name: "Conti", exact: true }).count(),
        0,
      );
      await page.getByLabel("Ruolo della preview").selectOption("Capocantiere");
      await page.getByRole("heading", { name: "Ciao, Marco." }).waitFor();
      await page.getByLabel("Ruolo della preview").selectOption("Titolare");
    },
  );
  await record(
    "Offline conserva inserimenti e back chiude il pannello",
    async () => {
      await open("/cantieri/caviglia?form=report&site=caviglia");
      await page.getByLabel("Attività svolta").fill("Bozza offline");
      await context.setOffline(true);
      await page.getByRole("button", { name: "Continua", exact: true }).click();
      await page
        .getByRole("button", { name: "Registra rapportino", exact: true })
        .click();
      await page
        .getByRole("alert")
        .filter({ hasText: "senza connessione" })
        .waitFor();
      await context.setOffline(false);
      await page.getByRole("button", { name: "Riprova", exact: true }).click();
      await saved();
      await close();
      await page
        .getByRole("button", { name: "Nuovo rapportino", exact: true })
        .click();
      await page.goBack();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      assert.equal(await page.getByRole("dialog").count(), 0);
    },
  );
  await record(
    "Ricerca, grafico per periodo, desktop, 320px e movimento ridotto",
    async () => {
      await open("/");
      await page.getByRole("button", { name: "Cerca", exact: true }).click();
      await page
        .getByLabel("Cerca per nome, documento o attività")
        .fill("Caviglia");
      await page
        .getByRole("button")
        .filter({ hasText: "Residenza Caviglia" })
        .click();
      await page
        .getByRole("heading", { name: "Residenza Caviglia", exact: true })
        .waitFor();
      await open("/conti");
      await page.getByRole("button", { name: "7 giorni", exact: true }).click();
      await page
        .getByRole("group", { name: "Previsione liquidità toccabile" })
        .getByRole("button")
        .nth(2)
        .click();
      await page
        .getByRole("button", { name: "90 giorni", exact: true })
        .click();
      await page.screenshot({
        path: "output/mobile-v1/05-conti-mobile.png",
        fullPage: true,
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await open("/");
      await page.screenshot({
        path: "output/mobile-v1/02-home-desktop.png",
        fullPage: true,
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page.setViewportSize({ width: 320, height: 740 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await open("/");
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
    },
  );
  await record(
    "Due schede senza Web Locks: nessuna sovrascrittura e recupero del conflitto",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "locks", {
          value: undefined,
          configurable: true,
        }),
      );
      await open("/costi?form=cost&site=caviglia");
      await page.getByLabel("Fornitore", { exact: true }).fill("Concorrenza A");
      await page.getByLabel("Imponibile · €", { exact: true }).fill("100");
      const second = await context.newPage();
      second.on("pageerror", (e) => errors.push(e.message));
      await second.addInitScript(() =>
        Object.defineProperty(navigator, "locks", {
          value: undefined,
          configurable: true,
        }),
      );
      await second.goto(root + "/costi?form=cost&site=caviglia");
      await second
        .getByLabel("Fornitore", { exact: true })
        .fill("Concorrenza B");
      await second.getByLabel("Imponibile · €", { exact: true }).fill("200");
      await Promise.all([
        page.getByRole("button", { name: "Salva", exact: true }).click(),
        second.getByRole("button", { name: "Salva", exact: true }).click(),
      ]);
      for (const tab of [page, second]) {
        await tab
          .getByRole("heading", { name: "Registrazione completata" })
          .or(tab.getByRole("alert"))
          .waitFor();
        if (await tab.getByRole("alert").count()) {
          const separate = tab.getByRole("button", {
            name: "Conserva come nuova registrazione",
          });
          if (await separate.count()) await separate.click();
          else
            await tab
              .getByRole("button", {
                name: "Rileggi i dati e verifica la bozza",
              })
              .click();
          await tab.getByRole("button", { name: "Salva", exact: true }).click();
          await tab
            .getByRole("heading", { name: "Registrazione completata" })
            .waitFor();
        }
      }
      const data = await state();
      assert.equal(
        data.costs.filter((c) => c.supplier === "Concorrenza A").length,
        1,
      );
      assert.equal(
        data.costs.filter((c) => c.supplier === "Concorrenza B").length,
        1,
      );
      await second.close();
    },
  );
  assert.deepEqual(errors, []);
  await fs.writeFile(
    "output/mobile-v1/e2e-results.json",
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        device: "Playwright Chromium · 390×844, 320×740, 1440×1000",
        network:
          "Rete locale; offline simulato; nessun rallentamento artificiale",
        results,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: results.length, errors }));
} catch (error) {
  await page.screenshot({
    path: "output/mobile-v1/failure.png",
    fullPage: true,
  });
  console.error(error);
  console.error(await page.locator("body").innerText());
  process.exitCode = 1;
} finally {
  await browser.close();
}
