/**
 * Le finestre con un numero che si conferma con un pulsante (23/12/2026): computo a voce, caricamento del computo,
 * tasso del finanziamento. Un numero che non si legge valeva 0 — ricarico zero, «tasso zero» nel PDF — e il
 * pulsante andava avanti lo stesso.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComputoVoceLocal } from "@/types/computo";
import { riscrivi } from "@/test/helpers/battiTasti";

const finto = vi.hoisted(() => ({ upload: vi.fn(), invoke: vi.fn(), vuoto: [] as unknown[] }));
vi.mock("@/hooks/useComputoExtract", () => ({ useComputoExtract: () => ({
  status: "idle", progress: "", error: null as string | null, vociLoading: false, reviewError: null as Error | null, voci: finto.vuoto,
  computoUpload: undefined as unknown, upload: finto.upload, generatePreventivo: vi.fn(), isUploading: false, isGenerating: false,
  loadExistingComputo: vi.fn(), reset: vi.fn(),
}) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/useCatalogItems", () => ({ useCatalogItems: () => ({ items: finto.vuoto }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: finto.vuoto }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: finto.invoke } } }));
vi.mock("@/components/quotes/MatchProductPickerDialog", () => ({ MatchProductPickerDialog: (): null => null }));
vi.mock("@/components/quotes/MatchTariffaPickerDialog", () => ({ MatchTariffaPickerDialog: (): null => null }));
vi.mock("@/components/computo/AIProcessingStage", () => ({ AIProcessingStage: () => <span>Lettura in corso</span> }));
vi.mock("@/components/computo/ComputoPreviewEditor", () => ({ ComputoPreviewEditor: (): null => null }));

import { ComputoUploadModal } from "@/components/computo/ComputoUploadModal";
import { VoiceComputoDialog } from "@/components/computo/VoiceComputoDialog";
import { FinanziamentoPromoField } from "@/components/preventivi/FinanziamentoPromoField";

beforeEach(() => { finto.upload.mockReset(); finto.invoke.mockReset(); });
afterEach(cleanup);

describe("caricamento del computo", () => {
  it("con un ricarico che non si legge non parte, e ci porta il cursore", () => {
    render(<MemoryRouter><ComputoUploadModal open onOpenChange={vi.fn()} /></MemoryRouter>);
    const scegli = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(scegli, { target: { files: [new File(["x"], "computo.pdf", { type: "application/pdf" })] } });
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));

    const ricarico = within(screen.getByText("Ricarico %").parentElement!).getByRole("textbox");
    riscrivi(ricarico, "12,5%");
    fireEvent.click(screen.getByRole("button", { name: "Avvia Estrazione AI" }));
    expect(finto.upload).not.toHaveBeenCalled();
    expect(ricarico).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Numero non valido");

    riscrivi(ricarico, "12,5");
    fireEvent.click(screen.getByRole("button", { name: "Avvia Estrazione AI" }));
    expect(finto.upload).toHaveBeenCalledOnce();
  });
});

describe("computo a voce", () => {
  it("legge le migliaia e non aggiunge le voci finché un numero non si legge", async () => {
    finto.invoke.mockResolvedValue({ data: { sezioni: [{ nome: "Opere", righe: [{ nome: "Posa", quantita: 3, unita_misura: "mq", unit_price: 10 }] }] }, error: null });
    const onConfirmVoci = vi.fn<(voci: ComputoVoceLocal[]) => void>();
    render(<VoiceComputoDialog open onOpenChange={vi.fn()} onConfirmVoci={onConfirmVoci} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Posa di pavimento in tutta la casa" } });
    fireEvent.click(screen.getByRole("button", { name: "Genera voci" }));

    const quantita = await screen.findByLabelText(/Q\.tà/);
    const prezzo = screen.getByLabelText(/Prezzo €/);
    riscrivi(quantita, "1.020,5");
    riscrivi(prezzo, "1.250x");
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi al computo/ }));
    expect(onConfirmVoci).not.toHaveBeenCalled();
    expect(prezzo).toHaveFocus();

    riscrivi(prezzo, "1.250");
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi al computo/ }));
    expect(onConfirmVoci.mock.calls[0][0][0]).toMatchObject({ quantita: 1020.5, prezzo_unitario_computo: 1250, importo_computo: 1275625 });
  });
});

describe("finanziamento nel PDF", () => {
  it("un TAN che non si legge non diventa «tasso zero»", () => {
    const onChange = vi.fn();
    render(<FinanziamentoPromoField rawValue={{ attivo: true, rate: 24, tan_pct: 5 }} onChange={onChange} />);
    const tan = screen.getByRole("textbox");
    expect(tan).toHaveValue("5");
    riscrivi(tan, "3,9%");
    expect(onChange).toHaveBeenLastCalledWith({ attivo: true, rate: 24, tan_pct: 3.9 });
    expect(screen.getByRole("alert")).toHaveTextContent("Numero non valido");
    expect(screen.queryByText(/a tasso zero/)).toBeNull();
  });
});
