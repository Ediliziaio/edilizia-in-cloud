import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCampoAssignments } from "@/lib/campo/assignments";
import { hasRapportinoAssignment } from "@/lib/campo/rapportinoAssignment";
import { loadCampoDayPunches } from "@/lib/campo/loadTimePunches";
import { campoDayWindow } from "@/lib/campo/timeSummary";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));
// These regression cases pin the former reader during a staged deployment.
// The new facade, its parameter checks and pagination have separate SQL/HTTP
// and client tests; only endpoint absence reaches this compatibility reader.
vi.mock("@/lib/campo/fieldSites", () => ({ fetchAuthorizationFieldSites: vi.fn(async () => null) }));
vi.mock("@/lib/campo/reportAssignmentPreflight", () => ({ fetchReportAssignmentPreflight: vi.fn(async () => null) }));
beforeEach(() => { vi.clearAllMocks(); mocks.rpc.mockResolvedValue({ data: [], error: null }); });
const row = (id: string, status = "in_corso", company = "c") => ({ id: `assignment-${id}`, order_id: id,
  order: { id, company_id: company, status, order_code: id, description: id, indirizzo_lavori: null as null, percentuale_avanzamento: 0, work_start_date: null as null, work_end_date: null as null } });
function arrange(results: Record<string, { data?: unknown; error?: unknown }>) {
  const calls: Record<string, ReturnType<typeof builder>> = {};
  function builder(result: { data?: unknown; error?: unknown }) {
    const q = { select: vi.fn(), eq: vi.fn(), in: vi.fn(), gte: vi.fn(), lt: vi.fn(), order: vi.fn(),
      then: Promise.resolve(result).then.bind(Promise.resolve(result)) };
    for (const key of ["select", "eq", "in", "gte", "lt", "order"] as const) q[key].mockReturnValue(q);
    return q;
  }
  mocks.from.mockImplementation((table: string) => calls[table] = builder(results[table] ?? { data: [] }));
  return calls;
}

