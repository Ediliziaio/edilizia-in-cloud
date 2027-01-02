#!/usr/bin/env node
import { integraSchermate } from "./integra-schermate.mjs";
import { revisiona } from "./revisioni573.mjs";
import { rivediFormazione, risposteBrevi } from "./testiFormazione.mjs";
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
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Le frasi scritte come verbale di collaudo («nella prova il campo era vuoto») diventano istruzioni per chi legge.
const riscritture = JSON.parse((await import("node:fs")).readFileSync(new URL("./riscritture.json", import.meta.url), "utf8"));
const perUtente = v => typeof v === "string" ? Object.entries(riscritture).reduce((t, [da, a]) => t.split(da).join(a), v)
    .replace(/(^|[.!?»:] )(?:Nella prova|In questa prova|Nella demo|Nella registrazione|Nel video),? /g, "$1Per esempio: ").replace(/ {2,}/g, " ").trim()
  : Array.isArray(v) ? v.map(perUtente) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, perUtente(x)])) : v;

// Come lo direbbe un impresario: si somma alle domande della guida, senza toccare i file di chi la cura.
const modi = JSON.parse((await import("node:fs")).readFileSync(new URL("./modi-di-dire.json", import.meta.url), "utf8"));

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
/** Video da caricare nello spazio «video-guide»: nome nello spazio → file di partenza. */
const daCaricare = new Map();
const scheda = "/Volumes/Florin/Guide-EIC-2612";
function video(cartella, file) {
  const origine = [join(fonte, file), join(scheda, file)].find(existsSync);
  if (!origine) return undefined;
  // Se il video è stato rimontato senza sfocature si prende quello, con un nome suo.
  const nitido = [join(fonte, file), join(scheda, file)].map(p => p.replace("/Impostazioni/Procedure/", "/Impostazioni/Procedure-nitide/")).find(p => p.includes("Procedure-nitide") && existsSync(p));
  const pulito = basename(origine).replace(/[^A-Za-z0-9_.-]/g, "_");
  const nome = `${cartella}/${nitido ? pulito.replace(/\.mp4$/, "-nitido.mp4") : pulito}`;
  daCaricare.set(nome, nitido ?? origine);
  return nome;
}
const segno = "const [menu,vid,cards]=";
const inizio = pagina.indexOf(segno);
if (inizio < 0) throw new Error("Elenco delle guide non trovato in index.html: la pagina ha cambiato forma");
const [menu, vid, cards] = leggiJson(pagina, inizio + segno.length);
/** Guide che in index.html stanno sotto una pagina vicina a quella giusta. */
const corretti = JSON.parse(readFileSync(new URL("./percorsi-corretti.json", import.meta.url), "utf8"));
const percorsi = new Map(menu.map(m => [m.id, m.path]));
// Solo i video approvati nel controllo qualità.
// Ai video approvati si aggiungono quelli ricontrollati fotogramma per fotogramma (nessuna sfocatura, solo dati di prova).
const controllati = new Set(JSON.parse(readFileSync(new URL("./video-controllati.json", import.meta.url), "utf8")));
const approvati = new Map(vid.filter(v => v.esito === true || controllati.has(v.base)).map(v => [v.key, v.base]));

