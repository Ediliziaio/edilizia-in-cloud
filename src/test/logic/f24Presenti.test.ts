import { describe, expect, it } from "vitest";
import { f24DaCorreggere, f24Pagato, f24SoloArchivio, type F24Presente } from "@/lib/paghe/f24Presenti";
import type { LetturaF24, RigaF24 } from "@/lib/paghe/lettoreBustePaga";

type Tributo = [sezione: "erario" | "inps", codice: string, causale?: string];
const PAGHE: Tributo[] = [["erario", "1001"], ["inps", "5100", "DM10"]];
const IVA: Tributo[] = [["erario", "6009"]];
const riga = ([sezione, codice, causale]: Tributo) => ({ sezione, codice, causale: causale ?? null });

const nuovo = (tributi: Tributo[], saldo: number, dataVersamento: string | null = "2026-10-16") => ({
  righe: tributi.map((t): RigaF24 => ({ ...riga(t), ente: null, rateazione: null, mese: 9, anno: 2026, debito: 1, credito: 0, pagina: 0 })),
  codiceFiscale: null, dataVersamento, mese: 9, anno: 2026, totaleDebiti: saldo + 100, totaleCrediti: 100, saldoFinale: saldo, quadra: true, avvisi: [],
}) as LetturaF24;
const presente = (id: string, tributi: Tributo[], saldo: number, extra: Partial<F24Presente> = {}): F24Presente =>
  ({ id, anno: 2026, mese: 9, saldo, data_versamento: "2026-10-16", scadenza: { status: "da_pagare" }, righe: tributi.map(riga), ...extra });
const quali = (n: LetturaF24, presenti: F24Presente[]) => f24DaCorreggere(n, 2026, 9, presenti).map((f) => f.id);

describe("F24 che ne corregge uno già caricato", () => {
  it("stessi tributi con un altro importo: si chiede", () => {
    expect(quali(nuovo(PAGHE, 520), [presente("a", PAGHE, 500)])).toEqual(["a"]);
  });
  it("lo stesso identico F24 non fa domande: ci pensa il database", () => {
    expect(quali(nuovo(PAGHE, 500), [presente("a", PAGHE, 500), presente("b", PAGHE, 700)])).toEqual([]);
  });
  it("stesso importo ma data diversa, o non letta: si chiede", () => {
    expect(quali(nuovo(PAGHE, 500, "2026-10-20"), [presente("a", PAGHE, 500)])).toEqual(["a"]);
    expect(quali(nuovo(PAGHE, 500, null), [presente("a", PAGHE, 500)])).toEqual(["a"]);
  });
  it("l'IVA accanto alle paghe è un altro versamento", () => {
    expect(quali(nuovo(IVA, 900), [presente("a", PAGHE, 500)])).toEqual([]);
    expect(quali(nuovo([...PAGHE, ...IVA], 900), [presente("a", PAGHE, 500), presente("b", IVA, 400)])).toEqual(["a", "b"]);
  });
  it("CXX e C10 sono la stessa contribuzione", () => {
    expect(quali(nuovo([["inps", "5100", "C10"]], 90), [presente("a", [["inps", "5100", "CXX"]], 80)])).toEqual(["a"]);
  });
  it("un altro mese o un altro anno non c'entrano", () => {
    expect(quali(nuovo(PAGHE, 520), [presente("a", PAGHE, 500, { mese: 8 }), presente("b", PAGHE, 500, { anno: 2025 })])).toEqual([]);
  });
  it("quello già pagato si riconosce, anche solo in parte", () => {
    const con = (status: string | null) => presente("a", PAGHE, 500, { scadenza: status ? { status } : null });
    expect(["pagata", "parziale", "da_pagare", "annullata", null].map((s) => f24Pagato(con(s)))).toEqual([true, true, false, false, false]);
  });
});

describe("F24 rimasto solo in archivio", () => {
  const letto = { righe: [] as unknown[] };
  it("tolto: chi e quando", () => {
    expect(f24SoloArchivio({ f24: letto, f24_tolto: { da: "u", nome: "Persona Prova", il: "2026-10-05T09:00:00Z" } })).toEqual({ tolto: { nome: "Persona Prova", il: "2026-10-05T09:00:00Z" } });
    expect(f24SoloArchivio({ f24: letto, f24_tolto: { nome: null, il: "2026-10-05T09:00:00Z" } })).toEqual({ tolto: { nome: null, il: "2026-10-05T09:00:00Z" } });
  });
  it("tornato a vedersi quando è stato tolto quello che lo aveva sostituito", () => {
    expect(f24SoloArchivio({ f24: letto })).toEqual({ tolto: null });
  });
  it("registrato di nuovo, mai letto o senza dati: niente da dire", () => {
    for (const dati of [{ f24: letto, f24_versamento_id: "v" }, { f24: letto, f24_versamento_id: "v", f24_tolto: { il: "2026-10-05" } }, {}, { f24: null }, null, undefined])
      expect(f24SoloArchivio(dati)).toBeNull();
  });
});
