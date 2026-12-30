import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { useFinancialLive } from "@/hooks/useFinancialLive";
import { APERTURA_PAGINA_MS, aperturaSulServer, segnaOraServer } from "@/lib/aperturaPagina";

const state = vi.hoisted(() => ({ billing: false, role: "company_admin", company: "a", fingerprint: "1", ultimoMovimento: null as string | null, movimentoIllegibile: false, rpc: vi.fn(), channels: [] as Array<{ name: string; filter: unknown; change: () => void; status: (s: string) => void; iscritto: boolean }>, remove: vi.fn(), setAuth: vi.fn(), aperti: new Map<string, unknown>() }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewBilling: state.billing }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: state.role, effectiveCompany: { id: state.company } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: state.rpc, removeChannel: state.remove, realtime: { setAuth: state.setAuth },
  from: (tabella: string) => {
    const q: Record<string, unknown> = {};
    for (const metodo of ["select", "eq", "order", "limit"]) q[metodo] = () => q;
    q.maybeSingle = async (): Promise<{ data: { updated_at: string } | null; error: { message: string } | null }> => tabella !== "finanza_revisioni" ? { data: null, error: { message: "tabella inattesa" } }
      : state.movimentoIllegibile ? { data: null, error: { message: "rete" } }
        : { data: state.ultimoMovimento ? { updated_at: state.ultimoMovimento } : null, error: null };
    return q;
  },
  // Come supabase-js: un nome già aperto restituisce lo stesso canale, e on() dopo subscribe() lancia.
  channel: (name: string) => {
    const esistente = state.aperti.get(name);
    if (esistente) return esistente;
    const record = { name, filter: null as unknown, change: () => {}, status: (_s: string) => {}, iscritto: false };
    state.channels.push(record);
    let iscritto = false;
    const channel = {
      on: (_type: string, filter: unknown, change: () => void) => {
        if (iscritto) throw new Error(`cannot add \`postgres_changes\` callbacks for realtime:${name} after \`subscribe()\`.`);
        record.filter = filter; record.change = change; return channel;
      },
      subscribe: (status: (s: string) => void) => { iscritto = record.iscritto = true; record.status = status; return channel; },
    };
    state.aperti.set(name, channel);
    return channel;
  },
} }));
let client: QueryClient;
let stop: () => void;
let fetchData: Mock<() => Promise<unknown[]>>;
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const advance = async (ms = 350) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
beforeEach(() => {
  vi.useFakeTimers(); state.billing = false; state.role = "company_admin"; state.company = "a"; state.fingerprint = "1"; state.ultimoMovimento = null; state.movimentoIllegibile = false; state.channels = []; state.aperti = new Map(); state.remove.mockReset(); state.setAuth.mockReset().mockResolvedValue(undefined);
  state.rpc.mockReset().mockImplementation(async () => ({ data: state.fingerprint, error: null }));
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  fetchData = vi.fn<() => Promise<unknown[]>>().mockResolvedValue([]);
  const observer = new QueryObserver(client, { queryKey: ["scadenzario", "a"], queryFn: fetchData });
  stop = observer.subscribe(() => {});
});
afterEach(async () => { cleanup(); await act(async () => { await Promise.resolve(); }); stop(); client.clear(); vi.useRealTimers(); });

it("riceve il cambiamento da un altro client e aggiorna gli osservatori finanziari", async () => {
  renderHook(useFinancialLive, { wrapper }); await advance(); fetchData.mockClear(); state.rpc.mockClear();
  expect(state.channels[0].filter).toEqual({ event: "INSERT", schema: "public", table: "finanza_revisioni", filter: "company_id=eq.a" });
  state.fingerprint = "2"; state.channels[0].change(); await advance();
  expect(state.rpc).toHaveBeenCalledWith("finanza_revisione", { p_company_id: "a" });
  expect(fetchData).toHaveBeenCalledTimes(1);
});
it("heartbeat e ritorno sulla scheda non ricaricano i dati quando l'impronta è invariata", async () => {
  renderHook(useFinancialLive, { wrapper }); await advance(); fetchData.mockClear(); state.rpc.mockClear();
  await advance(30_000); window.dispatchEvent(new Event("focus")); await advance();
  expect(state.rpc).toHaveBeenCalled(); expect(fetchData).not.toHaveBeenCalled();
});
it("condivide il canale e chiude listener e timer quando esce l'ultimo lettore", async () => {
  const first = renderHook(useFinancialLive, { wrapper }); const second = renderHook(useFinancialLive, { wrapper }); await advance();
  expect(state.channels).toHaveLength(1);
  first.unmount(); await advance(); expect(state.remove).not.toHaveBeenCalled();
  second.unmount(); await advance(); expect(state.remove).toHaveBeenCalledTimes(1);
  state.rpc.mockClear(); window.dispatchEvent(new Event("focus")); await advance(31_000); expect(state.rpc).not.toHaveBeenCalled();
});
it("al cambio azienda abbandona il canale precedente e usa il nuovo ambito", async () => {
  const hook = renderHook(useFinancialLive, { wrapper }); await advance();
  state.company = "b"; hook.rerender(); await advance();
  expect(state.remove).toHaveBeenCalledTimes(1); expect(state.channels.map(c => c.name.split(":").slice(0, 2).join(":"))).toEqual(["finanza-live:a", "finanza-live:b"]);
  expect(state.rpc).toHaveBeenLastCalledWith("finanza_revisione", { p_company_id: "b" });
});
it("recupera un evento perso alla riconnessione e non interroga pagine senza lettori finanziari", async () => {
  renderHook(useFinancialLive, { wrapper }); await advance(); fetchData.mockClear();
  state.fingerprint = "2"; state.channels[0].status("SUBSCRIBED"); await advance(); expect(fetchData).toHaveBeenCalledTimes(1);
  stop(); state.rpc.mockClear(); state.channels[0].change(); await advance(31_000); expect(state.rpc).not.toHaveBeenCalled();
});

