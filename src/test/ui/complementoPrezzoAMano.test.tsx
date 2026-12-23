/**
 * Il prezzo scritto a mano su un complemento del listino resta, come quello della finestra (23/12/2026: «Sì, anche lì»).
 *
 * Il campo «Prezzo cad.» si scriveva già, ma cambiando una misura, i pezzi o la finestra tornava il prezzo del listino,
 * senza dirlo: il prezzo concordato per quella tapparella spariva.
 */
import { useState, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { articoloEsempio, asseEsempio, valoreEsempio } from "@/lib/listino/esempiListino";
import { conTotale } from "@/lib/serramenti/complementiFinestra";
import { haPrezzoAMano, segnaPrezzoAMano } from "@/lib/serramenti/prezzoAManoRiga";
import type { SrAccessorioRow, SrSerramentoRow } from "@/types/serramenti";

const { dati } = vi.hoisted(() => ({ dati: { famiglia: null as unknown, griglia: [] as unknown[] } }));
vi.mock("sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/serramenti/queries", () => ({
  useListinoGriglia: () => ({ data: dati.griglia, isLoading: false }),
  opzioniGriglia: () => ({ queryKey: ["griglia"], queryFn: async () => dati.griglia }),
}));
vi.mock("@/hooks/useFamilies", () => ({ useFamily: () => ({ family: dati.famiglia, isLoading: false }) }));

import { ComplementoRiga } from "@/components/serramenti/ComplementiFinestra";
import { useComplementiFinestre } from "@/components/serramenti/useComplementiFinestre";

/** 100 €/m²: su 1000 × 2000 fa 200 €. */
const tapparella = articoloEsempio("tap", "Tapparella PVC", {
  macrocategoria_id: "m-tap", modalita_prezzo_base: "mq", prezzo_base_vendita: 100,
  axes: [asseEsempio("tap-colore", "Colore", [valoreEsempio("bianco", "Bianco", { is_default: true })])],
});
const codiceColore = tapparella.axes[0].codice;
const SCELTE = { [codiceColore]: "bianco" };

/** A griglia: fino a 1000 di larghezza 200 €, fino a 1600 300 €. */
const aGriglia = { ...tapparella, modalita_prezzo_base: "griglia" } as typeof tapparella;
const casella = (id: string, valore_x: number, prezzo_vendita: number) => ({
  id, valore_x, valore_y: 2200, prezzo_vendita, prezzo_acquisto: 0, supplier_product_line_id: null as string | null, supplier_catalog_id: null as string | null,
});

beforeEach(() => {
  dati.famiglia = tapparella;
  dati.griglia = [];
});
beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
});
afterEach(() => cleanup());

const complemento = (extra: Partial<SrAccessorioRow> = {}) => ({
  id: "c1", progetto_id: "p", company_id: "az", position: 0, tipo: "tapparella", descrizione: "Tapparella PVC", quantita: 1,
  larghezza_mm: 1000, altezza_mm: 2000, profondita_mm: null, prezzo_unitario: 200, prezzo_totale: 200, listino_voce_id: null,
  serramento_id: "f1", note: null, posa_esclusa: false, family_id: "tap", valori_assi: SCELTE, scelte_assi: {},
  modalita_prezzo: "mq", supplier_catalog_id: null, supplier_product_line_id: null, created_at: "", updated_at: "", ...extra,
}) as SrAccessorioRow;
const aMano = (prezzo: number, extra: Partial<SrAccessorioRow> = {}) =>
  complemento({ prezzo_unitario: prezzo, prezzo_totale: prezzo, valori_assi: segnaPrezzoAMano(SCELTE, prezzo), ...extra });

type Patch = Partial<SrAccessorioRow>;
function Riga({ iniziale, onPatch }: { iniziale: SrAccessorioRow; onPatch: (p: Patch) => void }) {
  const [a, setA] = useState(iniziale);
  return (
    <ComplementoRiga
      a={a}
      tariffePrezzi={new Map()}
      supplierLineMap={new Map()}
      onPatch={(p) => { onPatch(p); setA((r) => ({ ...r, ...conTotale(r, p) })); }}
      onElimina={() => {}}
    />
  );
}
function monta(iniziale = complemento()) {
  const onPatch = vi.fn<(p: Patch) => void>();
  render(<Riga iniziale={iniziale} onPatch={onPatch} />);
  return onPatch;
}
const campo = (nome: string) => screen.getByLabelText(nome) as HTMLInputElement;
const scrivi = (nome: string, valore: string) => {
  fireEvent.change(campo(nome), { target: { value: valore } });
  fireEvent.blur(campo(nome));
};
const PREZZO = "Prezzo cad. (€)";
const torna = () => screen.queryByRole("button", { name: /Torna al prezzo di listino/ });

