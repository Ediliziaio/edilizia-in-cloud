import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { BatchScanEntry } from "@/components/warehouse/BatchBarcodeScanner";
import { CaricoRapidoSheet } from "@/components/warehouse/CaricoRapidoSheet";

/**
 * Arrivo merce senza ordine (24/12/2026): il lotto e la scadenza scritti a mano si salvano anche per la
 * merce senza matricole, e la bolla allegata alla commessa non nasce riservata.
 */
type Riga = Record<string, unknown>;
type Esito = { data: unknown; error: { message: string } | null };

const state = vi.hoisted(() => ({
  costi: true,
  righe: [] as unknown[],
  save: vi.fn(),
  inserti: [] as { tabella: string; valori: unknown }[],
  aggiornamenti: [] as { tabella: string; valori: unknown; filtri: unknown[] }[],
  erroreLotto: null as { message: string } | null,
  unita: [] as { id: string; unita_misura: string | null }[],
  ok: vi.fn(),
  avviso: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: state.ok, warning: state.avviso, error: vi.fn(), info: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string) => {
    let esito: Esito = {
      data: tabella === "warehouse_stock" ? state.unita : tabella === "orders" ? [{ id: "commessa" }] : [],
      error: null,
    };
    const filtri: unknown[] = [];
    const q = {
      select: () => q,
      order: () => q,
      single: () => q,
      eq: (...a: unknown[]) => { filtri.push(["eq", ...a]); return q; },
      in: (...a: unknown[]) => { filtri.push(["in", ...a]); return q; },
      is: (...a: unknown[]) => { filtri.push(["is", ...a]); return q; },
      insert: (valori: unknown) => {
        state.inserti.push({ tabella, valori });
        const error = tabella === "stock_lotti" ? state.erroreLotto : null;
        esito = { data: error ? null : { id: "lotto-nuovo" }, error };
        return q;
      },
      update: (valori: unknown) => {
        state.aggiornamenti.push({ tabella, valori, filtri });
        esito = { data: null, error: null };
        return q;
      },
      then: (ok: (e: Esito) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(esito).then(ok, ko),
    };
    return q;
  };
  return {
    supabase: {
      from: catena,
      storage: { from: () => ({ upload: async () => ({ error: null as null }), remove: async () => ({ error: null as null }) }) },
    },
  };
});
// La bolla registrata ha le sue prove in `bollaDaCarico` e `arriviSenzaDoppioni`: qui conta cosa arriva alla commessa.
vi.mock("@/lib/ddt/bollaDaCarico", async (originale) => ({ ...await originale<object>(), caricaConBolla: async () => ({ ddtId: "d", matricole: 0, sezioneSalvata: true }) }));
vi.mock("@/lib/ddt/fileBolla", () => ({ salvaFileBolla: async () => ({}) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" }, user: { id: "u", email: "demo@example.invalid" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditWarehouse: true, canViewCosts: state.costi, isLoading: false }) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: ({
      "carico-rapido-warehouses": [{ id: "w1", name: "Principale", is_default: true }],
      "warehouse-arrival-related-orders": [{ id: "commessa", order_code: "C-1", customer_name: null, description: null }],
    } as Record<string, unknown[]>)[queryKey[0]] ?? [],
    isLoading: false,
  }),
}));
vi.mock("@/hooks/warehouse/useBatchCarico", () => ({ useBatchCarico: () => ({ isPending: false, mutateAsync: state.save }) }));
vi.mock("@/components/warehouse/StockItemDialog", () => ({ StockItemDialog: (): null => null }));
vi.mock("@/components/warehouse/ManualArticleAdder", () => ({
  ManualArticleAdder: ({ onEntriesChange }: { onEntriesChange: (righe: unknown[]) => void }) => (
    <button onClick={() => onEntriesChange(state.righe)}>Inserisci la merce</button>
  ),
}));

