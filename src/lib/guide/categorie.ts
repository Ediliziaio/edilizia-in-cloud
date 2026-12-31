/** I lavori di tutti i giorni, divisi per argomento. L'argomento si legge dall'inizio del codice della guida. */
export const CATEGORIE = [
  { id: "inizio", titolo: "Per cominciare", testo: "Come funziona il gestionale, dal primo cliente alla fattura.", prefissi: ["come"] },
  { id: "clienti", titolo: "Clienti e preventivi", testo: "Inserire un cliente, seguire una trattativa, fare e far firmare un preventivo.", prefissi: ["cli", "VEN", "prev", "finanz", "mkt", "plan"] },
  { id: "cantieri", titolo: "Cantieri e commesse", testo: "Aprire la commessa, mandare la squadra, rapportini, foto, SAL, varianti, mezzi e interventi dopo i lavori.", prefissi: ["comm", "cant", "CAN", "mezzi", "ass"] },
  { id: "fatture", titolo: "Fatture e pagamenti", testo: "Creare e correggere fatture, registrare incassi, banca, spese, IVA e commercialista.", prefissi: ["fatt", "scad", "banca", "cassa", "costi", "note", "iva", "com", "cont"] },
  { id: "merce", titolo: "Acquisti e magazzino", testo: "Ordini ai fornitori, bolle, carico, scarico e inventario.", prefissi: ["acq", "mag", "ordini", "fornitore"] },
  { id: "persone", titolo: "Persone, accessi e scadenze", testo: "Ferie, utenti e permessi, cose da fare e documenti dell’azienda.", prefissi: ["pers", "acc", "att", "doc", "sede"] },
] as const;

/** Guide che per il codice starebbero in un argomento ma parlano di un altro. */
const ALTROVE: Record<string, (typeof CATEGORIE)[number]["id"]> = {
  "costi-computo-prezzo-subappaltatore": "clienti",
};

export function guideDiTuttiIGiorni<T extends { id: string }>(guide: T[]) {
  return CATEGORIE.map(c => ({ ...c, guide: guide.filter(g => ALTROVE[g.id] ? ALTROVE[g.id] === c.id : (c.prefissi as readonly string[]).includes(g.id.split("-")[0])) }))
    .filter(c => c.guide.length > 0);
}
