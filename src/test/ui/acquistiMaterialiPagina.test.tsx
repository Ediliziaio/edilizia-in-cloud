// Impostazioni → Acquisti e materiali: quattro riquadri, ogni scelta dice la verità su cosa fa, un campo vuoto non
// diventa zero e una lettura fallita non si traveste da valore.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({
  permesso: true, erroreBase: false, promemoria: true, attiva: true,
  numerazione: null as null | { formato: string; prossimo: number },
  salva: vi.fn(), conferma: vi.fn(), quadratura: vi.fn(), discordanze: vi.fn(), fatture: vi.fn(), numera: vi.fn(),
  rileggi: vi.fn(), errore: vi.fn(), chiedi: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: stato.errore, success: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: stato.permesso ? "company_admin" : "company_staff", effectiveCompany: { id: "a1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => stato.chiedi }));
vi.mock("@/hooks/useNumerazioneOda", () => ({
  useNumerazioneOda: () => ({ numerazione: stato.numerazione, isLoading: false, isError: false, refetch: vi.fn(), salva: { mutate: stato.numera, isPending: false } }),
  useAnteprimaNumeroOda: () => ({ data: "ODA-2026-0067" }),
}));
vi.mock("@/hooks/useImpostazioniAcquisti", () => {
  const m = (mutate: unknown) => ({ mutate, isPending: false, isError: false });
  return {
    useImpostazioniAcquisti: () => ({
      impostazioni: { validazione_obbligatoria: false, giorni_consegna_predefiniti: 7, promemoria_attivo: stato.promemoria, conferma_giorni_promemoria: 3, conferma_tolleranza_mm: 5 },
      isLoading: false, isError: stato.erroreBase, refetch: stato.rileggi, salva: m(stato.salva), salvaConferma: m(stato.conferma),
    }),
    useQuantiValidatori: () => ({ data: 1 }),
    useFattureNelloScadenzario: () => ({ data: false, isLoading: false, isError: false }),
    useSalvaFattureNelloScadenzario: () => m(stato.fatture),
    useSoglieQuadratura: () => ({ data: { attiva: stato.attiva, scarto_pct: 1, scarto_euro: 500, sua_pct: null as null, sua_euro: 300 }, isLoading: false, isError: false }),
    useSalvaSoglieQuadratura: () => m(stato.quadratura),
    useSoglieDiscordanze: () => ({ data: { scarto_pct: 2, scarto_euro: 5, attesa_giorni: 60, sua_pct: null as null, sua_euro: null as null, sue_giorni: null as null }, isLoading: false, isError: false }),
    useSalvaSoglieDiscordanze: () => m(stato.discordanze),
  };
});

import SettingsAcquistiMateriali from "@/pages/azienda/settings/SettingsAcquistiMateriali";

const apri = () => render(<MemoryRouter><SettingsAcquistiMateriali /></MemoryRouter>);
const scrivi = (campo: HTMLElement, valore: string) => { fireEvent.change(campo, { target: { value: valore } }); fireEvent.blur(campo); };
const esito = { onError: expect.any(Function) };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(stato, { permesso: true, erroreBase: false, promemoria: true, attiva: true, numerazione: null });
});
afterEach(cleanup);

it("quattro riquadri, nell'ordine del lavoro; le àncore della ricerca ci sono", () => {
  const { container } = apri();
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
    "Ordini ai fornitori", "Consegne e promemoria", "Controlli su conferme e fatture", "Scadenzario",
  ]);
  for (const id of ["validazione", "numerazione-ordini", "fabbisogno", "controlli", "scadenzario"]) expect(container.querySelector(`#${id}`)).not.toBeNull();
});

it("non propone la modalità automatica né racconta il caso di un'altra azienda", () => {
  apri();
  expect(screen.queryByText("Modalità gestione materiali")).toBeNull();
  expect(document.body.textContent).not.toMatch(/24\.671|tre mesi/);
});

