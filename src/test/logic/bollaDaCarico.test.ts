import { beforeEach, describe, expect, it } from "vitest";
import type { BatchScanEntry } from "@/components/warehouse/BatchBarcodeScanner";
import {
  caricaConBolla, cercaBollaPresente, merceGiaCaricata, numeroMancante, nuovoTentativo, stessaBolla,
  type BollaPresente, type CaricoConBolla, type MotivoBolla,
} from "@/lib/ddt/bollaDaCarico";

type Riga = Record<string, unknown>;
type Errore = { code?: string; message: string } | null;

/** Database finto: tiene le righe, e a comando perde la risposta dopo aver salvato. */
function finto() {
  const tabelle: Record<string, Riga[]> = {
    warehouse_stock: [{ id: "tubo", company_id: "az", unita_misura: "ml" }, { id: "colla", company_id: "az", unita_misura: null }],
    ddt_ricezione: [], ddt_righe: [], stock_units: [],
  };
  const stato = { tabelle, rpc: [] as Riga[], erroreRpc: null as Errore, erroreInsert: {} as Record<string, Errore>, salvaLoStesso: false, aggiornate: [] as string[] };
  const from = (nome: string) => {
    let righe = tabelle[nome] ?? [];
    let error: Errore = null;
    const q = {
      select: () => q, order: () => q, or: () => q,
      eq: (k: string, v: unknown) => { righe = righe.filter((r) => r[k] === v); return q; },
      gte: (k: string, v: string) => { righe = righe.filter((r) => String(r[k]) >= v); return q; },
      lte: (k: string, v: string) => { righe = righe.filter((r) => String(r[k]) <= v); return q; },
      in: (k: string, v: unknown[]) => { righe = righe.filter((r) => v.includes(r[k])); return q; },
      range: (da: number, a: number) => { righe = righe.slice(da, a + 1); return q; },
      update: () => { stato.aggiornate.push(nome); return q; },
      insert: (v: Riga | Riga[]) => {
        error = stato.erroreInsert[nome] ?? null;
        if (!error || stato.salvaLoStesso) tabelle[nome].push(...[v].flat());
        return q;
      },
      maybeSingle: async () => ({ data: righe[0] ?? null, error }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: righe, error }).then(ok),
    };
    return q;
  };
  const rpc = async (nome: string, args: Riga) => { stato.rpc.push({ nome, ...args }); return { data: null as null, error: stato.erroreRpc }; };
  return { stato, db: { from, rpc } as unknown as Parameters<typeof caricaConBolla>[2] };
}

const riga = (x: Partial<BatchScanEntry> = {}): BatchScanEntry => ({
  clientUuid: "c", rawCode: "F-1", scannedAt: 1, stockItemId: "tubo", itemName: "Tubo", trackingMode: "fungible",
  quantity: 10, serialNumbers: [], purchasePrice: 2.5, codiceBolla: "F-1", descrizioneBolla: "TUBO 20", unitOfMeasure: "ml", ...x,
});
const carico = (x: Partial<CaricoConBolla> = {}): CaricoConBolla => ({
  companyId: "az", userId: "u", supplierId: "forn", warehouseId: "w", sectionId: null, numero: "123", data: "2026-12-30",
  note: null, entries: [riga()], aiLettura: null, altraConsegna: false, ...x,
});
const bolla = (x: Partial<BollaPresente> = {}): BollaPresente => ({ id: "b", numero_ddt: "123", data_ricezione: "2026-12-30", supplier_id: "forn", ...x });
const motivo = async (p: Promise<unknown>): Promise<MotivoBolla | string> => p.then(() => "passato", (e: { motivo?: MotivoBolla }) => e.motivo ?? String(e));

