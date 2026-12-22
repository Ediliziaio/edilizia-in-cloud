/**
 * Quante email può spedire oggi il pool, con le stesse regole del dispatcher
 * (_shared/outreach-dispatch-logic): tetto della casella secondo il warm-up,
 * tetto del dominio, brand in pausa fermi. Oggi, Prontezza e Deliverability
 * facevano ognuna il proprio conto e davano tre numeri diversi.
 */
export interface CasellaCapacita {
  status: string;
  daily_cap_target: number;
  warmup_day: number;
  warmup_base?: number | null;
  warmup_step?: number | null;
  daily_sent?: number | null;
  daily_sent_date?: string | null;
  connection_status?: string | null;
  sending_domain_id?: string | null;
  brand_id?: string | null;
}

/** Tetto di oggi della casella: min(tetto, base + giorno × passo). */
export function tettoOggi(c: Pick<CasellaCapacita, "daily_cap_target" | "warmup_day" | "warmup_base" | "warmup_step">): number {
  return Math.max(0, Math.min(c.daily_cap_target, (c.warmup_base ?? 5) + c.warmup_day * (c.warmup_step ?? 5)));
}

/** yyyy-mm-dd di oggi a Roma, il calendario su cui il dispatcher azzera i contatori. */
export function giornoRoma(d: Date = new Date()): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
}

/** Il contatore vale solo se è di oggi: una casella ferma tiene quello dell'ultimo giorno in cui ha spedito. */
export function inviateOggi(c: Pick<CasellaCapacita, "daily_sent" | "daily_sent_date">, oggi = giornoRoma()): number {
  return c.daily_sent_date === oggi ? Math.max(0, c.daily_sent ?? 0) : 0;
}

export function casellaInServizio(c: Pick<CasellaCapacita, "status" | "connection_status">): boolean {
  return (c.status === "active" || c.status === "warming") && c.connection_status !== "error";
}

/** Capacità del giorno: caselle in servizio, ognuna entro il proprio tetto e tutte entro quello del dominio. */
export function capacitaPool(
  caselle: CasellaCapacita[],
  domini: Array<{ id: string; daily_cap: number | null }>,
  brandFermi: ReadonlySet<string> = new Set(),
  tetto: (c: CasellaCapacita) => number = tettoOggi,
): number {
  const tettoDominio = new Map(domini.map((d) => [d.id, d.daily_cap]));
  const perDominio = new Map<string, number>();
  let senzaDominio = 0;
  for (const c of caselle) {
    if (!casellaInServizio(c) || (c.brand_id && brandFermi.has(c.brand_id))) continue;
    const t = tetto(c);
    if (c.sending_domain_id) perDominio.set(c.sending_domain_id, (perDominio.get(c.sending_domain_id) ?? 0) + t);
    else senzaDominio += t;
  }
  let totale = senzaDominio;
  for (const [id, somma] of perDominio) {
    const tetto = tettoDominio.get(id);
    totale += tetto && tetto > 0 ? Math.min(somma, tetto) : somma;
  }
  return totale;
}

/**
 * Capacità a warm-up finito: ogni casella al suo tetto pieno, ma sempre entro il
 * tetto del dominio. Senza il secondo limite il riquadro del riscaldamento diceva
 * 4.350 al giorno su un pool che ne può spedire 3.570 (17/12/2026): tre caselle
 * da 50 su un dominio da 120 non fanno 150.
 */
export function capacitaARegime(
  caselle: CasellaCapacita[],
  domini: Array<{ id: string; daily_cap: number | null }>,
  brandFermi: ReadonlySet<string> = new Set(),
): number {
  return capacitaPool(caselle, domini, brandFermi, (c) => Math.max(0, c.daily_cap_target));
}

/**
 * Cosa serve per arrivare a `obiettivo` invii al giorno a regime. Aggiungere
 * caselle a un dominio già al suo tetto non aggiunge niente: il conto si fa in
 * domini nuovi (col tetto medio dei domini che ci sono) e caselle per dominio.
 */
export function pianoPerObiettivo(
  aRegime: number, obiettivo: number,
  domini: Array<{ daily_cap: number | null }>, tettoMedioCasella: number,
): { coperto: true } | { coperto: false; mancano: number; dominiNuovi: number; casellePerDominio: number; tettoDominio: number } {
  if (obiettivo <= aRegime) return { coperto: true };
  const tetti = domini.map((d) => d.daily_cap ?? 0).filter((t) => t > 0);
  const tettoDominio = tetti.length ? Math.round(tetti.reduce((a, b) => a + b, 0) / tetti.length) : 120;
  const perCasella = Math.max(1, Math.round(tettoMedioCasella) || 40);
  const mancano = obiettivo - aRegime;
  return {
    coperto: false,
    mancano,
    dominiNuovi: Math.ceil(mancano / tettoDominio),
    casellePerDominio: Math.max(1, Math.ceil(tettoDominio / perCasella)),
    tettoDominio,
  };
}

/** La casella ha finito la salita: il tetto di oggi è già quello pieno. Lo stato resta «warming» (il motore non lo cambia). */
export function casellaARegime(c: Pick<CasellaCapacita, "daily_cap_target" | "warmup_day" | "warmup_base" | "warmup_step">): boolean {
  return tettoOggi(c) >= c.daily_cap_target;
}

/** Punti di autenticazione (su 45): SPF 15, DKIM 20, DMARC 10, in media sui domini che spediscono. */
export function punteggioDns(domini: Array<{ spf_verified: boolean; dkim_verified: boolean; dmarc_verified: boolean }>): number {
  if (domini.length === 0) return 0;
  const punti = domini.reduce((s, d) => s + (d.spf_verified ? 15 : 0) + (d.dkim_verified ? 20 : 0) + (d.dmarc_verified ? 10 : 0), 0);
  // Mai 45 se a un dominio manca qualcosa: l'arrotondamento lo nasconderebbe.
  return Math.floor(punti / domini.length);
}

/** Ordine degli elenchi: prima le bozze ancora vuote, poi le più popolate, le riprese in fondo. */
export function ordinaSequenze<T extends { id: string }>(
  sequenze: T[], iscritti: ReadonlyMap<string, number>, riprese: ReadonlySet<string>,
): T[] {
  const gruppo = (s: T) => (riprese.has(s.id) ? 2 : (iscritti.get(s.id) ?? 0) === 0 ? 0 : 1);
  return [...sequenze].sort((a, b) => gruppo(a) - gruppo(b) || (iscritti.get(b.id) ?? 0) - (iscritti.get(a.id) ?? 0));
}
