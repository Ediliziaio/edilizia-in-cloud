// Prove indipendenti del conto economico: gli attesi sono scritti a mano o ricalcolati qui,
// giorno per giorno, senza passare dalle funzioni provate. Dati inventati, nessun database.
//   npm run test:conto                       elenco ed esito
//   npm run test:conto -- --json esito.json  salva anche il risultato
// Esce con 1 se fallisce una prova non dichiarata, o se una dichiarata sbaglia in modo diverso.
import { build } from "esbuild";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const radice = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Difetti noti, di altri lotti del piano del 22/12/2026. `oggi` è il valore sbagliato di adesso.
// Quando il lotto arriva la prova passa e lo script lo dice: si toglie la riga.
const DICHIARATE = {
  "STR-singola-spesa": { anomalia: "A09", lotto: 5, oggi: 18 },
  "STR-variabile": { anomalia: "A07", lotto: 5, oggi: { righe: 0, totale: 0 } },
  "STR-una-tantum": { anomalia: "A07", lotto: 5, oggi: false },
  "STR-storno": { anomalia: "A08", lotto: 5, oggi: 0 },
  "PREV-budget-esaurito": { anomalia: "A05", lotto: 1, oggi: true },
  "FASI-contratto-zero": { anomalia: "A11", lotto: 2, oggi: false },
  // Il database rifiuta la riga (trigger costo_ripartizione_valida): resta un limite della sola formula.
  "QUOTE-oltre-100": { anomalia: "impedito dal database", lotto: null, oggi: 12000 },
};

async function carica() {
  const cartella = resolve(radice, "node_modules/.cache");
  const uscita = resolve(cartella, `prove-conto-${process.pid}.mjs`);
  mkdirSync(cartella, { recursive: true });
  try {
    await build({
      stdin: {
        resolveDir: radice,
        loader: "ts",
        contents: `
export { strutturaStorica } from '@/lib/controlloGestione/strutturaStorica';
export { calculateCompanyStructureSnapshot, spesaFissaMensile } from '@/lib/controlloGestione/strutturaCommessa';
export { previsioneAFinire, vociDaConto } from '@/lib/orders/previsioneAFinire';
export { contoEconomicoCommessa } from '@/lib/orders/contoEconomicoCommessa';
export { dettaglioAcquisti } from '@/lib/orders/impegniAcquisti';
export { verificheMargine } from '@/lib/orders/verificheMargine';
export { residuoSubappaltiNetto } from '@/lib/orders/quadroPagamenti';
export { quotaAllocata } from '@/lib/orders/quoteCostoCommessa';`,
      },
      bundle: true,
      format: "esm",
      platform: "node",
      outfile: uscita,
      alias: { "@": resolve(radice, "src") },
      external: ["@tanstack/*", "react", "@supabase/*"],
      define: { "import.meta.env": '{"VITE_SUPABASE_URL":"http://127.0.0.1:1","VITE_SUPABASE_PUBLISHABLE_KEY":"x"}' },
      logLevel: "error",
    });
    return await import(pathToFileURL(uscita));
  } finally {
    rmSync(uscita, { force: true });
  }
}
const m = await carica();

const esiti = [];
const uguali = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const prova = (id, cosa, atteso, osservato) => esiti.push({ id, cosa, atteso, osservato, ok: uguali(atteso, osservato) });
const cent = (euro) => Math.round(euro * 100);

