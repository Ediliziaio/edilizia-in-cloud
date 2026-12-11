import { z } from "zod";

// Invalid/missing payloads are read errors, never authoritative zero totals.
const amount = z.number().finite();
const count = z.number().int().nonnegative();
const timestamp = z.string().nullable();
export const adminMoneySchema = z.object({
  mrr_incassato: amount, aziende_paganti: count, a_listino_non_fatturato: amount,
  aziende_comped: count, insoluti_n: count, insoluti_totale: amount,
  tool_a_costo_mese: amount, calcolato_il: timestamp,
});
export const adminCompaniesSchema = z.array(z.object({
  id: z.string(), nome: z.string(), stato: z.string(), piano: z.string().nullable(),
  stripe: z.string().nullable(), creata_il: timestamp, ultimo_accesso: timestamp,
  utenti_totali: count, utenti_attivi_7g: count, ordini_30g: count, preventivi_30g: count,
  salute: amount.nullable(), insoluto: z.boolean(), mrr_listino: amount, mrr_incassato: amount,
}));
export const adminOutreachSchema = z.object({
  whatsapp: z.object({ campagne_in_corso: count, in_coda: count, inviati_oggi: count,
    risposte_oggi: count, risposte_totali: count, numeri_connessi: count, numeri_totali: count }),
  email: z.object({ sequenze_attive: count, in_coda: count, inviati_oggi: count,
    inviati_7g: count, risposte_7g: count, caselle_attive: count, caselle_in_errore: count, caselle_totali: count }),
  calcolato_il: timestamp,
});
export const adminBriefingSchema = z.object({
  giorno: z.string(), tutto_a_posto: z.boolean(), calcolato_il: timestamp,
  voci: z.array(z.object({ urgenza: count, tipo: z.string(), titolo: z.string(),
    dettaglio: z.string().nullable(), dove: z.string().regex(/^\/admin(?:[/?#]|$)/) })),
}).refine(value => value.tutto_a_posto === (value.voci.length === 0));
export type AdminMoney = z.infer<typeof adminMoneySchema>;
export type AdminCompany = z.infer<typeof adminCompaniesSchema>[number];
export type AdminOutreach = z.infer<typeof adminOutreachSchema>;

export type AdminOperationalPriority = z.infer<typeof adminBriefingSchema>["voci"][number];
