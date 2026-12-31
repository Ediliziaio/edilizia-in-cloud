/// <reference types="node" />
import { ripristinaOrari } from "@/lib/calendar/disponibilita";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { rollbackAppointmentTiming } from "@/lib/marketing/appointmentEdit";
import { addMinutesToTimeStr, timeToMin } from "@/lib/marketingCalendarConstants";

type Row = { updated_at: string; id: string; company_id: string; appointment_date: string; appointment_time: string; appointment_end_time: string; description: string };
function scenario(name: string, succeeds = false, managed = false, readOnly = false) {
  const filename = name === "handleStatusChange" ? "src/components/marketing/MarketingAppointmentsList.tsx" : "src/pages/azienda/marketing/MarketingCalendar.tsx";
  const source = ts.createSourceFile(filename, readFileSync(filename, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let initializer: ts.Expression | undefined;
  const visit = (node: ts.Node): void => { if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) initializer = node.initializer; ts.forEachChild(node, visit); }; visit(source);
  if (!initializer) throw new Error(`Gestore mancante: ${name}`);
  const initial: Row[] = [{ updated_at: "v1", id: "apt-a", company_id: "company-a", appointment_date: "2026-11-12", appointment_time: "09:00:00", appointment_end_time: "09:30:00", description: "Nota originale" }, { updated_at: "v1", id: "apt-b", company_id: "company-a", appointment_date: "2026-11-12", appointment_time: "11:00:00", appointment_end_time: "11:30:00", description: "Altra nota" }];
  let cache = structuredClone(initial), stored = structuredClone(initial[0]), beforeReply = (): void => {};
  const sync = vi.fn(), refetch = vi.fn(), refresh = vi.fn();
  const toast = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() });
  const db = { from: () => {
    const filters: Record<string, string> = {}; let payload: Partial<Row> = {};
    const query = { update: (value: Partial<Row>) => { payload = value; return query; }, eq: (key: string, value: string) => { filters[key] = value; return query; }, select: () => query,
      maybeSingle: () => query.single(),
      single: async (): Promise<{data: {id:string; updated_at:string} | null; error:null}> => {
        beforeReply(); beforeReply = (): void => {};
        const matches = Object.entries(filters).every(([key, value]) => String(stored[key as keyof Row]).slice(0, key.includes("time") ? 5 : undefined) === (key.includes("time") ? value.slice(0, 5) : value));
        if (!succeeds || !matches) return { data: null, error: null };
        stored = { ...stored, ...payload, updated_at: stored.updated_at + "+" }; return { data: { id: stored.id, updated_at: stored.updated_at }, error: null };
      } }; return query;
  } };
  const commercialRpc = vi.fn(async () => succeeds ? {id: "apt-a", outbox_managed: managed} : null);
  const context = vm.createContext({
    commercialRpc, readOnly, ripristinaOrari, via: async () => true, queryKeys: {appointments:{all:["appointments"]}},
    console, appointments: initial, companyId: "company-a", permissions: { onlyAssigned: false, solaLettura: readOnly }, user: { id: "u1" }, showOperativi: false, sharedCalendarIds: [], dateRange: { start: "2026-11-01", end: "2026-11-30" },
    queryClient: { getQueryData: () => cache, setQueryData: (_key: unknown, update: unknown): void => { cache = typeof update === "function" ? update(cache) : update as Row[]; }, invalidateQueries: (): void => {} },
    supabase: db, toast, rollbackAppointmentTiming, addMinutesToTimeStr, timeToMin, refetchAppointments: refetch, onRefresh: refresh,
    syncExternalCalendarsForAppointment: sync, syncExternalCalendarsForStatus: sync, useCallback: (fn: unknown) => fn,
    // I testi visibili passano dal sistema di traduzione: in italiano la chiave
    // è la frase stessa, quindi lo stub rende la chiave con i valori sostituiti.
    tr: (testo: string, valori?: Record<string, unknown>) =>
      testo.replace(/\{(\w+)\}/g, (tutto, nome: string) => (valori && nome in valori ? String(valori[nome]) : tutto)),
  });
  vm.runInContext(ts.transpileModule(`globalThis.handler = ${initializer.getText(source)}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  return { commercialRpc, run: (...args: unknown[]) => context.handler(...args) as Promise<void>, cache: () => cache, setCache: (rows: Row[]): void => { cache = rows; }, stored: () => stored, setStored: (patch: Partial<Row>): void => { stored = { ...stored, ...patch }; }, before: (fn: () => void): void => { beforeReply = fn; }, sync, refetch, refresh, toast };
}
describe("calendario: zero righe aggiornate e concorrenza", () => {
  it.each(["handleDropAppointment", "handleResizeAppointment"])("%s ripristina solo l'appuntamento coinvolto e conserva gli altri aggiornamenti", async name => {
    const f = scenario(name);
    f.before(() => { f.setCache(f.cache().map(row => row.id === "apt-b" ? { ...row, description: "Nota arrivata da un collega" } : row)); });
    await f.run("apt-a", name === "handleDropAppointment" ? "2026-11-13" : "10:30", ...(name === "handleDropAppointment" ? ["10:00"] : []));
    expect(f.cache()[0].appointment_time).toBe("09:00:00"); expect(f.cache()[0].appointment_end_time).toBe("09:30:00");
    expect(f.cache()[1].description).toBe("Nota arrivata da un collega");
    expect(f.sync).not.toHaveBeenCalled(); expect(f.refetch).toHaveBeenCalled(); expect(f.toast.success).not.toHaveBeenCalled();
  });
  it("un cambio stato respinto non elimina Google e non annuncia successo", async () => {
    const f = scenario("handleStatusChange"); await f.run("apt-a", "annullato");
    expect(f.sync).not.toHaveBeenCalled(); expect(f.refresh).not.toHaveBeenCalled();
    expect(f.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Stato non aggiornato" }));
  });
  it.each([false,true])("annulla tramite il servizio aziendale senza doppia sincronizzazione (coda=%s)", async managed => {
    const f = scenario("handleStatusChange", true, managed);
    await f.run("apt-a", "annullato");
    expect(f.commercialRpc).toHaveBeenCalledWith("commercial_cancel_booking", {p_appointment:"apt-a",p_company_id:"company-a"});
    expect(f.refresh).toHaveBeenCalledOnce();
    expect(f.sync).toHaveBeenCalledTimes(managed ? 0 : 1);
  });
  it("la sola lettura impedisce cancellazione, trascinamento e modifica durata", async () => {
    for (const name of ["handleStatusChange","handleDropAppointment","handleResizeAppointment"]) {
      const f = scenario(name, true, false, true);
      await f.run("apt-a", name === "handleStatusChange" ? "annullato" : name === "handleDropAppointment" ? "2026-11-15" : "10:00");
      expect(f.commercialRpc).not.toHaveBeenCalled();
      expect(f.sync).not.toHaveBeenCalled();
      expect(f.stored()).toMatchObject({appointment_date:"2026-11-12",appointment_end_time:"09:30:00"});
    }
  });
  it.each(["handleDropAppointment","handleResizeAppointment"])("%s respinge una versione superata anche a parità di orario", async name => {
    const f = scenario(name, true);
    f.setStored({updated_at: "v2"});
    await f.run("apt-a", name === "handleDropAppointment" ? "2026-11-13" : "10:30");
    expect(f.stored()).toMatchObject({updated_at:"v2",appointment_date:"2026-11-12",appointment_end_time:"09:30:00"});
    expect(f.sync).not.toHaveBeenCalled();
    expect(f.refetch).toHaveBeenCalled();
  });
  it("annulla solo la versione appena scritta", async () => {
    const f = scenario("handleDropAppointment", true);
    await f.run("apt-a","2026-11-13","10:00");
    await f.toast.success.mock.calls[0][1].action.onClick();
    expect(f.stored()).toMatchObject({appointment_date:"2026-11-12",appointment_time:"09:00:00"});
    expect(f.sync).toHaveBeenCalledTimes(2);
  });
  it("Annulla spostamento non sovrascrive un nuovo spostamento del collega", async () => {
    const f = scenario("handleDropAppointment", true); await f.run("apt-a", "2026-11-13", "10:00");
    f.setStored({ appointment_date: "2026-11-15" });
    await f.toast.success.mock.calls[0][1].action.onClick();
    expect(f.stored().appointment_date).toBe("2026-11-15"); expect(f.toast.error).toHaveBeenCalledWith("Errore nell'annullamento");
    expect(f.sync).toHaveBeenCalledTimes(1);
  });
});
