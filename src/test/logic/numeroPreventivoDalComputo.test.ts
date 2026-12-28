/**
 * Il preventivo nasce col numero scritto nel computo (28/12/2026). Prima lo scartava e ne prendeva un altro:
 * sul PDF c'era OFF-2026-043 e nell'elenco OFF-2026-044.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";

type Errore = { message: string; code?: string } | null;
const db = vi.hoisted(() => ({
  esistente: null as Record<string, unknown> | null, occupati: [] as string[], erroreLettura: null as { message: string } | null,
  erroreSalva: null as { message: string; code?: string } | null, salvati: [] as (string | undefined)[], caricati: 0, generati: 0,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      let numero = "";
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: string) => { if (c === "quote_number") numero = v; return q; };
      q.limit = async () => ({ data: db.erroreLettura ? null : db.occupati.includes(numero) ? [{ id: "x" }] : [], error: db.erroreLettura });
      q.maybeSingle = async () => ({ data: db.esistente, error: null as Errore });
      return q;
    },
    rpc: async (nome: string, args: { p_testata?: { quote_number: string } }) => {
      if (nome === "generate_quote_number") { db.generati += 1; return { data: `OFF-2026-05${db.generati}`, error: null as Errore }; }
      if (db.erroreSalva) return { data: null as string | null, error: db.erroreSalva as Errore };
      db.salvati.push(args.p_testata?.quote_number);
      return { data: "quote-1", error: null as Errore };
    },
    storage: { from: () => ({ upload: async () => { db.caricati += 1; return { error: null as Errore }; } }) },
  },
}));

import { NumeroOccupatoError, preparaCommessaDaComputo } from "@/lib/computo/commessaDaComputo";

const prepara = (numero: string) => preparaCommessaDaComputo({
  companyId: "azienda-1", userId: "u", draftId: "bozza-1",
  bozza: { ...bozzaVuota(), numero, committente: "Rossi", voci: [{ ...voceVuota(), descrizione: "Scavo", unita: "mc", quantita: "10", prezzo: "100" }] },
  subtotal: 1000, vatAmount: 0, total: 1000, aliquotaIva: 0, rate: [], validityDays: 30, conCosti: false,
  generaPdf: async () => new Blob(["x"]),
});
const nuovo = async (p: Promise<unknown>) => { const e = await p.then((): unknown => null, (x: unknown) => x); expect(e).toBeInstanceOf(NumeroOccupatoError); return (e as NumeroOccupatoError).numero; };

describe("numero del preventivo nato dal computo", () => {
  beforeEach(() => Object.assign(db, { esistente: null, occupati: [], erroreLettura: null, erroreSalva: null, salvati: [], caricati: 0, generati: 0 }));

  it("libero: il preventivo lo tiene, e il contatore non avanza", async () => {
    await prepara(" OFF-2026-043 ");
    expect(db.salvati).toEqual(["OFF-2026-043"]);
    expect(db.generati).toBe(0);
  });

  it("vuoto: lo dà il contatore, come prima", async () => {
    await prepara("");
    expect(db.salvati).toEqual(["OFF-2026-051"]);
  });

  it("occupato: niente PDF col numero sbagliato, chi scrive il computo riceve quello nuovo", async () => {
    db.occupati = ["OFF-2026-043"];
    expect(await nuovo(prepara("OFF-2026-043"))).toBe("OFF-2026-051");
    expect(db.salvati).toEqual([]);
    expect(db.caricati).toBe(0);
  });

  it("occupato da un preventivo che chi lavora non vede: lo dice il database", async () => {
    db.erroreSalva = { code: "23505", message: 'duplicate key value violates unique constraint "idx_quotes_number"' };
    expect(await nuovo(prepara("OFF-2026-043"))).toBe("OFF-2026-051");
    db.erroreSalva = { code: "23505", message: 'duplicate key value violates unique constraint "altro"' };
    await expect(prepara("OFF-2026-043")).rejects.not.toBeInstanceOf(NumeroOccupatoError);
  });

  it("il numero non si riesce a controllare: ci si ferma, non se ne prende un altro", async () => {
    db.erroreLettura = { message: "rete" };
    await expect(prepara("OFF-2026-043")).rejects.toThrow("Numerazione del preventivo non disponibile: rete");
    expect(db.generati).toBe(0);
  });

  it("il preventivo c'è già: il suo numero non cambia", async () => {
    db.esistente = { id: "quote-1", quote_number: "OFF-2026-044", status: "bozza" };
    await prepara("OFF-2026-043");
    expect(db.salvati).toEqual(["OFF-2026-044"]);
    expect(db.generati).toBe(0);
  });
});
