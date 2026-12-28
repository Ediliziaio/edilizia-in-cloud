/**
 * I giorni in cui una persona lavora per l'azienda. Fuori di lì un giorno senza timbrature
 * non è da controllare: prima dell'assunzione non c'era, dopo la fine non c'è più.
 */
export interface PeriodoRapporto {
  dal: string | null;
  al: string | null;
}

export function periodoRapporto(p: { data_assunzione?: string | null; data_cessazione?: string | null; created_at?: string | null }): PeriodoRapporto {
  // Senza data di assunzione conta il giorno (italiano) in cui è nata la scheda.
  const nata = p.created_at ? new Date(p.created_at).toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }) : null;
  return { dal: p.data_assunzione || nata, al: p.data_cessazione || null };
}

/** Un giorno senza timbrature fuori dal rapporto resta bianco, come un giorno che non riguarda la persona. */
export function fuoriDalRapporto<G extends { data: string; stato: string }>(giorni: G[], periodo: PeriodoRapporto | undefined): G[] {
  if (!periodo) return giorni;
  return giorni.map((g) =>
    g.stato === "non_timbrato" && ((periodo.dal && g.data < periodo.dal) || (periodo.al && g.data > periodo.al)) ? { ...g, stato: "" } : g,
  );
}

/** Cessato: non più attivo, o con la fine del rapporto già passata. */
export function eCessato(p: { attivo?: boolean | null; data_cessazione?: string | null }, oggi: string): boolean {
  return p.attivo === false || (!!p.data_cessazione && p.data_cessazione < oggi);
}

/** Le assenze approvate o in attesa che cadono, anche in parte, dopo la fine del rapporto. */
export function assenzeDopoLaFine<R extends { stato: string; data_inizio: string | null; data_fine: string | null }>(richieste: R[], fine: string | null | undefined): R[] {
  if (!fine) return [];
  return richieste.filter((r) => (r.stato === "approvata" || r.stato === "in_attesa") && (r.data_fine || r.data_inizio || "") > fine);
}
