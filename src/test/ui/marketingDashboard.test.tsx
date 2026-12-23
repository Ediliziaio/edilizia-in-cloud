/**
 * Cruscotto → Marketing (rifatta il 23/12/2026): quattro numeri, il percorso dei lead, cosa
 * aspetta una mossa, da dove arrivano e chi li lavora. Una pagina sola, senza schede dentro le
 * schede; titolo e periodo li dà la cornice. Un dato non letto non è mai uno zero.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { getDateRange } from "@/lib/dateRangeUtils";
import { usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  risposte: {} as Record<string, unknown>,
  errori: {} as Record<string, { message: string; code?: string }>,
  permessi: {} as Record<string, unknown>,
  scopri: false,
  azienda: { id: "azienda-1", name: "Impresa di prova" } as { id: string; name: string } | null,
  obiettivi: undefined as Map<string, { fatturato: number; contratti: number }> | undefined,
  telefono: false,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, argomenti: unknown) => {
      m.rpc(nome, argomenti);
      return Promise.resolve(m.errori[nome] ? { data: null, error: Object.assign(new Error(m.errori[nome].message), m.errori[nome]) } : { data: m.risposte[nome] ?? null, error: null });
    },
    from: () => {
      const q: Record<string, unknown> = {};
      for (const passo of ["select", "eq", "order", "in", "not", "is", "limit"]) q[passo] = () => q;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return q;
    },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: m.azienda, user: { id: "io" }, role: "company_admin", isImpersonating: false, viewAsRole: null as string | null, viewAsUserId: null as string | null }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({ useSubscriptionLimits: () => ({ isScopriPlan: m.scopri }) }));
vi.mock("@/hooks/useMetaLeadNotifications", () => ({ useMetaLeadNotifications: (): void => undefined }));
vi.mock("@/hooks/useBlocchiSalvati", async () => {
  const { blocchiStandard } = await import("@/lib/cruscotto/blocchi");
  const sempre = blocchiStandard("marketing");
  return { useBlocchiSalvati: () => sempre };
});
vi.mock("@/hooks/useFeatureFlags", () => ({ useFeatureFlags: () => ({ isFeatureEnabled: () => false }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.telefono }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({
  useCompanyStaffUsers: (azienda: string | null) => ({ data: azienda ? [{ id: "luca", first_name: "Luca", last_name: "Bruni" }, { id: "sara", first_name: "Sara", last_name: "Neri" }] : [] }),
}));
vi.mock("@/hooks/useObiettiviVenditori", () => ({ useObiettiviVenditori: () => ({ data: m.obiettivi }) }));
vi.mock("@/components/reporting/venditori/ObiettiviVenditoriDialog", () => ({
  ObiettiviVenditoriDialog: ({ aperto }: { aperto: boolean }) => (aperto ? <div role="dialog" aria-label="Obiettivi dei venditori" /> : null),
}));

import MarketingDashboard from "@/pages/azienda/marketing/MarketingDashboard";

const kpi = {
  leads_total: 200, leads_new: 14, appointments_set: 10, appointments_done: 6, appointments_no_show: 2, appointments_pending: 1,
  contracts_won: 3, revenue: 38_000, open_opps_count: 5, pipeline_active_value: 62_000, contracts_lost: 1, opps_won: 3, close_rate: 75, total_spend: 0,
};
const fonti: Array<Record<string, unknown>> = [
  { source: "Facebook", leads: 9, contracts_won: 1, revenue: 8_000, spend: 180, roi_pct: null },
  { source: "Passaparola", leads: 5, contracts_won: 2, revenue: 30_000, spend: 0, roi_pct: null },
];
const statistiche: Record<string, unknown> = {
  kpi,
  kpi_prev: { leads_new: 10, appointments_set: 10, contracts_won: 0 },
  funnel: [
    { stage_id: "a", name: "Nuova", position: 0, count: 3, total_value: 12_000, avg_days_in_stage: 2 },
    { stage_id: "b", name: "Trattativa", position: 1, count: 2, total_value: 50_000, avg_days_in_stage: 9 },
  ],
  sales_performance: [
    { user_id: "luca", name: "Luca Bruni", appointments_set: 7, appointments_done: 5, contracts_won: 3, contracts_lost: 1, revenue: 38_000, show_rate: 71, close_rate: 75 },
    { user_id: null, name: "Non assegnati", appointments_set: 3, appointments_done: 1, contracts_won: 0, contracts_lost: 0, revenue: 0, show_rate: 33, close_rate: 0 },
  ],
  sources: fonti,
  call_center: [], alerts: { pipeline_declining: true, stale_leads: 12, stale_leads_2h: 12, stale_opportunities: 2, pending_appointments: 1, show_rate_below_threshold: false }, trend: [],
};
const percorso: Record<string, unknown> = {
  pipeline: null, pipelines: 1, fasi: [], uscite: [], fonti: [],
  commerciali: [{ user_id: "luca", name: "Luca Bruni", arrivati: 9, presi: 8, ore_presa_mediana: 3, fasi: {} }],
  totale: { arrivati: 14, presi: 10, ore_presa_mediana: 5, in_pipeline: 6, appuntamenti: 4, preventivi: 3, vinti: 1, persi: 0, scartati: 0, aperti: 5, valore_vinto: 8_000, giorni_vendita: 12 },
};
const daFare: Record<string, unknown> = {
  lead_da_contattare: { totale: 4, voci: [{ id: "l1", nome: "Mario Rossi", fonte: null, arrivato_il: "2026-12-10T09:00:00Z", commerciale: null }] },
  appuntamenti_da_esitare: { totale: 1, voci: [{ id: "a1", titolo: "Sopralluogo Verdi", data: "2026-12-18", contact_id: null, commerciale: null }] },
  preventivi_in_attesa: { totale: 0, valore: 0, voci: [] },
  opportunita_ferme: { totale: 2, valore: 9_000, voci: [{ id: "o1", nome: "Tetto Gialli", fase: "Trattativa", giorni: 21, valore: 9_000, contact_id: null, commerciale: null }] },
};
const attivita: Record<string, unknown> = {
  persone: [{ user_id: "luca", name: "Luca Bruni", chiamate: 12, note: 3, messaggi: 5, interventi: 21, appuntamenti: 7, effettuati: 5, no_show: 1, da_esitare: 1, ultima_attivita: "2026-12-22T09:00:00Z" }],
  calendari: [], totale: {},
};

const apri = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><MarketingDashboard /></MemoryRouter></QueryClientProvider>);
};
/** Il periodo si sceglie nella cornice: qui lo si imposta come farebbe lei. */
const periodo = (preset: "last30" | "month") => {
  const { result, unmount } = renderHook(() => usePeriodoCruscotti());
  act(() => result.current.scegli(preset));
  unmount();
};
const riquadro = (nome: string) => screen.getByRole("region", { name: new RegExp(`^${nome}`) });
const numero = (nome: string) => within(riquadro("In sintesi")).getByText(nome).closest<HTMLElement>(".riquadro-numero")!;
const chiamata = (nome: string) => m.rpc.mock.calls.filter(([n]) => n === nome).map(([, a]) => a as Record<string, unknown>);

