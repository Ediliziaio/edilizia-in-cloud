import AgenziaReport from "@/pages/agenzia/AgenziaReport";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AgenziaAttivita from "@/pages/agenzia/AgenziaAttivita";
import AgenziaCampagne from "@/pages/agenzia/AgenziaCampagne";
import AgenziaCollegamenti from "@/pages/agenzia/AgenziaCollegamenti";
import AgenziaCommerciale from "@/pages/agenzia/AgenziaCommerciale";
import AgenziaLayout from "@/pages/agenzia/AgenziaLayout";
import AgenziaLead from "@/pages/agenzia/AgenziaLead";
import AgenziaObiettivi from "@/pages/agenzia/AgenziaObiettivi";

const finto = vi.hoisted(() => ({ rpc: vi.fn(), cambia: vi.fn(), accessi: [] as unknown[] }));
vi.mock("@/hooks/useSEO", () => ({ useSEO: vi.fn() }));
vi.mock("@/components/admin/QuickLoginReturnBanner", () => ({ QuickLoginReturnBanner: (): null => null }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u", email: "u@esempio.it" }, switchMultiCompany: finto.cambia, signOut: vi.fn(), multiCompanyAccesses: finto.accessi }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc } }));

type Riga = Record<string, unknown>;
const accesso = (id: string, name: string, access_role = "company_staff") => ({ company_id: id, access_role, company: { name } });
const lead: Riga = { contact_id: "l1", company_id: "a", azienda: "Impresa Alfa", nome: "Paolo Conti", telefono: "+39 333 000 0000", email: null, citta: "Forlì", creato: "2026-12-10T10:00:00Z", canale: "meta", campagna: null,
  stato: "senza_risposta", prima_azione: null, ultima_azione: null, ha_scritto: null, fase: null, assegnato: null };
const campagna: Riga = { company_id: "a", azienda: "Impresa Alfa", chiave: "c1", campagna: "Tetti Forlì", canale: "meta", notorieta: false, lead: 0, lead_prec: 4, vendite: 0, valore: 0, spesa: 300, spesa_prec: 280, ultima_spesa: null };
const scheda: Riga = { company_id: "a", azienda: "Impresa Alfa", lead: null, costo_lead: null, budget: null, vendite: null, obiettivo_mese: null, referente_id: null, referente: null, note: null };
const cliente: Riga = { company_id: "a", nome: "Impresa Alfa", livello: "completo", logo_url: null, citta: null, propria: false, lead: 10, lead_prec: 5, appuntamenti: 3, vendite: 1, vendite_prec: 1, valore_vendite: 5000, valore_vendite_prec: 5000, spesa_meta: 100, spesa_google: 0, spesa_altro: 0, lead_giorni: [] };
const risposte: Record<string, unknown> = {
  agenzia_attivita_segna: null,
  agenzia_lead: { totale: 1, per_stato: { senza_risposta: 1 }, per_azienda: [{ company_id: "a", nome: "Impresa Alfa", lead: 1 }], senza_permesso: [], righe: [lead] },
  agenzia_campagne_clienti: [campagna, { ...campagna, chiave: "c2", campagna: "Buona", lead: 15 }], agenzia_schede: [scheda], agenzia_riepilogo_clienti: [cliente],
  agenzia_persone: [{ id: "u", nome: "Io", io: true, aziende: ["a"] }],
  agenzia_attivita_elenco: [{ id: "t1", company_id: "a", azienda: "Impresa Alfa", titolo: "Chiamare", scadenza: "2020-01-01", ripete: "mai", creata_il: "2020-01-01T00:00:00Z", note: null, assegnata_a: null, persona: null, fatta_il: null }] as Riga[],
};
function Dove() { const l = useLocation(); return <output aria-label="dove">{l.pathname + l.search}</output>; }
const dove = () => screen.getByLabelText("dove").textContent;
function apri(percorso: string) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[percorso]}><Dove /><Routes>
    <Route path="/agenzia" element={<AgenziaLayout />}><Route index element={null} /><Route path="report" element={<AgenziaReport />} /><Route path="clienti/:companyId" element={null} /><Route path="lead" element={<AgenziaLead />} /><Route path="campagne" element={<AgenziaCampagne />} />
      <Route path="commerciale" element={<AgenziaCommerciale />} /><Route path="collegamenti" element={<AgenziaCollegamenti />} /><Route path="obiettivi" element={<AgenziaObiettivi />} /><Route path="attivita" element={<AgenziaAttivita />} /></Route>
    <Route path="*" element={null} />
  </Routes></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  // Da computer: sotto i 1280px la barra è un pannello chiuso.
  window.innerWidth = 1440;
  sessionStorage.clear();
  finto.accessi = [accesso("a", "Impresa Alfa"), accesso("b", "Impresa Beta", "company_admin"), accesso("s", "Studio", "accountant")];
  finto.rpc.mockImplementation(async (nome: string) => ({ data: nome in risposte ? risposte[nome] : [], error: null }));
  finto.cambia.mockImplementation(async (id: string) => { sessionStorage.setItem("multi_company_selected", id); });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const scelta = () => screen.getByRole("button", { name: /^Scegli il cliente:/ });
const scegli = async (nome: string) => { fireEvent.click(scelta()); fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: new RegExp(`${nome}$`) })); };

