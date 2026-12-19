export type SafetyAlertStatus = "not_detected" | "registered" | "failed";

export interface MaterialeUsato {
  nome: string;
  quantita: number;
  unita: string;
}

export interface DatiEstratti {
  data_lavoro?: string;
  ore_lavorate?: number;
  lavorazione?: string;
  materiali?: MaterialeUsato[];
  team_presenti?: string[];
  note?: string;
  sicurezza_alert?: {
    rilevato: boolean;
    tipo?: "near_miss" | "infortunio" | "dpi_mancante" | "ponteggio_non_a_norma" | "altro" | null;
    descrizione?: string | null;
    gravita?: "bassa" | "media" | "alta" | null;
  };
  incidenti_segnalati?: string[];
  qualita_auto_valutazione?: "ottima" | "buona" | "da_rivedere" | null;
  lingua_originale?: string | null;
}

const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const text = (v: unknown, max = 10000) => typeof v === "string" ? v.trim().slice(0, max) : "";
const choice = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined =>
  typeof v === "string" && allowed.includes(v as T) ? v as T : undefined;

/** L'AI propone testo e quantità, mai identità, ruoli, avanzamenti o approvazioni. */
export function normalizeVoiceProposal(raw: unknown): { trascrizione: string; dati_estratti: DatiEstratti; safety_alert_status?: SafetyAlertStatus } {
  const r = record(raw);
  const d = record(r.dati_estratti);
  const materiali = Array.isArray(d.materiali) ? d.materiali.flatMap(m => {
    if (!m || typeof m !== "object") return [];
    const nome = text(m.nome, 300), q = m.quantita;
    return nome && typeof q === "number" && Number.isFinite(q) && q > 0 && q <= 1000000
      ? [{ nome, quantita: q, unita: text(m.unita, 30) }] : [];
  }).slice(0, 100) : [];
  const ore = d.ore_lavorate;
  // Chi c'era, detto a voce: serve a segnare le presenze della squadra (24/11/2026).
  const team = Array.isArray(d.team_presenti)
    ? d.team_presenti.map(n => text(n, 120)).filter(Boolean).slice(0, 60) : [];
  const safety = record(d.sicurezza_alert);
  const tipo = choice(safety.tipo, ["near_miss", "infortunio", "dpi_mancante", "ponteggio_non_a_norma", "altro"] as const);
  const gravita = choice(safety.gravita, ["bassa", "media", "alta"] as const);
  const descrizione = text(safety.descrizione, 2000);
  const incidenti = Array.isArray(d.incidenti_segnalati)
    ? d.incidenti_segnalati.slice(0, 20).map(v => text(v, 1000)).filter(Boolean) : [];
  const qualita = choice(d.qualita_auto_valutazione, ["ottima", "buona", "da_rivedere"] as const);
  const lingua = choice(d.lingua_originale, ["it", "ro", "sq", "ar", "en", "altro"] as const);
  const safetyStatus = choice(r.safety_alert_status, ["not_detected", "registered", "failed"] as const);
  return { trascrizione: text(r.trascrizione), ...(safetyStatus ? { safety_alert_status: safetyStatus } : {}), dati_estratti: {
    lavorazione: text(d.lavorazione), note: text(d.note), materiali,
    ...(team.length ? { team_presenti: team } : {}),
    ...(typeof ore === "number" && Number.isFinite(ore) && ore >= 0 && ore <= 24 ? { ore_lavorate: ore } : {}),
    ...(typeof safety.rilevato === "boolean" ? { sicurezza_alert: {
      rilevato: safety.rilevato,
      ...(tipo ? { tipo } : {}), ...(gravita ? { gravita } : {}), ...(descrizione ? { descrizione } : {}),
    } } : {}),
    ...(incidenti.length ? { incidenti_segnalati: incidenti } : {}),
    ...(qualita ? { qualita_auto_valutazione: qualita } : {}),
    ...(lingua ? { lingua_originale: lingua } : {}),
  } };
}