beforeEach(() => {
  vi.setSystemTime(new Date("2026-12-23T10:00:00"));
  periodo("last30");
  m.rpc.mockClear();
  m.errori = {};
  m.scopri = false;
  m.telefono = false;
  m.obiettivi = undefined;
  m.azienda = { id: "azienda-1", name: "Impresa di prova" };
  m.permessi = { isAdmin: true, onlyAssigned: false };
  m.risposte = {
    get_marketing_dashboard_stats: statistiche, marketing_percorso_lead: percorso, marketing_da_fare: daFare,
    marketing_attivita_team: attivita, marketing_trend_12m: [{ mese_key: "2026-12", lead: 14, appuntamenti: 10, contratti: 3 }],
  };
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("una pagina sola", () => {
  it("i riquadri uno sotto l'altro, senza titolo, schede né periodo propri", async () => {
    apri();
    await waitFor(() => expect(numero("Lead nuovi")).toHaveTextContent("14"));
    for (const nome of ["In sintesi", "Dal lead al contratto", "Da fare adesso", "Da dove arrivano i lead", "Opportunità aperte per fase", "Andamento", "I commerciali"]) {
      expect(riquadro(nome)).toBeInTheDocument();
    }
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ultimi 30 giorni/ })).not.toBeInTheDocument();
  });

  it("niente allarmi che nessuno sa leggere: «Pipeline in calo» non c'è più", async () => {
    apri();
    await waitFor(() => expect(numero("Lead nuovi")).toHaveTextContent("14"));
    expect(screen.queryByText(/pipeline in calo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/non configurato/i)).not.toBeInTheDocument();
  });

  it("legge lo stesso periodo delle altre dashboard", async () => {
    apri();
    await waitFor(() => expect(chiamata("marketing_attivita_team")).toHaveLength(1));
    const { from, to } = getDateRange("last30");
    for (const nome of ["get_marketing_dashboard_stats", "marketing_percorso_lead", "marketing_attivita_team"]) {
      expect(chiamata(nome)[0]).toMatchObject({ p_company_id: "azienda-1", p_date_from: from.toISOString(), p_date_to: to.toISOString(), p_assigned_user_ids: null });
    }
  });
});

