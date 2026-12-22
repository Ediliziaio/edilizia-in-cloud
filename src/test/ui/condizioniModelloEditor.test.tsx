/** L'editor di un modello: niente testo perso, conflitto col collega, contratto incollato (22/12/2026). */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ archivio: {} as Record<string, unknown> }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, isAdmin: true }) }));
vi.mock("@/hooks/useCondizioniArchivio", () => ({ useCondizioniArchivio: () => stato.archivio }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c", name: "Impresa Prova" } }) }));
vi.mock("@/components/shared/PdfBlobLivePreviewPanel", () => ({ PdfBlobLivePreviewPanel: () => <div data-testid="pdf" /> }));
vi.mock("@/components/ui/rich-text-editor", () => ({
  RichTextEditor: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <textarea aria-label="Editor" value={value} onChange={(e) => onChange(e.target.value)} />,
}));
import SettingsCondizioniModello from "@/pages/azienda/impostazioni/SettingsCondizioniModello";

type Opzioni = { onSuccess: (m: { id: string; versione: number }) => void; onError: (e: unknown) => void };
const mutate = vi.fn<(dati: Record<string, unknown>, o: Opzioni) => void>();
const disegna = () => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/m/m1"]}><Routes><Route path="/m/:id" element={<SettingsCondizioniModello />} /></Routes></MemoryRouter></QueryClientProvider>);
const editor = () => screen.getByLabelText("Editor") as HTMLTextAreaElement;
const scrivi = (v: string) => fireEvent.change(editor(), { target: { value: v } });
const salva = () => fireEvent.click(screen.getByRole("button", { name: /^Salva⌘S$/ }));

beforeEach(() => {
  sessionStorage.clear(); mutate.mockReset();
  stato.archivio = {
    disponibile: true, inCaricamento: false, clausole: [], salvaModello: { mutate, isPending: false },
    modelli: [{ id: "m1", nome: "Appalto", ambito: "preventivo", predefinito: true, attivo: true, versione: 3, note: "nota", clausole: [{ titolo: "Tempi", testo: "<p>Uno</p>" }] }],
  };
});

describe("Editor del modello", () => {
  it("salva dicendo da quale versione è partito, e non perde la nota", () => {
    disegna(); scrivi("<p>Due</p>"); salva();
    expect(mutate.mock.calls[0][0]).toMatchObject({ id: "m1", versioneAttesa: 3, note: "nota" });
  });
  it("quello che scrivi mentre salva resta, e riparte dalla versione nuova", () => {
    disegna(); scrivi("<p>Due</p>"); salva(); scrivi("<p>Due e mezzo</p>");
    act(() => mutate.mock.calls[0][1].onSuccess({ id: "m1", versione: 4 }));
    expect(editor().value).toBe("<p>Due e mezzo</p>");
    salva();
    expect(mutate.mock.calls[1][0]).toMatchObject({ versioneAttesa: 4 });
  });
  it("appena salvato non torna a mostrare il testo di prima", () => {
    disegna(); scrivi("<p>Due</p>"); salva();
    act(() => mutate.mock.calls[0][1].onSuccess({ id: "m1", versione: 4 }));
    expect(editor().value).toBe("<p>Due</p>");
    expect(screen.queryByText("Modifiche non salvate")).toBeNull();
  });
  it("se un collega ha salvato, il testo resta e si sceglie", () => {
    disegna(); scrivi("<p>Mio</p>"); salva();
    act(() => mutate.mock.calls[0][1].onError(Object.assign(new Error("x"), { code: "EC409" })));
    expect(editor().value).toBe("<p>Mio</p>");
    fireEvent.click(screen.getByRole("button", { name: "Salva il mio" }));
    expect(mutate.mock.calls[1][0]).toMatchObject({ versioneAttesa: null });
  });
  it("uscendo senza salvare la bozza si riprende; dopo il salvataggio no", () => {
    const prima = disegna(); scrivi("<p>Bozza</p>"); prima.unmount();
    const seconda = disegna();
    expect(editor().value).toBe("<p>Uno</p>");
    fireEvent.click(screen.getByRole("button", { name: "Riprendi la bozza" }));
    expect(editor().value).toBe("<p>Bozza</p>");
    salva(); act(() => mutate.mock.calls[0][1].onSuccess({ id: "m1", versione: 4 }));
    seconda.unmount(); disegna();
    expect(screen.queryByRole("button", { name: "Riprendi la bozza" })).toBeNull();
  });
  it("un contratto incollato diventa un modello coi campi", () => {
    disegna(); scrivi("<p>Il sig. ______ paga € ______ di penale.</p>");
    expect(screen.getByText("Ho trovato 2 punti da compilare")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Trasforma 2 punti in campi" }));
    expect(editor().value).toMatch(/^<p>Il sig\. \{\{cliente\.nome_completo\}\} paga € \{\{contratto\.importo_[a-z_]+\}\} di penale\.<\/p>$/);
    expect(screen.queryByRole("region", { name: "Punti da compilare" })).toBeNull();
  });
});
