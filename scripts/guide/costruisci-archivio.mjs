#!/usr/bin/env node
/**
 * Unisce le guide in un archivio che l'app scarica solo quando si apre il pannello.
 *
 *   node scripts/guide/costruisci-archivio.mjs            → public/guide/          solo guide verificate
 *   node scripts/guide/costruisci-archivio.mjs --prova    → public/guide/prova/    tutte, con l'etichetta «da verificare» (fuori da git)
 *
 * Fonti (cartella GUIDE_EIC, predefinita ~/Guide-EIC-2612):
 *   Impostazioni/Procedure/index.html           guide numerate
 *   Impostazioni/Procedure/Matrice-qualita.csv  «Verifica funzionale completata»: vale solo se è «Sì» su TUTTE le righe della guida
 *   Operativo/*.json                            guide operative con chiave testuale; verificate se «provata» è true
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const prova = process.argv.includes("--prova");
const fonte = process.env.GUIDE_EIC ?? join(homedir(), "Guide-EIC-2612");
const uscita = join(dirname(fileURLToPath(import.meta.url)), "../../public/guide", prova ? "prova" : "");
const PER_BLOCCO = 50;

/** Legge il primo valore JSON a partire da `da`: l'elenco sta dentro la pagina di Codex, non in un file suo. */
function leggiJson(testo, da) {
  let livello = 0, stringa = false;
  for (let i = da; i < testo.length; i++) {
    const c = testo[i];
    if (stringa) { if (c === "\\") i++; else if (c === '"') stringa = false; continue; }
    if (c === '"') stringa = true;
    else if (c === "[" || c === "{") livello++;
    else if ((c === "]" || c === "}") && --livello === 0) return JSON.parse(testo.slice(da, i + 1));
  }
  throw new Error("Elenco delle guide non chiuso");
}

function csv(testo) {
  const righe = [[]];
  let campo = "", virgolette = false;
  for (let i = 0; i < testo.length; i++) {
    const c = testo[i];
    if (virgolette) { if (c !== '"') campo += c; else if (testo[i + 1] === '"') { campo += '"'; i++; } else virgolette = false; }
    else if (c === '"') virgolette = true;
    else if (c === ";") { righe.at(-1).push(campo); campo = ""; }
    else if (c === "\n") { righe.at(-1).push(campo.replace(/\r$/, "")); campo = ""; righe.push([]); }
    else campo += c;
  }
  if (campo) righe.at(-1).push(campo);
  const [testa, ...resto] = righe.filter(r => r.length > 1);
  return resto.map(r => Object.fromEntries(testa.map((t, i) => [t, r[i] ?? ""])));
}

const pagina = readFileSync(join(fonte, "Impostazioni/Procedure/index.html"), "utf8");
const segno = "const [menu,vid,cards]=";
const inizio = pagina.indexOf(segno);
if (inizio < 0) throw new Error("Elenco delle guide non trovato in index.html: la pagina ha cambiato forma");
const [menu, , cards] = leggiJson(pagina, inizio + segno.length);
/** Guide che in index.html stanno sotto una pagina vicina a quella giusta. */
const corretti = JSON.parse(readFileSync(new URL("./percorsi-corretti.json", import.meta.url), "utf8"));
const percorsi = new Map(menu.map(m => [m.id, m.path]));

const esiti = new Map();
for (const r of csv(readFileSync(join(fonte, "Impostazioni/Procedure/Matrice-qualita.csv"), "utf8").replace(/^\uFEFF/, ""))) {
  const n = /^Guida (\d+)$/.exec(r["Guida testuale"] ?? "")?.[1];
  if (n) esiti.set(n, (esiti.get(n) ?? true) && r["Verifica funzionale completata"] === "Sì");
}

const testo = v => Array.isArray(v) ? v.join(" ") : v;
const breve = (t, n) => (t ?? "").slice(0, n);
const guide = [];
for (const c of cards) {
  const id = c.key.replace("guida-", "");
  const percorso = corretti[id] ?? c.percorsoDiretto ?? percorsi.get(c.id);
  if (!percorso) throw new Error(`Guida ${id} senza pagina`);
  const a = c.aiuto ?? {};
  guide.push({
    indice: { id, titolo: c.titolo, percorso, domande: a.termini ? [a.termini] : [], faq: (a.faq ?? []).map(f => f[0]), testo: breve([a.scopo, ...c.passi].join(" "), 500), verificata: esiti.get(id) === true },
    dettaglio: {
      passi: c.passi, attenzione: c.attenzione, verifica: c.verifica,
      ...(a.scopo && a.scopo !== c.titolo ? { risposta: a.scopo } : {}),
      requisiti: a.requisiti, percorsoMenu: a.percorso, campi: a.campi, esempio: a.esempio, effetti: a.effetti, correzione: a.correzione,
      errori: a.errore && a.errore !== c.attenzione ? [["Se qualcosa va storto", a.errore]] : [],
      faq: a.faq ?? [], correlate: (a.correlate ?? []).map(String),
    },
  });
}
const operativo = join(fonte, "Operativo");
for (const f of existsSync(operativo) ? readdirSync(operativo).filter(f => f.endsWith(".json")).sort() : []) {
  for (const g of JSON.parse(readFileSync(join(operativo, f), "utf8")).guide) {
    guide.push({
      indice: { id: g.chiave, titolo: g.titolo, percorso: g.percorso, domande: g.domande, faq: [...g.faq, ...g.errori].map(x => x[0]), testo: breve(g.risposta_breve, 500), principale: true, verificata: g.provata === true },
      dettaglio: { passi: g.passi, attenzione: g.attenzione, verifica: g.verifica, risposta: g.risposta_breve, requisiti: g.requisiti, percorsoMenu: g.come_arrivo, esempio: g.esempio, dopo: testo(g.dopo ?? g.e_adesso), errori: g.errori, faq: g.faq, correlate: (g.correlate ?? []).map(String) },
    });
  }
}

const ids = new Set();
for (const { indice, dettaglio } of guide) {
  if (ids.has(indice.id)) throw new Error(`Guida doppia: ${indice.id}`);
  ids.add(indice.id);
  if (!indice.titolo || !indice.percorso?.startsWith("/") || !dettaglio.passi?.length) throw new Error(`Guida incompleta: ${indice.id}`);
}

const scelte = guide.filter(g => prova || g.indice.verificata);
const presenti = new Set(scelte.map(g => g.indice.id));
const blocchi = [];
const indice = scelte.map(({ indice: i, dettaglio }, n) => {
  const blocco = Math.floor(n / PER_BLOCCO);
  (blocchi[blocco] ??= {})[i.id] = { ...dettaglio, correlate: dettaglio.correlate.filter(x => presenti.has(x)) };
  return { ...i, blocco };
});
const testi = blocchi.map(b => JSON.stringify(b));
const versione = createHash("sha256").update(JSON.stringify(indice)).update(testi.join("")).digest("hex").slice(0, 12);

mkdirSync(uscita, { recursive: true });
for (const f of readdirSync(uscita)) if (/^(indice|blocco-\d+)\.json$/.test(f)) rmSync(join(uscita, f));
writeFileSync(join(uscita, "indice.json"), JSON.stringify({ versione, guide: indice }));
testi.forEach((t, n) => writeFileSync(join(uscita, `blocco-${n}.json`), t));
const operative = scelte.filter(g => g.indice.principale).length;
console.log(`${scelte.length} guide su ${guide.length} (${operative} operative), ${testi.length} blocchi, versione ${versione} → ${uscita}`);
