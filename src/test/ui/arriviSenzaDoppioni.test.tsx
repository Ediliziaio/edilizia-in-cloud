import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BatchScanEntry } from "@/components/warehouse/BatchBarcodeScanner";

/** Arrivi senza doppioni (31/12/2026): la bolla nel carico rapido e la riga d'ordine senza articolo. */
const state = vi.hoisted(() => ({
  righe: [] as unknown[], presente: [] as unknown[], carica: vi.fn(), save: vi.fn(), lookup: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock("@/lib/ddt/bollaDaCarico", async (originale) => ({ ...await originale<object>(), caricaConBolla: state.carica }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" }, user: { id: "u" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditWarehouse: true, canViewCosts: true, isLoading: false }) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: ({ queryKey, enabled }: { queryKey: string[]; enabled?: boolean }) => ({
    data: queryKey[0] === "carico-rapido-warehouses" ? [{ id: "w1", name: "Principale", is_default: true }]
      : queryKey[0] === "carico-rapido-bolla-presente" && enabled ? state.presente : [],
    isLoading: false,
  }),
}));
vi.mock("@/hooks/warehouse/useBatchCarico", () => ({ useBatchCarico: () => ({ isPending: false, mutateAsync: state.save }) }));
vi.mock("@/components/warehouse/StockItemDialog", () => ({ StockItemDialog: (): null => null }));
vi.mock("@/components/warehouse/ManualArticleAdder", () => ({
  ManualArticleAdder: ({ onEntriesChange }: { onEntriesChange: (r: unknown[]) => void }) => <button onClick={() => onEntriesChange(state.righe)}>Inserisci la merce</button>,
}));
vi.mock("@/hooks/warehouse/useBatchScannerCamera", () => ({ useBatchScannerCamera: () => ({ videoRef: { current: null as null }, cameraError: null as null, cameraReady: true, isStarting: false, torchOn: false, torchSupported: false, toggleTorch: vi.fn(), handleTapFocus: vi.fn() }) }));
vi.mock("@/hooks/warehouse/useBarcodeLookup", () => ({ useBarcodeLookup: () => ({ isPending: false, mutateAsync: state.lookup }) }));
vi.mock("@/lib/mobile/native-network", () => ({ onNetworkChange: () => (): void => undefined }));
vi.mock("@/lib/mobile/native-haptics", () => ({ successFeedback: vi.fn(), errorFeedback: vi.fn() }));
import { CaricoRapidoSheet } from "@/components/warehouse/CaricoRapidoSheet";
import { BatchBarcodeScanner } from "@/components/warehouse/BatchBarcodeScanner";

const riga: BatchScanEntry = { clientUuid: "c", rawCode: "", scannedAt: 1, stockItemId: "colla", itemName: "Colla", trackingMode: "fungible", quantity: 2, serialNumbers: [], unitOfMeasure: "kg" };
beforeEach(() => {
  state.righe = [riga]; state.presente = [];
  state.carica.mockReset().mockResolvedValue({ ddtId: "d", matricole: 0, sezioneSalvata: true });
  state.save.mockReset().mockResolvedValue({ created_movements: 1, created_units: 0, updated_items: 1, errors: [] });
  state.lookup.mockReset().mockResolvedValue({ rawScan: "x", parsedPrimary: "x", gs1Detected: false, action: { kind: "accept_item", itemId: "s" }, rows: [{ match_type: "item", stock_item_id: "s", stock_unit_id: null, item_name: "Cavo", item_tracking_mode: "fungible", supplier_id: null, supplier_name: null }] });
});

