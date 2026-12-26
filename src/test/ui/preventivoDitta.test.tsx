/** La pagina che la ditta apre dal link, senza account, e lo stesso modulo nel portale. */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PreventivoDitta from "@/pages/public/PreventivoDitta";
import { PreventiviDitta } from "@/pages/campo/subappaltatore/PreventiviDitta";

const s = vi.hoisted(() => ({ invoke: vi.fn(), carica: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: s.invoke }, rpc: s.rpc, storage: { from: () => ({ uploadToSignedUrl: s.carica }) } } }));

const righe = [{ id: "scavo", descrizione: "Scavo", fase: "Terra", unita: "mc", quantita: 20 }, { id: "muro", descrizione: "Muro", fase: "Terra", unita: "mq", quantita: 10 }, { id: "tetto", descrizione: "Tetto", fase: "Alto", unita: "mq", quantita: 5 }];
const richiesta = { id: "r1", commessa: "C-1", scadenza: "2027-01-10", righe };
const pagina = (stato: string, altro = {}) => ({ data: { stato, ditta: "Alfa", impresa: { nome: "Impresa Srl", telefono: "02 12", email: null as null, logo: null as null }, richiesta, ...altro }, error: null as unknown });
const dentro = (figlio: React.ReactNode, via = "/preventivo-ditta/tok") => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[via]}>{figlio}</MemoryRouter></QueryClientProvider>);
const apri = () => dentro(<Routes><Route path="/preventivo-ditta/:token" element={<PreventivoDitta />} /></Routes>);
const prezzo = (voce: string, v: string) => fireEvent.change(screen.getByLabelText(`Prezzo offerto per ${voce}`), { target: { value: v } });

beforeEach(() => { localStorage.clear(); s.invoke.mockReset().mockResolvedValue(pagina("aperta")); s.carica.mockReset().mockResolvedValue({ error: null }); s.rpc.mockReset(); });
afterEach(cleanup);

