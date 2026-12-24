import "@testing-library/jest-dom/vitest";
import { memo, useEffect } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";

/**
 * All'apertura della pagina la scheda sa quale azienda mostrare, il server legge la
 * sua da `active_company_selection`. Qui il server è finto ma ragiona come quello
 * vero: risponde a ogni lettura con l'azienda che ha NEL MOMENTO in cui la riceve.
 */
const s = vi.hoisted(() => ({
  /** L'orologio del computer è avanti di tanto rispetto a quello del server. */
  avantiMs: 10 * 60_000,
  listener: null as null | ((evento: string, sessione: unknown) => void),
  riga: null as null | { company_id: string; updated_at: string },
  rigaIllegibile: false,
  scritturaRifiutata: null as null | { code: string; message: string },
  /** Il server cambia, ma la risposta si perde per strada. */
  rispostaPersa: false,
  /** Quanto ci mette ad arrivare la risposta al prossimo cambio, in millisecondi. */
  rispostaLenta: 0,
  /** Trattiene la risposta sulla riga: per provare cosa succede mentre si controlla. */
  attesaRiga: null as null | Promise<void>,
  profili: {} as Record<string, string>,
  accessi: [] as string[],
  scritture: [] as (string | null)[],
  controlli: 0,
  utente: "utente",
  ruolo: "company_admin",
  avviso: vi.fn(),
  fatto: vi.fn(),
}));
const azienda = (id: string) => ({ id, name: `Azienda ${id}` });
const oraServer = () => new Date(Date.now() - s.avantiMs);
/** Come get_effective_company_id(): la riga se l'accesso vale, altrimenti il profilo. */
const aziendaDelServer = (): string => {
  const mia = s.profili[s.utente];
  return s.riga && (s.riga.company_id === mia || s.accessi.includes(s.riga.company_id)) ? s.riga.company_id : mia;
};

