// Banco di prova della generazione AI delle planimetrie.
//
//   node scripts/planimetrie-banco/esegui.ts --modello oracolo
//   node scripts/planimetrie-banco/esegui.ts --modello google/gemini-2.5-flash [--solo g01,s02] [--max-usd 1]
//   (chiave: OPENROUTER_API_KEY=… in ~/edilizia-in-cloud/.env.planimetrie, escluso da git)
//
// «oracolo» risponde con la verità nel formato del modello: costo zero, serve a
// collaudare costruzione, controllo e punteggio. Con un modello vero si usa lo
// STESSO codice della edge function (genera.ts), con OpenRouter chiamato da qui.
// Ogni giro salva i risultati in risultati/ e una riga in STORICO.md.
//
// «cartella» — le risposte arrivano da file, per far leggere i campioni a un lettore che
// non passa da OpenRouter (un subagente, una persona) senza cambiare una riga del codice provato:
//   node scripts/planimetrie-banco/esegui.ts --modello cartella --cartella <dir> [--solo b01] [--campioni <dir esterna>]
// Per ogni campione scrive <dir>/<id>/richiesta_N.txt (il prompt vero, col percorso dell'immagine
// in testa) e si ferma su quel campione finché non trova <dir>/<id>/risposta_N.json. Si rilancia
// lo stesso comando: le risposte già date vengono rilette, il giro riparte dalla prima mancante.
// Alla fine scrive <dir>/<id>/esito.json e <dir>/riepilogo.json; non tocca STORICO.md.
// --campioni punta a una cartella di campioni fuori dal repository (schizzi veri di cantiere,
// che qui non devono entrare): stesso formato, con indice.json.
//
// «prospetto» — la lettura del prospetto di una parete, sempre con risposte da cartella:
//   node scripts/planimetrie-banco/esegui.ts --prospetto <immagine> --cartella <dir>

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generaPlanimetria, type ChiamaModello, type Messaggio, type RichiestaGenerazione } from "../../supabase/functions/planimetria-genera/genera.ts";
import { applicaMisuraLocale } from "../../supabase/functions/planimetria-genera/costruisci.ts";
import { VERSIONE_PROMPT } from "../../supabase/functions/planimetria-genera/prompt.ts";
import type { PiantaGenerata } from "../../supabase/functions/planimetria-genera/generazione.ts";
import { leggiProspetto } from "../../supabase/functions/planimetria-genera/prospetto.ts";
import { siglaSanitario } from "../../shared/planimetrie/puntiRilievo.ts";
import { MASSIMO_CORREZIONI, punteggio, type Punteggio } from "./punteggio.ts";

const QUI = dirname(fileURLToPath(import.meta.url));

function argomento(nome: string): string | null {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}