// Riprese più recenti e già approvate: prendono il posto del video della guida con lo stesso codice.
// Un valore vuoto sospende il video (numeri sbagliati, da registrare di nuovo).
const sostituti = JSON.parse(readFileSync(new URL("./video-sostituti.json", import.meta.url), "utf8"));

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
  const base = (c.video ?? []).map(k => approvati.get(k)).find(Boolean);
  const filmato = sostituti[id] === "" ? undefined : (sostituti[id] && video("guide", sostituti[id])) || (base ? video("guide", `Impostazioni/Procedure/${base}.mp4`) : undefined);
  guide.push({
    indice: { id, titolo: c.titolo, percorso, domande: [...(a.termini ? [a.termini] : []), ...(modi[id] ?? [])], faq: (a.faq ?? []).map(f => f[0]), testo: breve([a.scopo, ...c.passi].join(" "), 500), verificata: esiti.get(id) === true },
    dettaglio: {
      passi: c.passi, attenzione: c.attenzione, verifica: c.verifica,
      ...(filmato ? { video: filmato } : {}),
      ...(a.scopo && a.scopo !== c.titolo ? { risposta: a.scopo } : {}),
      requisiti: a.requisiti, percorsoMenu: a.percorso, campi: a.campi, esempio: a.esempio, effetti: a.effetti, correzione: a.correzione,
      errori: a.errore && a.errore !== c.attenzione ? [["Se qualcosa va storto", a.errore]] : [],
      faq: a.faq ?? [], correlate: (a.correlate ?? []).map(String),
    },
  });
}
const operativo = join(fonte, "Operativo");
for (const f of existsSync(operativo) ? readdirSync(operativo).filter(f => f.endsWith(".json")).sort() : []) {
  for (const g of perUtente(JSON.parse(readFileSync(join(operativo, f), "utf8")).guide)) {
    // La revisione del percorso in Margini e costi è ora in integrazioni573.json.
    if (g.chiave === "costi-commessa-leggere-previsione") continue;
    guide.push({
      indice: { id: g.chiave, titolo: g.titolo, percorso: g.percorso, domande: [...g.domande, ...(modi[g.chiave] ?? [])], faq: [...g.faq, ...g.errori].map(x => x[0]), testo: breve(g.risposta_breve, 500), principale: true, verificata: g.provata === true },
      dettaglio: { passi: g.passi, attenzione: g.attenzione, verifica: g.verifica, risposta: g.risposta_breve, requisiti: g.requisiti, percorsoMenu: g.come_arrivo, esempio: g.esempio, dopo: testo(g.dopo ?? g.e_adesso), ...((sostituti[g.chiave] ?? g.video) && (g.provata === true || sostituti[g.chiave]) ? { video: video("operative", sostituti[g.chiave] ?? g.video) } : {}), errori: g.errori, faq: g.faq, correlate: (g.correlate ?? []).map(String) },
    });
  }
}

// Lo stesso vale per le guide di dettaglio, che parlano di prove, demo e riprese.
for (const g of guide) g.dettaglio = perUtente(g.dettaglio);

// Avvisi per le funzioni che nel gestionale non si possono ancora usare.
const avvisi = JSON.parse(readFileSync(new URL("./avvisi.json", import.meta.url), "utf8"));
for (const { indice, dettaglio } of guide) {
  if (avvisi[indice.id]) dettaglio.attenzione = [avvisi[indice.id], dettaglio.attenzione].filter(Boolean).join(" ");
}

// Testi allineati a ciò che si vede nei video e nel programma (le fonti stanno fuori dal repository).
const correzioni = JSON.parse(readFileSync(new URL("./correzioni-testi.json", import.meta.url), "utf8"));
for (const { indice, dettaglio } of guide) {
  const c = correzioni[indice.id];
  if (!c) continue;
  for (const [prima, dopo] of c.sostituisci ?? []) {
    const cambia = v => typeof v === "string" ? v.replaceAll(prima, dopo) : Array.isArray(v) ? v.map(cambia) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cambia(x)])) : v;
    Object.assign(dettaglio, cambia(dettaglio));
    indice.testo = cambia(indice.testo);
  }
  Object.assign(dettaglio, c.campi);
  for (const [n, frase] of Object.entries(c.aggiungiAlPasso ?? {})) dettaglio.passi = dettaglio.passi.map((p, i) => i === n - 1 ? `${p} ${frase}` : p);
  if (c.aggiungiAttenzione) dettaglio.attenzione = [dettaglio.attenzione, c.aggiungiAttenzione].filter(Boolean).join(" ");
}

/** Una frase precisa in un campo: `passi[2]` è il terzo passo; senza `vecchio` si aggiunge in fondo. */
function correggi(id, dove, campo, vecchio, nuovo) {
  const [, nome, n] = /^(\w+)(?:\[(\d+)\])?$/.exec(campo);
  let fatte = 0;
  const cambia = v => {
    if (Array.isArray(v)) return v.map(cambia);
    if (typeof v !== "string" || !v.includes(vecchio)) return v;
    fatte++;
    return v.replace(vecchio, () => nuovo);
  };
  if (!vecchio) {
    const aggiungi = v => [v, nuovo.trim()].filter(Boolean).join(" ");
    if (n !== undefined) dove[nome] = dove[nome].map((p, i) => i === +n ? aggiungi(p) : p);
    else if (Array.isArray(dove[nome])) throw new Error(`Correzione senza punto preciso: ${id} ${campo}`);
    else dove[nome] = aggiungi(dove[nome]);
    return;
  }
  if (n !== undefined) dove[nome] = dove[nome].map((p, i) => i === +n ? cambia(p) : p);
  else dove[nome] = cambia(dove[nome]);
  if (!fatte) throw new Error(`Testo cambiato, riguardare la correzione: ${id} ${campo} «${vecchio.slice(0, 60)}»`);
}