const riga = (x: Partial<BatchScanEntry>): BatchScanEntry => ({
  clientUuid: crypto.randomUUID(), rawCode: "", scannedAt: 1, stockItemId: "colla", itemName: "Colla",
  trackingMode: "fungible", quantity: 1, serialNumbers: [], unitOfMeasure: "sacchi", ...x,
});
const pannelli = riga({ stockItemId: "pannello", itemName: "Pannello", trackingMode: "serialized", quantity: 2, unitOfMeasure: "pz", serialNumbers: ["V13H1000A", "V13H1000B"] });
const lotti = () => state.inserti.filter((x) => x.tabella === "stock_lotti").map((x) => x.valori);

beforeEach(() => {
  state.costi = true;
  state.righe = [riga({ quantity: 2.5 })];
  state.save.mockReset().mockResolvedValue({ created_movements: 1, created_units: 0, updated_items: 1, errors: [] });
  state.inserti = [];
  state.aggiornamenti = [];
  state.erroreLotto = null;
  state.unita = [];
  state.ok.mockReset();
  state.avviso.mockReset();
});

function apri({ codice = "", scadenza = "" }: { codice?: string; scadenza?: string }) {
  const chiudi = vi.fn();
  render(<MemoryRouter><CaricoRapidoSheet open onOpenChange={chiudi} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Inserisci la merce" }));
  fireEvent.change(screen.getByLabelText("Codice lotto / bancale (opzionale)"), { target: { value: codice } });
  fireEvent.change(screen.getByLabelText("Scadenza lotto (opzionale)"), { target: { value: scadenza } });
  return chiudi;
}
const controlla = () => fireEvent.click(screen.getByRole("button", { name: "Controlla carico" }));
const conferma = () => { controlla(); fireEvent.click(screen.getByRole("button", { name: "Conferma carico" })); };

describe("lotto della merce senza matricole", () => {
  it("si salva con articolo, quantità, unità e scadenza", async () => {
    const chiudi = apri({ codice: " L-77 ", scadenza: "2027-03-31" });
    conferma();
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
    expect(lotti()).toEqual([[expect.objectContaining({
      company_id: "demo", codice_lotto: "L-77", articolo: "Colla", descrizione: "Colla", stock_item_id: "colla",
      warehouse_id: "w1", quantita: 2.5, unita_misura: "sacchi", data_scadenza: "2027-03-31",
    })]]);
    expect(state.aggiornamenti).toEqual([]);
    expect(state.avviso).not.toHaveBeenCalled();
  });

  it("un lotto per articolo: somma le righe uguali e legge dalla scheda l'unità che manca", async () => {
    state.righe = [riga({ quantity: 2 }), riga({ quantity: 3 }), riga({ stockItemId: "resina", itemName: "Resina", quantity: 0.5, unitOfMeasure: null })];
    state.unita = [{ id: "resina", unita_misura: "l" }];
    const chiudi = apri({ codice: "L-78" });
    conferma();
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
    expect(lotti()).toEqual([[
      expect.objectContaining({ stock_item_id: "colla", quantita: 5, unita_misura: "sacchi", data_scadenza: null }),
      expect.objectContaining({ stock_item_id: "resina", quantita: 0.5, unita_misura: "l", data_scadenza: null }),
    ]]);
  });

  it("se non si salva lo dice, e il carico resta registrato", async () => {
    state.erroreLotto = { message: "connessione persa" };
    const chiudi = apri({ codice: "L-79" });
    conferma();
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
    expect(state.save).toHaveBeenCalledOnce();
    expect(state.avviso).toHaveBeenCalledWith("Lotto NON creato", expect.objectContaining({
      description: "Il carico è registrato: non ripeterlo. Aggiungi il lotto L-79 dalla scheda Lotti. connessione persa",
    }));
    expect(state.ok).not.toHaveBeenCalled();
    expect(screen.queryByText(/Carico non confermato/)).toBeNull();
  });

  it("senza codice non crea lotti", async () => {
    const chiudi = apri({});
    conferma();
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
    expect(lotti()).toEqual([]);
  });

  it("una scadenza senza codice si ferma prima del carico, invece di perdersi", () => {
    apri({ scadenza: "2027-03-31" });
    expect(screen.getByText("Per tenere la scadenza scrivi anche il codice del lotto.")).toBeTruthy();
    controlla();
    expect(screen.getByText("Per tenere la scadenza scrivi anche il codice del lotto.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Conferma carico" })).toBeDisabled();
    expect(state.save).not.toHaveBeenCalled();
  });

  it("se il carico fallisce non nasce nessun lotto", async () => {
    state.save.mockRejectedValue(new Error("Connessione interrotta"));
    apri({ codice: "L-80" });
    conferma();
    expect(await screen.findByText("Connessione interrotta")).toBeTruthy();
    expect(lotti()).toEqual([]);
  });
});