const CAMPIONI = argomento("campioni") ?? join(QUI, "campioni");
const cartella = argomento("cartella");
const prospetto = argomento("prospetto");
const modello = prospetto ? "cartella" : argomento("modello") ?? "oracolo";
const locale = modello === "oracolo" || modello === "cartella";
if (modello === "cartella" && !cartella) {
  console.error("Con --modello cartella (o --prospetto) serve --cartella <dir>.");
  process.exit(1);
}
const solo = argomento("solo")?.split(",") ?? null;
const maxUsd = Number(argomento("max-usd") ?? "1.5");
const nota = argomento("nota") ?? "";
// La chiave sta in ~/edilizia-in-cloud/.env.planimetrie.local (escluso da git anche su
// main, regola .env.*.local) o .env.planimetrie (escluso da questo branch), oppure nell'ambiente.
function chiaveDaFile(): string | undefined {
  for (const nome of [".env.planimetrie.local", ".env.planimetrie"]) {
    const file = join(homedir(), "edilizia-in-cloud", nome);
    if (!existsSync(file)) continue;
    const riga = readFileSync(file, "utf8").split(/\r?\n/).find((r) => r.startsWith("OPENROUTER_API_KEY="));
    const chiave = riga?.slice("OPENROUTER_API_KEY=".length).trim().replace(/^["']|["']$/g, "");
    if (chiave) return chiave;
  }
  return undefined;
}
const chiave = process.env.OPENROUTER_API_KEY || chiaveDaFile();
if (!locale && !chiave) {
  console.error("Manca OPENROUTER_API_KEY (in ~/edilizia-in-cloud/.env.planimetrie.local, .env.planimetrie o nell'ambiente).");
  process.exit(1);
}

// deno-lint-ignore no-explicit-any
type Verita = any;

function rispostaOracolo(v: Verita): string {
  if (v.ingresso === "documento") {
    return JSON.stringify({
      sistema: "immagine",
      leggibile: true,
      altezza_m: null,
      locali: v.locali.map((l: Verita) => ({ nome: l.nome, destinazione: l.destinazione, contorno: l.contorno_px, superficie_scritta_mq: null, altezza_scritta_m: 2.7 })),
      aperture: v.aperture.map((a: Verita) => ({ tipo: a.tipo, da: a.da_px, a: a.a_px })),
      quote: v.stile === "geometra"
        ? v.locali.map((l: Verita) => ({ valore_m: l.larghezza_cm / 100, da: l.contorno_px[0], a: l.contorno_px[1] }))
        : [],
    });
  }
  if (v.ingresso === "schizzo") {
    const m = ([x, y]: number[]) => [x / 100, y / 100];
    return JSON.stringify({
      sistema: "metri",
      leggibile: true,
      ...(v.altezza_cm ? { altezza_m: v.altezza_cm / 100 } : {}),
      locali: v.locali.map((l: Verita) => ({ nome: l.nome, destinazione: l.destinazione, contorno: l.contorno_cm.map(m), misure_lette: l.misure_scritte,
        ...(l.rivestimento_cm ? { altezza_rivestimento_m: l.rivestimento_cm / 100 } : {}) })),
      aperture: v.aperture.map((a: Verita) => ({ tipo: a.tipo, da: m(a.da_cm), a: m(a.a_cm),
        ...(a.davanzale_cm !== undefined ? { davanzale_m: a.davanzale_cm / 100 } : {}), ...(a.sistema ? { sistema: a.sistema } : {}) })),
      quote: [],
      // i bagni rilevati: il modello ideale trascrive catene, punti e sanitari come sono scritti
      ...(v.stile === "bagno" ? {
        catene_quote: v.catene.map((c: Verita) => ({ locale_nome: v.locali[0].nome, ...c })),
        punti_impianto: v.punti.map((q: Verita) => ({ tipo: q.tipo, posizione: m(q.posizione_cm), distanza_angolo_cm: q.distanza_angolo_cm, riferimento: q.riferimento,
          ...(q.larghezza_cm ? { larghezza_cm: q.larghezza_cm } : {}), ...(q.quota_cm !== undefined ? { quota_pavimento_cm: q.quota_cm } : {}), nota: q.nota })),
        // una lettera sola resta una lettera, come chiede il prompt
        elementi: v.sanitari.map((x: Verita) => ({ tipo: siglaSanitario(x.scritta) ? x.scritta : x.tipo, scritta: x.scritta ?? null, riquadro: x.riquadro_cm.map((n: number) => n / 100), lato_muro: x.lato_muro })),
      } : {}),
    });
  }
  // descrizione: stanze in fila con le superfici dette
  let x = 0;
  const locali = v.locali.map((l: Verita) => {
    const a = l.area_mq ?? 4;
    const w = a / 4;
    const c = [[x, 0], [x + w, 0], [x + w, 4], [x, 4]];
    x += w;
    return { nome: l.destinazione, destinazione: l.destinazione, contorno: c, misure_lette: false };
  });
  return JSON.stringify({ sistema: "metri", leggibile: true, locali, aperture: [], quote: [] });
}

let spesa = 0;
let inAttesa = 0;

async function chiamaOpenRouter(messaggi: Messaggio[]): Promise<{ testo: string; costo: number; modello: string }> {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${chiave}`, "Content-Type": "application/json", "X-Title": "EiC banco planimetrie" },
    body: JSON.stringify({
      model: modello,
      messages: messaggi,
      temperature: 0.1,
      max_tokens: 12000,
      response_format: { type: "json_object" },
      usage: { include: true },
    }),
  });
  const corpo = await r.json().catch(() => ({}));
  if (r.status === 402) {
    console.error("OpenRouter risponde 402: credito finito. Mi fermo.");
    process.exit(2);
  }
  if (!r.ok) throw new Error(`OpenRouter ${r.status}: ${JSON.stringify(corpo).slice(0, 300)}`);
  const costo = Number(corpo.usage?.cost ?? 0);
  return { testo: corpo.choices?.[0]?.message?.content ?? "", costo, modello: corpo.model ?? modello };
}

const dataUrl = (file: string, mime: string) => `data:${mime};base64,${readFileSync(file).toString("base64")}`;
const mimeDi = (file: string) => (/\.png$/i.test(file) ? "image/png" : /\.pdf$/i.test(file) ? "application/pdf" : /\.webp$/i.test(file) ? "image/webp" : "image/jpeg");

function richiesta(v: Verita): RichiestaGenerazione {
  if (v.ingresso === "descrizione") return { ingresso: "descrizione", testo: v.testo };
  // rilievo: appunti, schizzo facoltativo e foto delle stanze
  const foto: string[] = (v.foto ?? []).map((f: string) => dataUrl(join(CAMPIONI, f), mimeDi(f)));
  if (!v.file) return { ingresso: v.ingresso, testo: v.testo, ...(foto.length ? { foto } : {}) };
  return {
    ingresso: v.ingresso,
    ...(v.testo ? { testo: v.testo } : {}),
    ...(foto.length ? { foto } : {}),
    file: { dataUrl: dataUrl(join(CAMPIONI, v.file), v.mime ?? mimeDi(v.file)), mime: v.mime ?? mimeDi(v.file), nome: v.file, larghezza: v.larghezza_px, altezza: v.altezza_px },
  };
}

class InAttesa extends Error {}

/** Le risposte da cartella: la N-esima chiamata legge risposta_N.json, o lascia richiesta_N.txt e si ferma. */
function chiamaDaCartella(dir: string, allegati: string[]): ChiamaModello & { sospesa: string | null } {
  mkdirSync(dir, { recursive: true });
  let n = 0;
  // La verifica delle aperture ingoia gli errori della chiamata (un revisore che non risponde non
  // ferma la pianta): la richiesta rimasta senza risposta si ricorda qui, non solo con l'eccezione.
  const chiama: ChiamaModello & { sospesa: string | null } = Object.assign(async (messaggi: Messaggio[], tentativo: number) => {
    n++;
    const risposta = join(dir, `risposta_${n}.json`);
    if (!existsSync(risposta)) {
      const testo = messaggi.map((m) => `### ${m.role}\n` + (typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : `[${p.type === "file" ? "PDF" : "immagine"} allegata]`)).join("\n"))).join("\n\n");
      writeFileSync(join(dir, `richiesta_${n}.txt`), `(chiamata ${n}, tentativo ${tentativo})\nALLEGATI, nell'ordine in cui compaiono nel messaggio:\n${allegati.map((a) => `- ${a}`).join("\n") || "- nessuno"}\nRISPOSTA ATTESA IN: ${risposta}\n\n${testo}`);
      chiama.sospesa = `richiesta_${n}.txt`;
      throw new InAttesa(`richiesta_${n}.txt`);
    }
    return { testo: readFileSync(risposta, "utf8"), modello: "cartella", costoUsd: 0 };
  }, { sospesa: null as string | null });
  return chiama;
}

