/**
 * Messaggi fra studio e impresa (proposta 20291218100000), dai due lati, più la loro voce in «Oggi».
 * La nota interna resta dello studio: qui si controlla che sia separata e dichiarata tale.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MessaggiImpresa } from "@/components/accountant/area/MessaggiImpresa";
import { StudioCheTiSegue } from "@/components/settings/StudioCheTiSegue";
import { aziendeOggi } from "@/lib/commercialista/oggiStudio";

const finto = vi.hoisted(() => ({ rpc: vi.fn(), risposte: {} as Record<string, unknown> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, effectiveCompany: { id: "az" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc } }));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({ useAccountantFirm: () => ({ data: { id: "studio" } }) }));

const chiamate = (nome: string) => finto.rpc.mock.calls.filter((c) => c[0] === nome).map((c) => c[1]);
const assente = Object.assign(new Error("assente"), { code: "PGRST202" });
const apri = (nodo: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{nodo}</MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  finto.risposte = {
    studio_messaggi_cliente: [
      { id: "1", da_studio: true, autore: "Anna", mio: true, testo: "Mandateci gli estratti conto", creato_il: "2026-12-16T09:00:00Z", letto_il: "2026-12-16T10:00:00Z" },
      { id: "2", da_studio: false, autore: "Paolo Rossi", mio: false, testo: "Domani", creato_il: "2026-12-17T09:00:00Z", letto_il: null },
    ],
    azienda_studi: [{ firm_id: "studio", studio: "Studio Esempio", livello: "operational", da_leggere: 1, ultimo_il: "2026-12-17T09:00:00Z",
      persone: [{ nome: "Anna", ruolo: "owner", segue: true, puo_operare: true }, { nome: "Luca", ruolo: "viewer", segue: false, puo_operare: false }] }],
    azienda_messaggi_studio: [{ id: "1", da_studio: true, autore: "Anna", mio: false, testo: "Mandateci gli estratti conto", creato_il: "2026-12-16T09:00:00Z", letto_il: null }],
  };
  finto.rpc.mockImplementation(async (nome: string) => { const r = finto.risposte[nome]; return r instanceof Error ? { data: null, error: r } : { data: r ?? 1, error: null }; });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("lo studio legge la conversazione, la segna letta e risponde all'impresa", async () => {
  apri(<MessaggiImpresa azienda="az" nomeAzienda="Impresa Alfa" puoScrivere />);
  const elenco = within(await screen.findByRole("list", { name: "Messaggi con Impresa Alfa" }));
  expect(elenco.getByText("Tu")).toBeTruthy();
  expect(elenco.getByText(/· letto/)).toBeTruthy();
  await waitFor(() => expect(chiamate("studio_messaggi_letti")).toEqual([{ p_studio: "studio", p_azienda: "az" }]));
  fireEvent.change(screen.getByLabelText("Messaggio per Impresa Alfa"), { target: { value: "Grazie" } });
  fireEvent.click(screen.getByRole("button", { name: "Manda all’impresa" }));
  await waitFor(() => expect(chiamate("studio_scrivi_messaggio")).toEqual([{ p_studio: "studio", p_azienda: "az", p_testo: "Grazie" }]));
});

it("chi nello studio non può scrivere legge e basta; senza la funzione lo dice", async () => {
  apri(<MessaggiImpresa azienda="az" nomeAzienda="Impresa Alfa" puoScrivere={false} />);
  await screen.findByRole("list", { name: "Messaggi con Impresa Alfa" });
  expect(screen.queryByLabelText("Messaggio per Impresa Alfa")).toBeNull();
  cleanup();
  finto.risposte.studio_messaggi_cliente = assente;
  apri(<MessaggiImpresa azienda="az" nomeAzienda="Impresa Alfa" puoScrivere />);
  expect(await screen.findByText(/non sono ancora attivi/, undefined, { timeout: 3000 })).toBeTruthy();
});

it("l'impresa vede chi la segue, chi può operare, e scrive allo studio", async () => {
  apri(<StudioCheTiSegue />);
  const persone = within(await screen.findByRole("list", { name: "Persone dello studio" }));
  expect(persone.getByText("Ti segue")).toBeTruthy();
  expect(persone.getByText("Può operare")).toBeTruthy();
  expect(persone.getByText("Consulta e basta")).toBeTruthy();
  expect(screen.getByText("Operativo")).toBeTruthy();
  await waitFor(() => expect(chiamate("azienda_messaggi_letti")).toEqual([{ p_azienda: "az", p_studio: "studio" }]));
  fireEvent.change(screen.getByLabelText("Messaggio per Studio Esempio"), { target: { value: "Fatto" } });
  fireEvent.click(screen.getByRole("button", { name: "Manda" }));
  await waitFor(() => expect(chiamate("azienda_scrivi_allo_studio")).toEqual([{ p_azienda: "az", p_studio: "studio", p_testo: "Fatto" }]));
});

it("senza funzioni o senza studio, la scheda dell'impresa resta com'era", async () => {
  finto.risposte.azienda_studi = assente;
  const { container } = apri(<StudioCheTiSegue />);
  await waitFor(() => expect(chiamate("azienda_studi").length).toBe(1));
  expect(container.textContent).toBe("");
});

it("in «Oggi» un messaggio non letto porta alla scheda, sezione messaggi", () => {
  const righe = aziendeOggi({ oggi: "2026-12-18", nomi: new Map([["a", "Alfa"]]), scadenze: [], quadro: [], chiusure: [], inAttesa: [],
    messaggi: [{ company_id: "a", da_leggere: 2, ultimo_il: "2026-12-17T09:00:00Z", ultimo_testo: "Ci serve una mano con l'avviso" }] });
  expect(righe[0].motivi[0]).toMatchObject({ categoria: "messaggi", testo: "2 messaggi da leggere: «Ci serve una mano con l'avviso»", vai: { studio: "/commercialista/clienti/a#messaggi" } });
  expect(righe[0].stato).toBe("Da verificare");
});
