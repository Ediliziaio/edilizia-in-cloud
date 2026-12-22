import { supabase } from "@/integrations/supabase/client";
import { corpoErroreEdge } from "@/lib/fea/erroreEdge";

const MOTIVI = [
  "already", "no_email", "optout", "sintassi", "email_storta", "cliente",
  "cooldown", "pec", "role", "suppressed", "no_mx", "lock", "senza_azienda", "stessa_azienda", "modificati",
] as const;
type Esclusione = `skipped_${(typeof MOTIVI)[number]}`;
export type Report = Partial<Record<Esclusione, number>> & {
  enrolled: number;
  valutati: number;
  altri: boolean;
  lock_negato_per_motivo: Record<string, number>;
};

export function chiaveArruolamento(companyId: string, criteri: Record<string, unknown>): string {
  return `outreach-enroll:${companyId}:${JSON.stringify(criteri)}`;
}

export function cursoreArruolamento(chiave: string): string | null {
  try { return localStorage.getItem(chiave); } catch { return null; }
}

/** Dimentica la posizione salvata: la prossima iscrizione riparte dal primo contatto. */
export function azzeraCursore(chiave: string): void {
  try { localStorage.removeItem(chiave); } catch { /* Senza memoria non c'è niente da dimenticare. */ }
}

const MOTIVO_LOCK: Record<string, string> = {
  brand_non_eleggibile: "non assegnati a questo brand (brand ammessi dell'azienda)",
  lock_altro_brand: "già in lavorazione con un altro brand",
  contatto_gia_in_sequenza_altro_brand: "già in sequenza con un altro brand",
  brand_gia_utilizzato: "già contattati da questo brand in passato",
  suppression_globale: "azienda o dominio in blocklist",
  nessun_contatto_contattabile: "senza contatti contattabili",
  cooldown_attivo: "in pausa di contatto",
  azienda_inesistente: "azienda non riconosciuta",
};

const MOTIVO: Record<Exclude<(typeof MOTIVI)[number], "lock">, string> = {
  already: "già in questa sequenza",
  no_email: "senza email",
  optout: "disiscritti",
  sintassi: "email non valida",
  email_storta: "email scritta male",
  cliente: "già clienti",
  cooldown: "non interessati, da non ricontattare ancora",
  pec: "PEC",
  role: "indirizzi generici (info@…)",
  suppressed: "in blocklist",
  no_mx: "dominio senza posta",
  senza_azienda: "azienda non riconosciuta",
  stessa_azienda: "stessa azienda di un altro iscritto",
  modificati: "cambiati nel frattempo",
};

/** Perché non sono entrati, dal motivo più frequente. */
export function motiviEsclusi(report: Report): { testo: string; n: number }[] {
  const voci: { testo: string; n: number }[] = [];
  for (const m of MOTIVI) {
    const n = report[`skipped_${m}`] ?? 0;
    if (!n) continue;
    if (m !== "lock") { voci.push({ testo: MOTIVO[m], n }); continue; }
    const perMotivo = Object.entries(report.lock_negato_per_motivo);
    if (!perMotivo.length) voci.push({ testo: "impegnati con un altro brand", n });
    for (const [k, quanti] of perMotivo) voci.push({ testo: MOTIVO_LOCK[k] ?? `bloccati (${k})`, n: quanti });
  }
  return voci.sort((a, b) => b.n - a.n);
}

export async function arruolaPagine(
  criteri: Record<string, unknown>,
  options: { chiave?: string; quanti: number; maxGiri?: number; onProgress?: (report: Report) => void },
): Promise<Report> {
  const { chiave, quanti, maxGiri = 60, onProgress } = options;
  const { sequence_id: sequenceRef, ...selezione } = criteri;
  let after = chiave ? cursoreArruolamento(chiave) : null;
  const report: Report = { enrolled: 0, valutati: 0, altri: false, lock_negato_per_motivo: {} };
  for (let giro = 0; giro < maxGiri && report.enrolled < quanti; giro++) {
    // Il backend precedente rifiuta la richiesta prima di iscrivere o attivare
    // una bozza se la UI arriva in produzione prima della nuova funzione.
    const { data, error } = await supabase.functions.invoke("outreach-enroll", {
      body: { ...selezione, sequence_ref: sequenceRef, after, quanti: quanti - report.enrolled },
    });
    if (error || data?.error) {
      // La funzione spiega il motivo nel corpo («Assegna un brand alla sequenza…»);
      // l'errore del client dice solo «non-2xx status code».
      const corpo = error ? await corpoErroreEdge(error) : {};
      const motivo = data?.error ?? corpo.error
        ?? (error && !/non-2xx/i.test(error.message) ? error.message : "Iscrizione non riuscita");
      throw new Error(report.enrolled ? `${motivo} (${report.enrolled} già iscritti prima dell'errore)` : motivo);
    }
    report.enrolled += Number(data?.enrolled ?? 0);
    report.valutati += Number(data?.valutati ?? 0);
    report.altri = data?.altri === true;
    for (const motivo of MOTIVI) {
      const key = `skipped_${motivo}` as const;
      const n = Number(data?.[key] ?? 0);
      if (n) report[key] = (report[key] ?? 0) + n;
    }
    for (const [motivo, count] of Object.entries(data?.lock_negato_per_motivo ?? {})) {
      report.lock_negato_per_motivo[motivo] = (report.lock_negato_per_motivo[motivo] ?? 0) + Number(count);
    }
    const next = typeof data?.next_cursor === "string" ? data.next_cursor : null;
    if (chiave) {
      try {
        if (next) localStorage.setItem(chiave, next);
        else if (!report.altri) localStorage.removeItem(chiave);
      } catch { /* Il cursore in memoria copre il lavoro in corso. */ }
    }
    onProgress?.({ ...report });
    if (!report.altri || !next || next === after) break;
    after = next;
  }
  return report;
}