async function soloProspetto(immagine: string, dir: string) {
  const mime = mimeDi(immagine);
  try {
    const esito = await leggiProspetto({ file: { dataUrl: dataUrl(immagine, mime), mime, nome: "prospetto" }, ...(nota ? { nota } : {}) }, chiamaDaCartella(dir, [immagine]));
    writeFileSync(join(dir, "esito.json"), JSON.stringify(esito, null, 1));
    console.log(esito.ok ? `prospetto letto: ${esito.prospetto.elementi.length} elementi, ${esito.prospetto.punti.length} punti, ${esito.prospetto.avvisi.length} avvisi → ${join(dir, "esito.json")}` : `NON letto: ${esito.codice} — ${esito.messaggio}`);
  } catch (e) {
    if (!(e instanceof InAttesa)) throw e;
    console.log(`in attesa: fai leggere ${join(dir, e.message)} e rilancia.`);
  }
}

function conScalaUtente(v: Verita, p: PiantaGenerata): { p: PiantaGenerata; usata: boolean } {
  if (!v.misura_utente || !p.generazione.scala?.da_confermare) return { p, usata: false };
  const locali = p.planimetria.livelli[0].fatto.locali;
  const vero = v.locali.find((l: Verita) => l.nome === v.misura_utente.locale);
  const loc = locali.find((l) => l.nome.toLowerCase() === String(v.misura_utente.locale).toLowerCase())
    ?? locali.find((l) => l.destinazione === vero?.destinazione);
  if (!loc) return { p, usata: false };
  return { p: applicaMisuraLocale(p, loc.id, v.misura_utente.asse, v.misura_utente.valore_cm), usata: true };
}

