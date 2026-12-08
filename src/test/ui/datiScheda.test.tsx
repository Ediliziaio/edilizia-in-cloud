import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";

/** Scheda «Dati» della commessa generale (14/11/2026). */
const m = vi.hoisted(() => ({ salva: vi.fn() }));
vi.mock("@/hooks/useCommesseGenerali", () => ({
  useSalvaDatiGenerale: () => ({ mutate: m.salva, isPending: false }),
  messaggioGenerale: (_e: unknown, cosa: string) => `errore ${cosa}`,
}));
vi.mock("@/components/orders/generali/ScegliCliente", () => ({
  ScegliCliente: ({ id, onCambia }: { id: string; onCambia: (v: string | null) => void }) => <button id={id} type="button" onClick={() => onCambia("cli-2")}>Scegli cliente</button>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useGeneraleUnita", () => ({ useUnitaGenerale: () => ({ data: undefined as unknown }) }));
vi.mock("@/hooks/useFornitoriAnagrafica", () => ({
  useFornitoriAnagrafica: () => ({ data: [{ id: "f1", nome: "DR ENGILAB Srl", telefono: "06 123456", email: "info@engilab.it", referente: null as string | null }] }),
  trovaFornitore: (lista: { nome: string }[] | undefined, nome: string) => lista?.find((f) => f.nome.toLowerCase() === nome.trim().toLowerCase()) ?? null,
}));
import { SchedaDati } from "@/components/orders/generali/moduli/DatiScheda";

const riepilogo = (modello: "appalto" | "sviluppo" | "compravendita", extra: Partial<RiepilogoGenerale["generale"]> = {}) => ({
  generale: { id: "g", codice: "O-1", nome: "Op", cliente: null, clienteId: null, modello, creataIl: null, valore: null, dati: {}, ...extra },
  figlie: [],
  permessi: { importi: true, costi: true, margini: true },
}) as unknown as RiepilogoGenerale;
const disegna = (r: RiepilogoGenerale, puoModificare = true) => render(<SchedaDati riepilogo={r} totali={{} as never} puoModificare={puoModificare} />);

beforeEach(() => m.salva.mockReset());
afterEach(cleanup);

describe("scheda Dati", () => {
  it("appalto: dice cosa manca e ha la sezione delle figure", () => {
    disegna(riepilogo("appalto"));
    expect(screen.getByRole("status")).toHaveTextContent("Da completare · 4");
    fireEvent.click(screen.getByRole("button", { name: "Indirizzo del cantiere" }));
    expect(screen.getByLabelText("Indirizzo del cantiere")).toHaveFocus();
    expect(screen.getByRole("region", { name: "Committente e figure" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Immobile acquistato" })).toBeNull();
  });

  it("distingue il nome del committente già scritto dal collegamento alla rubrica", () => {
    disegna(riepilogo("appalto", { cliente: "Condominio Demo" }));
    expect(screen.getByText("Condominio Demo · da collegare alla rubrica")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Collega il committente alla rubrica" }));
    expect(screen.getByLabelText("Committente")).toHaveFocus();
  });

  it("la commessa: manda solo quello che è cambiato, il cliente come cliente_id", () => {
    disegna(riepilogo("sviluppo", { indirizzo: "Via A" }));
    const comune = screen.getByRole("region", { name: "La commessa" });
    fireEvent.change(within(comune).getByLabelText("Inizio lavori"), { target: { value: "2027-03-01" } });
    fireEvent.click(within(comune).getByLabelText("Società dell'operazione"));
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    expect(m.salva).toHaveBeenCalledWith({ inizio: "2027-03-01", cliente_id: "cli-2" }, expect.anything());
  });

  it("date al contrario: non salva", () => {
    disegna(riepilogo("sviluppo", { inizio: "2027-03-01" }));
    const comune = screen.getByRole("region", { name: "La commessa" });
    fireEvent.change(within(comune).getByLabelText("Fine lavori prevista"), { target: { value: "2027-01-01" } });
    expect(within(comune).getByText("Viene prima dell'inizio.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    expect(m.salva).not.toHaveBeenCalled();
  });

  it("compravendita: l'immobile si salva intero, il prezzo come numero, i vuoti come null", () => {
    disegna(riepilogo("compravendita"));
    const immobile = screen.getByRole("region", { name: "Immobile acquistato" });
    fireEvent.change(within(immobile).getByLabelText(/Prezzo d'acquisto/), { target: { value: "185.000" } });
    fireEvent.change(within(immobile).getByLabelText("Rogito d'acquisto"), { target: { value: "2027-02-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    const [payload] = m.salva.mock.calls[0];
    expect(payload.immobile).toMatchObject({ prezzo: 185000, data_rogito: "2027-02-15", venditore: null });
  });

  it("un solo salvataggio per due riquadri cambiati; Annulla torna ai valori di prima (07/12/2026)", () => {
    disegna(riepilogo("sviluppo", { indirizzo: "Via A" }));
    expect(screen.queryByRole("button", { name: "Salva modifiche" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Inizio lavori"), { target: { value: "2027-03-01" } });
    const acquisto = screen.getByRole("region", { name: "Acquisto dell'immobile" });
    fireEvent.change(within(acquisto).getByLabelText(/Prezzo d'acquisto/), { target: { value: "665.000" } });
    expect(screen.getByText("2 riquadri modificati")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    expect(m.salva).toHaveBeenCalledTimes(1);
    const [payload] = m.salva.mock.calls[0];
    expect(payload).toMatchObject({ inizio: "2027-03-01", immobile: { prezzo: 665000, venditore: null } });
    fireEvent.click(screen.getByRole("button", { name: "Annulla modifiche" }));
    expect(screen.getByLabelText("Inizio lavori")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Salva modifiche" })).toBeNull();
  });

  it("i tecnici si scelgono dai fornitori e mostrano i contatti", () => {
    disegna(riepilogo("sviluppo", { indirizzo: "Via A" }));
    const tecnici = screen.getByRole("region", { name: "Tecnici e impresa" });
    fireEvent.change(within(tecnici).getByLabelText("Progettista"), { target: { value: "DR ENGILAB Srl" } });
    expect(within(tecnici).getByRole("link", { name: /06 123456/ })).toHaveAttribute("href", "tel:06123456");
    expect(within(tecnici).getByRole("link", { name: /info@engilab\.it/ })).toHaveAttribute("href", "mailto:info@engilab.it");
  });

  it("chi non può modificare legge e basta", () => {
    disegna(riepilogo("sviluppo", { indirizzo: "Via A" }), false);
    expect(screen.queryByRole("button", { name: "Salva modifiche" })).toBeNull();
    expect(screen.getByLabelText("Indirizzo dell'area")).toBeDisabled();
  });
});