describe("riconoscere una bolla già registrata", () => {
  const cerco = { supplierId: "forn", numero: "123", data: "2026-12-30" };
  it.each<[string, Partial<BollaPresente>, Partial<typeof cerco> & { supplierId?: string | null }, boolean]>([
    ["stesso fornitore e numero", {}, {}, true],
    ["un altro anno", { data_ricezione: "2025-12-30" }, {}, false],
    ["un altro fornitore", { supplier_id: "altro" }, {}, false],
    ["un altro numero", { numero_ddt: "124" }, {}, false],
    ["fornitore mancante, stessa data", { supplier_id: null }, {}, true],
    ["fornitore mancante, altra data", { supplier_id: null, data_ricezione: "2026-12-29" }, {}, false],
    ["fornitore non scelto qui, stessa data", {}, { supplierId: null as unknown as string }, true],
    ["senza numero, stesso testo", { numero_ddt: "S/N 30/12/2026" }, { numero: "s/n 30/12/2026" }, true],
    ["senza numero, altro giorno", { numero_ddt: "S/N 29/12/2026" }, { numero: "S/N 30/12/2026" }, false],
  ])("%s", (_nome, b, p, atteso) => expect(stessaBolla(bolla(b), { ...cerco, ...p })).toBe(atteso));

  it("legge tutte le bolle, oltre la prima pagina, e salta la propria", async () => {
    const { stato, db } = finto();
    stato.tabelle.ddt_ricezione = Array.from({ length: 300 }, (_, i) => ({ ...bolla({ id: `b${i}`, numero_ddt: `9${i}` }), company_id: "az" }));
    stato.tabelle.ddt_ricezione.push({ ...bolla({ id: "ultima" }), company_id: "az" });
    expect((await cercaBollaPresente({ companyId: "az", ...cerco }, db))?.id).toBe("ultima");
    expect(await cercaBollaPresente({ companyId: "az", ...cerco, escludi: "ultima" }, db)).toBeNull();
  });

  it("riconosce il messaggio del database e scrive il nome della bolla senza numero", () => {
    expect(merceGiaCaricata("Merce già caricata: Tubo, 10 ml")).toBe(true);
    expect(merceGiaCaricata("Quantità non valida")).toBe(false);
    expect(numeroMancante("2026-12-30")).toBe("S/N 30/12/2026");
  });
});

