export const CARTELLA_SG = "__spese_generali__";

type Protocollo = { protocollo_spese_generali?: boolean | null; protocollo_commessa_id?: string | null };
export function nellaCartella(f: Protocollo, filtro: string) {
  if (!filtro || filtro === "all") return true;
  return filtro === CARTELLA_SG ? f.protocollo_spese_generali === true : f.protocollo_commessa_id === filtro;
}

// Integra l'indice documentale solo per il nome della cartella o un protocollo esatto.
// I filtri avanzati (es. importo:...) restano di competenza dell'indice.
export function trovaProtocollo(testo: string, etichetta?: string | null, nome?: string | null) {
  const chiave = testo.trim().toLocaleLowerCase("it");
  if (!chiave || !etichetta || !/^[\p{L}\p{N} .'-]+$/u.test(chiave)) return false;
  return etichetta.toLocaleLowerCase("it") === chiave.replaceAll(" ", "") ||
    (chiave.length >= 2 && !!nome?.toLocaleLowerCase("it").includes(chiave));
}
