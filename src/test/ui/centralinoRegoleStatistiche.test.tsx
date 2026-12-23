import { cloneElement, type ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { CentralinoRules } from "@/components/telephony/CentralinoRules";
import {
  CentralinoLive,
  CentralinoStats,
  inizioPeriodoRoma,
} from "@/components/telephony/CentralinoMonitor";
import { BrowserLine } from "@/components/telephony/CentralinoLines";
import { DisponibilitaOperatore } from "@/components/telephony/DisponibilitaOperatore";

type Riga = Record<string, unknown>;
const m = vi.hoisted(() => ({
  azienda: "",
  linee: [] as Record<string, unknown>[],
  regole: {} as Record<string, Record<string, unknown> | null>,
  rpc: vi.fn(),
  conteggi: {} as Record<string, { count: number | null; error: unknown }>,
  soglie: [] as [string, string][],
  credito: { data: null, error: null } as { data: unknown; error: unknown },
  diretta: [] as Record<string, unknown>[],
  presenza: vi.fn(),
  telefono: { status: "idle", listening: false, chosen: "" },
  scegli: vi.fn(),
  toastErrore: vi.fn(),
  toastOk: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { error: m.toastErrore, success: m.toastOk },
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string) => s,
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "utente" } }),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({
  useEffectiveCompanyId: () => m.azienda,
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    isAdmin: true,
    solaLettura: false,
    canViewTickets: true,
    canViewOrders: true,
  }),
}));
vi.mock("@/hooks/useUnifiedAgents", () => ({
  useUnifiedAgents: () => ({
    data: [
      { id: "ag", nome: "Giulia", tools_config: { voice_provider: "fish_audio" } },
    ],
  }),
}));
vi.mock("@/hooks/useOperatorePresenza", () => ({
  useOperatorePresenza: () => ({
    team: [
      { user_id: "a", nome: "Ada", disponibile: true, libero: true, stato: "Libero" },
      { user_id: "b", nome: "Luca", disponibile: true, occupato: true, inAttesa: true, stato: "Passaggio in attesa" },
    ],
    colleghi: [] as never[],
    disponibile: false,
    telefono: "+393401112233",
    impostaDisponibilita: m.presenza,
    aggiorna: vi.fn(),
  }),
}));
vi.mock("@/hooks/useCentralinoCalls", () => ({
  useCentralinoCalls: () => ({ data: m.diretta }),
}));
vi.mock("@/lib/centralinoLines", () => ({
  useVoiceLines: () => ({ data: m.linee }),
}));
vi.mock("@/components/telephony/SoftphoneProvider", () => ({
  useSoftphoneOptional: () => ({ ...m.telefono, choose: m.scegli }),
}));
vi.mock("@/components/telephony/CallCompanion", () => ({
  CallCompanion: (): null => null,
}));
vi.mock("@/components/telephony/PianoPbx", () => ({
  PianoPbx: (): null => null,
}));
vi.mock("@/components/telephony/AssistanceControl", () => ({
  AssistanceControl: (): null => null,
}));
vi.mock("@/components/agenti/FishOnboardingWizard", () => ({
  FishOnboardingWizard: (): null => null,
}));
vi.mock("@/components/agenti/FishNumberConnectionRequest", () => ({
  FishNumberConnectionRequest: (): null => null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: m.rpc,
    from: (tabella: string) => {
      const filtri: Record<string, unknown> = {};
      const q = {
        select: () => q,
        not: () => q,
        eq: (campo: string, valore: unknown) => {
          filtri[campo] = valore;
          return q;
        },
        gte: async (_campo: string, valore: string) => {
          m.soglie.push([tabella, valore]);
          return m.conteggi[tabella] ?? { count: 0, error: null };
        },
        maybeSingle: async () =>
          tabella === "ai_credits"
            ? m.credito
            : {
                data: m.regole[`${filtri.company_id}|${filtri.line_id}`] ?? null,
                error: null,
              },
      };
      return q;
    },
  },
}));