describe("i numeri", () => {
  it("ognuno dice il suo periodo; quello di oggi dice «a oggi»", async () => {
    apri();
    await waitFor(() => expect(numero("Lead nuovi")).toHaveTextContent(/14.*Ultimi 30 giorni/));
    expect(numero("Lead nuovi")).toHaveTextContent("+40%");
    expect(numero("Appuntamenti")).toHaveTextContent(/10.*Ultimi 30 giorni.*75% presenti/);
    expect(numero("Contratti firmati")).toHaveTextContent(/3.*Ultimi 30 giorni.*38\.000.*IVA esclusa/);
    expect(numero("Opportunità aperte")).toHaveTextContent(/5.*A oggi.*62\.000/);
  });

  it("senza esiti non inventa una percentuale di presenti", async () => {
    m.risposte.get_marketing_dashboard_stats = { ...statistiche, kpi: { ...kpi, appointments_done: 1, appointments_no_show: 0, appointments_pending: 8 } };
    apri();
    await waitFor(() => expect(numero("Appuntamenti")).toHaveTextContent("8 senza esito"));
    expect(numero("Appuntamenti")).not.toHaveTextContent("presenti");
  });

  it("il percorso parte dai lead arrivati e ogni passo è su quelli", async () => {
    apri();
    await waitFor(() => expect(riquadro("Dal lead al contratto")).toHaveTextContent(/Lead arrivati\s*14/));
    const passi = within(riquadro("Dal lead al contratto")).getAllByRole("listitem");
    expect(passi.map((p) => p.textContent)).toEqual(["Lead arrivati14", "Contattati1071%", "Con un appuntamento429%", "Con un preventivo321%", "Contratto firmato17%"]);
    expect(riquadro("Dal lead al contratto")).toHaveTextContent(/primo contatto dopo 5 h/i);
    expect(riquadro("Dal lead al contratto")).toHaveTextContent(/firma dopo 12 giorni/i);
  });

  it("la tabella dei commerciali ha una riga a testa, chi non è assegnato in fondo", async () => {
    apri();
    await waitFor(() => expect(within(riquadro("I commerciali")).getAllByRole("row")).toHaveLength(3));
    const [, luca, nessuno] = within(riquadro("I commerciali")).getAllByRole("row");
    expect(luca).toHaveTextContent(/Luca Bruni.*9.*3 h.*7.*83%.*3.*38\.000.*75%.*21/);
    expect(nessuno).toHaveTextContent("Non assegnati");
  });

  it("l'obiettivo compare solo se qualcuno l'ha messo e si guarda un mese", async () => {
    m.obiettivi = new Map([["luca", { fatturato: 50_000, contratti: 0 }]]);
    apri();
    await waitFor(() => expect(within(riquadro("I commerciali")).getAllByRole("row")).toHaveLength(3));
    expect(screen.queryByRole("columnheader", { name: "Obiettivo" })).not.toBeInTheDocument();
    cleanup();
    periodo("month");
    apri();
    expect(await screen.findByRole("columnheader", { name: "Obiettivo" })).toBeInTheDocument();
    const [, luca, nessuno] = within(riquadro("I commerciali")).getAllByRole("row");
    expect(luca).toHaveTextContent("76%");
    expect(nessuno.lastElementChild).toHaveTextContent("—");
  });

  it("cliccando un numero o una fonte si aprono i contatti contati, dello stesso periodo", async () => {
    apri();
    await waitFor(() => expect(numero("Lead nuovi")).toHaveTextContent("14"));
    expect(numero("Lead nuovi")).toHaveAttribute("href", "/azienda/marketing/contatti?mese=2026-11-24..2026-12-23");
    expect(within(riquadro("Da dove arrivano i lead")).getByRole("link", { name: /Facebook/ })).toHaveAttribute("href", "/azienda/marketing/contatti?mese=2026-11-24..2026-12-23&source=Facebook");
    expect(riquadro("Da dove arrivano i lead")).toHaveTextContent(/Facebook\s*1 contratto · 20 € a lead\s*9\s*64%/);
    expect(within(riquadro("Opportunità aperte per fase")).getAllByRole("listitem").map((r) => r.textContent)).toEqual(["Nuova312.000 €", "Trattativa250.000 €"]);
  });
});

