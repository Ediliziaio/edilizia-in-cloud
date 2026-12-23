/**
 * «Il programma» dell'Operativo (23/12/2026). Un cantiere aperto compariva solo il primo giorno
 * della finestra: gli altri giorni sembravano liberi anche con le squadre al lavoro.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { caricoPerGiorno, giorniDelProgramma, gruppiDelProgramma } from "@/lib/regia/programma";
import { leggiFonteAgenda, type EventoAgenda } from "@/lib/regia/agendaOperativa";

const righe = vi.hoisted(() => ({ orders: [] as Record<string, unknown>[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "or", "in", "not", "gte", "lte", "order", "limit", "range", "setHeader", "abortSignal"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => ok({ data: tabella === "orders" ? righe.orders : [], error: null });
  return q;
} } }));

const lavoro = (id: string, giorno: string, fino?: string, iniziato = false): EventoAgenda =>
  ({ id: `lavoro-${id}`, tipo: "lavoro", giorno, fino, iniziato, cosa: iniziato ? "Lavori in corso" : "Inizio lavori", riferimento: id, cliente: null, orderId: id });
const consegna = (id: string, giorno: string): EventoAgenda => ({ id: `oda-${id}`, tipo: "merce", giorno, cosa: "Arrivo merce", riferimento: id, cliente: null });

const SETTIMANA = giorniDelProgramma("2026-12-23", 7);

describe("i giorni del programma", () => {
  it("sette giorni di fila, anche a cavallo dell'anno", () => {
    expect(giorniDelProgramma("2026-12-29", 5)).toEqual(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("un cantiere impegna tutti i giorni fino alla fine, una consegna solo il suo", () => {
    const carico = caricoPerGiorno([lavoro("A", "2026-12-23", "2026-12-26", true), consegna("O1", "2026-12-24")], SETTIMANA);
    expect(carico.map((g) => [g.lavoro, g.merce, g.totale])).toEqual([[1, 0, 1], [1, 1, 2], [1, 0, 1], [1, 0, 1], [0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  });

  it("la settimana mette prima i cantieri già aperti, poi i giorni in cui comincia qualcosa", () => {
    const eventi = [lavoro("A", "2026-12-23", "2026-12-26", true), lavoro("B", "2026-12-24", "2026-12-30"), consegna("O1", "2026-12-24")];
    expect(gruppiDelProgramma(eventi, SETTIMANA, null).map((g) => [g.chiave, g.eventi.map((e) => e.riferimento)]))
      .toEqual([["in-corso", ["A"]], ["2026-12-24", ["B", "O1"]]]);
  });

  it("nella settimana dopo un cantiere non ancora finito è già aperto", () => {
    const dopo = giorniDelProgramma("2026-12-30", 7);
    expect(gruppiDelProgramma([lavoro("B", "2026-12-24", "2026-12-30"), lavoro("C", "2026-12-23", "2026-12-26", true)], dopo, null))
      .toMatchObject([{ chiave: "in-corso", eventi: [{ riferimento: "B" }] }]);
  });

  it("scegliendo un giorno si vede tutto quello che lo impegna, tante righe quante ne conta la colonna", () => {
    const eventi = [lavoro("A", "2026-12-23", "2026-12-26", true), consegna("O1", "2026-12-24"), lavoro("B", "2026-12-25")];
    const [gruppo, ...altri] = gruppiDelProgramma(eventi, SETTIMANA, "2026-12-24");
    expect(altri).toEqual([]);
    expect(gruppo).toMatchObject({ chiave: "2026-12-24", eventi: [{ riferimento: "A" }, { riferimento: "O1" }] });
    expect(caricoPerGiorno(eventi, SETTIMANA)[1].totale).toBe(gruppo.eventi.length);
  });
});

describe("la lettura dell'agenda", () => {
  beforeEach(() => { righe.orders = []; });
  const leggi = async () => (await leggiFonteAgenda("azienda", "2026-12-23", "2027-01-05", "lavoro", false)).eventi;

  it("porta la fine dei lavori, anche oltre la finestra, e dice se il cantiere è già aperto", async () => {
    righe.orders = [{ id: "a", order_code: "A", description: "Rifacimento tetto", work_start_date: "2026-12-10", work_end_date: "2027-01-15" }];
    expect(await leggi()).toMatchObject([{ giorno: "2026-12-23", fino: "2027-01-15", iniziato: true, cosa: "Lavori in corso", riferimento: "A", descrizione: "Rifacimento tetto" }]);
  });

  it("senza una fine il lavoro occupa solo il giorno d'inizio", async () => {
    righe.orders = [{ id: "a", order_code: "A", work_start_date: "2026-12-24", work_end_date: null }];
    const [evento] = await leggi();
    expect(evento).toMatchObject({ giorno: "2026-12-24", cosa: "Inizio lavori" });
    expect(evento.fino ?? null).toBeNull();
    expect(evento.iniziato ?? false).toBe(false);
  });
});