it("una riapertura mentre il canale precedente si sta ancora chiudendo non rompe l'app", async () => {
  // Come supabase-js: channel() con un nome già usato restituisce lo stesso canale, e on() dopo
  // subscribe() lancia. Prima il nome era fisso e una riapertura veloce faceva crollare tutto.
  const iscritti = new Set<string>();
  const originale = state.channels;
  const prova = renderHook(useFinancialLive, { wrapper }); await advance();
  const nome = originale[0].name;
  iscritti.add(nome);
  prova.unmount(); await act(async () => { await Promise.resolve(); });
  state.company = "a";
  expect(() => renderHook(useFinancialLive, { wrapper })).not.toThrow();
  await advance();
  expect(state.channels.length).toBe(2);
  expect(state.channels[1].name).not.toBe(nome);
  expect(state.channels[1].name.startsWith("finanza-live:a:")).toBe(true);
});

it("non si iscrive prima che il collegamento in diretta abbia il token dell'utente", async () => {
  // Un'iscrizione partita senza token vale come anonima: il server rifiuta il filtro per company_id
  // («invalid column for filter company_id») e il canale non riceve più niente.
  let arrivaIlToken = () => {};
  state.setAuth.mockReturnValue(new Promise<void>(resolve => { arrivaIlToken = resolve; }));
  renderHook(useFinancialLive, { wrapper }); await advance();
  expect(state.channels[0].iscritto).toBe(false);
  await act(async () => { arrivaIlToken(); }); await advance();
  expect(state.channels[0].iscritto).toBe(true);
});
it("se la pagina si chiude prima che arrivi il token, non si iscrive più", async () => {
  let arrivaIlToken = () => {};
  state.setAuth.mockReturnValue(new Promise<void>(resolve => { arrivaIlToken = resolve; }));
  const hook = renderHook(useFinancialLive, { wrapper }); await advance();
  hook.unmount(); await advance();
  await act(async () => { arrivaIlToken(); }); await advance();
  expect(state.remove).toHaveBeenCalledTimes(1);
  expect(state.channels[0].iscritto).toBe(false);
});

