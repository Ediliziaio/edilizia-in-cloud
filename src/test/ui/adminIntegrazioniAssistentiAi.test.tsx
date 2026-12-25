/**
 * Integrazioni del superadmin: dal 22/12/2026 la stessa pagina dell'azienda (griglia, avvisi nelle schede, popup).
 *
 * Tiene fermo:
 *   · una scheda per integrazione, con lo stato vero; niente moduli con le chiavi dei servizi (stanno nel Vault);
 *   · quello che non va si legge nella sua scheda, che sta davanti alle altre, e il pulsante apre il punto giusto;
 *   · gli assistenti collegati all'area superadmin si vedono come tali, quelli legati a un'azienda col suo nome;
 *   · la revoca chiude il collegamento nel registro e poi il consenso OAuth.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CollegamentoAi } from "@/components/admin/settings/AdminAssistentiAi";

const rpc = vi.fn();
const revokeGrant = vi.fn();
const invoke = vi.fn();
const aggiornamenti: Array<{ tabella: string; valori: unknown; filtri: unknown[][] }> = [];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
    auth: { oauth: { revokeGrant: (...a: unknown[]) => revokeGrant(...a) } },
    from: (tabella: string) => {
      const voce = { tabella, valori: null as unknown, filtri: [] as unknown[][] };
      const b: Record<string, unknown> = {};
      b.update = (v: unknown) => { voce.valori = v; aggiornamenti.push(voce); return b; };
      for (const m of ["eq", "is", "select", "in", "gte", "order", "limit"]) b[m] = (...a: unknown[]) => { voce.filtri.push([m, ...a]); return b; };
      b.maybeSingle = () => Promise.resolve({ data: tabella === "platform_settings" ? { value: String(inPausa) } : { id: "g1" }, error: null });
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tabella === "openwa_numbers" ? telefoni : tabella === "integration_health_log" ? controlli : tabella === "bank_connections" ? banche : [], error: null }).then(ok);
      return b;
    },
  },
}));
// Facebook dei brand ha il suo test: qui basta sapere in che stato è e quale dialogo si apre.
let meta: Record<string, unknown> | null = null;
vi.mock("@/components/admin/settings/AdminMetaLeadsCard", () => ({
  default: () => <div>Scheda Facebook brand</div>,
  useIntegrazioneMetaPiattaforma: () => ({ data: meta, isLoading: false, isError: false }),
  DialoghiMetaPiattaforma: ({ passo, problemiAperto, disconnetti }: { passo: string | null; problemiAperto: boolean; disconnetti: boolean }) => (
    <div data-testid="meta">{`${passo ?? "chiuso"}|${problemiAperto}|${disconnetti}`}</div>
  ),
}));
vi.mock("@/hooks/useModuliLeadMeta", () => ({ useModuliLeadMeta: () => ({ forms: [{ status: "active" }], webhookHealth: { recentCount: 14 } }) }));
let siti: Record<string, unknown> | undefined;
vi.mock("@/hooks/useSitiGoogleMetriche", () => ({ useSitiGoogleMetriche: () => ({ data: siti, isLoading: false, isError: false }) }));
let caselle: Array<Record<string, unknown>> = [];
let calendariInErrore = false;
vi.mock("@/components/integrations/CompanyEmailsOverview", () => ({
  casellaDaRicollegare: (s: string) => s === "expired",
  useCaselleDelTeam: () => ({ righe: caselle, isLoading: false, isError: false }),
}));
vi.mock("@/components/integrations/CompanyCalendarsOverview", () => ({
  calendarioDaRicollegare: (s: string) => s === "expired",
  useCalendariDelTeam: () => ({ righe: [] as unknown[], isLoading: false, isError: calendariInErrore }),
}));
vi.mock("@/components/integrations/EmailDomainAuthPanel", () => ({ useAutenticazioneDomini: () => ({ daSistemare: [] as unknown[] }) }));
vi.mock("@/components/integrations/PopupIntegrazioniTeam", () => ({
  CalendariPopup: () => <div>Popup calendari</div>,
  CaselleEmailPopup: ({ scheda }: { scheda?: string }) => <div>{`Popup caselle ${scheda}`}</div>,
}));
vi.mock("@/contexts/AuthContext", async () => {
  const { createContext } = await import("react");
  return { AuthContext: createContext({ role: "super_admin" }), useAuth: () => ({ role: "super_admin", user: { id: "u1" } }) };
});

let telefoni: Array<Record<string, unknown>> = [];
let controlli: Array<Record<string, unknown>> = [];
let banche: Array<Record<string, unknown>> = [];
const ADESSO = Date.now();
const controllo = (integration_name: string, status = "healthy", oreFa = 0) => ({ integration_name, status, checked_at: new Date(ADESSO - oreFa * 3_600_000).toISOString() });
let inPausa = false;
let inAttesa: Array<Record<string, unknown>> = [];
const COLLEGAMENTI: CollegamentoAi[] = [
  { id: "g1", client_id: "c-claude", client_name: "Claude", ambito: "piattaforma", company_id: null, company_name: null,
    livello: "operativo", invii: false, created_at: "2026-11-25T08:00:00Z", last_used_at: new Date().toISOString(),
    chiamate_24h: 12, errori_24h: 1 },
  { id: "g2", client_id: "c-gpt", client_name: "ChatGPT", ambito: "azienda", company_id: "a1", company_name: "Demo Azienda",
    livello: "consulente", invii: false, created_at: "2026-11-20T08:00:00Z", last_used_at: null,
    chiamate_24h: 0, errori_24h: 0 },
];

let root: Root | null = null;
let host: HTMLDivElement;

// Il primo caricamento della pagina è lento: fuori dal tempo massimo delle singole prove.
beforeAll(async () => { await import("@/pages/admin/settings/AdminSettingsIntegrations"); }, 60_000);
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  rpc.mockReset(); revokeGrant.mockReset(); aggiornamenti.length = 0;
  controlli = [controllo("supabase"), controllo("stripe"), controllo("google_maps")]; banche = [];
  meta = null; caselle = []; telefoni = []; inAttesa = []; calendariInErrore = false; inPausa = false; siti = { siti: [], chiave_google: false, siti_collegati: 0 };
  rpc.mockImplementation((fn: string) => Promise.resolve({
    data: fn === "admin_mcp_collegamenti" ? COLLEGAMENTI
      : fn === "agente_azioni_lista" ? inAttesa
      : [{ created_at: new Date().toISOString(), strumento: "statistiche_piattaforma", esito: 200, durata_ms: 80, collegamento: "Claude", azienda: null }],
    error: null,
  }));
  revokeGrant.mockResolvedValue({ error: null });
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
});

async function disegna(indirizzo = "/admin/impostazioni/integrazioni") {
  const { default: Pagina } = await import("@/pages/admin/settings/AdminSettingsIntegrations");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root = createRoot(host);
    root.render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[indirizzo]}><Pagina /></MemoryRouter></QueryClientProvider>);
  });
  // Si aspetta che le letture siano finite davvero, non un numero fisso di giri: con il computer carico tre non bastavano.
  for (let i = 0; i < 200 && (i < 3 || qc.isFetching() > 0); i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
}

const scheda = (nome: string) => [...host.querySelectorAll("h3")].find((h) => h.textContent === nome)!.closest<HTMLElement>(".relative")!;
const popup = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
async function premi(dove: ParentNode, testo: string) {
  const b = [...dove.querySelectorAll("button")].find((x) => x.textContent?.trim() === testo);
  if (!b) throw new Error(`bottone «${testo}» non trovato`);
  await act(async () => { b.click(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const nomi = () => [...host.querySelectorAll("h3")].map((h) => h.textContent);
const gruppi = () => [...host.querySelectorAll("h2")].map((h) => h.textContent);
const avvisi = (dove: ParentNode = host) => [...dove.querySelectorAll("p.text-amber-800")].map((p) => p.textContent);

describe("Integrazioni superadmin", () => {
  it("una scheda per integrazione, senza le chiavi dei servizi; se va tutto bene nessun avviso", async () => {
    await disegna();
    expect(gruppi()).toEqual(["In uso 3", "Da collegare 8"]);
    expect(nomi()).toEqual([
      "Claude", "Stripe", "Google Maps",
      "ChatGPT", "Caselle email", "WhatsApp Business", "WhatsApp dal telefono", "Calendari", "Facebook e Instagram", "Analytics e Search Console", "Conti bancari",
    ]);
    for (const via of ["Secret Key", "Publishable Key", "Meta App Secret", "Verify Token", "Policy Google Calendar"]) {
      expect(host.textContent).not.toContain(via);
    }
    expect(host.querySelectorAll("input[type=password]")).toHaveLength(0);
    expect(avvisi()).toEqual([]);
    expect(popup()).toBeNull();
  });

  it("un collegamento d'azienda non conta come area superadmin; uno stato illeggibile non diventa «Non collegato»", async () => {
    calendariInErrore = true;
    await disegna();
    expect(scheda("Claude").textContent).toContain("Collegato");
    expect(scheda("ChatGPT").textContent).toContain("Non collegato");
    expect(scheda("Calendari").textContent).toContain("Non verificabile");
    expect(scheda("Calendari").textContent).toContain("Riprova");
    expect(gruppi()).toEqual(["In uso 4", "Da collegare 7"]);
    await premi(scheda("ChatGPT"), "Collega");
    expect(popup()!.textContent).toContain("Demo Azienda");
    expect(popup()!.textContent).toContain("oggi è collegato a un'azienda");
    expect(popup()!.textContent).not.toContain("12 chiamate/24h");
  });

  it("il problema si legge nella sua scheda, davanti alle altre, e il pulsante apre il punto giusto", async () => {
    meta = { id: "i1", status: "token_expired" };
    caselle = [{ id: "m1", status: "expired", email_address: "posta@marchio.it" }];
    telefoni = [{ id: "n1", stato: "connected", display_name: "Flo" }, { id: "n2", stato: "disconnected", display_name: "Flo 2" }];
    inAttesa = [{ id: "a1", tool_name: "proroga_prova", args: {}, stato: "in_attesa", creato_il: new Date().toISOString(), scadenza: new Date().toISOString() }];
    await disegna();
    expect(nomi().slice(0, 4)).toEqual(["Claude", "Caselle email", "WhatsApp dal telefono", "Facebook e Instagram"]);
    expect(avvisi(scheda("WhatsApp dal telefono"))[0]).toContain("Flo 2: scollegato");
    expect(avvisi(scheda("Caselle email"))[0]).toContain("posta@marchio.it");
    await premi(scheda("Facebook e Instagram"), "Ricollega");
    expect(host.querySelector("[data-testid=meta]")!.textContent).toBe("oauth|false|false");
    await premi(scheda("Claude"), "Vedi");
    expect(popup()!.textContent).toContain("proroga_prova");
  });

  it("Stripe: rosso solo se fallisce da più di un'ora; chiave tolta anche con righe vecchie; senza chiave o senza controlli lo dice", async () => {
    controlli = [controllo("supabase"), controllo("stripe", "down"), controllo("stripe", "down", 0.2), controllo("stripe", "healthy", 12), controllo("google_maps", "healthy", 12)];
    banche = [{ company_id: "a", status: "linked" }, { company_id: "a", status: "error" }, { company_id: "b", status: "expired" }];
    await disegna();
    expect(scheda("Stripe").textContent).toContain("Controllo non riuscito");
    expect(avvisi()).toEqual([]);
    expect(scheda("Google Maps").textContent).toContain("Manca la chiave");
    expect(scheda("Conti bancari").textContent).toContain("1 azienda · 1 da ricollegare");
    await act(async () => { root.unmount(); });
    controlli = [controllo("supabase"), controllo("stripe", "degraded"), controllo("stripe", "degraded", 12)];
    await disegna();
    expect(avvisi(scheda("Stripe"))[0]).toContain("Chiave rifiutata");
    await premi(scheda("Stripe"), "Vedi");
    expect(popup()!.textContent).toContain("Ricontrolla ora");
    expect(popup()!.querySelectorAll("li")).toHaveLength(2);
    // «Ricontrolla ora» fa partire il controllo e rilegge: la riga nuova compare senza ricaricare.
    invoke.mockImplementation(async () => { controlli = [controllo("stripe", "healthy", 0), ...controlli]; return { data: {}, error: null }; });
    await premi(popup()!, "Ricontrolla ora");
    expect(invoke).toHaveBeenCalledWith("check-api-health");
    expect(popup()!.querySelectorAll("li")).toHaveLength(3);
    expect(popup()!.textContent).toContain("Funziona");
    await act(async () => { root.unmount(); });
    controlli = [];
    await disegna();
    expect(scheda("Stripe").textContent).toContain("Non verificabile");
  });

  it("Facebook mai collegato: «Collega» apre subito il collegamento guidato, senza un popup in mezzo", async () => {
    meta = null;
    await disegna();
    await premi(scheda("Facebook e Instagram"), "Collega");
    expect(popup()).toBeNull();
    expect(host.querySelector("[data-testid=meta]")!.textContent).toBe("oauth|false|false");
  });

  it("il vecchio indirizzo dei moduli lead apre il popup Facebook", async () => {
    meta = { id: "i1", status: "connected" };
    await disegna("/admin/impostazioni/integrazioni?apri=meta");
    expect(popup()!.textContent).toContain("Scheda Facebook brand");
    expect(scheda("Facebook e Instagram").textContent).toContain("1 modulo attivo · 14 contatti in 7 giorni");
  });

  it("siti Google: senza ID nessun allarme; con ID in errore la scheda dice quale sito", async () => {
    const sito = { id: "s1", nome: "Il Fatto Edile", attivo: true, ultimo_errore: "Manca la chiave", ga4_property_id: null as string | null, gsc_site_url: null as string | null };
    siti = { siti: [sito], chiave_google: false, siti_collegati: 0 };
    await disegna();
    expect(avvisi()).toEqual([]);
    expect(scheda("Analytics e Search Console").textContent).toContain("Nessun sito collegato");
    await act(async () => { root.unmount(); });
    siti = { siti: [{ ...sito, ga4_property_id: "123" }], chiave_google: false, siti_collegati: 1 };
    await disegna();
    expect(scheda("Analytics e Search Console").textContent).toContain("Errore");
    expect(avvisi(scheda("Analytics e Search Console"))[0]).toContain("Il Fatto Edile");
  });

  it("pausa attiva e coda illeggibile si vedono senza aprire niente, e il popup dice che è in pausa", async () => {
    inPausa = true;
    const normale = rpc.getMockImplementation()!;
    rpc.mockImplementation((fn: string) => fn === "agente_azioni_lista" ? Promise.resolve({ data: null, error: { message: "giù" } }) : normale(fn));
    await disegna();
    expect(avvisi(scheda("Claude"))[0]).toContain("Assistenti AI in pausa");
    expect(avvisi(scheda("Claude"))[1]).toContain("Non riesco a leggere le approvazioni");
    expect(scheda("Claude").textContent).toContain("In pausa");
    expect(scheda("ChatGPT").textContent).toContain("Non collegato");
    await premi(scheda("Claude"), "Vedi");
    expect(popup()!.querySelector('[role="tab"][data-state="active"]')!.textContent).toContain("Approvazioni");
  });

  it("la revoca chiude il registro e poi il consenso del client", async () => {
    await disegna();
    await premi(scheda("Claude"), "Gestisci");
    expect(popup()!.textContent).toContain("12 chiamate/24h");
    await premi(popup()!, "Revoca");
    await premi(document.body.querySelector('[role="alertdialog"]')!, "Revoca");
    expect(aggiornamenti[0]).toMatchObject({ tabella: "mcp_oauth_grants" });
    expect(aggiornamenti[0].filtri).toContainEqual(["eq", "id", "g1"]);
    expect(revokeGrant).toHaveBeenCalledWith({ clientId: "c-claude" });
  });
});