it("in alto si sceglie il cliente e si crea una campagna nella sua azienda", async () => {
  apri("/agenzia");
  expect(screen.queryByRole("button", { name: "Pubblicità" })).toBeNull();
  fireEvent.click(scelta());
  // Lo studio che entra come commercialista non è un cliente dell'agenzia.
  expect(within(await screen.findByRole("dialog")).getAllByRole("button").map((o) => o.textContent)).toEqual(["Tutti i clienti", "IAImpresa Alfa", "IBImpresa Beta"]);
  fireEvent.click(screen.getByRole("button", { name: /Impresa Beta$/ }));
  await waitFor(() => expect(dove()).toBe("/agenzia/clienti/b"));
  fireEvent.keyDown(screen.getByRole("button", { name: "Crea" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Campagna Meta" }));
  await waitFor(() => expect(dove()).toBe("/azienda/marketing/pubblicita?mode=create&platform=meta"));
  expect(finto.cambia).toHaveBeenCalledWith("b");
});

it("se il cambio azienda non riesce gli strumenti non si aprono nell'azienda sbagliata", async () => {
  finto.cambia.mockResolvedValue(undefined);
  apri("/agenzia/clienti/a");
  expect(scelta().textContent).toContain("Impresa Alfa");
  fireEvent.click(screen.getByRole("button", { name: "Contatti" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Contatti" })).toHaveProperty("disabled", false));
  expect(dove()).toBe("/agenzia/clienti/a");
});

it("lead: i filtri vanno al server e la scheda si apre nell'azienda del lead", async () => {
  apri("/agenzia/lead?stato=senza_risposta&cliente=a");
  expect(await screen.findByText("Paolo Conti")).toBeTruthy();
  expect(finto.rpc).toHaveBeenCalledWith("agenzia_lead", expect.objectContaining({ p_azienda: "a", p_stato: "senza_risposta", p_cerca: null }));
  fireEvent.change(screen.getByLabelText("Cerca lead"), { target: { value: "Paolo " } });
  await waitFor(() => expect(finto.rpc).toHaveBeenCalledWith("agenzia_lead", expect.objectContaining({ p_cerca: "Paolo" })));
  await waitFor(() => expect(dove()).toContain("q=Paolo"));
  fireEvent.click(await screen.findByRole("button", { name: /Apri.*Paolo Conti/ }));
  await waitFor(() => expect(dove()).toBe("/azienda/marketing/contatti/l1"));
  expect(finto.cambia).toHaveBeenCalledWith("a");
});

it("campagne: «da guardare» lascia solo quelle con un problema e il costo senza lead è un trattino", async () => {
  apri("/agenzia/campagne?vista=guardare");
  expect(await screen.findByText("Tetti Forlì")).toBeTruthy();
  expect(screen.queryByText("Buona")).toBeNull();
  expect(screen.getByText(/spesi, nessun lead/)).toBeTruthy();
  expect(within(screen.getByText("Tetti Forlì").closest("tr")!).getAllByText("—").length).toBeGreaterThan(0);
});

it("obiettivi: un numero scritto male non parte, uno all'italiana arriva giusto", async () => {
  apri("/agenzia/obiettivi");
  fireEvent.click(await screen.findByRole("button", { name: "Modifica obiettivi di Impresa Alfa" }));
  fireEvent.change(await screen.findByLabelText(/Budget del mese/), { target: { value: "mille" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(finto.rpc).not.toHaveBeenCalledWith("agenzia_scheda_salva", expect.anything());
  fireEvent.change(screen.getByLabelText(/Budget del mese/), { target: { value: "1.250,50" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(finto.rpc).toHaveBeenCalledWith("agenzia_scheda_salva", expect.objectContaining({ p_azienda: "a", p_budget: 1250.5, p_lead: null })));
});

it("attività: il collegamento apre il modulo compilato, la spunta la segna fatta", async () => {
  apri("/agenzia/attivita?nuova=1&per=a&titolo=Rivedere+la+campagna");
  expect(await screen.findByDisplayValue("Rivedere la campagna")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(finto.rpc).toHaveBeenCalledWith("agenzia_attivita_salva", expect.objectContaining({ p_id: null, p_azienda: "a", p_titolo: "Rivedere la campagna" })));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(await screen.findByRole("checkbox", { name: /Chiamare/ }));
  await waitFor(() => expect(finto.rpc).toHaveBeenCalledWith("agenzia_attivita_segna", { p_id: "t1", p_fatta: true }));
});

it("prima che il database sia pronto si dice, senza rompere la pagina", async () => {
  finto.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
  apri("/agenzia/lead");
  expect(await screen.findByRole("alert", {}, { timeout: 4500 })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Attività" })).toBeTruthy();
});

const venditore = (x: Riga): Riga => ({ company_id: "a", azienda: "Impresa Alfa", venditore_id: "v", nome: "Vito Vendite", nuove: 10, convertite: 2, vinte: 3, perse: 1, aperte: 4, ferme: 1, venduto: 9000, in_trattativa: 5000, giorni_vinte: 30, appuntamenti: 5, effettuati: 0, non_presentati: 0, senza_esito: 5, ...x });
it("commerciale: scelto un cliente restano i suoi venditori e le sue opportunità si aprono nella sua azienda", async () => {
  risposte.agenzia_commerciale = { venditori: [venditore({}), venditore({ company_id: "b", azienda: "Impresa Beta", nome: "Bea Vendite" })], fasi: [], motivi: [{ company_id: "a", motivo: "prezzo", n: 2 }], prima: [] };
  apri("/agenzia/commerciale");
  expect((await screen.findAllByText("Bea Vendite")).length).toBeGreaterThan(0);
  await scegli("Impresa Alfa");
  expect(dove()).toBe("/agenzia/commerciale?cliente=a");
  expect(await screen.findByText("Prezzo troppo alto")).toBeTruthy();
  expect(screen.queryByText("Bea Vendite")).toBeNull();
  expect(screen.getByText("Tasso di conversione").closest(".dato")?.textContent).toContain("20%");
  expect(screen.getByText("Si presentano").closest(".dato")?.textContent).toContain("—");
  fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Opportunità" }));
  await waitFor(() => expect(dove()).toBe("/azienda/marketing/opportunita"));
  expect(finto.cambia).toHaveBeenCalledWith("a");
});

it("collegamenti: «Da sistemare» tiene solo chi ha un problema", async () => {
  const base: Riga = { google: null, account: [{ id: "act_1", nome: "Conto", valuta: "EUR", stato: "1", spesa_30: 10, ultima_spesa: null, aggiornato: null }], account_non_scelti: 0, pagine: [], moduli: 1, ultimo_lead_meta: null };
  risposte.agenzia_collegamenti = [{ ...base, company_id: "a", azienda: "Impresa Alfa", meta: { stato: "connected", salute: "ok", ultimo_ok: null } }, { ...base, company_id: "b", azienda: "Impresa Beta", meta: { stato: "token_expired", salute: "critical", ultimo_ok: null } }];
  apri("/agenzia/collegamenti");
  fireEvent.click(await screen.findByRole("button", { name: /Da sistemare/ }));
  expect(screen.getByRole("heading", { name: "Impresa Beta" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Impresa Alfa" })).toBeNull();
  await scegli("Impresa Alfa");
  expect(await screen.findByRole("heading", { name: "Impresa Alfa" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Impresa Beta" })).toBeNull();
});

it("Oggi e arretrate esclude le scadenze future e le attività senza data", async () => {
  const prima = risposte.agenzia_attivita_elenco as Riga[];
  risposte.agenzia_attivita_elenco = [prima[0], { ...prima[0], id: "t2", titolo: "Programmare", scadenza: "2099-12-31" },
    { ...prima[0], id: "t3", titolo: "Senza data di consegna", scadenza: null }];
  try {
    apri("/agenzia/attivita?vista=entro-oggi");
    expect(await screen.findByText("Chiamare")).toBeTruthy();
    expect(screen.queryByText("Programmare")).toBeNull();
    expect(screen.queryByText("Senza data di consegna")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Da fare" }));
    expect(await screen.findByText("Programmare")).toBeTruthy();
    expect(screen.getByText("Senza data di consegna")).toBeTruthy();
  } finally { risposte.agenzia_attivita_elenco = prima; }
});

it("filtra lo storico per anno e commento e permette di azzerare entrambi", async () => {
  risposte.agenzia_report_elenco = ["2025", "2026"].map(anno => ({
    id: anno, company_id: "a", azienda: "Impresa Alfa", dal: `${anno}-11-01`, al: `${anno}-11-30`,
    salvato_il: `${anno}-12-01`, lead: 4, vendite: 1, valore: 100, commento: "Campagna " + anno,
  }));
  try {
    apri("/agenzia/report");
    fireEvent.change(await screen.findByLabelText("Anno del report"), { target: { value: "2026" } });
    expect(screen.queryByText("Campagna 2025")).toBeNull();
    expect(screen.getAllByText("Campagna 2026").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Cerca nello storico"), { target: { value: "campagna 2025" } });
    expect(screen.getByText("Nessun report con questi filtri.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(screen.getAllByText("Campagna 2025").length).toBeGreaterThan(0);
  } finally {
    delete risposte.agenzia_report_elenco;
  }
});