// ── 1. Struttura: 60 scenari ripetibili, ricalcolati giorno per giorno ──────────────────
{
  let seme = 7;
  const caso = (n) => (seme = (seme * 1103515245 + 12345) % 2147483648) % n;
  const GIORNO = 86400000;
  const giorno = (s) => Date.parse(s) / GIORNO;
  const data = (g) => new Date(g * GIORNO).toISOString().slice(0, 10);
  const piu = (mappa, chiave, valore) => mappa.set(chiave, (mappa.get(chiave) || 0) + valore);
  const INIZIO = giorno("2026-01-01");
  let mesi = 0, commesse = 0, categorie = 0, speseFuori = 0;

  for (let k = 0; k < 60; k++) {
    const oggi = `2026-11-${String(5 + caso(20)).padStart(2, "0")}`;
    const ordini = Array.from({ length: 1 + caso(6) }, (_, i) => {
      const da = INIZIO + caso(280);
      return { id: `o${i}`, work_start_date: data(da), work_end_date: data(da + caso(60)), percentuale_avanzamento: 100 };
    }).filter((o) => o.work_end_date <= oggi);
    const spese = Array.from({ length: 1 + caso(6) }, (_, i) => ({
      id: `s${i}`, nome: `s${i}`, categoria: `c${i % 3}`, importo: (1 + caso(300000)) / 100,
      dal: caso(3) ? data(INIZIO + caso(200)) : null,
      al: caso(3) ? null : data(giorno("2026-06-01") + caso(150)),
    }));
    const r = m.strutturaStorica(ordini, spese, oggi, new Set());

    // L'oracolo: ogni giorno la spesa del mese, divisa in parti uguali fra i cantieri aperti.
    const perOrdine = new Map(), perMese = new Map(), perSpesa = new Map();
    for (let g = INIZIO; g <= giorno(oggi); g++) {
      const q = new Date(g * GIORNO);
      const giorniMese = new Date(Date.UTC(q.getUTCFullYear(), q.getUTCMonth() + 1, 0)).getUTCDate();
      const aperti = ordini.filter((o) => giorno(o.work_start_date) <= g && giorno(o.work_end_date) >= g);
      for (const s of spese) {
        if ((s.dal && giorno(s.dal) > g) || (s.al && giorno(s.al) < g)) continue;
        const v = cent(s.importo) / giorniMese;
        piu(perMese, data(g).slice(0, 7), v);
        if (aperti.length) piu(perSpesa, s.id, v);
        for (const o of aperti) piu(perOrdine, o.id, v / aperti.length);
      }
    }

    for (const q of r.quadrature) {
      const somma = cent(q.attribuito) + cent(q.azienda) + cent(q.scarto);
      if (cent(q.origine) !== somma || q.scarto !== 0 || Math.abs(cent(q.origine) - (perMese.get(q.mese) || 0)) > 1) mesi++;
    }
    for (const o of ordini) {
      const h = r.perOrdine.get(o.id);
      if (!h) {
        if ((perOrdine.get(o.id) || 0) > 1) commesse++;
        continue;
      }
      if (Math.abs(cent(h.totale || 0) - (perOrdine.get(o.id) || 0)) > h.righe.length) commesse++;
      for (const [categoria, valore] of h.voci || []) {
        const somma = [...(h.spese?.get(categoria)?.values() || [])].reduce((a, b) => a + cent(b.quota), 0);
        if (somma !== cent(valore)) categorie++;
      }
    }
    for (const s of spese) {
      let somma = 0;
      for (const h of r.perOrdine.values()) somma += cent(h.spese?.get(s.categoria)?.get(s.id)?.quota || 0);
      if (Math.abs(somma - (perSpesa.get(s.id) || 0)) > 1) speseFuori++;
    }
  }
  prova("STR-mese", "mesi che non quadrano (commesse + azienda = spesa)", 0, mesi);
  prova("STR-commessa", "commesse con quota diversa dal ricalcolo", 0, commesse);
  prova("STR-categoria", "categorie diverse dalla somma delle loro spese", 0, categorie);
  prova("STR-singola-spesa", "spese distribuite con più di un centesimo di scarto", 0, speseFuori);
}

// ── 2. Che cosa entra nella struttura ───────────────────────────────────────────────────
{
  const foto = (fixedCosts) => m.calculateCompanyStructureSnapshot({
    fixedCosts, employees: [], operationalEmployeeIds: [], orders: [], today: "2026-11-10",
  });
  prova("STR-variabile", "costo variabile generale senza commessa: si vede fra quelli da attribuire",
    { righe: 1, totale: 500 },
    foto([{ amount: 500, recurrence: "once", cost_type: "variable", category: "Cancelleria" }]).daAttribuire);
  const una = foto([{ amount: 1200, recurrence: "once", cost_type: "fixed", category: "Consulenza" }]);
  prova("STR-una-tantum", "spesa fissa una tantum: compare da qualche parte", true,
    una.fixedCostsMonthly + una.daAttribuire.totale + una.giaContati.totale > 0);
  prova("STR-storno", "nota di credito su un affitto: abbassa la struttura", -100,
    m.spesaFissaMensile({ amount: -100, recurrence: "monthly", cost_type: "fixed", category: "Affitto" }));
}