async function main() {
  if (prospetto) return soloProspetto(prospetto, cartella!);
  const indice: string[] = JSON.parse(readFileSync(join(CAMPIONI, "indice.json"), "utf8"));
  const scelti = indice.filter((id) => !solo || solo.some((s) => id.startsWith(s)));
  const risultati: Array<Punteggio & { modello: string; costo_usd: number; tentativi: number; durata_ms: number; avvisi: string[]; esito: string }> = [];
  for (const id of scelti) {
    if (spesa >= maxUsd) {
      console.log(`Tetto di spesa raggiunto (${spesa.toFixed(3)} $): mi fermo.`);
      break;
    }
    const v: Verita = JSON.parse(readFileSync(join(CAMPIONI, `${id}.json`), "utf8"));
    let costo = 0;
    let usato = modello;
    const daCartella = modello === "cartella"
      ? chiamaDaCartella(join(cartella!, id), [v.file, ...(v.foto ?? [])].filter(Boolean).map((f: string) => join(CAMPIONI, f))) : null;
    const chiama: ChiamaModello = async (messaggi, tentativo) => {
      if (daCartella) return daCartella(messaggi, tentativo);
      if (modello === "oracolo") {
        // L'oracolo ha già fornito SOLO i segmenti della verità nota: il terzo
        // passaggio simula il revisore, non misura la capacità visiva di un'AI.
        if (tentativo === 3) {
          if (v.ingresso === "documento") return { testo: JSON.stringify({ aperture: JSON.parse(rispostaOracolo(v)).aperture.map((a: Verita) => ({ ...a, evidenza: "vano_interrotto" })) }), modello: "oracolo" };
          const contenuto = messaggi[1].content;
          const testo = Array.isArray(contenuto) && contenuto[0].type === "text" ? contenuto[0].text : "";
          const candidati = JSON.parse(testo.slice(testo.indexOf("["), testo.indexOf("\nStanze"))) as Array<{ id: string }>;
          return { testo: JSON.stringify({ verifiche: candidati.map((a) => ({ id: a.id, esito: "visibile", evidenza: "vano_interrotto" })) }), modello: "oracolo" };
        }
        return { testo: rispostaOracolo(v), modello: "oracolo" };
      }
      const r = await chiamaOpenRouter(messaggi);
      costo += r.costo;
      spesa += r.costo;
      usato = r.modello;
      return { testo: r.testo, modello: r.modello, costoUsd: r.costo };
    };
    const t0 = Date.now();
    let esito;
    try {
      esito = await generaPlanimetria(richiesta(v), chiama);
      if (daCartella?.sospesa) throw new InAttesa(daCartella.sospesa);
    } catch (e) {
      if (e instanceof InAttesa) {
        console.log(`${id.padEnd(30)} in attesa: fai leggere ${join(cartella!, id, e.message)} e rilancia.`);
        inAttesa++;
        continue;
      }
      console.log(`${id}: errore ${(e as Error).message}`);
      risultati.push({ ...punteggio(v, null), modello: usato, costo_usd: costo, tentativi: 0, durata_ms: Date.now() - t0, avvisi: [], esito: `errore: ${(e as Error).message}` });
      continue;
    }
    let p = esito.ok ? esito.pianta : null;
    let usata = false;
    if (p) ({ p, usata } = conScalaUtente(v, p));
    const pt = punteggio(v, p?.planimetria ?? null, usata, p?.generazione.avvisi ?? []);
    if (daCartella) writeFileSync(join(cartella!, id, "esito.json"), JSON.stringify({ ...esito, punteggio: pt }, null, 1));
    risultati.push({ ...pt, modello: usato, costo_usd: costo, tentativi: esito.tentativi.length, durata_ms: Date.now() - t0, avvisi: p?.generazione.avvisi ?? [], esito: esito.ok ? "ok" : esito.codice, problemi: esito.tentativi.map((t) => t.errori) } as never);
    if (p && process.argv.includes("--salva-piante")) {
      mkdirSync(join(QUI, "risultati", "piante"), { recursive: true });
      writeFileSync(join(QUI, "risultati", "piante", `${id}.${modello.replace(/\W+/g, "_")}.json`), JSON.stringify(p, null, 1));
    }
    console.log(`${id.padEnd(30)} ${esito.ok ? "ok " : "NO "} stanze ${pt.stanze_trovate}/${pt.stanze_vere}${pt.stanze_in_piu ? ` +${pt.stanze_in_piu}` : ""}  area ±${pt.scarto_area_medio === null ? "-" : (pt.scarto_area_medio * 100).toFixed(1) + "%"}  porte ${pt.porte ? `${pt.porte.trovate}/${pt.porte.vere}` : "-"}  finestre ${pt.finestre ? `${pt.finestre.trovate}/${pt.finestre.vere}` : "-"}  correzioni ${pt.correzioni}  tent. ${esito.tentativi.length}  ${costo.toFixed(4)} $  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    if (pt.bagno) {
      const b = pt.bagno;
      const voce = (x: { veri: number; giusti: number; in_piu?: number } | null) => (x ? `${x.giusti}/${x.veri}${x.in_piu ? ` +${x.in_piu}` : ""}` : "-");
      console.log(`${"".padEnd(30)}     bagno: perimetro ${voce(b.perimetro)}  porta ${voce(b.porta)}  finestra ${voce(b.finestra)}  davanzale ${voce(b.davanzale)}  rivestimento ${voce(b.rivestimento)}  impianti ${voce(b.impianti)}  sanitari ${voce(b.sanitari)}${b.sanitari?.da_chiarire ? ` (${b.sanitari.da_chiarire} da chiarire)` : ""}${b.avviso_foto_piccola === null ? "" : `  avviso foto ${b.avviso_foto_piccola ? "ok" : "NO"}`}`);
    }
  }
  const corrette = risultati.filter((r) => r.corretta).length;
  const disegni = risultati.filter((r) => !r.id.startsWith("t"));
  const corretteDisegni = disegni.filter((r) => r.corretta).length;
  if (modello === "cartella") {
    writeFileSync(join(cartella!, "riepilogo.json"), JSON.stringify({ prompt: VERSIONE_PROMPT, nota, in_attesa: inAttesa, risultati }, null, 1));
    console.log(`\n${corrette}/${risultati.length} corrette, ${inAttesa} in attesa di risposta → ${join(cartella!, "riepilogo.json")}`);
    return;
  }
  const riassunto = `${corrette}/${risultati.length} corrette (≤${MASSIMO_CORREZIONI} correzioni); disegni ${corretteDisegni}/${disegni.length}; spesa ${spesa.toFixed(3)} $`;
  console.log(`\n${riassunto}`);
  const ora = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dir = join(QUI, "risultati");
  mkdirSync(dir, { recursive: true });
  const file = `${ora}_${VERSIONE_PROMPT}_${modello.replace(/\W+/g, "_")}.json`;
  writeFileSync(join(dir, file), JSON.stringify({ modello, prompt: VERSIONE_PROMPT, nota, spesa_usd: spesa, risultati }, null, 1));
  const storico = join(QUI, "STORICO.md");
  if (!existsSync(storico)) {
    writeFileSync(storico, "# Storico del banco di prova\n\nUna riga per giro: prompt, modello, punteggio, spesa. I dettagli stanno in `risultati/`.\n\n| Data | Prompt | Modello | Campioni | Corrette | Disegni corretti | Scarto area medio | Spesa $ | Nota |\n|---|---|---|---|---|---|---|---|---|\n");
  }
  const scarti = risultati.map((r) => r.scarto_area_medio).filter((s): s is number => s !== null);
  const medio = scarti.length ? `${((scarti.reduce((a, b) => a + b, 0) / scarti.length) * 100).toFixed(1)}%` : "-";
  appendFileSync(storico, `| ${ora.slice(0, 16).replace("T", " ")} | ${VERSIONE_PROMPT} | ${modello} | ${risultati.length} | ${corrette} | ${corretteDisegni}/${disegni.length} | ${medio} | ${spesa.toFixed(3)} | ${nota} |\n`);
}

main();
