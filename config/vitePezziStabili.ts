import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Plugin } from "vite";

/** Dove la compilazione lascia l'elenco per `scripts/pezzi-stabili.mjs`, che poi lo toglie. */
export const ELENCO_PEZZI = "pezzi-stabili.json";

const AIUTANTE = "\0vite/preload-helper.js";
const PRIMA = 'return "/"+dep';
const DOPO = 'return (window.__EIC_PEZZI__||{})[dep]||"/"+dep';

/**
 * Il percorso di un modulo uguale su ogni computer: senza la cartella del progetto e
 * senza quella dove sono installate le dipendenze.
 */
function percorsoStabile(id: string, radice: string): string {
  const pulito = id.replace(/\0/g, "").replace(/\\/g, "/");
  const dipendenza = pulito.indexOf("/node_modules/");
  if (dipendenza >= 0) return pulito.slice(dipendenza + 1);
  return pulito.startsWith(`${radice}/`) ? pulito.slice(radice.length + 1) : pulito;
}

/**
 * Prima metà di «dopo un aggiornamento si riscaricano solo i file cambiati» (24/12/2026).
 *
 * Rollup scrive dentro ogni pezzo i nomi, con impronta, dei pezzi che importa: ne cambia uno
 * e cambiano nome tutti quelli che lo citano, a catena. Fra due compilazioni quasi uguali
 * cambiavano nome 2.100 file e solo 19 avevano un contenuto diverso.
 *
 * La compilazione resta com'è, salvo `minifyInternalExports: false` in vite.config.ts. Questo
 * plugin aggiunge due cose:
 * - l'elenco `pezzi-stabili.json`: per ogni pezzo e foglio di stile, chi è, detto in un modo
 *   che non cambia da una compilazione all'altra (il modulo che gli dà il nome, non l'impronta);
 * - la traduzione dei nomi nella funzione di Vite che anticipa i file di una pagina. Dove
 *   `__EIC_PEZZI__` non c'è (pagine pubbliche, browser senza mappe) si comporta come prima.
 *
 * Il resto lo fa `scripts/pezzi-stabili.mjs`, in un processo a parte: la compilazione è già
 * al limite della memoria.
 */
export function vitePezziStabili(nomiFissi: RegExp): Plugin {
  let radice = "";
  let agganciato = false;
  return {
    name: "eic-pezzi-stabili",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      radice = config.root.replace(/\\/g, "/");
    },
    transform(code, id) {
      if (id !== AIUTANTE || !code.includes(PRIMA)) return null;
      agganciato = true;
      return { code: code.replace(PRIMA, DOPO), map: null };
    },
    writeBundle(options, bundle) {
      if (!options.dir) return;
      const pezzi: Record<string, string> = {};
      for (const pezzo of Object.values(bundle)) {
        if (pezzo.type !== "chunk") {
          // Il foglio principale cambia quasi a ogni versione e trecento pezzi lo citano.
          if (pezzo.fileName.endsWith(".css")) {
            pezzi[basename(pezzo.fileName)] = `foglio:${pezzo.names[0] ?? ""}:${pezzo.originalFileNames[0] ?? ""}`;
          }
          continue;
        }
        // I gruppi scelti a mano si riconoscono dal nome: l'ultimo modulo che contengono può cambiare.
        const chi = nomiFissi.test(pezzo.name)
          ? `gruppo:${pezzo.name}`
          : pezzo.facadeModuleId
            ? `pagina:${percorsoStabile(pezzo.facadeModuleId, radice)}`
            : `comune:${percorsoStabile(pezzo.moduleIds.at(-1) ?? pezzo.name, radice)}`;
        pezzi[basename(pezzo.fileName)] = chi;
      }
      writeFileSync(join(options.dir, ELENCO_PEZZI), JSON.stringify({ agganciato, pezzi }));
    },
  };
}
