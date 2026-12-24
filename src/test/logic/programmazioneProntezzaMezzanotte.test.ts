/**
 * La prontezza del cantiere legge anche i turni che finiscono a mezzanotte (24/12/2026).
 *
 * Il server salva e restituisce «24:00» (migrazione programmazione_mezzanotte), ma la lettura della prontezza lo rifiutava
 * e con lui tutta la giornata: bastava un turno di notte perché ogni cantiere di quel giorno risultasse «non verificabile».
 */
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/helpers/postgrestFinto")).postgrestFinto.client }));

import { postgrestFinto as db } from "@/test/helpers/postgrestFinto";
import { leggiProntezzaOperativa } from "@/lib/operations/readReadiness";

const id = (n: number) => `d2000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const AZIENDA = id(1), NOTTE = id(20), GIORNO = id(21), G = "2026-12-21";
const intervento = (n: number, orderId: string, inizio: string, fine: string | null) => ({
  id: id(n), tipo: "commessa", orderId, persone: [] as string[], mezzi: [] as string[], capoId: null as string | null, inizio, fine, titolo: `Cantiere ${n}`,
  codice: null as string | null, indirizzo: null as string | null, faseId: null as string | null, note: null as string | null,
});
const leggi = (fine: string | null) => {
  db.funzioni = { programmazione_leggi: { esiste: true, stato: "pubblicata", versione: 3, modificata_dopo: false, completa: true, interventi: [intervento(40, NOTTE, "22:00", fine), intervento(41, GIORNO, "08:00", "17:00")] } };
  return leggiProntezzaOperativa({ companyId: AZIENDA, giorno: G, orderIds: [NOTTE, GIORNO], permessi: { programma: true, risorse: false, mezzi: false, materiali: false }, signal: new AbortController().signal });
};

beforeEach(() => {
  db.azzera();
  db.tabelle.orders = [NOTTE, GIORNO].map((order): Record<string, unknown> => ({ id: order, company_id: AZIENDA, deleted_at: null, order_code: null, description: null, work_lat: null, work_lng: null, work_address: null, indirizzo_lavori: null }));
});

it("un turno 22:00–24:00 non rende illeggibile il programma di quel giorno", async () => {
  const esito = await leggi("24:00");
  expect(esito.programmaConfermato?.interventi.map((i) => [i.inizio, i.fine])).toEqual([["22:00", "24:00"], ["08:00", "17:00"]]);
  for (const ordine of [NOTTE, GIORNO]) expect(esito.byOrder[ordine].fonti.programma.stato).toBe("ready");
});

it.each(["24:30", "25:00", "24:00:01", "8:00"])("un orario impossibile (%s) resta una lettura non valida", async (fine) => {
  const esito = await leggi(fine);
  expect(esito.programmaConfermato).toBeNull();
  expect(esito.byOrder[GIORNO].fonti.programma.stato).toBe("error");
});