const linea = (line_id: string, numero: string, route = "r1") => ({
  line_id,
  numero,
  route,
  agent_id: "ag",
  browser: true,
});
const regola = (altro: Riga = {}): Riga => ({
  office: "Sede",
  mode: "always",
  starts: 540,
  ends: 1080,
  weekdays: [1, 2, 3, 4, 5],
  holidays: [],
  ring_seconds: 20,
  missed_task: false,
  route: "r1",
  updated_at: "v1",
  ...altro,
});
let client: QueryClient;
const globale = vi.fn();
function mostra(cosa: ReactElement, url = "/azienda/centralino") {
  const albero = (nodo: ReactElement) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        {nodo}
        <Indirizzo />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const vista = render(albero(cosa));
  return { ...vista, ridisegna: () => vista.rerender(albero(cloneElement(cosa))) };
}
function Indirizzo() {
  return <output data-testid="url">{useLocation().search}</output>;
}
const sede = () => screen.findByLabelText<HTMLInputElement>("Sede o reparto");
const conferma = () =>
  fireEvent.click(screen.getByLabelText(/Confermo la configurazione/));
const salva = () => screen.getByRole("button", { name: "Salva regole" });

let prova = 0;
beforeEach(() => {
  // Le bozze vivono quanto l'app: ogni prova usa un'azienda sua.
  m.azienda = "azienda" + ++prova;
  m.linee = [linea("l1", "+3902001"), linea("l2", "+3902002")];
  m.regole = { [m.azienda + "|l1"]: regola() };
  m.conteggi = {};
  m.soglie = [];
  m.credito = { data: null, error: null };
  m.diretta = [];
  m.telefono = { status: "idle", listening: false, chosen: "" };
  // Come in App.tsx: chi non è «silent» riceve anche l'avviso generale.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
    mutationCache: new MutationCache({
      onError: (_e, _v, _c, mutazione) => {
        if (!mutazione.meta?.silent) globale();
      },
    }),
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

it("conserva la bozza cambiando scheda e linea, senza mostrarla altrove", async () => {
  const prima = mostra(<CentralinoRules />);
  fireEvent.change(await sede(), { target: { value: "Magazzino" } });
  expect(screen.getByText("Modifiche non salvate")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Linea aziendale"), {
    target: { value: "l2" },
  });
  await waitFor(async () => expect((await sede()).value).toBe(""));
  expect(screen.queryByText("Modifiche non salvate")).toBeNull();
  prima.unmount();
  const dopo = mostra(<CentralinoRules />);
  expect((await sede()).value).toBe("Magazzino");
  const origine = m.azienda;
  m.azienda += "-altra";
  dopo.ridisegna();
  await waitFor(async () => expect((await sede()).value).toBe(""));
  m.azienda = origine;
  dopo.ridisegna();
  await waitFor(async () => expect((await sede()).value).toBe("Magazzino"));
  fireEvent.click(screen.getByText("Annulla modifiche"));
  expect((await sede()).value).toBe("Sede");
  expect(m.rpc).not.toHaveBeenCalled();
});

it("salva una volta sola, con azienda, linea e versione della bozza", async () => {
  let rispondi: (v: unknown) => void = () => {};
  m.rpc.mockReturnValue(new Promise((ok) => (rispondi = ok)));
  mostra(<CentralinoRules />);
  fireEvent.change(await sede(), { target: { value: "Ufficio" } });
  conferma();
  fireEvent.click(salva());
  fireEvent.submit(document.querySelector("form")!);
  await waitFor(() => expect(m.rpc).toHaveBeenCalledOnce());
  expect(m.rpc).toHaveBeenCalledWith("centralino_save_rule", {
    p_company: m.azienda,
    p_line: "l1",
    p_route: "r1",
    p_version: "v1",
    p_rule: expect.objectContaining({ office: "Ufficio" }),
  });
  const nuova = regola({ office: "Ufficio", updated_at: "v2" });
  m.regole[m.azienda + "|l1"] = nuova;
  await act(async () => rispondi({ data: nuova, error: null }));
  await waitFor(() => expect(m.toastOk).toHaveBeenCalledOnce());
  expect((await sede()).value).toBe("Ufficio");
  expect(screen.queryByText("Modifiche non salvate")).toBeNull();
});

it("conflitto: un solo messaggio, bozza intatta e nuovo invio sulla versione aggiornata", async () => {
  m.rpc.mockResolvedValue({
    data: null,
    error: { code: "P0001", message: "Configurazione modificata. Ricaricare." },
  });
  mostra(<CentralinoRules />);
  fireEvent.change(await sede(), { target: { value: "La mia" } });
  conferma();
  m.regole[m.azienda + "|l1"] = regola({ office: "Del collega", updated_at: "v2" });
  fireEvent.click(salva());
  expect(await screen.findByRole("alert")).toHaveTextContent("Un collega ha cambiato");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(globale).not.toHaveBeenCalled();
  expect(m.toastErrore).not.toHaveBeenCalled();
  expect(document.body).not.toHaveTextContent("Ricaricare");
  expect((await sede()).value).toBe("La mia");
  expect(salva()).toBeDisabled();
  fireEvent.click(screen.getByText("Tieni le mie"));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect((await sede()).value).toBe("La mia");
  expect(salva()).toBeDisabled();
  conferma();
  fireEvent.click(salva());
  await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(2));
  expect(m.rpc.mock.calls[1][1]).toMatchObject({ p_version: "v2" });
});