describe("da fare adesso", () => {
  it("una riga per motivo, con i nomi da aprire subito", async () => {
    apri();
    const lead = await screen.findByRole("link", { name: /4 lead mai contattati/ });
    expect(lead).toHaveAttribute("href", "/azienda/marketing/contatti?filter=mai_contattati");
    expect(screen.getByRole("link", { name: /Mario Rossi/ })).toHaveAttribute("href", "/azienda/marketing/contatti/l1");
    expect(screen.getByRole("link", { name: /2 opportunità ferme/ })).toHaveAttribute("href", "/azienda/marketing/opportunita?status=open&ferme=1");
    expect(within(riquadro("Da fare adesso")).queryByText(/preventiv/)).not.toBeInTheDocument();
  });

  it("dal telefono resta la riga, i nomi no", async () => {
    m.telefono = true;
    apri();
    await screen.findByRole("link", { name: /4 lead mai contattati/ });
    expect(screen.queryByRole("link", { name: /Mario Rossi/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Andamento/ })).not.toBeInTheDocument();
    expect(chiamata("marketing_trend_12m")).toHaveLength(0);
  });

  it("chi non può aprire i preventivi o i contatti non trova righe che lo respingono", async () => {
    m.permessi = { isAdmin: false, onlyAssigned: false, canViewMarketingDashboard: true, canViewMarketingOpportunities: true };
    apri();
    await screen.findByRole("link", { name: /2 opportunità ferme/ });
    expect(screen.queryByText(/lead mai contattati/)).not.toBeInTheDocument();
    expect(numero("Lead nuovi").tagName).toBe("DIV");
  });
});