it("sul controllo della banca non promette un avviso che all'azienda non arriva", () => {
  apri();
  expect(screen.queryByText(/Avvisami/)).toBeNull();
  expect(screen.getByText(/viene avvisata l'assistenza di Edilizia in Cloud/)).toBeInTheDocument();
});

it("la tolleranza svuotata torna a 5: prima salvava zero", () => {
  apri();
  const campo = screen.getByLabelText("Misure diverse dall'ordine: accetta fino a");
  scrivi(campo, "");
  expect(stato.conferma).not.toHaveBeenCalled();
  expect(campo).toHaveValue("5");
  scrivi(campo, "0");
  expect(stato.conferma).toHaveBeenCalledWith({ tolleranza: 0 }, esito);
});

it("un numero fuori scala non si salva e lo dice", () => {
  apri();
  const campo = screen.getByLabelText("Giorni di consegna");
  scrivi(campo, "400");
  expect(stato.salva).not.toHaveBeenCalled();
  expect(campo).toHaveValue("7");
  expect(stato.errore).toHaveBeenCalledWith("Scrivi un numero intero da 0 a 365", expect.anything());
});

it("se il salvataggio fallisce il campo torna al valore vero", () => {
  apri();
  const campo = screen.getByLabelText("Giorni di consegna");
  scrivi(campo, "10");
  expect(stato.salva).toHaveBeenCalledWith({ giorni_consegna_predefiniti: 10 }, esito);
  act(() => stato.salva.mock.calls[0][1].onError());
  expect(campo).toHaveValue("7");
});

it("ogni soglia manda solo sé stessa; «1.500» sono millecinquecento e svuotare torna al numero in grigio", () => {
  apri();
  const pct = screen.getByLabelText("Addebiti in banca: differenza in percentuale");
  expect(pct).toHaveAttribute("placeholder", "1");
  scrivi(pct, "2,5");
  expect(stato.quadratura).toHaveBeenLastCalledWith({ pct: 2.5 }, esito);
  scrivi(screen.getByLabelText("Addebiti in banca: differenza in euro"), "1.500");
  expect(stato.quadratura).toHaveBeenLastCalledWith({ euro: 1500 }, esito);
  scrivi(screen.getByLabelText("Addebiti in banca: differenza in euro"), "");
  expect(stato.quadratura).toHaveBeenLastCalledWith({ euro: null }, esito);
  scrivi(screen.getByLabelText("Bolla senza fattura: segnala dopo"), "30");
  expect(stato.discordanze).toHaveBeenLastCalledWith({ giorni: 30 }, esito);
});

it("spento il promemoria, il sollecito della conferma risulta spento anche lui", () => {
  stato.promemoria = false;
  apri();
  expect(screen.getByLabelText("Conferma del fornitore: avvisa dopo")).toBeDisabled();
  expect(screen.getByText(/Spento anche questo/)).toBeInTheDocument();
});

it("se la lettura fallisce non mostra i valori di fabbrica come se fossero i tuoi", () => {
  stato.erroreBase = true;
  apri();
  expect(screen.queryByLabelText("Giorni di consegna")).toBeNull();
  expect(screen.queryByRole("switch", { name: "Ordina solo i materiali validati dal tecnico" })).toBeNull();
  fireEvent.click(screen.getAllByRole("button", { name: "Riprova" })[0]);
  expect(stato.rileggi).toHaveBeenCalled();
});

it("spegnere la numerazione propria chiede conferma, perché si perde", async () => {
  stato.numerazione = { formato: "ORD-{n}", prossimo: 12 };
  stato.chiedi.mockResolvedValueOnce(false);
  apri();
  const interruttore = screen.getByRole("switch", { name: "Numera gli ordini a modo tuo" });
  await act(async () => { fireEvent.click(interruttore); });
  expect(stato.numera).not.toHaveBeenCalled();
  expect(interruttore).toBeChecked();
  stato.chiedi.mockResolvedValueOnce(true);
  await act(async () => { fireEvent.click(interruttore); });
  expect(stato.numera).toHaveBeenCalledWith(null, esito);
});

it("chi può solo leggere non trova niente da cambiare", () => {
  stato.permesso = false;
  apri();
  for (const c of [...screen.getAllByRole("switch"), ...screen.getAllByRole("textbox")]) expect(c).toBeDisabled();
});
