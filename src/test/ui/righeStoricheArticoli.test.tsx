import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { LegacyWorkReviewForm, type LegacyWorkRow } from "@/components/orders/LegacyWorkReview";

/** 23/12/2026 — Un articolo appena preparato, senza prezzo né fornitore, finiva tra le «righe storiche da rivedere». */
const riga = (extra: Partial<LegacyWorkRow> = {}): LegacyWorkRow => ({ id: "a", name: "Gres", quantity: 10, status: "da_ordinare", supplier_id: null, stock_item_id: null, purchase_price: 0, ...extra } as LegacyWorkRow);
afterEach(cleanup);
describe("righe storiche da rivedere", () => {
  it("l'articolo preparato adesso non è una riga storica", () => {
    const { container } = render(<LegacyWorkReviewForm items={[riga({ origine_materiale: "nuovo_articolo" })]} onSave={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("quella importata senza origine resta da classificare", () => {
    render(<LegacyWorkReviewForm items={[riga()]} onSave={vi.fn()} />);
    expect(screen.getByText("Rivedi le righe storiche: lavorazioni o materiali")).toBeInTheDocument();
    expect(screen.getAllByText("Gres").length).toBeGreaterThan(0);
    // Il numero di righe da guardare è già sulla testa del riquadro, da chiuso.
    expect(screen.getByText("Rivedi le righe storiche: lavorazioni o materiali").closest("summary")).toHaveTextContent(/materiali1$/);
  });
});
