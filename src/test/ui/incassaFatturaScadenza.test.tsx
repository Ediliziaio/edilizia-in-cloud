/** «Incassa» nello Scadenzario su una fattura emessa dal programma: registra sulla fattura (29/12/2026). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { DocumentoFiscale } from "@/types/fatturazione";

const m = vi.hoisted(() => ({ lettura: {} as { data?: unknown; isError?: boolean }, dialogo: vi.fn(), errore: vi.fn() }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({ useDocumentoFiscale: () => m.lettura }));
vi.mock("sonner", () => ({ toast: { error: m.errore } }));
vi.mock("@/components/fatturazione/SegnaPagataDialog", () => ({ SegnaPagataDialog: (p: unknown) => { m.dialogo(p); return <div role="dialog" />; } }));
import { IncassaFatturaScadenza } from "@/components/scadenzario/IncassaFatturaScadenza";
import { fatturaDellaScadenza } from "@/lib/finance/fontiScadenzario";
import pagina from "@/pages/azienda/billing/Scadenzario.tsx?raw";

const ID = "6e231602-73ea-4177-b50e-4d1220d73475";
const fattura = (x: Partial<DocumentoFiscale> = {}) => ({ id: ID, numero: "FT-1", totale_da_pagare: 660, importo_pagato: 300, stornato: 110, ...x }) as DocumentoFiscale;
const onClose = vi.fn(), onApri = vi.fn();
const monta = () => render(<IncassaFatturaScadenza documentoId={ID} importo={120} onClose={onClose} onApriDocumento={onApri} />);
beforeEach(() => { vi.clearAllMocks(); m.lettura = {}; });
afterEach(cleanup);

describe("incasso di una fattura dallo Scadenzario", () => {
  it("riconosce la fattura solo nelle entrate", () => {
    expect(fatturaDellaScadenza({ direction: "entrata", notes: `Rata 1 [DOC:${ID}]` })).toBe(ID);
    expect(fatturaDellaScadenza({ direction: "uscita", notes: `[DOC:${ID}]` })).toBeNull();
    expect(fatturaDellaScadenza({ direction: "entrata", notes: null })).toBeNull();
  });
  it("apre l'incasso della fattura e propone la rata", () => {
    m.lettura = { data: fattura() };
    monta();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(m.dialogo).toHaveBeenCalledWith(expect.objectContaining({ open: true, importoProposto: 120, fatture: [expect.objectContaining({ id: ID })] }));
    expect(onClose).not.toHaveBeenCalled();
  });
  it("senza niente da incassare apre la fattura", async () => {
    m.lettura = { data: fattura({ importo_pagato: 550 }) };
    monta();
    await waitFor(() => expect(onApri).toHaveBeenCalledExactlyOnceWith(ID));
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("se la fattura non si legge lo dice", async () => {
    m.lettura = { isError: true };
    monta();
    await waitFor(() => expect(m.errore).toHaveBeenCalledOnce());
    expect(onApri).not.toHaveBeenCalled();
  });
  it("la pagina sceglie la fattura prima del modulo delle scadenze", () => {
    expect(pagina).toMatch(/if \(documentoId\) setIncassaFattura\([\s\S]{0,160}else setPayDialog\(s\)/);
  });
});
