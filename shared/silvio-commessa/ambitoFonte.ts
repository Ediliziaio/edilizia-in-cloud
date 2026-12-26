/**
 * Chi può leggere un documento che Silvio mette nella commessa (24/12/2026).
 *
 * La regola è quella dei caricamenti dell'app (src/lib/commesse/ambitoDocumento.ts): il nome del file.
 * Qui si aggiunge quello che Silvio sa in più, il tipo riconosciuto leggendolo: «scan0001.pdf» che è un
 * contratto ha gli importi, e dal solo nome finirebbe in mano a tutto il cantiere.
 * I diritti di chi scrive li controlla il database (private.ambito_documento_consentito).
 */
import { ambitoDaNome, type AmbitoDocumento } from "../../src/lib/commesse/ambitoDocumento.ts";

/** I tipi di fonte che portano prezzi, con le parole che la regola riconosce. */
const PAROLE_DEL_TIPO: Record<string, string> = {
  contratto: "contratto",
  preventivo: "preventivo",
  computo: "computo estimativo",
  offerta: "offerta fornitore",
};

export function ambitoFonte(nome: string, tipo?: string | null): AmbitoDocumento {
  return ambitoDaNome(nome, tipo && Object.hasOwn(PAROLE_DEL_TIPO, tipo) ? PAROLE_DEL_TIPO[tipo] : null);
}
