export const metriche = ["raggiunti", "risposte", "interessati", "appuntamenti", "vinti", "reclami", "rimbalzi", "disiscritti"] as const;
export type Esiti = Record<typeof metriche[number], number>;

// Non inoltrare testo libero, identificativi, dettagli di coda o dati personali al modello.
export function datiAnalisi(input: unknown): Esiti | null {
  if (!input || typeof input !== "object") return null;
  const dati = {} as Esiti;
  for (const k of metriche) {
    const n = (input as Record<string, unknown>)[k];
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > 100_000_000) return null;
    dati[k] = n;
  }
  if (metriche.some(k => dati[k] > dati.raggiunti) || dati.interessati > dati.risposte) return null;
  return dati;
}

export function priorita(d: Esiti) {
  if (d.reclami) return "Verifica prima i reclami e la provenienza della lista. Evita aumenti di volume.";
  if (!d.raggiunti) return "Nessun invio associato a un contatto nel periodo.";
  if (d.rimbalzi / d.raggiunti > 0.03) return "Verifica gli indirizzi rimbalzati prima di estendere la campagna.";
  if (d.raggiunti < 100) return "Campione ridotto. Evita di scegliere una variante vincente su questi dati.";
  if (!d.interessati) return "Prova una proposta più specifica per il segmento e misura le risposte interessate.";
  if (!d.appuntamenti) return "Prova un invito alla demo più semplice e misura gli appuntamenti per contatto.";
  if (!d.vinti) return "Verifica nel CRM gli esiti delle demo e il seguito commerciale.";
  return "Confronta le opportunità vinte per 100 contatti tra campagne con pubblico e durata simili.";
}
