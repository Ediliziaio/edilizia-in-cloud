import { changeFormControl } from "@/test/helpers/changeFormControl";
/**
 * Le condizioni di UN preventivo, scritte per quel cliente (07/11/2026).
 *
 * Chi ha il permesso «Riscrivere le condizioni su un documento» le cambia qui, anche partendo da un altro
 * modello di «Contratti e condizioni»; chi non lo ha le vede e basta. Il modello dell'azienda non cambia.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ permessi: {} as Record<string, unknown>, modelli: [] as unknown[], fissate: null as unknown }));
vi.mock("@/hooks/useCondizioniFissate", () => ({ useCondizioniFissate: () => stato.fissate }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.permessi }));
vi.mock("@/hooks/useCondizioniArchivio", () => ({ useCondizioniArchivio: () => ({ modelli: stato.modelli }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { name: "Edile Prova" } }) }));
vi.mock("@/components/shared/PdfBlobLivePreviewPanel", () => ({
  PdfBlobLivePreviewPanel: ({ depsKey }: { depsKey: string }) => <div data-testid="anteprima-pdf">{depsKey}</div>,
}));
vi.mock("@/components/ui/rich-text-editor", () => ({
  RichTextEditor: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <textarea aria-label="Editor" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import { CondizioniDelPreventivoCard } from "@/components/moduli/CondizioniDelPreventivoCard";

const modello = (p: Record<string, unknown> = {}) => ({
  id: "m1", nome: "Standard", ambito: "preventivo", predefinito: true, attivo: true, versione: 2,
  clausole: [{ titolo: "Pagamenti", testo: "30% alla firma." }], ...p,
});

function disegna(progetto: Record<string, unknown> | null = null) {
  const onChange = vi.fn();
  render(<MemoryRouter><CondizioniDelPreventivoCard progetto={progetto as never} onChange={onChange} /></MemoryRouter>);
  return onChange;
}

beforeEach(() => {
  stato.fissate = null;
  stato.permessi = { isAdmin: false, canRiscrivereCondizioni: true };
  stato.modelli = [modello(), modello({ id: "m2", nome: "Cliente grande", predefinito: false, clausole: [{ titolo: "Pagamenti", testo: "60 giorni fine mese." }] })];
});

describe("Con il permesso", () => {
  it("si parte da un altro modello dell'archivio e si salva solo per questo preventivo", () => {
    const onChange = disegna();
    fireEvent.click(screen.getByRole("button", { name: /Scrivi condizioni solo per questo preventivo/ }));
    expect((screen.getByLabelText("Editor") as HTMLTextAreaElement).value).toContain("30% alla firma.");
    changeFormControl(screen.getByLabelText("Parti dalle condizioni di un altro modello"), { target: { value: "m2" } });
    expect((screen.getByLabelText("Editor") as HTMLTextAreaElement).value).toContain("60 giorni fine mese.");
    fireEvent.click(screen.getByRole("button", { name: "Salva per questo preventivo" }));
    expect(onChange).toHaveBeenCalledWith({ condizioni_testo: expect.stringContaining("60 giorni fine mese.") });
  });

  it("si torna a quelle del modello con un clic", () => {
    const onChange = disegna({ condizioni_testo: "<p>Solo per Rossi.</p>" });
    fireEvent.click(screen.getByRole("button", { name: /Torna a quelle del modello/ }));
    expect(onChange).toHaveBeenCalledWith({ condizioni_testo: null });
  });
});

describe("Senza il permesso", () => {
  it("le vede, non le cambia, e sa quale permesso serve", () => {
    stato.permessi = { isAdmin: false, canRiscrivereCondizioni: false, canEditSettingsPricing: false };
    disegna();
    expect(screen.queryByRole("button", { name: /Scrivi condizioni/ })).toBeNull();
    expect(screen.getByText(/serve il permesso «Riscrivere le condizioni su un documento»/)).toBeInTheDocument();
  });
});

describe("L'anteprima è il PDF di quello che esce", () => {
  it("del modello, finché non si riscrivono", () => {
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Anteprima/ }));
    expect(screen.getByTestId("anteprima-pdf").textContent).toMatch(/^m1:2:/);
  });

  it("di questo preventivo, quando sono riscritte", () => {
    disegna({ condizioni_testo: "<p>Solo per Rossi.</p>" });
    fireEvent.click(screen.getByRole("button", { name: /Anteprima/ }));
    expect(screen.getByTestId("anteprima-pdf").textContent).toMatch(/^documento:1:/);
  });
});

describe("I dati del contratto (22/12/2026)", () => {
  beforeEach(() => {
    stato.permessi = { isAdmin: false, canRiscrivereCondizioni: false };
    stato.modelli = [modello({ clausole: [{ titolo: "Penale", testo: "Penale {{contratto.importo_penale}}, unità {{contratto.unita}}." }] })];
  });

  it("si compilano su ogni preventivo, anche senza il permesso di riscrivere", () => {
    const onChange = disegna({ contratto_valori: { unita: "Int. 4" } });
    // Nessun campo è obbligatorio: niente asterischi, conteggi o avvisi.
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/da compilare/)).toBeNull();
    expect(screen.getByLabelText("Unita")).toHaveValue("Int. 4");
    fireEvent.change(screen.getByLabelText("Importo penale"), { target: { value: "100" } });
    expect(onChange).toHaveBeenCalledWith({ contratto_valori: { unita: "Int. 4", importo_penale: "100" } });
  });

  it("il comune del cantiere si trova già scritto, e si può correggere", () => {
    stato.modelli = [modello({ clausole: [{ titolo: "Oggetto", testo: "In {{contratto.cantiere_comune}}, foglio {{contratto.catasto_foglio}}." }] })];
    const onChange = disegna({ cantiere_citta: "Lecco" });
    expect(screen.getByLabelText("Comune del cantiere")).toHaveValue("Lecco");
    fireEvent.change(screen.getByLabelText("Comune del cantiere"), { target: { value: "Como" } });
    expect(onChange).toHaveBeenCalledWith({ contratto_valori: { cantiere_comune: "Como" } });
  });

  it("si sceglie un altro contratto senza poterlo riscrivere", () => {
    stato.modelli = [modello(), modello({ id: "m2", nome: "Appalto", predefinito: false, versione: 5 })];
    const onChange = disegna();
    changeFormControl(screen.getByLabelText("Contratto da usare per questo preventivo"), { target: { value: "m2" } });
    expect(onChange).toHaveBeenCalledWith({ condizioni_origine: expect.objectContaining({ modello_id: "m2", versione: 5 }) });
  });

  it("un contratto scelto, diverso dal predefinito, non viene detto vecchio", () => {
    const m2 = modello({ id: "m2", nome: "Appalto", predefinito: false });
    stato.modelli = [modello(), m2]; stato.fissate = m2;
    disegna({ condizioni_origine: { modello_id: "m2", versione: 2 } });
    expect(screen.queryByRole("button", { name: "Usa la versione di oggi" })).toBeNull();
  });

  it("un testo senza campi non mostra niente", () => {
    stato.modelli = [modello()];
    disegna();
    expect(screen.queryByText("Dati del contratto")).toBeNull();
  });

  it("un preventivo partito dice la versione fissata, e passa a quella di oggi solo se lo si chiede", () => {
    stato.fissate = modello({ versione: 1, clausole: [{ titolo: "Pagamenti", testo: "Testo di allora." }] });
    const onChange = disegna({ condizioni_origine: { modello_id: "m1", versione: 1 } });
    expect(screen.getByText(/«Standard», versione 1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Usa la versione di oggi" }));
    expect(onChange).toHaveBeenCalledWith({ condizioni_origine: expect.objectContaining({ modello_id: "m1", versione: 2 }) });
  });
});