vi.mock("sonner", () => ({ toast: { error: s.avviso, success: s.fatto, info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/velocity/sentry", () => ({ captureVelocityError: vi.fn(), setSentryUserContext: vi.fn() }));
vi.mock("@/lib/utils/edgeWarmup", () => ({ warmupCriticalEdgeFunctions: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const rispondi = async (tabella: string): Promise<{ data: unknown; error: { message: string } | null }> => {
    if (tabella === "profiles") {
      const mia = s.profili[s.utente];
      return { data: { id: s.utente, company_id: mia, company: azienda(mia) }, error: null };
    }
    if (tabella === "user_roles") return { data: [{ role: s.ruolo }], error: null };
    if (tabella === "multi_company_access") {
      return {
        data: s.accessi.map((id) => ({
          id: `accesso-${id}`, user_id: s.utente, company_id: id, access_role: "company_admin",
          status: "active", expires_at: null as string | null, created_at: "2026-01-01T00:00:00Z", companies: azienda(id),
        })),
        error: null,
      };
    }
    if (tabella === "active_company_selection") {
      s.controlli += 1;
      const letta = s.riga && { ...s.riga };
      await s.attesaRiga;
      return s.rigaIllegibile ? { data: null, error: { message: "rete" } } : { data: letta, error: null };
    }
    return { data: [], error: null };
  };
  return {
    supabase: {
      auth: {
        onAuthStateChange: (listener: typeof s.listener) => {
          s.listener = listener;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        },
        getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
        setSession: vi.fn(async () => ({ data: {}, error: null })),
        signOut: vi.fn(async () => ({ error: null })),
      },
      functions: { invoke: vi.fn(async () => ({ data: {}, error: null })) },
      rpc: vi.fn(async (nome: string, argomenti?: { p_company_id: string | null }) => {
        if (nome !== "set_active_company") return { data: null, error: null };
        await new Promise((arrivata) => setTimeout(arrivata, 1)); // il viaggio in rete: nel frattempo la pagina si ridisegna
        const id = argomenti?.p_company_id ?? null;
        s.scritture.push(id);
        if (s.scritturaRifiutata) return { data: null, error: s.scritturaRifiutata };
        if (id && id !== s.profili[s.utente] && !s.accessi.includes(id)) {
          return { data: null, error: { code: "42501", message: "Accesso non autorizzato a questa azienda" } };
        }
        s.riga = id ? { company_id: id, updated_at: oraServer().toISOString() } : null;
        const ritorno = s.rispostaLenta;
        s.rispostaLenta = 0;
        if (ritorno) await new Promise((arrivata) => setTimeout(arrivata, ritorno));
        if (!s.rispostaPersa) return { data: null, error: null };
        s.rispostaPersa = false;
        return { data: null, error: { code: "57014", message: "tempo scaduto" } };
      }),
      from: (tabella: string) => {
        const q: Record<string, unknown> = {};
        for (const metodo of ["select", "eq", "neq", "in", "is", "or", "order", "limit", "abortSignal"]) q[metodo] = () => q;
        q.maybeSingle = () => rispondi(tabella);
        q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => rispondi(tabella).then(ok, ko);
        return q;
      },
      channel: () => { const c = { on: () => c, subscribe: () => c }; return c; },
      removeChannel: vi.fn(),
    },
  };
});

import { SUPER_ADMIN_EMAIL_ALLOWLIST } from "@/config/superAdmin";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { segnaOraServer } from "@/lib/aperturaPagina";

// Lo fa il client vero con la prima risposta (vedi oraDelServer.test).
segnaOraServer(oraServer().toUTCString());

const FERMA_DA_ANNI = "2020-01-01T00:00:00+00:00";
const sessione = (id = "utente") => ({
  access_token: `token-${id}`, refresh_token: `refresh-${id}`,
  user: { id, email: s.ruolo === "super_admin" ? SUPER_ADMIN_EMAIL_ALLOWLIST[0] : `${id}@example.test` },
}) as Session;

/** Le letture delle pagine: ognuna porta a casa i dati dell'azienda attiva sul server quando parte. */
const leggiElenco = vi.fn(async () => `dati di ${aziendaDelServer()}`);
const leggiScheda = vi.fn(async () => `scheda di ${aziendaDelServer()}`);
const leggiRiquadro = vi.fn(async () => `riquadro di ${aziendaDelServer()}`);
const leggiLento = vi.fn(async (): Promise<string> => "");
let auth: ReturnType<typeof useAuth>;

function Pagina({ conLenta }: { conLenta: boolean }) {
  const contesto = useAuth();
  useEffect(() => { auth = contesto; });
  const id = contesto.effectiveCompany?.id;
  const elenco = useQuery({ queryKey: ["prova-elenco"], queryFn: leggiElenco, enabled: !!id });
  const scheda = useQuery({ queryKey: ["prova-scheda", id], queryFn: leggiScheda, enabled: !!id });
  const lenta = useQuery({ queryKey: ["prova-lenta"], queryFn: leggiLento, enabled: !!id && conLenta });
  return <>
    <p data-testid="nome">{contesto.effectiveCompany?.name ?? "nessuna"}</p>
    <p data-testid="elenco">{elenco.data ?? "in caricamento"}</p>
    <p data-testid="scheda">{scheda.data ?? "in caricamento"}</p>
    <p data-testid="lenta">{lenta.data ?? "in caricamento"}</p>
  </>;
}

/** Un riquadro che non sa dell'azienda e non si ridisegna quando cambia. */
const Riquadro = memo(function Riquadro() {
  const { data } = useQuery({ queryKey: ["prova-riquadro"], queryFn: leggiRiquadro });
  return <p data-testid="riquadro">{data ?? "in caricamento"}</p>;
});

/** Come CompanyLayout quando l'indirizzo porta l'azienda del cliente: appena c'è l'accesso ci passa da solo. */
function PassaDaSolo({ a }: { a: string }): null {
  const { selectedMultiCompanyId, multiCompanyAccesses, switchMultiCompany } = useAuth();
  useEffect(() => {
    if (selectedMultiCompanyId !== a && multiCompanyAccesses.some((accesso) => accesso.company_id === a)) void switchMultiCompany(a);
  }, [a, selectedMultiCompanyId, multiCompanyAccesses, switchMultiCompany]);
  return null;
}

let client: QueryClient;
async function quiete() {
  for (let i = 0; i < 8; i++) await act(async () => { await vi.advanceTimersByTimeAsync(2); });
}
/** Con F5 la sessione è già salvata nel browser; al primo accesso no. */
function apri({ conLenta = false, sessioneSalvata = true, linkDi }: { conLenta?: boolean; sessioneSalvata?: boolean; linkDi?: string } = {}) {
  if (sessioneSalvata) localStorage.setItem("sb-127-auth-token", JSON.stringify(sessione()));
  render(<MemoryRouter initialEntries={["/azienda"]}><QueryClientProvider client={client}>
    <AuthProvider><Pagina conLenta={conLenta} /><Riquadro />{linkDi && <PassaDaSolo a={linkDi} />}</AuthProvider>
  </QueryClientProvider></MemoryRouter>);
}
async function entra(evento: AuthChangeEvent = "INITIAL_SESSION", id = "utente") {
  act(() => { s.listener?.(evento, sessione(id)); });
  await quiete();
}
async function passaA(id: string) {
  let fatto: unknown;
  act(() => { fatto = auth.switchMultiCompany(id); });
  await quiete();
  await fatto;
}
/** Quello che il browser ricorda della scheda dopo un F5: aziende collegate e scelta. */
function schedaSu(scelta: string, accessi: string[]) {
  sessionStorage.setItem("multi_company_selected", scelta);
  sessionStorage.setItem("multi_company_accesses_v1", JSON.stringify({
    userId: "utente", cachedAt: Date.now(),
    accesses: accessi.map((id) => ({
      id: `accesso-${id}`, user_id: "utente", company_id: id, access_role: "company_admin",
      granted_by: null as string | null, created_at: "2026-01-01T00:00:00Z", company: azienda(id),
    })),
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  localStorage.clear();
  sessionStorage.clear();
  Object.assign(s, {
    listener: null, riga: null, rigaIllegibile: false, scritturaRifiutata: null, rispostaPersa: false, rispostaLenta: 0, attesaRiga: null,
    profili: { utente: "alfa", collega: "gamma" }, accessi: [], scritture: [], controlli: 0, utente: "utente",
    ruolo: "company_admin",
  });
  leggiElenco.mockImplementation(async () => `dati di ${aziendaDelServer()}`);
  leggiScheda.mockImplementation(async () => `scheda di ${aziendaDelServer()}`);
  leggiRiquadro.mockImplementation(async () => `riquadro di ${aziendaDelServer()}`);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 5 * 60_000 } } });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Il server ha già l'azienda di questa scheda: ogni lettura parte una volta", () => {
  it("chi ha una sola azienda non rilegge niente e non riscrive la scelta", async () => {
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di alfa");
    expect(leggiElenco).toHaveBeenCalledTimes(1);
    expect(s.scritture).toEqual([]);
  });

  it("chi ha più aziende nemmeno, sull'azienda che stava già usando", async () => {
    s.accessi = ["beta"];
    s.riga = { company_id: "beta", updated_at: FERMA_DA_ANNI };
    schedaSu("beta", ["alfa", "beta"]);
    apri();
    await entra();
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda beta");
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di beta");
    expect(leggiElenco).toHaveBeenCalledTimes(1);
    expect(s.scritture).toEqual([]);
  });

  it("dopo F5 i dati ripresi dalla memoria del browser si aggiornano, una volta", async () => {
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    client.setQueryData(["prova-elenco"], "dati di prima", { updatedAt: Date.now() - 2 * 60_000 });
    leggiLento.mockResolvedValue("letta adesso");
    apri({ conLenta: true });
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di prima");
    await entra();
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di alfa");
    expect(leggiElenco).toHaveBeenCalledTimes(1);
    expect(leggiLento).toHaveBeenCalledTimes(1);
  });
});

describe("Il server ha un'altra azienda: a schermo non resta niente di quella", () => {
  beforeEach(() => {
    s.accessi = ["beta"];
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    schedaSu("beta", ["alfa", "beta"]);
  });

  it("scrive la scelta e rilegge quello che aveva già letto", async () => {
    apri();
    await entra();
    expect(s.scritture).toEqual(["beta"]);
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di beta");
    expect(screen.getByTestId("riquadro")).toHaveTextContent("riquadro di beta");
    expect(leggiElenco).toHaveBeenCalledTimes(2);
  });

  it("rifà anche le letture ancora in corso, che il server ha servito con l'azienda di prima", async () => {
    const consegne: (() => void)[] = [];
    leggiLento.mockImplementation(() => {
      const letta = `dati di ${aziendaDelServer()}`;
      return new Promise((ok) => consegne.push(() => ok(letta)));
    });
    apri({ conLenta: true });
    await entra();
    for (const consegna of consegne) consegna();
    await quiete();
    expect(screen.getByTestId("lenta")).toHaveTextContent("dati di beta");
  });

  it("se la rilettura non riesce, i dati dell'altra azienda non tornano", async () => {
    leggiElenco.mockImplementationOnce(async () => `dati di ${aziendaDelServer()}`).mockRejectedValue(new Error("rete"));
    apri();
    await entra();
    expect(s.scritture).toEqual(["beta"]);
    expect(screen.getByTestId("elenco")).not.toHaveTextContent("dati di alfa");
  });

  it("se la scelta non si scrive lo dice, e quando l'elenco delle aziende si aggiorna ci riprova", async () => {
    s.scritturaRifiutata = { code: "57014", message: "tempo scaduto" };
    apri();
    await entra();
    expect(s.avviso).toHaveBeenCalledWith("Azienda attiva non allineata", {
      description: "Ricarica la pagina: i dati potrebbero essere quelli dell'altra azienda.",
    });
    expect(leggiElenco).toHaveBeenCalledTimes(1);
    s.scritturaRifiutata = null;
    s.accessi = ["beta", "delta"];
    act(() => auth.refreshMultiCompanyAccesses());
    await quiete();
    expect(s.riga?.company_id).toBe("beta");
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di beta");
    expect(s.avviso).toHaveBeenCalledTimes(1);
  });
});

describe("Nel dubbio si rilegge", () => {
  it("la riga dice l'azienda giusta, ma l'ha appena scritta un'altra scheda", async () => {
    s.accessi = ["beta"];
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    schedaSu("beta", ["alfa", "beta"]);
    apri();
    await quiete();
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di alfa");
    // Un'altra scheda, aperta insieme a questa, porta il server su beta.
    const appenaCambiata = oraServer().toISOString();
    s.riga = { company_id: "beta", updated_at: appenaCambiata };
    await entra();
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di beta");
    // Riscriverla la farebbe sembrare appena cambiata anche alla scheda aperta dopo, e via così.
    expect(s.scritture).toEqual([]);
    expect(s.riga?.updated_at).toBe(appenaCambiata);
  });

  it("primo accesso, senza nessuna riga: la scrive e rilegge", async () => {
    apri({ sessioneSalvata: false });
    await entra();
    expect(s.scritture).toEqual(["alfa"]);
    expect(leggiElenco).toHaveBeenCalledTimes(2);
  });

  it("la riga non si riesce a leggere: la scrive e rilegge", async () => {
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    s.rigaIllegibile = true;
    apri();
    await entra();
    expect(s.scritture).toEqual(["alfa"]);
    expect(leggiElenco).toHaveBeenCalledTimes(2);
  });
});

describe("Quando il controllo non serve o non arriva in fondo", () => {
  it("se il server è lento si aspetta: rileggere tutto lo rallenterebbe ancora", async () => {
    let libera = () => {};
    s.attesaRiga = new Promise((ok) => { libera = ok; });
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    libera();
    await quiete();
    expect(s.controlli).toBe(1);
    expect(s.scritture).toEqual([]);
    expect(leggiElenco).toHaveBeenCalledTimes(1);
  });

  it("chi esce mentre si controlla non si ritrova un errore nella pagina di accesso", async () => {
    let libera = () => {};
    s.attesaRiga = new Promise((ok) => { libera = ok; });
    apri();
    await entra();
    expect(s.controlli).toBe(1);
    act(() => { s.listener?.("SIGNED_OUT", null); });
    await quiete();
    s.scritturaRifiutata = { code: "42501", message: "Non autenticato" };
    libera();
    await quiete();
    expect(s.scritture).toEqual([]);
    expect(s.avviso).not.toHaveBeenCalled();
  });

  it("chi è entrato in un'azienda come super admin non tocca la propria scelta", async () => {
    s.ruolo = "super_admin";
    sessionStorage.setItem("imp_company_id", "beta");
    sessionStorage.setItem("imp_token", "token");
    sessionStorage.setItem("imp_token_ts", String(Date.now()));
    s.riga = { company_id: "beta", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    expect(auth.isImpersonating).toBe(true);
    expect(s.controlli).toBe(0);
    expect(s.scritture).toEqual([]);
  });
});

describe("La scelta cambia dopo l'apertura", () => {
  it("accesso revocato: quando l'elenco delle aziende si aggiorna, il server torna sulla propria", async () => {
    s.riga = { company_id: "beta", updated_at: FERMA_DA_ANNI };
    schedaSu("beta", ["alfa", "beta"]); // il browser ricorda ancora beta, il server non l'accetta più
    apri();
    await entra();
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda alfa");
    expect(s.riga?.company_id).toBe("alfa");
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di alfa");
  });

  it("il cambio dal selettore scrive una volta sola", async () => {
    s.accessi = ["beta"];
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    await passaA("beta");
    expect(s.scritture).toEqual(["beta"]);
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda beta");
  });

  it("dopo il cambio dal selettore a schermo non resta niente dell'azienda di prima", async () => {
    s.accessi = ["beta"];
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    expect(screen.getByTestId("scheda")).toHaveTextContent("scheda di alfa");
    expect(screen.getByTestId("riquadro")).toHaveTextContent("riquadro di alfa");
    await passaA("beta");
    expect(screen.getByTestId("scheda")).toHaveTextContent("scheda di beta");
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di beta");
    expect(screen.getByTestId("riquadro")).toHaveTextContent("riquadro di beta");
  });

  it("il link di un cliente aperto in una scheda nuova: il server resta sull'azienda del link", async () => {
    s.accessi = ["beta"];
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    apri({ linkDi: "beta" });
    await entra();
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda beta");
    expect(s.riga?.company_id).toBe("beta");
    expect(s.scritture).toEqual(["beta"]);
    expect(screen.getByTestId("scheda")).toHaveTextContent("scheda di beta");
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di beta");
  });

  it("se la risposta al cambio si perde, scheda e server tornano sulla stessa azienda", async () => {
    s.accessi = ["beta"];
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    s.rispostaPersa = true;
    await passaA("beta");
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda alfa");
    expect(s.riga?.company_id).toBe("alfa");
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di alfa");
  });

  it("due cambi di fila: la risposta in ritardo del primo non conta più", async () => {
    s.accessi = ["beta", "gamma"];
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    s.rispostaLenta = 200;
    act(() => { void auth.switchMultiCompany("beta"); });
    await quiete();
    await passaA("gamma");
    const lette = leggiElenco.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda gamma");
    expect(s.riga?.company_id).toBe("gamma");
    expect(leggiElenco).toHaveBeenCalledTimes(lette);
    expect(s.fatto.mock.calls).toEqual([["Azienda cambiata", { description: "Azienda gamma" }]]);
  });

  it("un controllo lento non riscrive la scelta di prima sopra quella nuova", async () => {
    let libera = () => {};
    s.attesaRiga = new Promise((ok) => { libera = ok; });
    s.accessi = ["beta"];
    s.riga = { company_id: "gamma", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    await passaA("beta");
    libera();
    await quiete();
    expect(s.scritture).toEqual(["beta"]);
    expect(s.riga?.company_id).toBe("beta");
  });

  it("chi esce dalla seconda azienda e rientra nella stessa scheda riparte dalla propria", async () => {
    s.accessi = ["beta"];
    s.riga = { company_id: "beta", updated_at: FERMA_DA_ANNI };
    schedaSu("beta", ["alfa", "beta"]);
    apri();
    await entra();
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda beta");
    act(() => { s.listener?.("SIGNED_OUT", null); });
    await quiete();
    await entra("SIGNED_IN");
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda alfa");
    expect(s.riga?.company_id).toBe("alfa");
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di alfa");
  });

  it("chi esce e rientra sulla stessa azienda si fa ricontrollare, non si fida di prima", async () => {
    s.accessi = ["beta"];
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    act(() => { s.listener?.("SIGNED_OUT", null); });
    await quiete();
    // Intanto, da un altro computer, il server è passato all'altra azienda.
    s.riga = { company_id: "beta", updated_at: oraServer().toISOString() };
    await entra("SIGNED_IN");
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda alfa");
    expect(s.riga?.company_id).toBe("alfa");
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di alfa");
  });

  it("chi entra dopo un altro utente nella stessa scheda viene allineato anche lui", async () => {
    s.riga = { company_id: "alfa", updated_at: FERMA_DA_ANNI };
    apri();
    await entra();
    act(() => { s.listener?.("SIGNED_OUT", null); });
    await quiete();
    // Il collega l'ultima volta stava su beta; questa scheda gli apre la sua, gamma.
    Object.assign(s, { utente: "collega", accessi: ["beta"], riga: { company_id: "beta", updated_at: FERMA_DA_ANNI } });
    await entra("SIGNED_IN", "collega");
    expect(screen.getByTestId("nome")).toHaveTextContent("Azienda gamma");
    expect(s.riga?.company_id).toBe("gamma");
    expect(screen.getByTestId("elenco")).toHaveTextContent("dati di gamma");
  });
});