describe("la riga del complemento", () => {
  it("il prezzo scritto a mano resta quando cambiano misure e pezzi", () => {
    const onPatch = monta();
    expect(torna()).toBeNull();
    scrivi(PREZZO, "150");
    const p = onPatch.mock.calls[0][0];
    expect(p.prezzo_unitario).toBe(150);
    expect(haPrezzoAMano({ prezzo_unitario: 150, valori_assi: p.valori_assi! })).toBe(true);
    expect(p.valori_assi).toMatchObject(SCELTE);
    scrivi("Largh.", "1500");
    expect(onPatch).toHaveBeenLastCalledWith({ larghezza_mm: 1500 });
    scrivi("Pezzi", "2");
    expect(onPatch).toHaveBeenLastCalledWith({ quantita: 2 });
    expect(campo(PREZZO).value).toBe("150");
  });

  it("dice quanto farebbe il listino adesso e un tocco ci torna; poi segue di nuovo le misure", () => {
    const onPatch = monta(aMano(150, { larghezza_mm: 1500 }));
    expect(torna()!.textContent).toContain("€ 300");
    fireEvent.click(torna()!);
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: 300, valori_assi: SCELTE });
    expect(torna()).toBeNull();
    scrivi("Largh.", "1000");
    expect(onPatch.mock.calls.at(-1)![0]).toMatchObject({ larghezza_mm: 1000, prezzo_unitario: 200 });
  });

  it("campo svuotato: torna il prezzo di prima e non si salva niente; riscrivere quello del listino non è «a mano»", () => {
    const onPatch = monta();
    scrivi(PREZZO, "");
    expect(onPatch).not.toHaveBeenCalled();
    expect(campo(PREZZO).value).toBe("200");
    scrivi(PREZZO, "150");
    scrivi(PREZZO, "200");
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: 200, valori_assi: SCELTE });
  });

  it("senza misure ma col prezzo a mano non chiede le misure per calcolarlo", () => {
    monta(aMano(150, { larghezza_mm: null, altezza_mm: null }));
    expect(screen.queryByText(/il prezzo del listino si calcola da lì/)).toBeNull();
  });

  it("a griglia: il prezzo resta, la casella del listino (da cui si legge il costo) segue le misure", () => {
    dati.famiglia = aGriglia;
    dati.griglia = [casella("g1", 1000, 200), casella("g2", 1600, 300)];
    const onPatch = monta(aMano(150, { modalita_prezzo: "griglia", listino_voce_id: "g1" }));
    scrivi("Largh.", "1500");
    expect(onPatch).toHaveBeenLastCalledWith({ larghezza_mm: 1500, listino_voce_id: "g2" });
  });

  it("un complemento fuori listino resta com'era: il prezzo si scrive e si può svuotare, senza segni", () => {
    const onPatch = monta(complemento({ family_id: null, modalita_prezzo: null, valori_assi: null }));
    scrivi(PREZZO, "80");
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: 80 });
    scrivi(PREZZO, "");
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: null });
  });
});

describe("la finestra cambia", () => {
  const finestra = { id: "f1", tipologia: "finestra_2ante", tipologia_label: "Finestra", family_id: "fin", larghezza_mm: 1000, altezza_mm: 2000, quantita: 1, posa_esclusa: false } as SrSerramentoRow;
  const cambia = async (c: SrAccessorioRow, dopo: Partial<SrSerramentoRow>, famiglia = tapparella) => {
    const aggiorna = vi.fn();
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useComplementiFinestre({
      serramenti: [finestra], accessori: [c], famiglie: [famiglia], macrocategorie: [], categorie: [],
      tariffePrezzi: new Map(), supplierLineMap: new Map(),
      salvataggi: { aggiungi: async () => {}, aggiorna, elimina: vi.fn(), inCorso: false },
    }), { wrapper });
    await act(async () => { await result.current.seguiLaFinestra(finestra, { ...finestra, ...dopo }); });
    return aggiorna;
  };

  it("il complemento prende misure, pezzi e posa nuovi e tiene il prezzo a mano, col totale giusto", async () => {
    const aggiorna = await cambia(aMano(150), { larghezza_mm: 1500, quantita: 3, posa_esclusa: true });
    expect(aggiorna).toHaveBeenCalledTimes(1);
    expect(aggiorna).toHaveBeenCalledWith("c1", { larghezza_mm: 1500, quantita: 3, posa_esclusa: true, prezzo_totale: 450 });
  });

  it("a griglia: la casella segue; con misure fuori dal listino il prezzo a mano non si cancella", async () => {
    dati.griglia = [casella("g1", 1000, 200), casella("g2", 1600, 300)];
    const c = aMano(150, { modalita_prezzo: "griglia", listino_voce_id: "g1" });
    expect(await cambia(c, { larghezza_mm: 1500 }, aGriglia)).toHaveBeenCalledWith("c1", { larghezza_mm: 1500, listino_voce_id: "g2" });
    expect(await cambia(c, { larghezza_mm: 4000 }, aGriglia)).toHaveBeenCalledWith("c1", { larghezza_mm: 4000 });
  });

  it("senza prezzo a mano continua a seguire il listino", async () => {
    const aggiorna = await cambia(complemento(), { larghezza_mm: 1500 });
    expect(aggiorna).toHaveBeenCalledWith("c1", { larghezza_mm: 1500, prezzo_unitario: 300, prezzo_totale: 300 });
  });
});
