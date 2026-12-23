/**
 * La riga chiusa di «Composizione offerta»: una voce per riga, coi numeri modificabili lì (regola del 23/12/2026).
 *
 * Prima larghezza, altezza, quantità e prezzo erano solo da leggere: per cambiarne uno bisognava aprire la finestra,
 * una alla volta. Aprire serve ancora per colori, varianti, posa e complementi.
 */
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FamilyWithAxes } from "@/types/articleFamily";
import type { SrSerramentoRow } from "@/types/serramenti";
import { comeListinoFamily } from "@/lib/serramenti/pickerListino";
import { haPrezzoAMano, segnaPrezzoAMano } from "@/lib/serramenti/prezzoAManoRiga";
import { finestraSalamander, idColore } from "../fixtures/finestraSalamander";

const { dati } = vi.hoisted(() => ({ dati: { famiglie: [] as unknown[], nessuno: [] as unknown[] } }));

vi.mock("@/lib/serramenti/queries", () => ({ useListinoGriglia: () => ({ data: dati.nessuno, isLoading: false }), useMacroFields: () => ({ data: dati.nessuno, isLoading: false }) }));
vi.mock("@/hooks/useFamilies", () => ({
  useFamily: (id: string | null | undefined) => ({ family: (dati.famiglie as FamilyWithAxes[]).find((f) => f.id === id) ?? null, isLoading: false }),
}));
vi.mock("@/hooks/useSchedeLinea", () => ({ useSchedeLinea: () => ({ indice: new Map() }) }));
vi.mock("@/hooks/useListinoCategorie", () => ({ useListinoCategorie: () => ({ categorie: dati.nessuno, isLoading: false }) }));
vi.mock("@/hooks/useListinoMacrocategorie", () => ({ useListinoMacrocategorie: () => ({ macrocategorie: dati.nessuno, isLoading: false }) }));

import { SerramentoRow } from "@/components/serramenti/StepBom";

vi.setConfig({ testTimeout: 30_000 });

beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});
beforeEach(() => {
  dati.famiglie = [finestraSalamander("f2a")];
  localStorage.clear();
});
afterEach(() => cleanup());

type Patch = Partial<SrSerramentoRow>;

/** 1200 × 1400, a mq 600 €/m² = 1.008 € al pezzo, due pezzi. */
function posizione(extra: Patch = {}): SrSerramentoRow {
  const c = idColore("f2a");
  return {
    id: "r1", progetto_id: "p", company_id: "c", position: 0, tipologia: "finestra_2ante", tipologia_label: "Finestra 2 Ante",
    ambiente: "Soggiorno", materiale: null, serie: null, vetro: null, vetro_specs: null, apertura: null,
    colore_interno: null, colore_esterno: null, larghezza_mm: 1200, altezza_mm: 1400, quantita: 2, metri_quadri: 3.36,
    family_id: "f2a", macrocategoria_override_id: null, listino_voce_id: null, supplier_catalog_id: null, supplier_product_line_id: null,
    prezzo_unitario: 1008, prezzo_totale: 2016,
    valori_assi: { colore: c.bianco, telaio: "f2a-telaio-l" }, scelte_assi: {},
    foto_storage_path: null, foto_render_path: null, note: null, posa_esclusa: false, created_at: "", updated_at: "",
    ...extra,
  } as SrSerramentoRow;
}

const FUORI_LISTINO: Patch = { family_id: null, tipologia: "voce_manuale", valori_assi: {}, prezzo_unitario: 750, prezzo_totale: 1500 };

function Riga({ iniziale, onPatch, onToggle, listino, aperta, ...complementi }: {
  testoComplementi?: string; importoComplementi?: number; richiestaBulkPosa?: { nonce: number; esclusa: boolean } | null; iniziale: SrSerramentoRow; onPatch: (p: Patch) => void; onToggle: () => void; listino: boolean; aperta: boolean;
}) {
  const [riga, setRiga] = useState(iniziale);
  const f = (dati.famiglie as FamilyWithAxes[]).find((x) => x.id === riga.family_id);
  return (
    <SerramentoRow
      serramento={riga}
      index={0}
      expanded={aperta}
      onToggle={onToggle}
      onPatch={(p) => { onPatch(p); setRiga((r) => ({ ...r, ...p })); }}
      onDuplicate={() => {}}
      onDelete={() => {}}
      family={listino && f ? comeListinoFamily(f) : undefined}
      macroId={undefined}
      macroNome="Serramenti"
      tariffePrezzi={new Map()}
      supplierLineMap={new Map()}
      richiestaBulk={null}
      richiestaBulkColore={null}
      richiestaBulkPosa={null}
      {...complementi}
    />
  );
}