it.each([
  ["Permesso attività necessario", "serve il permesso di modificare le commesse"],
  ["Accesso negato", "Chiedi a un amministratore"],
  ["duplicate key value violates constraint", "Regole non salvate"],
])("spiega l'errore «%s» senza mostrare il testo del server", async (message, atteso) => {
  m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message } });
  mostra(<CentralinoRules />);
  fireEvent.change(await sede(), { target: { value: "Bozza" } });
  conferma();
  fireEvent.click(salva());
  const avviso = await screen.findByRole("alert");
  expect(avviso).toHaveTextContent(atteso);
  expect(avviso).not.toHaveTextContent(message);
  expect((await sede()).value).toBe("Bozza");
  expect(globale).not.toHaveBeenCalled();
});

it("spiega perché «Salva regole» è spento", async () => {
  mostra(<CentralinoRules />);
  await sede();
  expect(screen.getByText(/spunta la conferma/)).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Quando risponde/), {
    target: { value: "office" },
  });
  fireEvent.change(screen.getByLabelText("Chiusura"), {
    target: { value: "09:00" },
  });
  expect(screen.getByText(/devono essere diverse/)).toBeVisible();
  for (const g of ["Lun", "Mar", "Mer", "Gio", "Ven"])
    fireEvent.click(screen.getByText(g));
  expect(screen.getByText(/almeno un giorno/)).toBeVisible();
  expect(salva()).toBeDisabled();
  // Tornando a «Sempre» quei campi spariscono e non devono più bloccare.
  fireEvent.change(screen.getByLabelText(/Quando risponde/), {
    target: { value: "always" },
  });
  conferma();
  expect(salva()).toBeEnabled();
});

it.each([
  ["inverno, dopo mezzanotte a Roma", 7, "2026-12-21T23:30:00Z", "2026-12-15T23:00:00.000Z"],
  ["estate", 7, "2026-07-10T10:00:00Z", "2026-07-03T22:00:00.000Z"],
  ["ora legale iniziata nel periodo", 7, "2026-03-31T10:00:00Z", "2026-03-24T23:00:00.000Z"],
  ["ora solare iniziata nel periodo", 30, "2026-11-10T10:00:00Z", "2026-10-11T22:00:00.000Z"],
])("il periodo parte dalla mezzanotte di Roma: %s", (_n, giorni, adesso, atteso) => {
  expect(inizioPeriodoRoma(giorni, new Date(adesso))).toBe(atteso);
});