it("prezzi, nota, voce esclusa e PDF partono insieme; poi si vede cosa si è mandato", async () => {
  apri();
  expect(await screen.findByText("Impresa Srl")).toBeVisible();
  expect(screen.getByRole("button", { name: "Rivedi offerta" })).toBeDisabled();
  prezzo("Scavo", "12,50");
  fireEvent.click(screen.getByLabelText("Non facciamo: Tetto"));
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi una nota a Scavo" }));
  fireEvent.change(screen.getByLabelText("Nota su Scavo"), { target: { value: "senza trasporto" } });
  s.invoke.mockResolvedValueOnce({ data: { percorso: "a/b/f.pdf", token: "su" }, error: null });
  fireEvent.change(screen.getByLabelText("Allega il vostro preventivo"), { target: { files: [new File(["x"], "nostra.pdf", { type: "application/pdf" })] } });
  expect(await screen.findByText("nostra.pdf")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Rivedi offerta" }));
  expect(screen.getByText("Voci ancora senza prezzo").nextSibling).toHaveTextContent("1");
  expect(screen.getByText("Totale IVA esclusa").nextSibling).toHaveTextContent("250,00");
  s.invoke.mockResolvedValueOnce(pagina("risposta", { risposta: { il: "2026-12-26T10:00:00Z", prezzi: { scavo: 12.5 }, note: { scavo: "senza trasporto" }, escluse: ["tetto"], allegato: { nome: "nostra.pdf" } } }));
  fireEvent.click(screen.getByRole("button", { name: "Invia offerta" }));
  expect(await screen.findByRole("heading", { name: "Offerta inviata" })).toBeVisible();
  expect(s.invoke).toHaveBeenLastCalledWith("preventivo-ditta", { body: { token: "tok", azione: "rispondi", risposta: {
    prezzi: { scavo: 12.5 }, note: { scavo: "senza trasporto" }, escluse: ["tetto"], messaggio: undefined, allegato: { percorso: "a/b/f.pdf", nome: "nostra.pdf" } } } });
  expect(screen.getByText("Non la facciamo")).toBeVisible();
  expect(screen.getByText("Da definire")).toBeVisible();
  expect(localStorage.length).toBe(0);
});

it("un prezzo illeggibile blocca e lo dice; quello che è scritto resta se si richiude la pagina", async () => {
  const { unmount } = apri();
  await screen.findByText("Impresa Srl");
  prezzo("Scavo", "dodici"); prezzo("Muro", "8");
  expect(screen.getByRole("alert")).toHaveTextContent("non si legge");
  expect(screen.getByRole("button", { name: "Rivedi offerta" })).toBeDisabled();
  unmount(); apri();
  expect(await screen.findByLabelText("Prezzo offerto per Muro")).toHaveValue("8");
});

it("se l’invio fallisce i prezzi restano e si riprova", async () => {
  apri(); await screen.findByText("Impresa Srl");
  prezzo("Scavo", "10");
  fireEvent.click(screen.getByRole("button", { name: "Rivedi offerta" }));
  s.invoke.mockResolvedValueOnce({ data: null, error: { context: { json: async () => ({ error: "Troppi tentativi. Riprovate più tardi." }) } } });
  fireEvent.click(screen.getByRole("button", { name: "Invia offerta" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Troppi tentativi");
  fireEvent.click(screen.getByRole("button", { name: "Correggi" }));
  expect(screen.getByLabelText("Prezzo offerto per Scavo")).toHaveValue("10");
});

it("non partecipa col motivo, e può ripensarci", async () => {
  apri(); await screen.findByText("Impresa Srl");
  fireEvent.click(screen.getByRole("button", { name: "Non partecipo" }));
  fireEvent.change(screen.getByLabelText("Motivo (facoltativo)"), { target: { value: "Pieni" } });
  s.invoke.mockResolvedValueOnce(pagina("rifiutata"));
  fireEvent.click(screen.getByRole("button", { name: "Non partecipo" }));
  expect(await screen.findByText("Avete risposto che non partecipate")).toBeVisible();
  expect(s.invoke).toHaveBeenLastCalledWith("preventivo-ditta", { body: { token: "tok", azione: "rispondi", risposta: { rifiuto: true, messaggio: "Pieni" } } });
  fireEvent.click(screen.getByRole("button", { name: "Scrivi i prezzi" }));
  expect(screen.getByLabelText("Prezzo offerto per Scavo")).toBeVisible();
});

it.each([["annullata", "Richiesta annullata"], ["scaduta", "Termine scaduto"], ["chiusa", "Richiesta chiusa"]])("link %s: lo dice e non chiede prezzi", async (stato, titolo) => {
  s.invoke.mockResolvedValue(pagina(stato, { richiesta: undefined }));
  apri();
  expect(await screen.findByRole("heading", { name: titolo })).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("portale: col database di oggi pretende tutti i prezzi, con quello nuovo no", async () => {
  s.rpc.mockImplementation((_n: string, a?: unknown) => Promise.resolve({ data: a ? true : [{ ...richiesta, id: "vecchia", ordine: "o" }, { ...richiesta, id: "nuova", ordine: "o", parziali: true }], error: null }));
  dentro(<PreventiviDitta utente="u" />, "/");
  await waitFor(() => expect(screen.getAllByText("Rivedi offerta")).toHaveLength(2));
  const [vecchia, nuova] = screen.getAllByRole("group").map((x) => within(x));
  for (const x of [vecchia, nuova]) fireEvent.change(x.getByLabelText("Prezzo offerto per Scavo"), { target: { value: "5" } });
  expect(vecchia.getByText("Rivedi offerta")).toBeDisabled();
  expect(vecchia.queryByText("Non partecipo")).toBeNull();
  fireEvent.click(nuova.getByText("Rivedi offerta"));
  fireEvent.click(nuova.getByText("Invia offerta"));
  await waitFor(() => expect(s.rpc).toHaveBeenCalledWith("portale_preventivi", { p_ordine: "o", p_id: "nuova", p_prezzi: { prezzi: { scavo: 5 }, note: {}, escluse: [], messaggio: undefined } }));
});
