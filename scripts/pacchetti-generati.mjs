#!/usr/bin/env node
/**
 * I pacchetti che le funzioni del server usano al posto del codice di `src/`. Li compila esbuild e si salvano nel
 * repository: se il codice cambia e non si rigenerano, il server resta indietro senza dare nessun errore. Il 23/12/2026
 * quello dei lavori extra era fermo da sei settimane e buttava via il costo delle voci a ogni salvataggio.
 *
 *   node scripts/pacchetti-generati.mjs              li rigenera tutti (pochi secondi) e dice quali sono cambiati
 *   node scripts/pacchetti-generati.mjs --controlla  non scrive niente e fallisce se uno è più vecchio del codice (CI)
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const QUI = fileURLToPath(import.meta.url), RADICE = path.resolve(path.dirname(QUI), "..");

/** Ogni pacchetto e lo script che lo costruisce, con i suoi argomenti. */
export const PACCHETTI = {
  "supabase/functions/_shared/calcoloCommessa.mjs": ["scripts/build-mcp-commessa.mjs"],
  "supabase/functions/_shared/costiPreventivo.mjs": ["scripts/build-costi-preventivo.mjs"],
  "supabase/functions/_shared/preventivoRenderer.mjs": ["scripts/preventivi-render/build.mjs"],
  "supabase/functions/bgn-genera-pdf/_render.mjs": ["scripts/bgn-render/build.mjs"],
  "supabase/functions/computo-whatsapp/_render.mjs": ["scripts/computo-render/build.mjs"],
  "supabase/functions/platform-mcp/modelliVendita.mjs": ["scripts/build-mcp-modelli.mjs"],
  "supabase/functions/platform-mcp/modelloFv.mjs": ["scripts/build-mcp-fv.mjs"],
  "supabase/functions/platform-mcp/registroVendite.mjs": ["scripts/build-mcp-registro.mjs"],
  "supabase/functions/platform-mcp/regoleAcquisti.mjs": ["scripts/build-mcp-acquisti.mjs"],
  "supabase/functions/platform-mcp/renderModelli.mjs": ["scripts/bgn-render/build.mjs", "--mcp"],
  "supabase/functions/variante-commessa/_render.mjs": ["scripts/variation-render/build.mjs"],
};

/** Gli altri `.mjs` delle funzioni, che non nascono da `src/`: librerie esterne e file scritti a mano. */
const ALTRI = [
  "supabase/functions/_shared/vendor/pdf/", // li verifica scripts/build-edge-pdf-vendor.mjs
  "supabase/functions/_shared/solariaCompat.mjs",
  "supabase/functions/cad-leggi-commessa/vendor/libredwg.mjs",
  "supabase/functions/gare-pilot-tools/ted.mjs",
];
export const fuoriElenco = moduli => moduli.filter(file => !(file in PACCHETTI) && !ALTRI.some(altro => file.startsWith(altro)));

const leggi = file => existsSync(file) ? readFileSync(file) : Buffer.alloc(0);

const RIMEDIO = "lancia «node scripts/pacchetti-generati.mjs» e salva i file nello stesso commit.";
const VECCHIO = 3; // codice d'uscita di uno script il cui pacchetto non corrisponde al codice

/** `build` di esbuild per gli script dell'elenco: con `--controlla` non scrive, confronta col file salvato. */
export async function build(opzioni) {
  if (!process.argv.includes("--controlla")) return esbuild.build(opzioni);
  const esito = await esbuild.build({ ...opzioni, write: false, logLevel: "warning" });
  for (const file of esito.outputFiles) if (!leggi(file.path).equals(file.contents)) {
    console.error(`${path.relative(RADICE, file.path)} è più vecchio del codice: ${RIMEDIO}`);
    process.exitCode = VECCHIO;
  }
  return esito;
}

/**
 * Lancia gli script e restituisce i pacchetti che non corrispondono al codice di adesso. Il file si rilegge comunque:
 * uno script che non conosce `--controlla` lo riscriverebbe, e il controllo direbbe «tutto a posto» per sbaglio.
 */
export function ricostruisci(pacchetti, opzioni = []) {
  return Object.entries(pacchetti).filter(([file, comando]) => {
    const salvato = path.resolve(RADICE, file), prima = leggi(salvato);
    const { status, stderr } = spawnSync(process.execPath, [...comando, ...opzioni], { cwd: RADICE, encoding: "utf8" });
    if (status !== 0 && status !== VECCHIO) console.error(stderr.trim());
    if (status !== 0 && !opzioni.includes("--controlla")) throw new Error(`«node ${comando.join(" ")}» non è riuscito.`);
    return status !== 0 || !leggi(salvato).equals(prima);
  }).map(([file]) => file);
}

if (process.argv[1] && realpathSync(process.argv[1]) === QUI) {
  const controlla = process.argv.includes("--controlla");
  const cambiati = ricostruisci(PACCHETTI, controlla ? ["--controlla"] : []);
  const nuovi = fuoriElenco(execFileSync("git", ["ls-files", ":(glob)supabase/functions/**/*.mjs"], { cwd: RADICE, encoding: "utf8" }).split("\n").filter(Boolean));
  const elenco = file => file.map(nome => `  ${nome}`).join("\n");
  if (nuovi.length) console.error(`Moduli che nessuno controlla: aggiungili a PACCHETTI, o ad ALTRI se non nascono da src/, in scripts/pacchetti-generati.mjs.\n${elenco(nuovi)}`);
  if (controlla && cambiati.length) console.error(`Pacchetti più vecchi del codice, il server userebbe la versione di prima:\n${elenco(cambiati)}\nPer rimediare ${RIMEDIO}\nSe lì risultano già aggiornati, prima allinea le dipendenze: «bun install --frozen-lockfile».`);
  if (!controlla || !cambiati.length) console.log(cambiati.length ? `Rigenerati, da salvare nello stesso commit:\n${elenco(cambiati)}` : `${Object.keys(PACCHETTI).length} pacchetti: tutti aggiornati.`);
  if (nuovi.length || (controlla && cambiati.length)) process.exitCode = 1;
}
