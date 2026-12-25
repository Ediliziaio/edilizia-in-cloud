/**
 * Risposte finte costruite sulle domande vere del modulo: solo così la prova dice se
 * la mappatura dei campi è giusta, e non soltanto se la coda scorre.
 */
export interface DomandaModulo {
  key?: string;
  label?: string;
  type?: string;
  options?: Array<{ key?: string; value?: string }>;
}

export const LEAD_DI_PROVA_BASE: Record<string, string> = {
  full_name: "Mario Rossi (TEST)",
  email: "mario.test@example.com",
  phone_number: "+39 333 0000000",
  city: "Milano",
};

const PER_TIPO: Record<string, string> = {
  FULL_NAME: LEAD_DI_PROVA_BASE.full_name,
  FIRST_NAME: "Mario",
  LAST_NAME: "Rossi (TEST)",
  EMAIL: LEAD_DI_PROVA_BASE.email,
  WORK_EMAIL: LEAD_DI_PROVA_BASE.email,
  PHONE: LEAD_DI_PROVA_BASE.phone_number,
  WORK_PHONE_NUMBER: LEAD_DI_PROVA_BASE.phone_number,
  CITY: LEAD_DI_PROVA_BASE.city,
  PROVINCE: "MI",
  STATE: "MI",
  ZIP: "20121",
  POST_CODE: "20121",
  STREET_ADDRESS: "Via di Prova 1",
  COMPANY_NAME: "Azienda di prova",
  DATE_OF_BIRTH: "01/01/1980",
};

/** Le domande scritte a mano («Numero di telefono», «Nome e cognome») arrivano come CUSTOM: si guarda il testo. */
function perTesto(testo: string): string | null {
  const s = testo.toLowerCase();
  if (/mail/.test(s)) return PER_TIPO.EMAIL;
  if (/telefono|cellulare|phone|whatsapp/.test(s)) return PER_TIPO.PHONE;
  if (/nome.*cognome|cognome.*nome|nominativo|full.?name/.test(s)) return PER_TIPO.FULL_NAME;
  if (/cognome/.test(s)) return PER_TIPO.LAST_NAME;
  if (/^(il tuo )?nome\b/.test(s)) return PER_TIPO.FIRST_NAME;
  if (/citt[aà]|comune/.test(s)) return PER_TIPO.CITY;
  return null;
}

export function risposteDiProva(domande: DomandaModulo[] | undefined): Record<string, string> {
  const risposte: Record<string, string> = {};
  for (const d of domande ?? []) {
    if (!d.key) continue;
    const scelta = d.options?.[0];
    risposte[d.key] =
      PER_TIPO[String(d.type ?? "").toUpperCase()] ??
      (scelta ? String(scelta.value ?? scelta.key ?? "") : null) ??
      perTesto(`${d.label ?? ""}`) ?? perTesto(d.key) ??
      "Risposta di prova";
  }
  return Object.keys(risposte).length > 0 ? risposte : LEAD_DI_PROVA_BASE;
}

/** Quanto si aspetta prima di dire che qualcosa non va: la coda gira ogni due minuti. */
export const ATTESA_MASSIMA_MS = 5 * 60_000;

export interface ProvaInviata { leadId: string; modulo: string; inviataIl: number }

export type EsitoProva =
  | { stato: "attesa" }
  | { stato: "arrivato"; contattoId: string; opportunitaId: string | null; opportunitaMancata: boolean }
  | { stato: "scartato" }
  | { stato: "problema" };

/** L'evento va letto PRIMA del registro: il registro si scrive prima di chiudere l'evento. */
export function leggiEsitoProva(
  evento: { status: string | null; fail_count: number | null } | null,
  registro: { entity_id: string | null; metadata: unknown } | null,
): EsitoProva {
  if (registro?.entity_id) {
    const m = (registro.metadata ?? {}) as { opportunity_id?: string | null; opportunity_error?: string | null };
    return { stato: "arrivato", contattoId: registro.entity_id, opportunitaId: m.opportunity_id ?? null, opportunitaMancata: !!m.opportunity_error };
  }
  if (evento?.status === "processed") return { stato: "scartato" };
  if (evento?.status === "failed" || (evento?.fail_count ?? 0) > 0) return { stato: "problema" };
  return { stato: "attesa" };
}

export function attesaFinita(prova: ProvaInviata): boolean {
  return Date.now() - prova.inviataIl > ATTESA_MASSIMA_MS;
}

/** Ogni quanto ricontrollare: si smette appena c'è una risposta o l'attesa è finita. */
export function ogniQuanto(prova: ProvaInviata | null, stato: string | undefined): number | false {
  return prova && (stato === undefined || stato === "attesa") ? 5_000 : false;
}

export function provaAppenaInviata(leadId: unknown, modulo: string): ProvaInviata {
  return { leadId: String(leadId), modulo, inviataIl: Date.now() };
}