describe("quando qualcosa non si legge", () => {
  it("un avviso solo dice cosa manca; il resto resta, e niente «tutto a posto»", async () => {
    m.errori = { marketing_da_fare: { message: "rete assente" }, marketing_percorso_lead: { message: "rete assente" } };
    apri();
    const avviso = await screen.findByRole("alert");
    expect(avviso).toHaveTextContent("Non riesco a leggere il percorso dei lead, le cose da fare.");
    expect(numero("Lead nuovi")).toHaveTextContent("14");
    expect(screen.queryByText("Niente da sistemare adesso.")).not.toBeInTheDocument();
    m.errori = {};
    fireEvent.click(within(avviso).getByRole("button", { name: "Riprova" }));
    expect(await screen.findByRole("link", { name: /4 lead mai contattati/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("se non si leggono i numeri principali sono trattini, non zeri", async () => {
    m.errori = { get_marketing_dashboard_stats: { message: "404" } };
    apri();
    expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a leggere i numeri del marketing.");
    expect(numero("Lead nuovi")).toHaveTextContent("—");
    expect(numero("Lead nuovi")).toHaveTextContent("dato non disponibile");
  });

  it("chi non ha accesso lo legge una volta, senza un «Riprova» che non serve", async () => {
    m.permessi = { isAdmin: false, onlyAssigned: false, canViewMarketingDashboard: true };
    m.errori = { get_marketing_dashboard_stats: { message: "accesso negato", code: "42501" }, marketing_da_fare: { message: "accesso negato", code: "42501" } };
    apri();
    expect(await screen.findByText("Non hai accesso a questi numeri.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Riprova" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});

describe("filtri e stati particolari", () => {
  it("scegliendo un commerciale tutto si rilegge su di lui, e i collegamenti lo portano con sé", async () => {
    apri();
    await screen.findByRole("link", { name: /4 lead mai contattati/ });
    fireEvent.click(screen.getByRole("button", { name: "Tutti i commerciali" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Luca Bruni" }));
    await waitFor(() => expect(chiamata("marketing_da_fare").slice(-1)[0]).toMatchObject({ p_assigned_user_ids: ["luca"] }));
    expect(chiamata("get_marketing_dashboard_stats").slice(-1)[0]).toMatchObject({ p_assigned_user_ids: ["luca"] });
    expect(await screen.findByRole("link", { name: /4 lead mai contattati/ })).toHaveAttribute("href", "/azienda/marketing/contatti?filter=mai_contattati&assegnati=luca");
  });

  it("con una fonte scelta restano le altre da scegliere, e spariscono le colonne che non la seguono", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Tutte le fonti" }));
    m.risposte.get_marketing_dashboard_stats = { ...statistiche, sources: fonti.slice(0, 1) };
    fireEvent.click(await screen.findByRole("checkbox", { name: "Facebook" }));
    await waitFor(() => expect(chiamata("get_marketing_dashboard_stats").slice(-1)[0]).toMatchObject({ p_sources: ["Facebook"] }));
    await waitFor(() => expect(screen.queryByRole("columnheader", { name: "Attività" })).not.toBeInTheDocument());
    expect(screen.getByRole("checkbox", { name: "Passaparola" })).toBeInTheDocument();
    expect(riquadro("Da fare adesso")).toHaveTextContent("di tutte le fonti");
  });

  it("dal nome di un commerciale si guarda solo lui", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Luca Bruni" }));
    await waitFor(() => expect(chiamata("get_marketing_dashboard_stats").slice(-1)[0]).toMatchObject({ p_assigned_user_ids: ["luca"] }));
  });

  it("chi vede solo i propri manda sempre sé stesso e non ha il filtro", async () => {
    m.permessi = { isAdmin: false, onlyAssigned: true, canViewMarketingDashboard: true, canViewMarketingContacts: true };
    apri();
    await screen.findByRole("link", { name: /4 lead mai contattati/ });
    expect(chiamata("get_marketing_dashboard_stats")[0]).toMatchObject({ p_assigned_user_ids: ["io"] });
    expect(screen.queryByRole("button", { name: "Tutti i commerciali" })).not.toBeInTheDocument();
  });

  it("un'azienda che parte trova una frase e un bottone, non una pagina di zeri", async () => {
    m.risposte.get_marketing_dashboard_stats = {
      ...statistiche, funnel: [], sales_performance: [], sources: [],
      kpi: Object.fromEntries(Object.keys(kpi).map((k) => [k, 0])), kpi_prev: {},
    };
    apri();
    expect(await screen.findByText("Qui vedrai i lead che arrivano e quanti diventano contratti.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Aggiungi il primo contatto" })).toHaveAttribute("href", "/azienda/marketing/contatti");
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("col piano gratuito c'è l'invito al piano e non si legge niente", () => {
    m.scopri = true;
    apri();
    expect(screen.getByText("Il CRM completo è disponibile da Starter.")).toBeInTheDocument();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("gli obiettivi si impostano dalla tabella dei commerciali, solo da amministratore", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Obiettivi" }));
    expect(screen.getByRole("dialog", { name: "Obiettivi dei venditori" })).toBeInTheDocument();
    cleanup();
    m.permessi = { isAdmin: false, onlyAssigned: false, canViewMarketingDashboard: true };
    apri();
    await waitFor(() => expect(riquadro("I commerciali")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Obiettivi" })).not.toBeInTheDocument();
  });
});