function monta(riga = posizione(), { listino = true, aperta = false, ...complementi }: { listino?: boolean; aperta?: boolean; testoComplementi?: string; importoComplementi?: number; richiestaBulkPosa?: { nonce: number; esclusa: boolean } } = {}) {
  const onPatch = vi.fn<(p: Patch) => void>();
  const onToggle = vi.fn();
  render(<Riga iniziale={riga} onPatch={onPatch} onToggle={onToggle} listino={listino} aperta={aperta} {...complementi} />);
  return { onPatch, onToggle };
}

const PREZZO = "Prezzo unitario (€)";
const riga = () => within(screen.getByRole("group", { name: "Riga 1" }));
const campo = (nome: string) => riga().getByRole("spinbutton", { name: nome }) as HTMLInputElement;
const scrivi = (nome: string, valore: string) => {
  fireEvent.change(campo(nome), { target: { value: valore } });
  fireEvent.blur(campo(nome));
};

describe("La riga chiusa si corregge senza aprirla", () => {
  it("quantità: si scrive lì, col prezzo ricalcolato, e la riga resta chiusa", async () => {
    const { onPatch, onToggle } = monta();
    expect(campo("Quantità").value).toBe("2");
    fireEvent.click(campo("Quantità"));
    fireEvent.change(campo("Quantità"), { target: { value: "3" } });
    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(1));
    expect(onPatch.mock.calls[0][0]).toEqual({ quantita: 3, prezzo_unitario: 1008 });
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("larghezza e altezza: il prezzo a m² segue la misura nuova", () => {
    const { onPatch } = monta();
    scrivi("Larghezza in mm", "2400");
    expect(onPatch).toHaveBeenLastCalledWith({ larghezza_mm: 2400, prezzo_unitario: 2016 });
    scrivi("Altezza in mm", "700");
    expect(onPatch).toHaveBeenLastCalledWith({ altezza_mm: 700, prezzo_unitario: 1008 });
  });

  it("prezzo calcolato dal listino: c'è già scritto e si può cambiare lì", () => {
    const { onPatch } = monta();
    expect(campo(PREZZO).value).toBe("1008");
    expect(riga().getByText(/2\.016/)).toBeTruthy();
    expect(riga().queryByRole("button", { name: /Torna al prezzo di listino/ })).toBeNull();
    scrivi(PREZZO, "950");
    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch.mock.calls[0][0].prezzo_unitario).toBe(950);
    expect(onPatch.mock.calls[0][0].valori_assi).toMatchObject(posizione().valori_assi);
  });

  it("il prezzo a mano resta quando cambiano quantità, misure e posa", () => {
    const { onPatch } = monta();
    scrivi(PREZZO, "950");
    scrivi("Quantità", "3");
    expect(onPatch).toHaveBeenLastCalledWith({ quantita: 3 });
    scrivi("Larghezza in mm", "2400");
    expect(onPatch).toHaveBeenLastCalledWith({ larghezza_mm: 2400 });
    expect(campo(PREZZO).value).toBe("950");
    cleanup();
    const posa = monta(posizione({ prezzo_unitario: 950, valori_assi: segnaPrezzoAMano(posizione().valori_assi, 950) }), { richiestaBulkPosa: { nonce: 1, esclusa: true } });
    expect(posa.onPatch).toHaveBeenLastCalledWith({ posa_esclusa: true });
  });

  it("si vede quanto farebbe il listino con le misure di adesso, e un tocco ci torna", () => {
    const { onPatch } = monta();
    scrivi(PREZZO, "950");
    scrivi("Larghezza in mm", "2400");
    const torna = riga().getByRole("button", { name: /Torna al prezzo di listino/ });
    expect(torna.textContent).toMatch(/listino € 2\.016/);
    fireEvent.click(torna);
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: 2016, valori_assi: posizione().valori_assi });
    expect(campo(PREZZO).value).toBe("2016");
    expect(riga().queryByRole("button", { name: /Torna al prezzo di listino/ })).toBeNull();
    // Di nuovo del listino: segue le misure.
    scrivi("Altezza in mm", "700");
    expect(onPatch).toHaveBeenLastCalledWith({ altezza_mm: 700, prezzo_unitario: 1008 });
  });

  it("campo svuotato per sbaglio: torna il prezzo di prima e non si salva niente; riscrivere quello del listino non è «a mano»", () => {
    const { onPatch } = monta();
    scrivi(PREZZO, "");
    expect(onPatch).not.toHaveBeenCalled();
    expect(campo(PREZZO).value).toBe("1008");
    scrivi(PREZZO, "950");
    scrivi(PREZZO, "1008");
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: 1008, valori_assi: posizione().valori_assi });
    expect(riga().queryByRole("button", { name: /Torna al prezzo di listino/ })).toBeNull();
  });

  it("tre decimali: si salva il prezzo arrotondato al centesimo, lo stesso del segno «a mano»", () => {
    const { onPatch } = monta();
    scrivi(PREZZO, "720.558");
    const p = onPatch.mock.calls[0][0];
    expect(p.prezzo_unitario).toBe(720.56);
    expect(haPrezzoAMano({ prezzo_unitario: p.prezzo_unitario!, valori_assi: p.valori_assi! })).toBe(true);
  });

  it("nella riga aperta il prezzo del listino si cambia allo stesso modo", () => {
    const { onPatch } = monta(posizione(), { aperta: true });
    const prezzo = () => screen.getByRole("spinbutton", { name: PREZZO }) as HTMLInputElement;
    expect(prezzo().readOnly).toBe(false);
    fireEvent.change(prezzo(), { target: { value: "900" } });
    fireEvent.blur(prezzo());
    expect(onPatch.mock.calls[0][0].prezzo_unitario).toBe(900);
    fireEvent.click(screen.getByRole("button", { name: /Torna al prezzo di listino/ }));
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: 1008, valori_assi: posizione().valori_assi });
  });

  it("voce fuori listino: il prezzo si scrive nella riga e le misure non lo toccano", () => {
    const { onPatch } = monta(posizione(FUORI_LISTINO), { listino: false });
    scrivi("Prezzo unitario (€)", "820.5");
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: 820.5 });
    scrivi("Larghezza in mm", "900");
    expect(onPatch).toHaveBeenLastCalledWith({ larghezza_mm: 900 });
  });

  it("prezzo ancora da scrivere: campo vuoto, e uscirne senza scrivere non salva niente", () => {
    const { onPatch } = monta(posizione({ ...FUORI_LISTINO, prezzo_unitario: 0, prezzo_totale: 0 }), { listino: false });
    expect(campo("Prezzo unitario (€)").value).toBe("");
    fireEvent.blur(campo("Prezzo unitario (€)"));
    expect(onPatch).not.toHaveBeenCalled();
  });

  it("un abbuono scritto col meno vale anche nella riga chiusa, come in quella aperta", () => {
    const { onPatch } = monta(posizione(FUORI_LISTINO), { listino: false });
    scrivi("Prezzo unitario (€)", "-50");
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: -50 });
  });

  it("i complementi hanno il loro importo accanto al nome: quello della riga è della sola finestra", () => {
    monta(posizione(), { testoComplementi: "Tapparella", importoComplementi: 189 });
    expect(riga().getByText(/con Tapparella/).textContent).toMatch(/con Tapparella \+ € 189/);
    cleanup();
    monta(posizione(), { testoComplementi: "Tapparella", importoComplementi: 0 });
    expect(riga().getByText(/con Tapparella/).textContent).not.toContain("€");
  });

  it("importo a corpo: solo l'importo, un pezzo", () => {
    const { onPatch } = monta(posizione({ ...FUORI_LISTINO, tipologia: "a_corpo", quantita: 1, note: "A CORPO" }), { listino: false });
    expect(riga().getAllByRole("spinbutton")).toHaveLength(1);
    scrivi("Importo vendita totale (€)", "1200");
    expect(onPatch).toHaveBeenLastCalledWith({ prezzo_unitario: 1200, quantita: 1 });
  });

  it("fornitura già configurata dal listino: le misure restano ferme, la quantità no", () => {
    monta(posizione({ fornitura_listino: { fornitore: "X", serie: "Y", codice: "Z", specifiche: "", vendita_unitaria: 500 } } as unknown as Patch));
    expect(campo("Larghezza in mm").readOnly).toBe(true);
    expect(campo("Altezza in mm").readOnly).toBe(true);
    expect(campo("Quantità").readOnly).toBe(false);
  });

  it("il nome apre la riga; aperta, i campi stanno solo nel dettaglio", () => {
    const { onToggle } = monta();
    fireEvent.click(riga().getByText(/Finestra 2 Ante/));
    expect(onToggle).toHaveBeenCalledTimes(1);
    cleanup();
    monta(posizione(), { aperta: true });
    expect(screen.getAllByRole("spinbutton", { name: "Quantità" })).toHaveLength(1);
  });
});
