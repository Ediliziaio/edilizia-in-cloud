import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FornitoreCombobox } from "@/components/orders/FornitoreCombobox";
import type { FornitoreDocumento } from "@/lib/documentiOperativi/fornitore";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= () => {};
afterEach(cleanup);

const fornitori: FornitoreDocumento[] = [
  { id: "uno", name: "EDIL PIÙ", email: "info@esempio.it", email_ordini: "ordini@esempio.it", vat_number: "IT01234567890" },
  { id: "due", name: "Bianchi Serramenti", email: "bianchi@esempio.it" },
  { id: "tre", name: "EDIL PIÙ inattivo", is_active: false },
];

function apri(rows = fornitori) {
  const onChange = vi.fn();
  const view = render(<FornitoreCombobox fornitori={rows} value="" onChange={onChange} />);
  fireEvent.click(screen.getByRole("combobox", { name: "Fornitore" }));
  const input = screen.getByPlaceholderText("Cerca nome, email o partita IVA…");
  const cerca = (value: string) => fireEvent.change(input, { target: { value } });
  return { ...view, onChange, cerca, input };
}

describe("ricerca fornitore nella creazione OdA e nelle RdO", () => {
  it("il nome completo senza accenti trova lo stesso risultato del nome con l’ultima lettera cancellata", () => {
    const { cerca } = apri();
    cerca("EDIL PI");
    expect(screen.getByRole("option", { name: /EDIL PIÙ/ })).toBeVisible();
    cerca("EDIL PIU");
    expect(screen.getByRole("option", { name: /EDIL PIÙ/ })).toBeVisible();
    expect(screen.queryByText("Nessun fornitore trovato.")).not.toBeInTheDocument();
  });

  it.each(["Bianchi   Serramenti", "serramenti bianchi", "  BIANCHI\u00a0SERRAMENTI  "])("trova un nome con spazi o parole riordinate: %s", (query) => {
    const { cerca } = apri();
    cerca(query);
    expect(screen.getByRole("option", { name: /Bianchi Serramenti/ })).toBeVisible();
  });

  it.each(["info@esempio.it", "ordini@esempio.it", "01234567890"])("cerca anche nei recapiti registrati e nella partita IVA: %s", (query) => {
    const { cerca, onChange } = apri();
    cerca(query);
    fireEvent.click(screen.getByRole("option", { name: /EDIL PIÙ/ }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("uno");
  });

  it("trova i fornitori caricati mentre il campo contiene già la ricerca", async () => {
    const { cerca, rerender, onChange } = apri([]);
    cerca("EDIL PIU");
    rerender(<FornitoreCombobox fornitori={fornitori} value="" onChange={onChange} />);
    await waitFor(() => expect(screen.getByRole("option", { name: /EDIL PIÙ/ })).toBeVisible());
  });

  it("durante il caricamento conserva la ricerca senza dichiarare il fornitore inesistente", async () => {
    const onChange = vi.fn();
    const view = render(<FornitoreCombobox fornitori={[]} value="" onChange={onChange} isLoading />);
    fireEvent.click(screen.getByRole("combobox", { name: "Fornitore" }));
    fireEvent.change(screen.getByPlaceholderText("Cerca nome, email o partita IVA…"), { target: { value: "Bianchi Serramenti" } });
    expect(screen.getByRole("status")).toHaveTextContent("Caricamento fornitori…");
    expect(screen.queryByText("Nessun fornitore trovato.")).not.toBeInTheDocument();
    view.rerender(<FornitoreCombobox fornitori={fornitori} value="" onChange={onChange} />);
    expect(await screen.findByRole("option", { name: /Bianchi Serramenti/ })).toBeVisible();
    expect(screen.getByPlaceholderText("Cerca nome, email o partita IVA…")).toHaveValue("Bianchi Serramenti");
  });

  it("un errore di rete permette di riprovare senza cancellare il testo", async () => {
    const onChange = vi.fn(), onRetry = vi.fn();
    const view = render(<FornitoreCombobox fornitori={[]} value="" onChange={onChange} isError onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("combobox", { name: "Fornitore" }));
    fireEvent.change(screen.getByPlaceholderText("Cerca nome, email o partita IVA…"), { target: { value: "Bianchi" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Elenco fornitori non disponibile.");
    expect(screen.queryByText("Nessun fornitore trovato.")).not.toBeInTheDocument();
    expect(fireEvent.keyDown(screen.getByRole("button", { name: "Riprova fornitori" }), { key: "Enter", code: "Enter" })).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Riprova fornitori" }));
    expect(onRetry).toHaveBeenCalledOnce();
    view.rerender(<FornitoreCombobox fornitori={fornitori} value="" onChange={onChange} />);
    expect(await screen.findByRole("option", { name: /Bianchi Serramenti/ })).toBeVisible();
  });

  it("riaprendo il popup riparte dall’elenco completo e la scelta restituisce sempre l’ID", async () => {
    const { cerca, onChange } = apri();
    cerca("Bianchi");
    fireEvent.click(screen.getByRole("option", { name: /Bianchi Serramenti/ }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("due");
    fireEvent.click(screen.getByRole("combobox", { name: "Fornitore" }));
    expect(screen.getByPlaceholderText("Cerca nome, email o partita IVA…")).toHaveValue("");
    expect(await screen.findAllByRole("option")).toHaveLength(2);
  });

  it("non propone fornitori inattivi e ripristina i risultati cancellando la ricerca", () => {
    const { cerca } = apri();
    cerca("fornitore inesistente");
    expect(screen.getByText("Nessun fornitore trovato.")).toBeVisible();
    cerca("");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(screen.queryByText("EDIL PIÙ inattivo")).not.toBeInTheDocument();
  });

  it("mostra subito al primo posto la ragione sociale esatta dopo una ricerca diversa, senza cancellare una lettera", () => {
    const { cerca } = apri([
      { id: "a", name: "A.D.M. SCAVI E COSTRUZIONI SRL" },
      { id: "b", name: "AGRI-ZOO SAN MARINO SRL" },
      { id: "c", name: "SANTAMBROGIO SRL" },
      { id: "d", name: "SARI SRL" },
    ]);
    cerca("SANTAMBROGIO SRL");
    cerca("SARI SRL");
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("SARI SRL");
  });
});
