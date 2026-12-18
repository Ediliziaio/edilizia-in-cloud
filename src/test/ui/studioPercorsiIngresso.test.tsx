/**
 * Percorsi d'ingresso (proposta 20291218110000) dall'interfaccia: lo studio chiede il collegamento e segue le fasi,
 * sceglie il referente dopo aver accettato un invito; l'impresa conferma la delega o risponde a una richiesta;
 * la finestra «Crea azienda» non fa due aziende ritentando.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IngressiStudio } from "@/components/accountant/area/IngressiStudio";
import { ReferenteNuoviClienti } from "@/components/accountant/area/ReferenteNuoviClienti";
import { RichiesteDegliStudi } from "@/components/settings/RichiesteDegliStudi";
import { CreateAziendaDialog } from "@/components/accountant/CreateAziendaDialog";

const finto = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), risposte: {} as Record<string, unknown> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, effectiveCompany: { id: "az" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc, functions: { invoke: finto.invoke } } }));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({
  useAccountantFirm: () => ({ data: { id: "studio" } }),
  useAccountantCompanies: () => ({ data: [] as unknown[], isPending: false, isError: false }),
  accountantKeys: { companies: (id: string | null) => ["accountant", "companies", id] },
}));

const chiamate = (nome: string) => finto.rpc.mock.calls.filter((c) => c[0] === nome).map((c) => c[1]);
const assente = Object.assign(new Error("assente"), { code: "PGRST202" });
const apri = (nodo: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{nodo}</MemoryRouter></QueryClientProvider>);
const colleghi = (ruolo: string) => [{ user_id: "io", nome: "Anna", ruolo, sono_io: true }, { user_id: "luca", nome: "Luca", ruolo: "collaborator", sono_io: false }];

beforeEach(() => {
  finto.risposte = {
    studio_colleghi: colleghi("owner"),
    studio_richieste_collegamento: [{ id: "r1", partita_iva: "04455667788", messaggio: null, chiesta_da: "Anna", creata_il: "2026-12-15T09:00:00Z", scade_il: "2027-01-14T09:00:00Z", stato: "in_attesa", company_id: null, azienda: null }],
    studio_prese_in_carico: [{ company_id: "c1", azienda: "Coperture Srl", email_titolare: "t@coperture.it", creata_il: "2026-12-16T09:00:00Z", invito_esito: "errore", invito_il: "2026-12-16T09:00:00Z",
      invito_errore: "Casella piena", tentativi: 1, titolare_attivo: false, delega_confermata_il: null, livello: "operational" }],
    studio_chiedi_collegamento: "Richiesta registrata.",
    azienda_deleghe_da_confermare: [{ firm_id: "f1", studio: "Studio Bianchi", livello: "operational", creata_il: "2026-12-16T09:00:00Z", creata_da: "Anna Verdi" }],
    azienda_richieste_studio: [{ id: "q1", firm_id: "f2", studio: "Studio Neri", ragione_sociale: "Neri Associati Srl", partita_iva: "09876543210", email: "studio@neri.it", chiesta_da: "Marco", messaggio: "Seguiamo la vostra contabilità", creata_il: "2026-12-15T09:00:00Z", scade_il: "2027-01-14T09:00:00Z" }],
    azienda_rispondi_studio: "accettata",
  };
  finto.rpc.mockImplementation(async (nome: string) => { const r = finto.risposte[nome]; return r instanceof Error ? { data: null, error: r } : { data: r ?? null, error: null }; });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("lo studio chiede il collegamento per partita IVA e vede le fasi dell'azienda creata, con «Rifai l'invito»", async () => {
  apri(<IngressiStudio />);
  const fasi = within(await screen.findByRole("list", { name: "Fasi di Coperture Srl" }));
  expect(fasi.getByText("✓ Azienda creata")).toBeTruthy();
  expect(fasi.getByText("Invito non partito")).toBeTruthy();
  expect(screen.getByText("Motivo: Casella piena")).toBeTruthy();
  expect(screen.getByText("In attesa dell’impresa")).toBeTruthy();
  const bottone = screen.getByRole("button", { name: "Chiedi il collegamento" }) as HTMLButtonElement;
  fireEvent.change(screen.getByLabelText("Partita IVA dell’impresa"), { target: { value: "IT 123" } });
  expect(bottone.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Partita IVA dell’impresa"), { target: { value: "IT 01234567890" } });
  fireEvent.click(bottone);
  await waitFor(() => expect(chiamate("studio_chiedi_collegamento")).toEqual([{ p_studio: "studio", p_partita_iva: "IT 01234567890", p_messaggio: null }]));
  expect(await screen.findByText("Richiesta registrata.")).toBeTruthy();
  finto.invoke.mockResolvedValueOnce({ data: { success: true, invito: "inviato" }, error: null });
  fireEvent.click(screen.getByRole("button", { name: "Rifai l’invito" }));
  await waitFor(() => expect(finto.invoke).toHaveBeenCalledWith("create-accountant-company", { body: { modo: "invito", company_id: "c1", admin_email: "t@coperture.it", firm_id: "studio" } }));
});

it("chi non è titolare dello studio vede le richieste ma non chiede né rifà inviti; senza funzioni la sezione non c'è", async () => {
  finto.risposte.studio_colleghi = colleghi("collaborator");
  apri(<IngressiStudio />);
  await screen.findByRole("list", { name: "Fasi di Coperture Srl" });
  expect(screen.queryByRole("button", { name: "Chiedi il collegamento" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Rifai l’invito" })).toBeNull();
  cleanup();
  finto.risposte.studio_richieste_collegamento = assente;
  finto.risposte.studio_prese_in_carico = assente;
  const { container } = apri(<IngressiStudio />);
  await waitFor(() => expect(container.textContent).toBe(""), { timeout: 3000 });
});

it("dopo l'invito accettato, il titolare dello studio sceglie chi segue il cliente", async () => {
  const fatto = vi.fn();
  apri(<ReferenteNuoviClienti clienti={[{ company_id: "c9", nome: "Edil Nove" }]} onFatto={fatto} />);
  fireEvent.change(await screen.findByLabelText("Chi segue Edil Nove"), { target: { value: "luca" } });
  fireEvent.click(screen.getByRole("button", { name: "Assegna" }));
  await waitFor(() => expect(chiamate("studio_assegna_clienti")).toEqual([{ p_studio: "studio", p_aziende: ["c9"], p_responsabile: "luca" }]));
  await waitFor(() => expect(fatto).toHaveBeenCalledWith("c9"));
});

it("l'impresa conferma la delega con un altro livello e accetta una richiesta con quello proposto", async () => {
  const cambio = vi.fn();
  apri(<RichiesteDegliStudi onCambio={cambio} />);
  fireEvent.change(await screen.findByLabelText("Livello per Studio Bianchi"), { target: { value: "read_only" } });
  fireEvent.click(screen.getByRole("button", { name: "Conferma la delega" }));
  await waitFor(() => expect(chiamate("azienda_conferma_delega")).toEqual([{ p_azienda: "az", p_studio: "f1", p_livello: "read_only" }]));
  expect(screen.getByText("Seguiamo la vostra contabilità")).toBeTruthy();
  expect(screen.getByText("Neri Associati Srl · P.IVA 09876543210 · studio@neri.it")).toBeTruthy();
  // «Accetta» non apre i dati: prima dice cosa vedrà lo studio, poi si conferma.
  fireEvent.click(screen.getByRole("button", { name: "Accetta" }));
  expect(chiamate("azienda_rispondi_studio")).toEqual([]);
  expect(within(screen.getByRole("group", { name: "Conferma l’accesso di Studio Neri" })).getByText(/potrà proporre modifiche che valgono solo se le approvi/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Conferma l’accesso" }));
  await waitFor(() => expect(chiamate("azienda_rispondi_studio")).toEqual([{ p_azienda: "az", p_richiesta: "q1", p_accetta: true, p_livello: "approval_required" }]));
  await waitFor(() => expect(cambio).toHaveBeenCalledTimes(2));
});

it("«Crea azienda» ritenta con la stessa chiave e una partita IVA in uso resta un avviso nella finestra", async () => {
  finto.invoke
    .mockResolvedValueOnce({ data: null, error: Object.assign(new Error("rete"), { context: { json: async () => ({ success: false, error: "Errore interno del server" }) } }) })
    .mockResolvedValueOnce({ data: null, error: Object.assign(new Error("409"), { context: { json: async () => ({ success: false, codice: "partita_iva_in_uso", error: "Con questa partita IVA non si può creare un'azienda nuova." }) } }) });
  apri(<CreateAziendaDialog open onOpenChange={vi.fn()} firmId="studio" />);
  fireEvent.change(screen.getByLabelText("Nome azienda"), { target: { value: "Rossi" } });
  expect((screen.getByRole("button", { name: "Crea azienda" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Settore"), { target: { value: "tetti" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea azienda" }));
  await waitFor(() => expect(finto.invoke).toHaveBeenCalledTimes(1));
  fireEvent.click(await screen.findByRole("button", { name: "Crea azienda" }));
  expect((await screen.findByRole("status")).textContent).toContain("non si può creare");
  const chiavi = finto.invoke.mock.calls.map((c) => (c[1] as { body: { chiave: string } }).body.chiave);
  expect(chiavi[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(chiavi[1]).toBe(chiavi[0]);
  expect(finto.invoke.mock.calls[0][1]).toMatchObject({ body: { firm_id: "studio", sector: "tetti" } });
});
