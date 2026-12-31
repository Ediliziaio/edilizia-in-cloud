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
  // Le guide nate dalle domande all’assistenza hanno un numero, non un argomento.
  ...Object.fromEntries(["guida-004", "guida-533", "guida-543", "guida-548", "guida-549", "guida-557"].map(id => [id, "inizio" as const])),
  ...Object.fromEntries(["guida-045", "guida-066", "guida-075", "guida-503", "guida-515", "guida-568", "guida-571", "guida-572"].map(id => [id, "clienti" as const])),
  ...Object.fromEntries(["guida-127", "guida-137", "guida-141", "guida-142", "guida-151", "guida-238", "guida-241", "guida-246", "guida-250", "guida-254", "guida-261", "guida-452", "guida-485", "guida-537", "guida-551"].map(id => [id, "cantieri" as const])),
  ...Object.fromEntries(["guida-370", "guida-372", "guida-384", "guida-392", "guida-406", "guida-417", "guida-448", "guida-449", "guida-450", "guida-453"].map(id => [id, "fatture" as const])),
  ...Object.fromEntries(["guida-169", "guida-175", "guida-197", "guida-223", "guida-224", "guida-226", "guida-244"].map(id => [id, "merce" as const])),
  ...Object.fromEntries(["guida-486", "guida-534", "guida-539", "guida-542"].map(id => [id, "persone" as const])),
};

export function guideDiTuttiIGiorni<T extends { id: string }>(guide: T[]) {
  return CATEGORIE.map(c => ({ ...c, guide: guide.filter(g => ALTROVE[g.id] ? ALTROVE[g.id] === c.id : (c.prefissi as readonly string[]).includes(g.id.split("-")[0])) }))
    .filter(c => c.guide.length > 0);
}
