import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { documentoValido } from "./archivio";
import { tavolaAziendale } from "./ricalco";

function copiaConPermessi(documento: Planimetria, datiEconomici: boolean) {
  const copia = structuredClone(documento);
  let prezziEsclusi = false;
  if (!datiEconomici) {
    prezziEsclusi = !!copia.vendite;
    delete copia.vendite;
    for (const livello of copia.livelli) {
      for (const proposta of livello.proposte) {
        if (proposta.prezziLavorazioni) prezziEsclusi = true;
        delete proposta.prezziLavorazioni;
      }
    }
  }
  return { copia, prezziEsclusi };
}

/** Scambia il documento nativo. File binari, versioni e associazioni aziendali vivono nell'archivio separato. */
export function serializzaProgettoModificabile(documento: Planimetria, titolo: string, datiEconomici: boolean) {
  const { copia } = copiaConPermessi(documentoValido(documento), datiEconomici);
  if (titolo.trim()) copia.titolo = titolo.trim();
  return JSON.stringify(copia);
}

export function leggiProgettoModificabile(testo: string, companyId: string, datiEconomici: boolean) {
  let dato: unknown;
  try {
    dato = JSON.parse(testo.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Scegli un file JSON di un progetto modificabile.");
  }
  const { copia, prezziEsclusi } = copiaConPermessi(documentoValido(dato), datiEconomici);
  const tavoleDaRicollegare = new Set<string>();
  for (const livello of copia.livelli) {
    if (livello.ricalco && !tavolaAziendale(companyId, livello.ricalco.percorso)) {
      tavoleDaRicollegare.add(livello.ricalco.percorso);
      if (livello.ricalco.calibrata === false) livello.riscontroScala = { stato: "da_verificare" };
      delete livello.ricalco;
    }
    if (livello.letturaAssistita && !tavolaAziendale(companyId, livello.letturaAssistita.percorso)) {
      tavoleDaRicollegare.add(livello.letturaAssistita.percorso);
      delete livello.letturaAssistita;
    }
  }
  const lettura = copia.letturaDocumento;
  if (lettura?.sorgente && !tavolaAziendale(companyId, lettura.sorgente.percorso)) {
    tavoleDaRicollegare.add(lettura.sorgente.percorso);
    delete lettura.sorgente;
  }
  // Gli elaborati urbanistici sono legati anche all'ID della pianta di origine.
  // Conserviamo i riferimenti bibliografici. Il lettore impone azienda e ID della nuova pianta.
  const allegatiUrbanistici = copia.urbanistica?.fonti.filter(f => f.allegato).length ?? 0;
  return { documento: documentoValido(copia), tavoleDaRicollegare: tavoleDaRicollegare.size, allegatiUrbanistici, prezziEsclusi };
}