describe("carico rapido", () => {
  function apri(numero?: string) {
    const chiudi = vi.fn();
    render(<MemoryRouter><CaricoRapidoSheet open onOpenChange={chiudi} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Inserisci la merce" }));
    fireEvent.click(screen.getByRole("button", { name: /Bolla di arrivo e ordini collegati/ }));
    if (numero) fireEvent.change(screen.getByLabelText("Numero bolla"), { target: { value: numero } });
    return chiudi;
  }
  const controlla = () => fireEvent.click(screen.getByRole("button", { name: "Controlla carico" }));
  const conferma = () => fireEvent.click(screen.getByRole("button", { name: "Conferma carico" }));

  it("col numero della bolla registra la bolla, e non carica anche per l'altra strada", async () => {
    const chiudi = apri("123");
    controlla(); conferma();
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
    expect(state.carica).toHaveBeenCalledOnce();
    expect(state.carica.mock.calls[0][0]).toMatchObject({ numero: "123", warehouseId: "w1", altraConsegna: false });
    expect(state.save).not.toHaveBeenCalled();
  });

  it("avvisa e si ferma se la bolla è già registrata", () => {
    state.presente = [{ id: "gia", numero_ddt: "123", data_ricezione: "2026-12-30", supplier_id: null }];
    apri("123");
    expect(screen.getByText(/La bolla 123 è già registrata/)).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Apri bolla" })[0]).toHaveAttribute("href", "/azienda/ddt/gia");
    controlla();
    expect(screen.getByRole("button", { name: "Conferma carico" })).toBeDisabled();
  });

  it("col file ma senza numero chiede il numero, o «Senza numero»", async () => {
    apri();
    fireEvent.change(document.getElementById("cr-ddt-file")!, { target: { files: [new File(["%PDF-1.4"], "bolla.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText(/Scrivi il numero della bolla/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Senza numero" }));
    expect((screen.getByLabelText("Numero bolla") as HTMLInputElement).value).toMatch(/^S\/N \d\d\/\d\d\/\d{4}$/);
  });

  it("senza bolla: se la merce è già entrata chiede se è un'altra consegna, e solo allora passa", async () => {
    state.save.mockRejectedValueOnce(new Error("Merce già caricata: Colla"));
    const chiudi = apri();
    controlla();
    expect(screen.queryByRole("checkbox", { name: /altra consegna/ })).toBeNull();
    conferma();
    fireEvent.click(await screen.findByRole("checkbox", { name: /altra consegna/ }));
    conferma();
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
    expect(state.save.mock.calls.map(([x]) => x.altraConsegna)).toEqual([false, true]);
  });
});

describe("scanner dell'ordine", () => {
  const righe = [{ stockItemId: "altro", odaItemId: "l1", qtyPending: 3, descrizione: "Tubo" }, { stockItemId: null as string | null, odaItemId: "l2", qtyPending: 5, descrizione: "Cavo elettrico" }];
  async function leggi(props: object) {
    const cambia = vi.fn();
    render(<BatchBarcodeScanner open onOpenChange={vi.fn()} mode="oda_receive" allowedOdaItems={righe} onEntriesChange={cambia} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Inserimento manuale" }));
    fireEvent.change(screen.getByLabelText("Codice manuale"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Cerca codice manuale" }));
    return cambia;
  }

  it("fa scegliere la riga senza articolo invece di aggiungere un extra", async () => {
    const collega = vi.fn();
    const cambia = await leggi({ onCollegaRiga: collega });
    fireEvent.click(await screen.findByRole("button", { name: /Cavo elettrico/ }));
    expect(collega).toHaveBeenCalledExactlyOnceWith("l2", "s");
    await waitFor(() => expect(cambia).toHaveBeenLastCalledWith([expect.objectContaining({ stockItemId: "s", odaItemId: "l2", quantity: 1 })]));
    expect(screen.queryByText(/Quale riga dell’ordine/)).toBeNull();
  });

  it("propone solo le righe senza articolo, e «Non è in questo ordine» lo lascia fuori", async () => {
    const collega = vi.fn();
    const cambia = await leggi({ onCollegaRiga: collega });
    await screen.findByText(/Quale riga dell’ordine/);
    expect(screen.queryByRole("button", { name: /Tubo/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Non è in questo ordine" }));
    await waitFor(() => expect(cambia).toHaveBeenLastCalledWith([expect.objectContaining({ stockItemId: "s", odaItemId: null })]));
    expect(collega).not.toHaveBeenCalled();
  });
});
