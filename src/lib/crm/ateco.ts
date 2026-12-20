/** I codici ATECO più presenti nella rubrica, in parole. Gli altri restano col codice. */
const NOMI: Record<string, string> = {
  "16.23.20": "Serramenti e carpenteria in legno",
  "20.30.00": "Pitture e vernici",
  "22.21.00": "Profili e lastre in plastica",
  "23.12.00": "Lavorazione del vetro",
  "23.61.00": "Prodotti in calcestruzzo",
  "23.63.00": "Calcestruzzo pronto",
  "23.70.00": "Lavorazione della pietra",
  "25.11.00": "Strutture metalliche",
  "41.10.00": "Sviluppo immobiliare",
  "41.20.00": "Costruzione di edifici",
  "42.11.00": "Strade",
  "42.21.00": "Reti idriche e fognature",
  "43.11.00": "Demolizioni",
  "43.12.00": "Scavi e preparazione cantiere",
  "43.21.00": "Impianti elettrici",
  "43.22.01": "Impianti idraulici e di climatizzazione",
  "43.29.01": "Ascensori e scale mobili",
  "43.29.09": "Altri impianti e installazioni",
  "43.31.00": "Intonacatura",
  "43.32.00": "Posa di infissi e arredi",
  "43.33.00": "Pavimenti e rivestimenti",
  "43.34.00": "Tinteggiatura e vetri",
  "43.91.00": "Coperture",
  "43.99.09": "Altri lavori specializzati",
};

export const nomeAteco = (codice: string) => NOMI[codice] ?? `ATECO ${codice}`;
