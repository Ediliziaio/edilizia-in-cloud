import type { MappaQuantita } from "../../../shared/planimetrie/quantita";

/** Confronta la stessa versione, senza sostituire le misure già usate nei documenti. */
export function verificaArchivio(archivio: MappaQuantita, oggi: MappaQuantita) {
  const chiavi = new Set([...Object.keys(archivio), ...Object.keys(oggi)]);
  return [...chiavi].flatMap(chiave => {
    const prima = archivio[chiave], dopo = oggi[chiave];
    if (prima && dopo && prima.valore === dopo.valore && prima.unita === dopo.unita) return [];
    return [{ chiave, prima, dopo }];
  });
}
