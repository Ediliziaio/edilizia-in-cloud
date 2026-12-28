import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { faseSdi, puoInviare } from "@/lib/fatturazione/sdiCassetto";
import { statoFattura } from "@/lib/orders/statoFatturaCommessa";
import type { FatturaCommessa } from "@/lib/orders/fattureCommessa";
import type { DocumentoFiscale } from "@/types/fatturazione";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { conStornoSdi } from "@/lib/fatturazione/storniSdi";

const doc = (d: Partial<DocumentoFiscale>) => ({ id: "f", tipo: "fattura", stato: "stornata", origine: "nativa", ...d }) as DocumentoFiscale;
const SOLLECITO = /12 giorni|va trasmessa|da inviare|non ha valore/i;

describe("fattura stornata per intero e mai inviata allo SDI", () => {
  beforeEach(() => rpc.mockReset());

  it("nessuna delle due è partita: si dice com'è, senza giorni né solleciti", () => {
    for (const d of [doc({ storno_sdi: "non_inviata" }), doc({ tipo: "nota_credito", stato: "emessa", storno_sdi: "non_inviata" })]) {
      const f = faseSdi(d)!;
      expect(f.fase).toBe("stornata_non_inviata");
      expect(`${f.etichetta} ${f.spiegazione}`).not.toMatch(SOLLECITO);
      expect(f.spiegazione).not.toMatch(/non (serve|è dovut|occorre|devi)/i);
    }
    // Le regole d'invio sono quelle di prima: la nota parte, una fattura «stornata» il server non la prende.
    expect(puoInviare(doc({ tipo: "nota_credito", stato: "emessa", storno_sdi: "non_inviata" }))).toBe(true);
    expect(puoInviare(doc({ storno_sdi: "non_inviata" }))).toBe(puoInviare(doc({})));
    expect(faseSdi(doc({ storno_sdi: "non_inviata" }))!.etichetta).toBe("Stornata, non inviata");
  });

  it("la nota è già allo SDI: l'avviso resta e dice che manca la fattura", () => {
    const f = faseSdi(doc({ storno_sdi: "manca_fattura" }))!;
    expect(f.fase).toBe("da_inviare");
    expect(f.spiegazione).toMatch(/manca la fattura.*12 giorni/);
  });

  it("il pannello non promette un invio che il server rifiuta", () => {
    const pannello = readFileSync(path.resolve(__dirname, "../../components/fatturazione/FatturaElettronicaPannello.tsx"), "utf8");
    expect(puoInviare(doc({ storno_sdi: "manca_fattura" }))).toBe(false);
    expect(pannello).not.toContain("puoi farlo da qui");
    expect(pannello).toContain("PASSI_MANCA_FATTURA : PASSI[fase]");
  });

  it("senza storno, e dopo l'invio, tutto come prima", () => {
    expect(faseSdi(doc({ stato: "emessa" }))!.spiegazione).toMatch(/Emessa ma non ancora inviata.*12 giorni/);
    expect(faseSdi(doc({ sdi_stato: "RC", storno_sdi: "non_inviata" }))!.fase).toBe("inviata");
  });

  it("nella commessa la nota di credito non risulta «da inviare»", () => {
    const nota = { id: "n", tipo: "nota_credito", stato: "emessa", trasmissione_letta: true, storno_sdi: "non_inviata" } as unknown as FatturaCommessa;
    expect(statoFattura(nota)).toMatchObject({ etichetta: "Non inviata", tono: "grigio" });
  });

  it("si chiede al database solo per chi può esserlo; se non risponde l'avviso resta", async () => {
    await conStornoSdi("az", [doc({ stato: "emessa" }), doc({ sdi_stato: "RC" }), doc({ origine: "importata" })]);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: [{ documento_id: "f", esito: "non_inviata" }], error: null });
    expect((await conStornoSdi("az", [doc({})]))[0].storno_sdi).toBe("non_inviata");
    expect(rpc).toHaveBeenCalledWith("fatture_stornate_non_inviate", { p_company_id: "az", p_documenti: ["f"] });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    rpc.mockResolvedValueOnce({ data: null, error: new Error("giù") });
    expect(faseSdi((await conStornoSdi("az", [doc({})]))[0])!.fase).toBe("da_inviare");
  });

  it("la migrazione legge soltanto: nessun documento riscritto, e la funzione è chiusa ad anon", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/20300131094000_fatture_stornate_mai_inviate.sql"), "utf8");
    expect(sql).not.toMatch(/\b(update|insert into|delete from)\s+public\./i);
    expect(sql).toMatch(/security invoker/);
    expect(sql).toMatch(/revoke all on function public\.fatture_stornate_non_inviate\(uuid, uuid\[\]\) from public, anon/);
  });
});
