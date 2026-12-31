/**
 * Cruscotto → Call center (rifatta il 23/12/2026): prima chi chiamare, poi com'è andata. Stessa
 * cornice, stesso periodo e stessi riquadri delle altre dashboard. Una quota si scrive solo quando
 * vuol dire qualcosa: niente 0% dove nessuno ha registrato, niente 400% dove manca una telefonata.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  numeri: ((): unknown => null) as (a: Record<string, unknown>) => unknown,
  risposte: {} as Record<string, unknown>,
  errori: {} as Record<string, { message: string; code?: string }>,
  permessi: {} as Record<string, unknown>,
  diNessuno: 0,
  filtri: [] as unknown[],
  azienda: "azienda-1" as string | null,
  telefono: false,
  appuntamento: null as null | Record<string, unknown>,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, a: Record<string, unknown>) => {
      m.rpc(nome, a);
      const errore = m.errori[nome];
      return Promise.resolve(errore ? { data: null, error: Object.assign(new Error(errore.message), errore) } : { data: nome === "get_callcenter_numeri" ? m.numeri(a) : m.risposte[nome] ?? null, error: null });
    },
    from: () => {
      const q: Record<string, unknown> = {};
      for (const passo of ["select", "eq", "gte", "lt", "is"]) q[passo] = (...v: unknown[]) => { m.filtri.push([passo, ...v]); return q; };
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ count: m.diNessuno, error: null }).then(ok);
      return q;
    },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, effectiveCompany: m.azienda ? { id: m.azienda } : null }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => m.azienda }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@/hooks/useBlocchiSalvati", async () => {
  const { blocchiStandard } = await import("@/lib/cruscotto/blocchi");
  const sempre = blocchiStandard("call-center");
  return { useBlocchiSalvati: () => sempre };
});
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.telefono }));
vi.mock("@/components/appointments/AppointmentDialog", () => ({
  AppointmentDialog: ({ open, initialData }: { open: boolean; initialData: Record<string, unknown> | null }) => { m.appuntamento = open ? initialData : null; return open ? <div role="dialog" aria-label="Appuntamento" /> : null; },
}));

import type { RigaCoda } from "@/hooks/useCallCenterDashboard";
import CallCenterDashboard from "@/pages/azienda/CallCenterDashboard";

const zero = {
  chiamate: 0, contatti_chiamati: 0, contatti_raggiunti: 0, giorni_attivi: 0, appuntamenti_fissati: 0, appuntamenti_annullati: 0, svolti_totale: 0, svolti_presentati: 0,
  svolti_assenti: 0, lead_assegnati: 0, lead_chiamati: 0, lead_con_appuntamento: 0, mediana_minuti: null as number | null, entro_5_min: 0,
};
const team = {
  ...zero, chiamate: 24, contatti_chiamati: 12, contatti_raggiunti: 7, giorni_attivi: 10, appuntamenti_fissati: 5, svolti_totale: 7, svolti_presentati: 5, svolti_assenti: 1,
  lead_assegnati: 14, lead_chiamati: 12, lead_con_appuntamento: 7, mediana_minuti: 40, entro_5_min: 3,
};
const riga = (id: string, categoria: string, altro: Partial<RigaCoda> = {}): RigaCoda => ({
  contact_id: id, nome: `Cliente ${id}`, azienda: null, telefono: "+39 333 000 0000", fonte: "Facebook", fase: null, arrivato_il: "2026-12-23T07:00:00Z",
  operatore_id: "giulia", categoria: categoria as RigaCoda["categoria"], tentativi: 0, ultima_chiamata_at: null, ultimo_esito: null, richiamo_il: null, opportunita_id: null, ...altro,
});
const coda = {
  conteggi: { richiamo: 2, nuovo: 1, ritentare: 1, arretrato: 120 },
  righe: [
    riga("r1", "richiamo", { richiamo_il: "2026-12-20", tentativi: 1, ultimo_esito: "callback", ultima_chiamata_at: "2026-12-18T10:00:00Z" }),
    riga("r2", "richiamo", { richiamo_il: "2026-12-23", tentativi: 2, ultimo_esito: "callback", ultima_chiamata_at: "2026-12-22T10:00:00Z", operatore_id: "marco" }),
    riga("n1", "nuovo"),
    riga("t1", "ritentare", { tentativi: 3, ultimo_esito: "no_answer", ultima_chiamata_at: "2026-12-22T10:00:00Z" }),
    riga("a1", "arretrato", { arrivato_il: "2026-10-01T07:00:00Z" }),
  ],
};
const arrivo = (id: string) => ({ id, titolo: "Sopralluogo", data: "2026-12-24", ora: "10:00:00", stato: "confermato", contact_id: "r1", contatto: `Lead ${id}`, assegnato_a: "Luca Bruni" });

const apri = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><CallCenterDashboard /></MemoryRouter></QueryClientProvider>);
};
const riquadro = (nome: string) => screen.getByRole("region", { name: new RegExp(`^${nome}`) });
const numero = (nome: string) => within(riquadro("In sintesi")).getByText(nome).closest<HTMLElement>(".dato")!;
const letture = () => m.rpc.mock.calls.filter(([n]) => n === "get_callcenter_numeri").map(([, a]) => a as Record<string, unknown>);

beforeEach(() => {
  vi.setSystemTime(new Date("2026-12-23T10:00:00"));
  const { result, unmount } = renderHook(() => usePeriodoCruscotti());
  act(() => result.current.scegli("last30"));
  unmount();
  m.rpc.mockClear();
  m.errori = {};
  m.filtri = [];
  m.diNessuno = 0;
  m.azienda = "azienda-1";
  m.telefono = false;
  m.appuntamento = null;
  m.permessi = { isAdmin: true, solaLettura: false };
  m.risposte = {
    get_callcenter_operatori: [{ operatore_id: "giulia", nome: "Giulia Conti" }, { operatore_id: "marco", nome: "Marco Villa" }],
    get_callcenter_coda: coda,
    get_callcenter_appuntamenti: ["x1", "x2", "x3", "x4", "x5", "x6"].map(arrivo),
  };
  m.numeri = (a) => {
    if (a.p_da === a.p_a) return { ...zero, chiamate: 3, contatti_raggiunti: 2, appuntamenti_fissati: 1 };
    if (a.p_operatore_id === "giulia") return { ...team, chiamate: 15, contatti_raggiunti: 5 };
    if (a.p_operatore_id === "marco") return { ...zero, chiamate: 9, contatti_chiamati: 4, contatti_raggiunti: 2 };
    if (String(a.p_da) < "2026-11-24") return { ...team, chiamate: 20, appuntamenti_fissati: 4 };
    return team;
  };
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Call center: la pagina", () => {
  it("prima i numeri, poi chi chiamare; titolo, periodo e operatore stanno nella cornice", async () => {
    apri();
    await waitFor(() => expect(numero("Chiamate")).toHaveTextContent("24"));
    await screen.findByRole("region", { name: /^Gli operatori/ });
    expect(screen.getAllByRole("region").map((r) => r.querySelector("h2")?.firstChild?.textContent ?? r.getAttribute("aria-label"))).toEqual([
      "In sintesi", "Da chiamare adesso", "Dal lead all'appuntamento", "Appuntamenti in arrivo", "Gli operatori",
    ]);
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("legge il periodo delle altre dashboard e gli stessi giorni prima, per il confronto", async () => {
    apri();
    await waitFor(() => expect(numero("Chiamate")).toHaveTextContent("+20%"));
    expect(letture().filter((a) => a.p_operatore_id === null).map((a) => [a.p_da, a.p_a])).toEqual(expect.arrayContaining([["2026-11-24", "2026-12-23"], ["2026-10-25", "2026-11-23"], ["2026-12-23", "2026-12-23"]]));
  });

  it("chi non ha accesso lo legge scritto, senza bottoni che non servono", async () => {
    for (const nome of ["get_callcenter_numeri", "get_callcenter_coda", "get_callcenter_operatori", "get_callcenter_appuntamenti"]) m.errori[nome] = { message: "no", code: "42501" };
    apri();
    expect(await screen.findByText("Non hai accesso a questi numeri.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Riprova" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("quello che non si legge sta in un avviso solo, con «Riprova»", async () => {
    m.errori = { get_callcenter_coda: { message: "rete" }, get_callcenter_appuntamenti: { message: "rete" } };
    apri();
    expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a leggere chi chiamare, gli appuntamenti in arrivo.");
    expect(screen.queryByText(/Nessuno da chiamare/)).not.toBeInTheDocument();
    m.errori = {};
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByRole("link", { name: "Cliente r1" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("senza operatori dice cosa manca, non una pagina di zeri", async () => {
    m.risposte.get_callcenter_operatori = [];
    m.numeri = () => zero;
    m.risposte.get_callcenter_coda = { conteggi: {}, righe: [] };
    m.permessi = { isAdmin: true, canViewSettingsPeople: true };
    apri();
    expect(await screen.findByText(/Nessuno ha ancora il ruolo Call center/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Scegli chi telefona" })).toHaveAttribute("href", "/azienda/impostazioni/persone?tab=utenti");
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});

describe("Call center: chi chiamare", () => {
  it("ricontrolla la coda prima di comporre e non prende un contatto occupato", async () => {
    m.risposte.centralino_prendi=false;
    apri();
    fireEvent.click(await screen.findByRole("button",{name:/Chiama il prossimo/}));
    await waitFor(()=>expect(m.rpc).toHaveBeenCalledWith("centralino_prendi",expect.objectContaining({p_contact:"r1",p_release:false})));
    expect(screen.queryByText("Libera contatto")).not.toBeInTheDocument();
  });
  it("in cima chi va richiamato, con il motivo e il numero da comporre", async () => {
    m.permessi = { isAdmin: false, canViewMarketingContacts: true };
    apri();
    const lista = await screen.findByRole("list", { name: "Da chiamare adesso" });
    const righe = within(lista).getAllByRole("listitem");
    expect(righe.map((r) => r.querySelector("[data-nome]")!.textContent)).toEqual(["Cliente r1", "Cliente r2", "Cliente n1", "Cliente t1"]);
    expect(righe[0]).toHaveTextContent(/Da richiamare dal 20 dic · 1 tentativo/);
    expect(righe[1]).toHaveTextContent(/Da richiamare oggi · 2 tentativi · Marco Villa/);
    expect(righe[2]).toHaveTextContent(/Nuovo, arrivato 2 h fa · Facebook/);
    expect(righe[3]).toHaveTextContent(/Non risposto il 22 dic · 3 tentativi/);
    expect(screen.getByRole("link", { name: "Cliente r1" })).toHaveAttribute("href", "/azienda/marketing/contatti/r1");
    expect(within(righe[0]).getByRole("link", { name: "Chiama Cliente r1" })).toHaveAttribute("href", "tel:+393330000000");
  });

  it("la fase si scrive solo quando spiega perché chiamare; le altre restano al passaggio del mouse", async () => {
    m.risposte.get_callcenter_coda = { conteggi: { nuovo: 1, ritentare: 1 }, righe: [riga("f1", "nuovo", { fase: "Nuovo lead" }), riga("f2", "ritentare", { fase: "Da rifissare", tentativi: 1, ultimo_esito: "busy", ultima_chiamata_at: "2026-12-22T10:00:00Z" })] };
    apri();
    expect((await screen.findByText("Nuovo, arrivato 2 h fa · Facebook")).closest("[title]")).toHaveAttribute("title", "Nuovo, arrivato 2 h fa · Facebook · Nuovo lead");
    expect(screen.getByText("Occupato il 22 dic · 1 tentativo · Da rifissare")).toBeInTheDocument();
  });

  it("da quanti giorni aspetta si legge a giorni interi", async () => {
    m.risposte.get_callcenter_coda = { conteggi: { nuovo: 1 }, righe: [riga("v1", "nuovo", { arrivato_il: "2026-12-01T08:00:00Z" })] };
    apri();
    expect(await screen.findByText(/^Nuovo, arrivato 22 gg fa/)).toBeInTheDocument();
  });

  it("l'arretrato resta da parte e si apre quando serve", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: /Arretrato 120/ }));
    const lista = screen.getByRole("list", { name: "Da chiamare adesso" });
    expect(within(lista).getAllByRole("listitem")).toHaveLength(1);
    expect(lista).toHaveTextContent("Cliente a1");
    expect(screen.getByText("Mostrati i primi 1 su 120.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Richiami 2/ }));
    expect(within(screen.getByRole("list", { name: "Da chiamare adesso" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("oggi: quante chiamate sono già state fatte", async () => {
    apri();
    await waitFor(() => expect(riquadro("Da chiamare adesso")).toHaveTextContent("oggi 3 chiamate"));
  });

  it("dalla riga si fissa l'appuntamento con il contatto già dentro", async () => {
    apri();
    fireEvent.click((await screen.findAllByRole("button", { name: /^Fissa appuntamento/ }))[0]);
    expect(await screen.findByRole("dialog", { name: "Appuntamento" })).toBeInTheDocument();
    expect(m.appuntamento).toMatchObject({ contact_id: "r1", title: "Appuntamento Cliente r1" });
  });

  it("chi può solo guardare non trova bottoni che il database rifiuterebbe", async () => {
    m.permessi = { isAdmin: false, solaLettura: true };
    apri();
    await screen.findByRole("list", { name: "Da chiamare adesso" });
    expect(screen.queryByRole("button", { name: /Registra chiamata/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Fissa appuntamento/ })).not.toBeInTheDocument();
  });

  it("i lead nuovi che nessuno segue: l'amministratore lo sa e li apre", async () => {
    m.diNessuno = 12;
    m.permessi = { isAdmin: true, canViewMarketingContacts: true };
    apri();
    expect(await screen.findByRole("link", { name: /12 lead nuovi non sono di nessuno/ })).toHaveAttribute("href", "/azienda/marketing/contatti?filter=mai_contattati&assegnati=nessuno");
    expect(m.filtri).toEqual(expect.arrayContaining([["is", "assigned_to", null], ["is", "call_center_id", null], ["is", "last_activity_at", null]]));
    cleanup();
    m.filtri = [];
    m.permessi = { isAdmin: false, canViewMarketingContacts: true };
    apri();
    await screen.findByRole("list", { name: "Da chiamare adesso" });
    expect(m.filtri).toEqual([]);
  });

  it("niente in coda lo dice", async () => {
    m.risposte.get_callcenter_coda = { conteggi: {}, righe: [] };
    apri();
    expect(await screen.findByText("Nessuno da chiamare adesso.")).toBeInTheDocument();
  });
});

describe("Call center: i numeri", () => {
  it("quattro, ognuno con il suo significato", async () => {
    apri();
    await waitFor(() => expect(numero("Chiamate")).toHaveTextContent(/24.*Ultimi 30 giorni · 2,4 al giorno/));
    expect(numero("Contatti raggiunti")).toHaveTextContent(/7.*58% dei 12 chiamati/);
    expect(numero("Appuntamenti fissati")).toHaveTextContent(/5.*\+25%.*71% dei raggiunti/);
    expect(numero("Clienti presenti")).toHaveTextContent(/83%.*5 su 6 con un esito/);
  });

  it("più appuntamenti che contatti raggiunti: la quota non si scrive", async () => {
    m.numeri = () => ({ ...team, contatti_raggiunti: 2, appuntamenti_fissati: 40 });
    apri();
    await waitFor(() => expect(numero("Appuntamenti fissati")).toHaveTextContent("40"));
    expect(riquadro("In sintesi")).not.toHaveTextContent("2.000%");
    expect(numero("Appuntamenti fissati")).not.toHaveTextContent("dei raggiunti");
  });

  it("senza chiamate né esiti lo dice, e non scrive 0%", async () => {
    m.numeri = () => ({ ...zero, svolti_totale: 4 });
    apri();
    await waitFor(() => expect(numero("Chiamate")).toHaveTextContent("nessuna registrata"));
    expect(numero("Clienti presenti")).toHaveTextContent(/—.*4 appuntamenti senza esito/);
    expect(document.body).not.toHaveTextContent(/(^|\D)0%/);
    expect(riquadro("Dal lead all'appuntamento")).toHaveTextContent("Nessun lead ricevuto nel periodo.");
  });

  it("il percorso è sui lead ricevuti nel periodo", async () => {
    apri();
    await waitFor(() => expect(within(riquadro("Dal lead all'appuntamento")).getAllByRole("listitem").map((r) => r.textContent)).toEqual(["Lead ricevuti14", "Chiamati1286%", "Con un appuntamento750%"]));
    expect(riquadro("Dal lead all'appuntamento")).toHaveTextContent(/Prima chiamata dopo 40 min\s*25% entro 5 minuti/);
  });

  it("gli appuntamenti in arrivo: i primi cinque, ognuno si apre nel calendario", async () => {
    apri();
    await waitFor(() => expect(within(riquadro("Appuntamenti in arrivo")).getAllByRole("listitem")).toHaveLength(5));
    expect(within(riquadro("Appuntamenti in arrivo")).getByRole("link", { name: /Lead x1/ })).toHaveAttribute("href", "/azienda/marketing/calendario?appuntamento=x1&giorno=2026-12-24");
    expect(riquadro("Appuntamenti in arrivo")).toHaveTextContent(/gio 24 dic, 10:00.*Luca Bruni/);
    fireEvent.click(within(riquadro("Appuntamenti in arrivo")).getByRole("button", { name: "Mostra tutti (6)" }));
    expect(within(riquadro("Appuntamenti in arrivo")).getAllByRole("listitem")).toHaveLength(6);
  });
});

describe("Call center: un operatore o tutto il team", () => {
  it("una riga a testa, chi chiama di più in cima; il nome filtra tutta la pagina", async () => {
    apri();
    const righe = await waitFor(() => { const r = within(riquadro("Gli operatori")).getAllByRole("row"); expect(r).toHaveLength(3); return r; });
    expect(righe[1]).toHaveTextContent(/Giulia Conti.*15.*5.*5.*83%.*14.*40 min/);
    expect(righe[2]).toHaveTextContent(/Marco Villa.*9.*2.*0.*—.*0.*—/);
    fireEvent.click(within(righe[2]).getByRole("button", { name: "Marco Villa" }));
    await waitFor(() => expect(numero("Chiamate")).toHaveTextContent("9"));
    expect(screen.queryByRole("region", { name: /^Gli operatori/ })).not.toBeInTheDocument();
    expect(m.rpc).toHaveBeenCalledWith("get_callcenter_coda", expect.objectContaining({ p_operatore_id: "marco" }));
    expect(screen.getByRole("button", { name: "Marco Villa" })).toBeInTheDocument();
  });

  it("chi vede solo sé stesso non ha né il filtro né la tabella", async () => {
    m.permessi = { isAdmin: false };
    m.risposte.get_callcenter_operatori = [{ operatore_id: "io", nome: "Giulia Conti" }];
    apri();
    await waitFor(() => expect(numero("Chiamate")).toHaveTextContent("24"));
    expect(screen.queryByRole("button", { name: /Tutto il team|I miei numeri/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^Gli operatori/ })).not.toBeInTheDocument();
  });

  it("chi segue una squadra sceglie il collega dal filtro", async () => {
    m.permessi = { isAdmin: false };
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "I miei numeri" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Marco Villa" }));
    await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("get_callcenter_coda", expect.objectContaining({ p_operatore_id: "marco" })));
    expect(screen.queryByRole("region", { name: /^Gli operatori/ })).not.toBeInTheDocument();
  });

  it("dal telefono si lavora: la coda corta e niente tabella", async () => {
    m.telefono = true;
    m.risposte.get_callcenter_coda = { conteggi: { nuovo: 9 }, righe: Array.from({ length: 9 }, (_, i) => riga(`n${i}`, "nuovo")) };
    apri();
    expect(within(await screen.findByRole("list", { name: "Da chiamare adesso" })).getAllByRole("listitem")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutti (9)" }));
    expect(within(screen.getByRole("list", { name: "Da chiamare adesso" })).getAllByRole("listitem")).toHaveLength(9);
    expect(screen.queryByRole("region", { name: /^Gli operatori/ })).not.toBeInTheDocument();
  });
});
