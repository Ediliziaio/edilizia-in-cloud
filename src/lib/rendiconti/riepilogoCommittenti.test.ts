import { describe, expect, it } from "vitest";
import { riepilogoPerCommittente, situazioneFatturazione, totaleRiepilogo, type RigaInput } from "@/lib/rendiconti/riepilogoCommittenti";

let n = 0;
const riga = (o: Partial<RigaInput> = {}): RigaInput => ({
  id: `r${++n}`, order_id: "o1", data: "2026-11-10", stato: "confermato", totale: 100, senza_prezzo: 0,
  sal_id: null, sal_stato: null, commessa_nome: "Cantiere A", commessa_codice: "A1",
  committente_id: "c1", committente_nome: "Rossi", ...o,
});

describe("situazioneFatturazione", () => {
  it("copre ogni caso", () => {
    expect(situazioneFatturazione(riga({ stato: "annullato" }))).toBeNull();
    expect(situazioneFatturazione(riga({ stato: "bozza" }))).toBe("bozza");
    expect(situazioneFatturazione(riga())).toBe("da_sal");
    expect(situazioneFatturazione(riga({ sal_id: "s", sal_stato: "inviato" }))).toBe("nel_sal");
    expect(situazioneFatturazione(riga({ sal_id: "s", sal_stato: "bozza" }))).toBe("nel_sal");
    expect(situazioneFatturazione(riga({ sal_id: "s", sal_stato: "fatturato" }))).toBe("fatturato");
  });
});

describe("riepilogoPerCommittente", () => {
  it("esclude gli annullati e somma per situazione", () => {
    const [c] = riepilogoPerCommittente([
      riga({ stato: "bozza", totale: 10 }),
      riga({ totale: 20 }),
      riga({ sal_id: "s", sal_stato: "approvato", totale: 30 }),
      riga({ sal_id: "s2", sal_stato: "fatturato", totale: 40, data: "2026-11-02" }),
      riga({ stato: "annullato", totale: 999 }),
    ]);
    expect(c.interventi).toBe(4);
    expect(c.totale).toBe(100);
    expect(c.conteggi).toEqual({ bozza: 1, da_sal: 1, nel_sal: 1, fatturato: 1 });
    expect(c.daFatturare).toBe(60);
    expect(c.fatturato).toBe(40);
    expect(c.percFatturata).toBe(40);
    expect(c.primaData).toBe("2026-11-02");
    expect(c.ultimaData).toBe("2026-11-10");
  });

  it("raggruppa per committente e commessa, senza committente a parte", () => {
    const r = riepilogoPerCommittente([
      riga({ order_id: "o1", totale: 50 }),
      riga({ order_id: "o2", commessa_nome: "B", totale: 70, senza_prezzo: 2 }),
      riga({ committente_id: null, committente_nome: "", totale: 5 }),
    ]);
    expect(r).toHaveLength(2);
    const rossi = r.find((x) => x.committenteId === "c1")!;
    expect(rossi.commesse.map((c) => c.orderId)).toEqual(["o2", "o1"]);
    expect(rossi.senzaPrezzo).toBe(2);
    expect(r.find((x) => x.committenteId === null)!.nome).toBe("Senza committente");
  });

  it("un committente senza scheda ma con un nome resta col suo nome e la chiave dell'elenco", () => {
    const r = riepilogoPerCommittente([
      riga({ committente_id: null, committente_nome: "Edil Po", totale: 5 }),
      riga({ committente_id: null, committente_nome: "Senza committente", totale: 3 }),
    ]);
    expect(r.map((x) => x.chiave).sort()).toEqual(["nome:Edil Po", "nome:Senza committente"]);
  });

  it("ordina per da fatturare decrescente", () => {
    const r = riepilogoPerCommittente([
      riga({ committente_id: "a", committente_nome: "A", totale: 10 }),
      riga({ committente_id: "b", committente_nome: "B", totale: 90 }),
      riga({ committente_id: "c", committente_nome: "C", totale: 500, sal_id: "s", sal_stato: "fatturato" }),
    ]);
    expect(r.map((x) => x.committenteId)).toEqual(["b", "a", "c"]);
    expect(totaleRiepilogo(r).totale).toBe(600);
    expect(totaleRiepilogo(r).percFatturata).toBe(83);
  });
});

describe("filtro dell'elenco dal riepilogo", () => {
  it("«da fatturare» e «validi» contano le stesse righe del riepilogo", async () => {
    const { rispettaFatturazione } = await import("./riepilogoCommittenti");
    type Stato = Pick<RigaInput, "stato" | "sal_id" | "sal_stato">;
    const annullato: Stato = { stato: "annullato", sal_id: null, sal_stato: null };
    const bozza: Stato = { stato: "bozza", sal_id: null, sal_stato: null };
    const fatt: Stato = { stato: "confermato", sal_id: "s", sal_stato: "fatturato" };
    expect(rispettaFatturazione(annullato, "validi")).toBe(false);
    expect(rispettaFatturazione(bozza, "da_fatturare")).toBe(true);
    expect(rispettaFatturazione(fatt, "da_fatturare")).toBe(false);
    expect(rispettaFatturazione(fatt, "fatturato")).toBe(true);
  });

  it("la percentuale non arriva a 100 finché resta qualcosa da fatturare", () => {
    const r = riepilogoPerCommittente([
      riga({ totale: 996, sal_id: "s", sal_stato: "fatturato", stato: "confermato" }),
      riga({ totale: 4 }),
    ]);
    expect(r[0].percFatturata).toBe(99);
  });

  it("la percentuale per difetto non sbaglia per la virgola mobile", () => {
    for (const [f, t, atteso] of [[29, 100, 29], [0.29, 1, 29], [57, 100, 57], [1, 3, 33]] as const) {
      const r = riepilogoPerCommittente([
        riga({ totale: f, sal_id: "s", sal_stato: "fatturato", stato: "confermato" }),
        riga({ totale: t - f }),
      ]);
      expect(r[0].percFatturata).toBe(atteso);
    }
  });
});
