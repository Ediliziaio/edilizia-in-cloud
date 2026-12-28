/** I lavori di tutti i giorni, divisi per argomento. L'argomento si legge dall'inizio del codice della guida. */
export const CATEGORIE = [
  { id: "inizio", titolo: "Per cominciare", testo: "Come funziona il gestionale, dal primo cliente alla fattura.", prefissi: ["come"] },
  { id: "clienti", titolo: "Clienti e preventivi", testo: "Inserire un cliente, seguire una trattativa, fare e far firmare un preventivo.", prefissi: ["cli", "VEN"] },
  { id: "cantieri", titolo: "Cantieri e commesse", testo: "Aprire la commessa, mandare la squadra, rapportini, foto, SAL, varianti e mezzi.", prefissi: ["comm", "cant", "CAN", "mezzi"] },
  { id: "fatture", titolo: "Fatture e pagamenti", testo: "Creare e correggere fatture, registrare incassi, banca, spese e previsione di cassa.", prefissi: ["fatt", "scad", "banca", "cassa", "costi", "note"] },
  { id: "merce", titolo: "Acquisti e magazzino", testo: "Ordini ai fornitori, bolle, carico, scarico e inventario.", prefissi: ["acq", "mag"] },
  { id: "persone", titolo: "Persone e accessi", testo: "Ferie e presenze, nuovi utenti e permessi.", prefissi: ["pers", "acc"] },
] as const;

export function guideDiTuttiIGiorni<T extends { id: string }>(guide: T[]) {
  return CATEGORIE.map(c => ({ ...c, guide: guide.filter(g => (c.prefissi as readonly string[]).includes(g.id.split("-")[0])) }))
    .filter(c => c.guide.length > 0);
}