const giorni = [
  { d: "2026-12-21", total: 3, ai: 1, missed: 1, completed: 2, ai_seconds: 60, cost: 0.1, unpriced: 0 },
  { d: "2026-12-22", total: 0, ai: 0, missed: 0, completed: 0, ai_seconds: 0, cost: 0, unpriced: 0 },
];
it("legge il periodo dall'indirizzo e conserva gli altri parametri", async () => {
  m.rpc.mockResolvedValue({ data: giorni, error: null });
  mostra(<CentralinoStats />, "/azienda/centralino?tab=statistiche&giorni=30");
  await screen.findByText("Chiamate per giorno");
  expect(m.rpc).toHaveBeenLastCalledWith("centralino_metrics", {
    p_company: m.azienda,
    p_days: 30,
  });
  await waitFor(() => expect(m.soglie).toHaveLength(2));
  for (const [, soglia] of m.soglie) expect(soglia).toBe(inizioPeriodoRoma(30));
  fireEvent.click(screen.getByText("90 giorni"));
  expect(screen.getByTestId("url")).toHaveTextContent("?tab=statistiche&giorni=90");
  fireEvent.click(screen.getByText("7 giorni"));
  expect(screen.getByTestId("url").textContent).toBe("?tab=statistiche");
});
it("un periodo non valido vale 7 giorni", async () => {
  m.rpc.mockResolvedValue({ data: giorni, error: null });
  mostra(<CentralinoStats />, "/azienda/centralino?giorni=5000");
  await waitFor(() =>
    expect(m.rpc).toHaveBeenCalledWith("centralino_metrics", {
      p_company: m.azienda,
      p_days: 7,
    }),
  );
  expect(screen.getByText("7 giorni")).toHaveAttribute("aria-pressed", "true");
});
it("distingue i conteggi e il credito non letti dalle chiamate lette", async () => {
  m.rpc.mockResolvedValue({ data: giorni, error: null });
  m.conteggi = {
    ai_fish_assistance: { count: null, error: { message: "timeout" } },
    tasks: { count: 4, error: null },
  };
  m.credito = { data: null, error: { message: "timeout" } };
  mostra(<CentralinoStats />);
  const avviso = await screen.findByText(/Non riesco a leggere gli appuntamenti di/);
  expect(await screen.findByText(/Non riesco a leggere il credito/)).toBeVisible();
  expect(screen.getByText("Richiami raccolti").parentElement).toHaveTextContent("4");
  m.conteggi.ai_fish_assistance = { count: 2, error: null };
  fireEvent.click(within(avviso.parentElement!).getByText("Riprova"));
  await waitFor(() =>
    expect(screen.getByText("Appuntamenti assistenza").parentElement).toHaveTextContent("2"),
  );
});

it("non mostra come vera una chiamata aperta da ore", () => {
  const fa = (ore: number) => new Date(Date.now() - ore * 3_600_000).toISOString();
  m.diretta = [
    { kind: "ai", id: "1", number: "+391", date: fa(0.05), who: "Giulia" },
    { kind: "ai", id: "2", number: "+392", date: fa(5), who: "Giulia" },
  ];
  mostra(<CentralinoLive />);
  expect(screen.getByText("1 in corso")).toBeVisible();
  expect(screen.getAllByText("Stato da verificare")).toHaveLength(1);
  expect(screen.getByText(/1 libero · 1 passaggio in attesa/)).toBeVisible();
  expect(screen.getByText("Gestisci disponibilità")).toHaveAttribute(
    "href",
    expect.stringContaining("tab=telefono"),
  );
});

it("sceglie da sola l'unica linea, ma non con due o durante la ricezione", () => {
  mostra(<BrowserLine />).unmount();
  m.linee = [linea("l1", "+3902001")];
  m.telefono.listening = true;
  mostra(<BrowserLine />).unmount();
  expect(m.scegli).not.toHaveBeenCalled();
  m.telefono.listening = false;
  mostra(<BrowserLine />);
  expect(m.scegli).toHaveBeenCalledExactlyOnceWith("l1");
});

it("disponibilità: un solo invio e nessun testo tecnico nell'errore", async () => {
  let rifiuta: (e: Error) => void = () => {};
  m.presenza.mockReturnValue(new Promise((_ok, no) => (rifiuta = no)));
  mostra(<DisponibilitaOperatore />);
  const interruttore = screen.getByRole("switch");
  fireEvent.click(interruttore);
  fireEvent.click(interruttore);
  expect(m.presenza).toHaveBeenCalledOnce();
  await act(async () => rifiuta(Error("permission denied for table")));
  expect(m.toastErrore).toHaveBeenCalledOnce();
  expect(JSON.stringify(m.toastErrore.mock.calls)).not.toContain("permission");
});