describe("caricare la merce con la bolla", () => {
  let f: ReturnType<typeof finto>;
  beforeEach(() => { f = finto(); });

  it("registra la bolla, le sue righe e conferma una volta sola", async () => {
    const t = nuovoTentativo();
    await caricaConBolla(carico(), t, f.db);
    expect(f.stato.tabelle.ddt_ricezione).toEqual([expect.objectContaining({ id: t.ddtId, numero_ddt: "123", supplier_id: "forn", warehouse_id: "w", ricezione_esplicita: true })]);
    expect(f.stato.tabelle.ddt_righe).toEqual([expect.objectContaining({
      id: t.righeId[0], ddt_ricezione_id: t.ddtId, descrizione: "TUBO 20", codice_articolo: "F-1", quantita: 10, unita_misura: "ml", prezzo_unitario: 2.5,
    })]);
    expect(f.stato.tabelle.ddt_righe[0]).not.toHaveProperty("stock_item_id");
    expect(f.stato.rpc).toEqual([expect.objectContaining({ nome: "ddt_conferma_consegna", p_id: t.operazioneId, p_ddt: t.ddtId, p_righe: [expect.objectContaining({
      riga_id: t.righeId[0], quantita: 10, residuo_atteso: 10, stock_item_id: "tubo", tipo: "ingresso", crea_articolo: false, conferma_unita: false,
    })] })]);
    expect((f.stato.rpc[0].p_righe as Riga[])[0]).toMatchObject({ arrivo_distinto: false });
  });

  it("si ferma prima di scrivere se la bolla c'è già", async () => {
    f.stato.tabelle.ddt_ricezione.push({ ...bolla(), company_id: "az" });
    expect(await motivo(caricaConBolla(carico(), nuovoTentativo(), f.db))).toBe("presente");
    expect(f.stato.tabelle.ddt_ricezione).toHaveLength(1);
    expect(f.stato.rpc).toEqual([]);
  });

  it("se la risposta si perde, riprovare non crea una seconda bolla", async () => {
    const t = nuovoTentativo();
    f.stato.salvaLoStesso = true;
    f.stato.erroreInsert.ddt_ricezione = { message: "Failed to fetch" };
    expect(await motivo(caricaConBolla(carico(), t, f.db))).not.toBe("passato");
    f.stato.salvaLoStesso = false;
    f.stato.erroreInsert.ddt_ricezione = { code: "23505", message: "duplicate key" };
    await caricaConBolla(carico(), t, f.db);
    expect(f.stato.tabelle.ddt_ricezione).toHaveLength(1);
    expect(f.stato.rpc).toHaveLength(1);
  });

  it("se le righe erano già salvate prosegue, e la conferma usa sempre la stessa chiave", async () => {
    const t = nuovoTentativo();
    f.stato.erroreRpc = { message: "Merce già caricata: Tubo" };
    expect(await motivo(caricaConBolla(carico(), t, f.db))).toBe("conferma");
    f.stato.erroreRpc = null;
    await caricaConBolla(carico({ altraConsegna: true }), t, f.db);
    expect(f.stato.tabelle.ddt_ricezione).toHaveLength(1);
    expect(f.stato.tabelle.ddt_righe).toHaveLength(1);
    expect(f.stato.rpc.map((r) => r.p_id)).toEqual([t.operazioneId, t.operazioneId]);
    expect((f.stato.rpc[1].p_righe as Riga[])[0]).toMatchObject({ arrivo_distinto: true });
  });

  it("dopo che la bolla è salvata non si cambiano le righe da qui", async () => {
    const t = nuovoTentativo();
    f.stato.erroreRpc = { message: "errore" };
    await motivo(caricaConBolla(carico(), t, f.db));
    expect(await motivo(caricaConBolla(carico({ entries: [riga({ quantity: 12 })] }), t, f.db))).toBe("cambiata");
    expect(f.stato.rpc).toHaveLength(1);
  });

  it("la bolla di un altro col nostro numero, e il permesso che manca, si dicono con chiarezza", async () => {
    f.stato.erroreInsert.ddt_ricezione = { code: "23505", message: "doppia" };
    expect(await motivo(caricaConBolla(carico(), nuovoTentativo(), f.db))).toBe("presente");
    f.stato.erroreInsert.ddt_ricezione = { code: "42501", message: "vietato" };
    expect(await motivo(caricaConBolla(carico(), nuovoTentativo(), f.db))).toBe("permesso");
    expect(f.stato.rpc).toEqual([]);
  });

  it("unità diverse fra bolla e articolo fermano tutto; se l'articolo non ne ha, vale quella della bolla", async () => {
    expect(await motivo(caricaConBolla(carico({ entries: [riga({ unitOfMeasure: "kg" })] }), nuovoTentativo(), f.db))).toBe("unita");
    expect(f.stato.tabelle.ddt_ricezione).toEqual([]);
    await caricaConBolla(carico({ entries: [riga({ stockItemId: "colla", unitOfMeasure: "kg" })] }), nuovoTentativo(), f.db);
    expect(f.stato.tabelle.ddt_righe[0]).toMatchObject({ unita_misura: "kg" });
    expect((f.stato.rpc[0].p_righe as Riga[])[0]).toMatchObject({ conferma_unita: true });
  });

  it("le matricole passano solo per gli articoli a matricola, e l'ubicazione si salva dopo", async () => {
    const esito = await caricaConBolla(carico({ sectionId: "s", entries: [riga({ trackingMode: "serialized", quantity: 2, serialNumbers: ["A", "B"] }), riga({ stockItemId: "colla" })] }), nuovoTentativo(), f.db);
    const righe = f.stato.rpc[0].p_righe as Riga[];
    expect(righe[0]).toMatchObject({ serial_numbers: ["A", "B"] });
    expect(righe[1]).not.toHaveProperty("serial_numbers");
    expect(esito).toMatchObject({ matricole: 2, sezioneSalvata: true });
    expect(f.stato.aggiornate).toEqual(["warehouse_stock", "stock_units"]);
  });
});