describe("all'apertura della pagina", () => {
  const FERMI_DA_ANNI = "2020-01-01T00:00:00+00:00";
  // L'orologio del computer è avanti di dieci minuti: quello che conta è l'ora del server.
  const oraServer = () => new Date(Date.now() - 10 * 60_000);
  segnaOraServer(oraServer().toUTCString());
  let altre: Array<() => void> = [];
  const apri = (chiave: string, leggi: () => Promise<unknown>) => {
    altre.push(new QueryObserver(client, { queryKey: [chiave, "a"], queryFn: leggi }).subscribe(() => {}));
  };
  afterEach(() => { altre.forEach(chiudi => chiudi()); altre = []; });

  it("se i conti sono fermi da prima non si rilegge niente", async () => {
    state.ultimoMovimento = FERMI_DA_ANNI;
    renderHook(useFinancialLive, { wrapper }); await advance(); await advance(30_000);
    expect(fetchData).toHaveBeenCalledTimes(1);
  });
  it("nemmeno se in quell'azienda non li ha mai toccati nessuno", async () => {
    renderHook(useFinancialLive, { wrapper }); await advance(); await advance(30_000);
    expect(fetchData).toHaveBeenCalledTimes(1);
  });
  it("se qualcuno li ha toccati nell'ultimo minuto si rilegge tutto, una volta", async () => {
    state.ultimoMovimento = new Date(aperturaSulServer()! - 30_000).toISOString();
    renderHook(useFinancialLive, { wrapper }); await advance(); await advance(30_000);
    expect(fetchData).toHaveBeenCalledTimes(2);
  });
  it("se qualcuno salva mentre arriva l'impronta si rilegge tutto", async () => {
    state.ultimoMovimento = FERMI_DA_ANNI;
    state.rpc.mockImplementationOnce(async () => { state.ultimoMovimento = oraServer().toISOString(); return { data: "2", error: null }; });
    state.fingerprint = "2";
    renderHook(useFinancialLive, { wrapper }); await advance(); await advance(30_000);
    expect(fetchData).toHaveBeenCalledTimes(2);
  });
  it("se l'ultimo movimento non si riesce a leggere si rilegge tutto, come prima", async () => {
    state.movimentoIllegibile = true;
    renderHook(useFinancialLive, { wrapper }); await advance();
    expect(fetchData).toHaveBeenCalledTimes(2);
  });
  it("un movimento successivo fa rileggere tutto", async () => {
    state.ultimoMovimento = FERMI_DA_ANNI;
    renderHook(useFinancialLive, { wrapper }); await advance();
    state.fingerprint = "2"; state.channels[0].change(); await advance();
    expect(fetchData).toHaveBeenCalledTimes(2);
  });
  it("i dati ripresi dalla memoria del browser si aggiornano, una volta", async () => {
    state.ultimoMovimento = FERMI_DA_ANNI;
    const ripresa = vi.fn(async () => ["nuovo"]);
    client.setQueryData(["prima-nota", "a"], ["di ieri"], { updatedAt: APERTURA_PAGINA_MS - 86_400_000 });
    apri("prima-nota", ripresa);
    renderHook(useFinancialLive, { wrapper }); await advance(); await advance(30_000);
    expect(ripresa).toHaveBeenCalledTimes(1);
    expect(fetchData).toHaveBeenCalledTimes(1);
  });
  it("una lettura non riuscita si riprova da sola, senza rifare le altre", async () => {
    state.ultimoMovimento = FERMI_DA_ANNI;
    const rotta = vi.fn(async (): Promise<unknown> => { throw new Error("tempo scaduto"); });
    apri("prima-nota", rotta);
    // Dopo ogni errore la coda aspetta un po' di più prima di riprovare: 300 ms, 600, 1200…
    renderHook(useFinancialLive, { wrapper }); await advance(); await advance(31_000);
    expect(rotta).toHaveBeenCalledTimes(3);
    rotta.mockResolvedValue([]); await advance(30_000); await advance(30_000); await advance(30_000);
    expect(rotta).toHaveBeenCalledTimes(4);
    expect(fetchData).toHaveBeenCalledTimes(1);
  });
  it("in una scheda aperta sullo sfondo vale lo stesso, quando la si guarda", async () => {
    state.ultimoMovimento = FERMI_DA_ANNI;
    const nascosta = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    renderHook(useFinancialLive, { wrapper }); await advance(60_000);
    nascosta.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange")); await advance();
    expect(state.rpc).toHaveBeenCalled();
    expect(fetchData).toHaveBeenCalledTimes(1);
    nascosta.mockRestore();
  });
});

it("nel portale cliente non interroga la revisione finanziaria riservata all’ufficio", async () => {
  state.role = "customer";
  const hook = renderHook(useFinancialLive, { wrapper });
  await advance();
  await advance(30_000);
  expect(state.rpc).not.toHaveBeenCalled();
  expect(state.channels).toHaveLength(0);
  state.role = "company_admin";
  hook.rerender();
  await advance();
  expect(state.rpc).toHaveBeenCalledWith("finanza_revisione", { p_company_id: "a" });
});

it.each(["employee", "subcontractor"])("in Campo (%s) chiude la revisione di ufficio anche con dati in cache", async (role) => {
  const hook = renderHook(useFinancialLive, { wrapper });
  await advance();
  expect(state.rpc).toHaveBeenCalled();
  state.rpc.mockClear();
  state.role = role;
  state.billing = true;
  hook.rerender();
  await advance(30_000);
  expect(state.remove).toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
});

it("lo staff attiva la revisione solo con permesso e smette alla revoca", async () => {
  state.role = "company_staff";
  const hook = renderHook(useFinancialLive, { wrapper });
  await advance();
  expect(state.rpc).not.toHaveBeenCalled();
  state.billing = true;
  hook.rerender();
  await advance();
  expect(state.rpc).toHaveBeenCalled();
  state.billing = false;
  hook.rerender();
  state.rpc.mockClear();
  await advance(30_000);
  expect(state.rpc).not.toHaveBeenCalled();
});
