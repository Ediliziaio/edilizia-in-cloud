/**
 * Un archivio che legge solo il server, dopo che la funzione ha deciso chi può vedere il file.
 *
 * `requireAuth` fa passare ogni lettura di file dal token di chi chiama (commercialStorage.ts). È giusto per gli
 * archivi con una regola per gli utenti; tre non ne hanno, di proposito: gli allegati WhatsApp QR Code, i verbali
 * di collaudo e i documenti dei firmatari. Lì ogni lettura rispondeva «Object not found», col file al suo posto
 * (28/12/2026: un PDF arrivato su WhatsApp non si apriva dal gestionale, per nessuna azienda).
 *
 * L'archivio è UNO, scritto nel codice della funzione: mai preso dalla richiesta, o chi chiama leggerebbe i file
 * degli altri. File a parte da commercialStorage.ts apposta: ritoccare quello ripubblica tutte le funzioni.
 */
type Archivi = { from(bucket: string): object };

export function conArchivioDelServer<A extends { storage: Archivi }>(admin: A, server: { storage: Archivi }, archivio: string): A {
  const storage = new Proxy(admin.storage, {
    get(target, key, receiver) {
      if (key === "from") return (bucket: string) => (bucket === archivio ? server.storage : target).from(bucket);
      const valore = Reflect.get(target, key, receiver);
      return typeof valore === "function" ? valore.bind(target) : valore;
    },
  });
  return new Proxy(admin, {
    get(target, key, receiver) {
      if (key === "storage") return storage;
      const valore = Reflect.get(target, key, receiver);
      return typeof valore === "function" ? valore.bind(target) : valore;
    },
  });
}
