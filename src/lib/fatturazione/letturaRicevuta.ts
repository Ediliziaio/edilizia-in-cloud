/** Reading is independent from bookkeeping. Null preserves the legacy read state. */
export function ricevutaDaLeggere(f: {
  stato?: string | null;
  da_leggere?: boolean | null;
}) {
  return f.da_leggere ?? f.stato === "non_letta";
}

/** Chi ha aperto una fattura, dal primo all'ultimo. */
export type LettoreRicevuta = { id: string; nome: string | null; il: string };

/** «Daniela, Chiara»: in elenco basta il nome, cognome e data stanno nel suggerimento. */
export function nomiLettori(lettori: LettoreRicevuta[]) {
  return lettori.map((l) => l.nome?.trim().split(/\s+/)[0]).filter(Boolean).join(", ");
}

/** «Non aperte da me» guarda la persona, non l'azienda: una letta da un collega ci resta dentro. */
export function apertaDa(lettori: LettoreRicevuta[] | undefined, utente: string | null | undefined) {
  return !!utente && !!lettori?.some((l) => l.id === utente);
}