describe("Unione incarichi Campo: non un fallback esclusivo", () => {
  it("aggiunge gli incarichi continuativi senza nomina del capo o query per singolo cantiere", async () => {
    arrange({ order_campo_assignments: { data: [row("A")] } });
    mocks.rpc.mockResolvedValue({ data: [{ ...row("A").order, user_id: "u" }, { ...row("B").order, user_id: "u" }], error: null });
    const resolved = await loadCampoAssignments("u", "c");
    expect(resolved.map(x => x.id)).toEqual(["A", "B"]);
    expect(resolved[0].sources.map(x => x.kind)).toEqual(["direct", "incarico"]);
    expect(resolved[1].is_capocantiere).toBe(false);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.from).not.toHaveBeenCalledWith("orders");
  });
  it("il nuovo elenco controlla identità, azienda e opzione singolo cantiere anche con dati inattesi", async () => {
    arrange({}); mocks.rpc.mockResolvedValue({ data: [{ ...row("A").order, user_id: "u" }, { ...row("B").order, user_id: "other" }, { ...row("C", "in_corso", "other").order, user_id: "u" }], error: null });
    expect((await loadCampoAssignments("u", "c", { orderId: "A" })).map(x => x.id)).toEqual(["A"]);
  });
  it("migrazione non ancora applicata conserva il caricamento legacy, senza nascondere altri errori", async () => {
    arrange({ order_campo_assignments: { data: [row("A")] } });
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Endpoint non presente" } });
    expect((await loadCampoAssignments("u", "c")).map(x => x.id)).toEqual(["A"]);
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("Permesso negato") });
    await expect(loadCampoAssignments("u", "c")).rejects.toThrow("Permesso negato");
    mocks.rpc.mockResolvedValue({ data: {}, error: null });
    await expect(loadCampoAssignments("u", "c")).rejects.toThrow("Elenco incarichi non valido");
  });

  it("sub: A diretto, B da contratto, C da squadra, tutti disponibili", async () => {
    arrange({ order_campo_assignments: { data: [row("A")] }, subappaltatori: { data: [{ id: "s" }] },
      subappaltatori_sicurezza: { data: [{ id: "ss" }] },
      contratti_subappalto: { data: [row("B")] }, external_teams: { data: [{ id: "t" }] }, order_external_teams: { data: [row("C")] } });
    const resolved = await loadCampoAssignments("u", "c");
    expect(resolved.map(a => a.order_id)).toEqual(["A", "B", "C"]);
    expect(resolved.map(a => a.sources[0].kind)).toEqual(["direct", "contract", "subcontractor_team"]);
  });
  it("deduplica il cantiere conservando origini e nomina del capo", async () => {
    arrange({ order_campo_assignments: { data: [{ ...row("A"), is_capocantiere: true }] }, employees: { data: [{ id: "e" }] },
      order_employees: { data: [row("A"), row("A"), { ...row("A"), id: "second-phase" }] } });
    const resolved = await loadCampoAssignments("u", "c");
    expect(resolved).toHaveLength(1); expect(resolved[0].is_capocantiere).toBe(true);
    expect(resolved[0].sources).toHaveLength(3);
  });
  it("non trasforma una squadra o un contratto in nomina del capo", async () => {
    arrange({ subappaltatori: { data: [{ id: "s" }] }, subappaltatori_sicurezza: { data: [{ id: "ss" }] },
      contratti_subappalto: { data: [{ ...row("A"), is_capocantiere: true }] } });
    expect((await loadCampoAssignments("u", "c"))[0].is_capocantiere).toBe(false);
  });
  it("non vede i contratti se l'anagrafica di sicurezza non è legata al suo login", async () => {
    // 26/09/2026: i contratti si cercavano con gli id di subappaltatori, ma puntano a
    // subappaltatori_sicurezza. Senza scheda collegata non si chiede nessun contratto.
    const calls = arrange({ subappaltatori: { data: [{ id: "s" }] }, contratti_subappalto: { data: [row("B")] } });
    expect((await loadCampoAssignments("u", "c")).map(a => a.order_id)).toEqual([]);
    expect(calls.contratti_subappalto).toBeUndefined();
  });
  it("scarta record senza ordine leggibile, disallineati o di altra azienda", async () => {
    arrange({ order_campo_assignments: { data: [row("A"), row("X", "in_corso", "other"), { ...row("B"), order: null as null }, { ...row("C"), order_id: "mismatch" }] } });
    expect((await loadCampoAssignments("u", "c")).map(a => a.id)).toEqual(["A"]);
  });
  it("non ripropone nell’app i cantieri nel cestino dopo il collegamento dell’anagrafica storica", async () => {
    const deleted = {...row("OLD"),order:{...row("OLD").order,deleted_at:"2026-11-05T12:00:00Z"}};
    arrange({employees:{data:[{id:"canonical-employee"}]},order_employees:{data:[row("ACTIVE"),deleted]}});
    expect((await loadCampoAssignments("u","c")).map(a=>a.id)).toEqual(["ACTIVE"]);
    expect((await loadCampoAssignments("u","c",{includeClosed:true})).map(a=>a.id)).toEqual(["ACTIVE"]);
  });
  it("chiusi/annullati esclusi dalla lista, ma storico esplicitamente richiedibile", async () => {
    arrange({ order_campo_assignments: { data: [row("A"), row("B", "chiuso"), row("C", "ANNULLATO")] } });
    expect((await loadCampoAssignments("u", "c")).map(a => a.id)).toEqual(["A"]);
    expect(await loadCampoAssignments("u", "c", { includeClosed: true })).toHaveLength(3);
  });
  it("limita i preflight alla commessa richiesta anche con risultati inattesi", async () => {
    const calls = arrange({ order_campo_assignments: { data: [row("A"), row("B")] } });
    expect(await hasRapportinoAssignment("C", "u", "c")).toBe(false);
    expect(calls.order_campo_assignments.eq).toHaveBeenCalledWith("order_id", "C");
  });
  it("il rapportino riconosce la stessa assegnazione da squadra del calendario", async () => {
    arrange({ subappaltatori: { data: [{ id: "s" }] }, external_teams: { data: [{ id: "t" }] }, order_external_teams: { data: [row("C")] } });
    expect(await hasRapportinoAssignment("C", "u", "c")).toBe(true);
  });
  it("applica filtri identità/azienda e non carica costi", async () => {
    const calls = arrange({ employees: { data: [{ id: "e" }] }, subappaltatori: { data: [{ id: "s" }, { id: "s2" }] },
      subappaltatori_sicurezza: { data: [{ id: "ss" }, { id: "ss2" }] }, external_teams: { data: [{ id: "t" }] } });
    await loadCampoAssignments("u", "c", { orderId: "A" });
    for (const table of ["order_campo_assignments", "employees", "subappaltatori"]) {
      expect(calls[table].eq).toHaveBeenCalledWith("user_id", "u");
      expect(calls[table].eq).toHaveBeenCalledWith("company_id", "c");
    }
    for (const table of ["order_campo_assignments", "order_employees", "contratti_subappalto", "order_external_teams"]) {
      expect(calls[table].eq).toHaveBeenCalledWith("order.company_id", "c");
      expect(calls[table].eq).toHaveBeenCalledWith("order_id", "A");
      expect(calls[table].select.mock.calls[0][0]).not.toMatch(/\*|total_cost|hourly_rate|importo/);
    }
    expect(calls.contratti_subappalto.eq).toHaveBeenCalledWith("stato", "attivo");
    // Il contratto punta all'anagrafica di sicurezza, legata al login dal subappaltatore del campo.
    expect(calls.subappaltatori_sicurezza.in).toHaveBeenCalledWith("campo_subappaltatore_id", ["s", "s2"]);
    expect(calls.subappaltatori_sicurezza.eq).toHaveBeenCalledWith("company_id", "c");
    expect(calls.contratti_subappalto.in).toHaveBeenCalledWith("subappaltatore_id", ["ss", "ss2"]);
  });
  it.each(["order_campo_assignments", "employees", "subappaltatori", "order_employees", "subappaltatori_sicurezza", "contratti_subappalto", "external_teams", "order_external_teams"])("un errore su %s non viene presentato come elenco vuoto", async table => {
    arrange({ employees: { data: [{ id: "e" }] }, subappaltatori: { data: [{ id: "s" }] }, subappaltatori_sicurezza: { data: [{ id: "ss" }] }, external_teams: { data: [{ id: "t" }] }, [table]: { error: new Error("network/policy") } });
    await expect(loadCampoAssignments("u", "c")).rejects.toThrow("network/policy");
  });
  it("senza azienda o utente non esegue una ricerca generica", async () => {
    expect(await loadCampoAssignments("u", "")).toEqual([]);
    expect(await loadCampoAssignments("", "c")).toEqual([]);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});

describe("Caricamento giornaliero timbrature", () => {
  it("legge tutte le sedi e il contesto notturno, con limite esclusivo e filtri tenant", async () => {
    const calls = arrange({}); const { lookback, end } = campoDayWindow("2026-09-24");
    await loadCampoDayPunches("u", "c", "2026-09-24");
    expect(calls.campo_timbrature.eq.mock.calls).toEqual([["user_id", "u"], ["company_id", "c"]]);
    expect(calls.campo_timbrature.gte).toHaveBeenCalledWith("timestamp_evento", lookback.toISOString());
    expect(calls.campo_timbrature.lt).toHaveBeenCalledWith("timestamp_evento", end.toISOString());
  });
  it("propaga errori invece di restituire zero ore", async () => {
    arrange({ campo_timbrature: { error: new Error("offline") } });
    await expect(loadCampoDayPunches("u", "c", "2026-09-24")).rejects.toThrow("offline");
  });
});