const ids = new Set();
for (const { indice, dettaglio } of guide) {
  if (ids.has(indice.id)) throw new Error(`Guida doppia: ${indice.id}`);
  ids.add(indice.id);
  if (!indice.titolo || !indice.percorso?.startsWith("/") || !dettaglio.passi?.length) throw new Error(`Guida incompleta: ${indice.id}`);
}

// Due guide per lo stesso lavoro: resta una sola, e chi rimandava alla vecchia arriva a quella.
const doppioni = JSON.parse(readFileSync(new URL("./doppioni.json", import.meta.url), "utf8"));
// Pubblicate per decisione del titolare (29/12) anche senza la prova completa: l'ultimo passo chiede banca, pagamenti, invii o dati che la Demo non ha.
const decise = new Set(JSON.parse(readFileSync(new URL("./pubblicate-su-decisione.json", import.meta.url), "utf8")));
for (const g of guide) if (decise.has(g.indice.id)) g.indice.verificata = true;
const rimaste = new Set(guide.filter(g => prova || g.indice.verificata).map(g => g.indice.id));
const tolte = new Map(Object.entries(doppioni).filter(([, nuova]) => rimaste.has(nuova)));
const scelte = guide.filter(g => rimaste.has(g.indice.id) && !tolte.has(g.indice.id));
for (const [vecchia, nuova] of tolte) {
  const da = guide.find(g => g.indice.id === vecchia), a = scelte.find(g => g.indice.id === nuova);
  if (da) a.indice.domande = [...new Set([...a.indice.domande, da.indice.titolo, ...da.indice.domande])];
}
for (const g of scelte) g.dettaglio.correlate = [...new Set(g.dettaglio.correlate.map(x => tolte.get(x) ?? x))].filter(x => x !== g.indice.id);
for (const g of scelte) if (g.dettaglio.video) g.indice.video = true;
const pubbliche = new Set(JSON.parse(readFileSync(new URL("./integrazioni-pubbliche.json", import.meta.url), "utf8")).id);
for (const g of JSON.parse(readFileSync(new URL("./integrazioni573.json", import.meta.url), "utf8"))) {
  if (scelte.some(v => v.indice.id === g.indice.id)) throw new Error("ID già presente: " + g.indice.id);
  if (pubbliche.has(g.indice.id)) g.indice.verificata = true;
  if (prova || pubbliche.has(g.indice.id)) scelte.push(g);
}
const presenti = new Set(scelte.map(g => g.indice.id));
const blocchi = [];
for (const { indice, dettaglio } of scelte) revisiona(indice, dettaglio);
scelte.forEach(rivediFormazione);
// «Vedi la guida 644» non dice niente a chi legge: il numero non si vede da nessuna parte. Si scrive il titolo,
// fra virgolette alte: quelle basse indicano un comando della schermata.
const titoloDi = new Map(scelte.map(({ indice: g }) => [g.id.replace(/^[A-Z]+-/, ""), g.titoloBreve ?? g.titolo]));
const conTitoli = v => typeof v === "string" ? v.replace(/\b(guida) (\d{2,4})\b(?![.,]\d)/gi, (tutto, parola, n) => titoloDi.has(n) ? `${parola} “${titoloDi.get(n)}”` : tutto)
  : Array.isArray(v) ? v.map(conTitoli) : v;