describe("con le matricole resta com'era", () => {
  beforeEach(() => { state.save.mockResolvedValue({ created_movements: 1, created_units: 2, updated_items: 1, errors: [] }); });
  const lottoMatricole = (x: Riga) => ({
    company_id: "demo", articolo: "Pannello", descrizione: "Pannello", stock_item_id: "pannello", supplier_id: null as null,
    fornitore: null as null, warehouse_id: "w1", quantita: 2, unita_misura: "pz", posizione: null as null,
    note: expect.stringContaining("Creato da carico rapido il"), ...x,
  });
  const legate = [{
    tabella: "stock_units", valori: { lotto_id: "lotto-nuovo" },
    filtri: [["eq", "company_id", "demo"], ["in", "serial_number", ["V13H1000A", "V13H1000B"]], ["is", "lotto_id", null]],
  }];

  it("un lotto solo, legato alle matricole", async () => {
    state.righe = [pannelli];
    const chiudi = apri({ codice: "L-90", scadenza: "2030-01-01" });
    conferma();
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
    expect(lotti()).toEqual([lottoMatricole({ codice_lotto: "L-90", data_scadenza: "2030-01-01" })]);
    expect(state.aggiornamenti).toEqual(legate);
    expect(state.ok).toHaveBeenCalledWith("Lotto L-90 creato con 2 seriali");
  });

  it("senza codice lo ricava dal prefisso, anche con la sola scadenza scritta", async () => {
    state.righe = [pannelli];
    const chiudi = apri({ scadenza: "2030-01-01" });
    conferma();
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
    expect(lotti()).toEqual([lottoMatricole({ codice_lotto: "V13H1000", data_scadenza: "2030-01-01" })]);
    expect(state.aggiornamenti).toEqual(legate);
  });

  it("in un arrivo misto il lotto resta quello delle matricole", async () => {
    state.righe = [pannelli, riga({ quantity: 4 })];
    const chiudi = apri({ codice: "L-91" });
    conferma();
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
    expect(lotti()).toEqual([lottoMatricole({ codice_lotto: "L-91", data_scadenza: null })]);
  });
});

describe("bolla allegata alla commessa", () => {
  it.each([[true, "costi"], [false, "operativo"]])("chi vede i costi: %s → «%s»", async (vedeCosti, ambito) => {
    state.costi = vedeCosti;
    apri({});
    fireEvent.click(screen.getByRole("button", { name: /Bolla di arrivo e ordini collegati/ }));
    fireEvent.change(document.getElementById("cr-ddt-file")!, { target: { files: [new File(["%PDF-1.4\nprova"], "bolla.pdf", { type: "application/pdf" })] } });
    await screen.findByText("bolla.pdf");
    fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /C-1/ }));
    conferma();
    await waitFor(() => expect(state.inserti.filter((x) => x.tabella === "order_attachments").map((x) => x.valori)).toEqual([
      expect.objectContaining({ order_id: "commessa", access_scope: ambito, visible_to_customer: false }),
    ]));
  });
});
