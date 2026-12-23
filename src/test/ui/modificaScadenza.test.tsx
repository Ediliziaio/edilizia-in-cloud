import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ModificaScadenzaDialog } from "@/components/scadenzario/ModificaScadenzaDialog";
import { percheScadenzaNonModificabile } from "@/lib/finance/modificaScadenza";
import type { Scadenza } from "@/hooks/useScadenzario";
import { IMPORTI_BATTUTI, riscrivi } from "../helpers/battiTasti";

const scadenza = { id: "s1", description: "Saldo materiale", amount: 120, due_date: "2026-11-30", payment_method: "bonifico", notes: "", status: "da_pagare", paid_amount: 0, is_auto_generated: false, invoice_id: null, cost_id: null, order_item_id: null, prima_nota_entry_id: null } as Scadenza;
afterEach(cleanup);

describe("modifica delle scadenze manuali", () => {
  it("precompila e salva una virgola decimale, senza alterare i collegamenti", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(<ModificaScadenzaDialog scadenza={scadenza} onClose={vi.fn()} onConfirm={onConfirm} isPending={false} />);
    expect(screen.getByLabelText("Descrizione")).toHaveValue("Saldo materiale");
    fireEvent.change(screen.getByLabelText("Importo (€)"), { target: { value: "130,50" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ amount: 130.5, due_date: "2026-11-30" })));
    expect(onConfirm.mock.calls[0][0]).not.toHaveProperty("invoice_id");
  });
  it("mostra l'errore e conserva i dati se il server rifiuta la modifica", async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error("La scadenza è cambiata. Ricarica l'elenco."));
    render(<ModificaScadenzaDialog scadenza={scadenza} onClose={vi.fn()} onConfirm={onConfirm} isPending={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ricarica");
    expect(screen.getByLabelText("Descrizione")).toHaveValue("Saldo materiale");
  });
  it("blocca i valori non validi e impedisce un secondo invio prima dell'esito", () => {
    const onConfirm = vi.fn(() => new Promise(() => {}));
    render(<ModificaScadenzaDialog scadenza={scadenza} onClose={vi.fn()} onConfirm={onConfirm} isPending={false} />);
    fireEvent.change(screen.getByLabelText("Importo (€)"), { target: { value: "-2" } });
    expect(screen.getByRole("button", { name: "Salva modifiche" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Importo (€)"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
  it("esclude fatture, costi, rate di commessa e scadenze con pagamenti", () => {
    expect(percheScadenzaNonModificabile(scadenza)).toBeNull();
    for (const patch of [{ invoice_id: "f" }, { cost_id: "c" }, { order_item_id: "r" }, { is_auto_generated: true }]) expect(percheScadenzaNonModificabile({ ...scadenza, ...patch })).toMatch(/documento/);
    expect(percheScadenzaNonModificabile({ ...scadenza, paid_amount: 10 })).toMatch(/pagamenti/);
    expect(percheScadenzaNonModificabile({ ...scadenza, status: "annullata" })).toMatch(/annullata/);
  });
});

describe("l'importo battuto un tasto alla volta", () => {
  const apri = (s: Scadenza = scadenza) => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(<ModificaScadenzaDialog scadenza={s} onClose={vi.fn()} onConfirm={onConfirm} isPending={false} />);
    return { onConfirm, campo: screen.getByLabelText("Importo (€)") };
  };
  const salva = () => screen.getByRole("button", { name: "Salva modifiche" });

  it.each(IMPORTI_BATTUTI)("«%s» si salva %s", async (scritto, letto) => {
    const { onConfirm, campo } = apri();
    riscrivi(campo, scritto);
    expect(campo).toHaveValue(scritto);
    fireEvent.click(salva());
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ amount: letto })));
  });
  it("«12o» dice il motivo sul campo e non si salva", () => {
    const { campo } = apri();
    riscrivi(campo, "12o");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Numero non valido")).toBeInTheDocument();
    expect(salva()).toBeDisabled();
  });
  it("quello già salvato si rivede con la virgola", () => {
    expect(apri({ ...scadenza, amount: 1250.5 }).campo).toHaveValue("1250,5");
  });
});