for (const g of scelte) {
  for (const campo of Object.keys(g.dettaglio)) if (campo !== "correlate" && campo !== "video") g.dettaglio[campo] = conTitoli(g.dettaglio[campo]);
  g.indice.testo = conTitoli(g.indice.testo);
}
// Come i clienti raccontano il lavoro senza conoscere i nomi del programma: serve solo a cercare.
const clienti = JSON.parse(readFileSync(new URL("./modi-clienti.json", import.meta.url), "utf8"));
// Correzioni nate rileggendo ogni guida contro il programma. Se la fonte cambia ci si ferma: la correzione va riguardata.
const rilettura = JSON.parse(readFileSync(new URL("./rilettura.json", import.meta.url), "utf8"));
for (const { indice: i, dettaglio: d } of scelte) {
  if (clienti[i.id]) i.domande = [...new Set([...(i.domande ?? []), ...clienti[i.id]])];
  for (const { campo, vecchio, nuovo } of rilettura[i.id] ?? []) correggi(i.id, campo === "percorso" ? i : d, campo, vecchio, nuovo);
}
// Revisione di Codex del 31/12: riempie solo ciò che manca, dà titoli distinti alle guide gemelle
// e dice che cosa il filmato condiviso non mostra (l'avviso vale solo finché il video è quello).
const codex = JSON.parse(readFileSync(new URL("./codex-3112.json", import.meta.url), "utf8"));
const vuoto = v => !v || (Array.isArray(v) && !v.length);
for (const { indice: i, dettaglio: d } of scelte) {
  const c = codex[i.id];
  if (!c) continue;
  for (const [campo, valore] of Object.entries(c.campi ?? {})) {
    // Un rimando a un codice che non esiste non si vede: vale come mancante.
    if (!vuoto(campo === "correlate" ? d.correlate.filter(x => presenti.has(x)) : d[campo])) continue;
    d[campo] = valore;
    if (campo === "faq" || campo === "errori") i.faq = [...new Set([...(i.faq ?? []), ...valore.map(x => x[0])])];
  }
  if (c.titolo) {
    i.domande = [...new Set([...(i.domande ?? []), i.titolo, c.cerca])];
    i.titolo = c.titolo;
  }
  if (c.avviso && d.video === c.video) d.attenzione = [d.attenzione, c.avviso].filter(Boolean).join(" ");
}
// Riprese nate dopo il testo (31/12): valgono anche per le guide dell'assistenza, che non hanno un video nella fonte.
// Stanno dopo le revisioni, che per alcune guide dicevano «senza video».
const nuovi = JSON.parse(readFileSync(new URL("./video-nuovi.json", import.meta.url), "utf8"));
for (const { indice: i, dettaglio: d } of scelte) {
  const n = nuovi[i.id];
  if (!n) continue;
  const origine = [join(fonte, n.file), join(scheda, n.file)].find(existsSync);
  if (origine) daCaricare.set(n.nome, origine);
  d.video = n.nome;
  i.video = true;
}
// Applica i testi dopo le correzioni delle fonti. I passi restano sincronizzati
// con le schermate e l'anteprima della ricerca riprende la risposta visibile.
const risposteOperative = JSON.parse(readFileSync(new URL("./risposteOperative.json", import.meta.url), "utf8"));
for (const { indice: i, dettaglio: d } of scelte) {
  const testi = risposteOperative[i.id];
  if (!testi) continue;
  for (const [campo, testo] of Object.entries(testi)) {
    if (!["risposta", "esempio", "verifica", "attenzione", "campi"].includes(campo) || typeof testo !== "string" || !testo.trim()) {
      throw new Error(`Testo non valido per ${i.id} (${campo})`);
    }
    d[campo] = testo;
  }
  if (testi.risposta) i.testo = [d.risposta, ...d.passi].join(" ").slice(0, 500);
}
integraSchermate(scelte);
const mancanti = new Set(risposteBrevi.keys());
for (const { indice: i, dettaglio: d } of scelte) {
  if (!mancanti.delete(i.id)) continue;
  const risposta = risposteBrevi.get(i.id);
  if (!risposta.trim() || d.risposta) throw new Error(`Risposta vuota o già presente per ${i.id}`);
  d.risposta = risposta;
  i.testo = [risposta, ...d.passi].join(" ").slice(0, 500);
}
if (mancanti.size) throw new Error(`Guide mancanti per le risposte: ${[...mancanti].join(", ")}`);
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
if (process.env.VIDEO_LISTA) writeFileSync(process.env.VIDEO_LISTA, JSON.stringify([...daCaricare]));
console.log(`${daCaricare.size} video collegati`);
const operative = scelte.filter(g => g.indice.principale).length;
console.log(`${scelte.length} guide su ${guide.length} (${operative} operative), ${testi.length} blocchi, versione ${versione} → ${uscita}`);