// ── 3. Previsione a fine lavori (avanzamento 20%) ───────────────────────────────────────
{
  const riga = (key, preventivo, consuntivo) => ({ key, label: key, gruppo: "diretti", preventivo, consuntivo });
  const previsione = (righe, opzioni = {}, futura = 0) => m.previsioneAFinire({
    ricavi: { budget: 100000, maturati: 20000, finali: 100000 },
    voci: m.vociDaConto(righe, opzioni).voci,
    struttura: { budget: 0, maturata: 0, futura },
  });
  prova("PREV-budget-esaurito", "10.000 spesi su 10.000 al 20%: la stima non è completa", false,
    previsione([riga("materiali", 10000, 10000)]).stimaCompleta);
  prova("PREV-senza-stima", "voce senza budget né stima: finale ignoto, non zero", null,
    previsione([riga("noleggi", null, 500)]).costiDiretti.finale);
  prova("PREV-stima-zero", "stima scritta a zero: il finale è lo speso", 500,
    previsione([riga("noleggi", null, 500)], { stime: { noleggi: 0 } }).costiDiretti.finale);
  const impegni = previsione([riga("materiali", 10000, 9000)], { impegniInclusi: { materiali: 4000 }, stime: { materiali: 300 } }).voci[0];
  prova("PREV-impegni", "impegni contati una volta: speso, a finire, finale, scarto", [5000, 4300, 9300, -700],
    [impegni.consuntivo, impegni.aFinire, impegni.finale, impegni.delta]);
  const negativo = previsione([riga("materiali", 1000, -200)], { impegniInclusi: { materiali: 500 }, stime: { materiali: 0 } }).voci[0];
  prova("PREV-costo-negativo", "voce negativa per resi: resta negativa", [-700, 500, -200],
    [negativo.consuntivo, negativo.aFinire, negativo.finale]);
  const ignota = previsione([riga("materiali", 1000, 100)], {}, null);
  prova("PREV-struttura-ignota", "struttura futura ignota: nessun margine finale", [null, false],
    [ignota.margineDopoStruttura.finale, ignota.stimaCompleta]);
  prova("PREV-ricavi-zero", "ricavi zero: nessuna percentuale", null, m.previsioneAFinire({
    ricavi: { budget: 0, maturati: 0, finali: 0 }, voci: [], struttura: { budget: 0, maturata: 0, futura: 0 },
  }).marginePct.finale);
}

// ── 4. Ordini d'acquisto ────────────────────────────────────────────────────────────────
{
  const ordine = { id: "a", subtotal: 100 };
  const acquisto = (costi, quote = [], note = []) => {
    const { registrato, impegno } = m.dettaglioAcquisti([ordine], costi, quote, note)[0];
    return { registrato, impegno };
  };
  const quota = (importo, costo, oda = "a") => ({ purchase_order_id: oda, importo, fattura: { stato: "contabilizzata", company_cost_id: costo } });
  prova("ODA-senza-fattura", "ordine 100, niente fatture", { registrato: 0, impegno: 100 }, acquisto([]));
  prova("ODA-parziale", "ordine 100, fatturati 40", { registrato: 40, impegno: 60 },
    acquisto([{ id: "c", purchase_order_id: "a", amount: 40 }]));
  prova("ODA-due-strade", "stessa fattura sul costo e come quota: una volta", { registrato: 100, impegno: 0 },
    acquisto([{ id: "c", purchase_order_id: "a", amount: 100 }], [quota(100, "c")]));
  prova("ODA-due-strade-divisa", "fattura da 100 divisa 60/40, costo rimasto sul primo ordine", { registrato: 60, impegno: 40 },
    acquisto([{ id: "c", purchase_order_id: "a", amount: 100 }], [quota(60, "c"), quota(40, "c", "b")]));
  prova("ODA-due-fatture", "fatture diverse sullo stesso ordine: contano entrambe", { registrato: 100, impegno: 0 },
    acquisto([{ id: "c", purchase_order_id: "a", amount: 40 }], [quota(60, "d")]));
  prova("ODA-nota-credito", "fattura 100 e nota 20: costo 80, ordine non riaperto", { registrato: 80, impegno: 0 },
    acquisto([{ id: "c", purchase_order_id: "a", amount: 100 }, { id: "n", purchase_order_id: "a", amount: -20 }], [],
      [{ company_cost_id: "n", imponibile_totale: 20 }]));
}

// ── 5. Costi divisi fra commesse ────────────────────────────────────────────────────────
{
  const A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b";
  const somma = (pa, pb) => {
    const costo = { amount: 100, allocations: [{ order_id: A, pct: pa }, { order_id: B, pct: pb }] };
    return cent(m.quotaAllocata(costo, A)) + cent(m.quotaAllocata(costo, B));
  };
  prova("QUOTE-terzi", "un terzo e due terzi di 100 euro fanno 100", 10000, somma(33.3333, 66.6667));
  prova("QUOTE-oltre-100", "60% + 60%: mai più del documento", 10000, somma(60, 60));
}

