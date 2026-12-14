import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { useUpdateOpportunity } from "@/hooks/useOpportunitiesData";
import { expect, it, vi } from "vitest";
import { salvaOpportunita } from "@/lib/salvaOpportunita";

const base = {
  status: "open", stage_id: "inizio", pipeline_id: "p", contact_id: "c",
  updated_at: "2026-12-11T15:05:10.166156+00:00", tags: [] as string[], assigned_to: null as string | null,
};
const nota = { ...base, updated_at: "2026-12-14T08:33:10.928002+00:00" };
const delta = { stage_id: "non-risponde-1" };

it("appunto e cambio fase nella stessa apertura conservano anche una modifica indipendente", async () => {
  let db = { ...nota, assigned_to: "collega", last_activity_at: nota.updated_at };
  const scrivi = vi.fn(async (versione: string) => {
    if (versione !== db.updated_at) return null;
    db = { ...db, ...delta, updated_at: "v3" };
    return db;
  });
  const leggi = vi.fn(async () => db);
  await salvaOpportunita(base, delta, scrivi, leggi);
  expect(scrivi.mock.calls).toEqual([[base.updated_at], [nota.updated_at]]);
  expect(db).toMatchObject({ ...delta, assigned_to: "collega", last_activity_at: nota.updated_at });
  expect(leggi).toHaveBeenCalledOnce();
});

it.each(["stage_id", "status", "pipeline_id", "contact_id", "assigned_to", "tags"])(
  "non sovrascrive una modifica concorrente a %s", async campo => {
    const scrivi = vi.fn(async () => null);
    await expect(salvaOpportunita(base, { ...delta, assigned_to:"a", tags:["A"] }, scrivi,
      async () => ({ ...nota, [campo]: campo === "tags" ? ["B"] : "altro" }))).rejects.toThrow("cambiata");
    expect(scrivi).toHaveBeenCalledOnce();
  });

it.each([null, base, { updated_at: "v2" }])("non forza il salvataggio se il record è inaccessibile, invariato o incompleto", async riga => {
  const scrivi = vi.fn(async () => null);
  await expect(salvaOpportunita(base, delta, scrivi, async () => riga)).rejects.toThrow();
  expect(scrivi).toHaveBeenCalledOnce();
});

it("si ferma se la versione cambia anche durante il secondo tentativo", async () => {
  const scrivi = vi.fn(async () => null);
  await expect(salvaOpportunita(base, delta, scrivi, async () => nota)).rejects.toThrow("di nuovo");
  expect(scrivi).toHaveBeenCalledTimes(2);
});

it("senza versione iniziale verifica prima di scrivere", async () => {
  const scrivi = vi.fn(async () => ({updated_at:"v3"}));
  await salvaOpportunita({...base, updated_at:undefined}, delta, scrivi, async () => nota);
  expect(scrivi).toHaveBeenCalledWith(nota.updated_at);
});

it("non rilegge se la scrittura riesce o fallisce con errore esplicito", async () => {
  const leggi = vi.fn();
  await salvaOpportunita(base, delta, async () => nota, leggi);
  await expect(salvaOpportunita(base, delta, async () => { throw new Error("negato"); }, leggi)).rejects.toThrow("negato");
  expect(leggi).not.toHaveBeenCalled();
});

const from = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: {id:"azienda"} }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({canEditMarketingOpportunities:true}) }));

it("il popup invia solo il delta e mantiene azienda, versione e vincoli su entrambe le scritture", async () => {
  const richieste: Record<string, unknown>[] = [];
  const risposte = [null, nota, {updated_at:"v3"}];
  from.mockImplementation((table: string) => {
    const richiesta: Record<string, unknown> = {table};
    richieste.push(richiesta);
    return {
      update(payload: unknown) { richiesta.payload=payload; return this; },
      eq(key:string, value:unknown) { richiesta[key]=value; return this; },
      is(key:string, value:unknown) { richiesta[key]=value; return this; },
      select(columns:string) { richiesta.columns=columns; return this; },
      maybeSingle: async () => ({ data:risposte.shift() }),
    };
  });
  const client = new QueryClient();
  const {result,unmount}=renderHook(useUpdateOpportunity, {
    wrapper:({children}:{children:ReactNode})=>createElement(QueryClientProvider,{client},children)
  });
  const risposta = await result.current.mutateAsync({
    id:"o", baseAttesa:base, aggiornamentoAtteso:base.updated_at, statoAtteso:base.status,
    faseAttesa:base.stage_id, ...delta
  });
  expect(risposta).toEqual({updated_at:"v3"});
  expect(richieste).toHaveLength(3);
  for (const richiesta of richieste) {
    expect(richiesta).toMatchObject({table:"marketing_opportunities",company_id:"azienda",id:"o",deleted_at:null});
  }
  expect(richieste[1]).not.toHaveProperty("payload");
  for (const [indice,versione] of [[0,base.updated_at],[2,nota.updated_at]] as const) {
    expect(richieste[indice]).toMatchObject({updated_at:versione,status:base.status,stage_id:base.stage_id});
    expect(richieste[indice].payload).toEqual({...delta,updated_at:expect.any(String)});
  }
  unmount();
  client.clear();
});
