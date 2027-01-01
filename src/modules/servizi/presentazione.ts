import type { Dati, Evento } from "./modello";

// Compatibilità con le consegne archiviate prima del cambio di denominazione.
// Non cambiare identificativi, fornitore tecnico o contenuto dei PDF.
export function etichetta(valore: string) {
  return valore
    .replace(/openapi[ -]+sandbox/gi, "Servizio di prova")
    .replace(/openapi/gi, "Servizio digitale");
}

export function nomeDocumento(nome: string) {
  return nome
    .replace(/^Visura-Openapi-Sandbox-/i, "Visura-camerale-ordinaria-prova-")
    .replace(/openapi/gi, "Servizio-digitale");
}

export function eventoVisibile(e: Evento): Evento {
  return {
    ...e,
    mittente: etichetta(e.mittente || ""),
    testo: etichetta(e.testo || ""),
    file: e.file && nomeDocumento(e.file),
  };
}

export function archivioVisibile(dati: Dati): Dati {
  return {
    ...dati,
    // I cataloghi già configurati possono ancora includere il vecchio documento.
    schede: dati.schede.map((s) =>
      s.id === "visure"
        ? { ...s, opzioni: s.opzioni.filter((voce) => voce !== "Estratto di mappa") }
        : s,
    ),
    richieste: dati.richieste.map((r) => ({
      ...r,
      partner: etichetta(r.partner || ""),
      eventi: r.eventi.map(eventoVisibile),
    })),
  };
}
