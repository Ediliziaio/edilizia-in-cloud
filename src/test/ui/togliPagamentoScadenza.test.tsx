import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { AnnullaIncassoDialog } from "@/components/scadenzario/AnnullaIncassoDialog";
import ScadenzarioTable from "@/components/scadenzario/ScadenzarioTable";
import type { Scadenza } from "@/hooks/useScadenzario";
import { siAnnullaIncasso, siTogliePagamento } from "@/lib/finance/annulloIncassoScadenza";
import hook from "@/hooks/useScadenzario.ts?raw";
import pagina from "@/pages/azienda/billing/Scadenzario.tsx?raw";

const stipendio = (altro: Partial<Scadenza> = {}): Scadenza => ({
  id: "s-1", company_id: "az-1", tipo: "costo_aziendale", direction: "uscita", description: "Stipendio settembre 2026",
  amount: 1500, due_date: "2026-10-12", status: "pagata", paid_amount: 1500, paid_date: "2026-10-12", payment_method: "bonifico",
  invoice_id: null, order_id: null, supplier_id: null, cost_id: null, contact_id: null, order_item_id: null,
  prima_nota_entry_id: "pn-1", alert_days_before: 7, alert_sent_at: null, is_auto_generated: true, auto_source: "stipendio_cedolino",
  notes: null, is_recurring: false, created_at: "2026-10-01", updated_at: "2026-10-12",
  ...altro,
});

afterEach(cleanup);

describe("quali pagamenti si tolgono dallo Scadenzario", () => {
  it("stipendi, F24 e scadenze scritte a mano, pagati anche solo in parte", () => {
    expect(siTogliePagamento(stipendio())).toBe(true);
    expect(siTogliePagamento(stipendio({ auto_source: "f24_documento", tipo: "scadenza_fiscale", status: "parziale", paid_amount: 200 }))).toBe(true);
    expect(siTogliePagamento(stipendio({ auto_source: null, is_auto_generated: false }))).toBe(true);
  });
  it("non quelli di un costo o di una fattura: si tolgono da lì", () => {
    for (const altro of [{ cost_id: "c-1" }, { invoice_id: "f-1" }, { fattura_ricevuta_id: "f-2" }, { notes: "[DOC:abc]" }])
      expect(siTogliePagamento(stipendio(altro))).toBe(false);
  });
  it("non una scadenza aperta, senza movimento, o un incasso", () => {
    for (const altro of [{ status: "da_pagare" as const }, { status: "annullata" as const }, { prima_nota_entry_id: null as string | null }, { direction: "entrata" as const }])
      expect(siTogliePagamento(stipendio(altro))).toBe(false);
    expect(siAnnullaIncasso(stipendio())).toBe(false);
  });
});

describe("il comando e la conferma", () => {
  it("il clic chiede di togliere il pagamento senza aprire la riga", () => {
    const togli = vi.fn();
    const apriRiga = vi.fn();
    render(<ScadenzarioTable scadenze={[stipendio()]} onMarkPaid={vi.fn()} onCancel={vi.fn()} onAnnullaIncasso={togli} onRowClick={apriRiga} />);
    const pulsanti = screen.getAllByRole("button", { name: "Togli il pagamento di Stipendio settembre 2026" });
    expect(pulsanti).toHaveLength(2);
    fireEvent.click(pulsanti[1]);
    expect(togli).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "s-1" }));
    expect(apriRiga).not.toHaveBeenCalled();
  });
  it("in sola lettura e sui pagamenti dei costi il comando non c'è", () => {
    const { rerender } = render(<ScadenzarioTable scadenze={[stipendio()]} onMarkPaid={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Togli il pagamento/ })).toBeNull();
    rerender(<ScadenzarioTable scadenze={[stipendio({ cost_id: "c-1" })]} onMarkPaid={vi.fn()} onCancel={vi.fn()} onAnnullaIncasso={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Togli il pagamento/ })).toBeNull();
  });
  it("la conferma dice l'importo, che cosa succede alla busta e passa l'id", () => {
    const conferma = vi.fn();
    render(<AnnullaIncassoDialog scadenza={stipendio({ status: "parziale", paid_amount: 300 })} onClose={vi.fn()} onConfirm={conferma} isPending={false} />);
    const dialogo = screen.getByRole("alertdialog");
    expect(within(dialogo).getByRole("heading").textContent).toMatch(/Togliere il pagamento di 300/);
    expect(dialogo.textContent).toContain("torna da pagare e il movimento sparisce dalla prima nota");
    expect(dialogo.textContent).toContain("Anche la busta paga torna da pagare.");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Togli il pagamento" }));
    expect(conferma).toHaveBeenCalledExactlyOnceWith("s-1");
  });
  it("per un F24 non parla di buste paga", () => {
    render(<AnnullaIncassoDialog scadenza={stipendio({ auto_source: "f24_documento", description: "F24 settembre 2026" })} onClose={vi.fn()} onConfirm={vi.fn()} isPending={false} />);
    expect(screen.getByRole("alertdialog").textContent).not.toContain("busta paga");
  });
  it("la pagina manda le uscite al comando dei pagamenti, non a quello degli incassi", () => {
    expect(hook).toContain('supabase.rpc("togli_pagamento_scadenza"');
    expect(pagina).toMatch(/daAnnullare\?\.direction === "uscita" \? togliPagamento : annullaIncasso\)\.mutate/);
  });
});