// ── 6. Fasi vendute oltre il contratto ──────────────────────────────────────────────────
{
  const eccesso = (contratto, venduto) => m.verificheMargine({
    contratto, costi: 0, impegno: 0, fasi: [{ importo_venduto: venduto }], fine: null, dateOrdini: [],
  }).eccessoFasi;
  prova("FASI-eccesso", "fasi per 160.000,50 su un contratto da 20.000", 140000.5, eccesso(20000, 160000.5));
  prova("FASI-contratto-zero", "fasi vendute con contratto a zero: si vede", true, eccesso(0, 160000) > 0);
}

// ── 7. Subappalti e conto completo ──────────────────────────────────────────────────────
{
  const residuo = (reverse_charge) => m.residuoSubappaltiNetto([
    { origine_tipo: "subappalto", contratto: 1220, maturato_lordo: 610, iva_pct: 22, reverse_charge },
  ]);
  prova("SUB-iva", "contratto 1.220 IVA compresa, maturati 610: netto 500", 500, residuo(false));
  prova("SUB-reverse-charge", "senza IVA in fattura: resta 610", 610, residuo(true));

  const conto = (ricavi, consuntivo) => {
    const r = m.contoEconomicoCommessa({
      ricavi, avanzamentoPct: 100, previsto: null,
      struttura: { mensile: null, mesiPrevisti: null, mesiMaturati: null },
      consuntivo: {
        acquisti: 0, magazzino: 0, manodopera: 0, persone: 0, provvigioni: 0, rimborsi: 0, errori: 0,
        diretti: 0, direttiPerTipo: {}, direttiPerVoce: {}, ...consuntivo,
      },
    });
    return [r.costiConsuntivo, r.margineConsuntivo];
  };
  prova("CE-solo-squadre", "85.000 meno 50.000 di manodopera", [50000, 35000], conto(85000, { manodopera: 50000 }));
  prova("CE-misto", "80.000 meno personale, materiali e subappalti", [49320, 30680],
    conto(80000, { manodopera: 10720, persone: 10720, acquisti: 16000, diretti: 22600, direttiPerVoce: { subappalti: 22600 } }));
  prova("CE-perdita", "10.000,10 meno 11.500,35: perdita al centesimo", [11500.35, -1500.25],
    conto(10000.1, { acquisti: 6000.15, manodopera: 4000.1, diretti: 1500.1, direttiPerVoce: { noleggi: 1500.1 } }));
}

// ── Esito ───────────────────────────────────────────────────────────────────────────────
for (const e of esiti) {
  const nota = DICHIARATE[e.id];
  e.stato = e.ok ? (nota ? "DA TOGLIERE" : "OK") : nota && uguali(nota.oggi, e.osservato) ? "DICHIARATA" : "KO";
  if (nota) Object.assign(e, { anomalia: nota.anomalia, lotto: nota.lotto });
  const valori = e.ok ? "" : ` · atteso ${JSON.stringify(e.atteso)}, osservato ${JSON.stringify(e.osservato)}`;
  console.log(`${e.stato.padEnd(11)} ${e.id.padEnd(23)} ${e.cosa}${valori}${nota ? ` · ${nota.anomalia}${nota.lotto ? `, lotto ${nota.lotto}` : ""}` : ""}`);
}
const orfane = Object.keys(DICHIARATE).filter((id) => !esiti.some((e) => e.id === id));
const conta = (stato) => esiti.filter((e) => e.stato === stato).length;
console.log(`\n${esiti.length} prove: ${conta("OK") + conta("DA TOGLIERE")} superate, ${conta("DICHIARATA")} fallite e dichiarate, ${conta("KO")} fallite.`);
if (conta("DA TOGLIERE")) console.log("Le prove «DA TOGLIERE» ora passano: cancellarle da DICHIARATE in questo file.");
if (orfane.length) console.log(`Dichiarate senza prova: ${orfane.join(", ")}.`);

const j = process.argv.indexOf("--json");
if (j > 0) {
  if (!process.argv[j + 1]) throw new Error("--json vuole il nome del file");
  writeFileSync(process.argv[j + 1], JSON.stringify(esiti, null, 2) + "\n");
}
process.exitCode = conta("KO") || orfane.length ? 1 : 0;
