import type { PickedVoce } from "@/components/ristrutturazione/ComputoEditor/types";
import type { VoceEditor } from "./editorNativo";

/**
 * Il costo unitario stimato di una voce presa dal listino AZIENDALE: materiali + manodopera, i costi che
 * l'azienda ha scritto nel listino. Dal prezzario regionale (ha una `fonte`) no: lì materiali e manodopera
 * sono il prezzo scomposto con l'incidenza della manodopera, non un costo dell'impresa.
 */
function costoDaListino(p: PickedVoce): string {
  if (p.fonte) return "";
  const costo = (p.costo_materiali || 0) + (p.costo_manodopera || 0);
  return costo > 0 ? String(Math.round(costo * 100) / 100).replace(".", ",") : "";
}

/** Una voce del listino o del prezzario come campi del computo: la stessa cosa dal selettore e scrivendo nella riga. */
export function campiDaListino(p: PickedVoce) {
  const unita = p.unita_originale?.trim() || p.unita_misura;
  return {
    descrizione: [p.descrizione, p.descrizione_estesa].filter((s, n, tutte) => !!s && tutte.indexOf(s) === n).join("\n"),
    unita, prezzo: String(p.prezzo_unitario), tariffa: p.codice_tariffa || "", fonte: p.fonte || "",
    corpo: unita === "corpo" || unita === "a corpo", costo: costoDaListino(p),
  } satisfies Partial<VoceEditor>;
}
