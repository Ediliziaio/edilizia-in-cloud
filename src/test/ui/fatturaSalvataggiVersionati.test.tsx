import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
const m = vi.hoisted(() => ({ from: vi.fn(), company: "c1" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: m.from } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => m.company }));
vi.mock("@/lib/orders/financialRefresh", () => ({ refreshFinancialQueries: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { mapRow, useUpdateDocumento } from "@/hooks/useDocumentiFiscali";
import { useEditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";
let db: PGlite;
let sqlWrites = 0;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role authenticated; create table documenti_fiscali(id text primary key,company_id text,version int not null default 1,
   stato text default 'bozza',tipo text default 'fattura',note_interne text,deleted_at timestamptz,updated_at timestamptz default now());
   create function versione_riga()returns trigger language plpgsql as $$begin
    if NEW.version is distinct from OLD.version then raise exception 'Conflitto' using errcode='PT409';end if;
    NEW.version:=OLD.version+1;return NEW;end;$$;
   create trigger versione before update on documenti_fiscali for each row execute function versione_riga();
   alter table documenti_fiscali enable row level security;
   create policy azienda on documenti_fiscali to authenticated using(company_id=current_setting('app.company')) with check(company_id=current_setting('app.company'));
   grant select,update on documenti_fiscali to authenticated;`);
});
beforeEach(async () => {
  m.company = "c1"; sqlWrites = 0;
  await db.exec("reset role;truncate documenti_fiscali;insert into documenti_fiscali(id,company_id,note_interne)values('d1','c1','Originale'),('d2','c2','Altra azienda');select set_config('app.company','c1',false);set role authenticated");
  m.from.mockImplementation(() => {
    const filtri = new Map<string, unknown>(); let valori: Record<string, unknown> = {};
    const q = {
      update: (v: Record<string, unknown>) => { valori = v; return q; },
      eq: (k: string, v: unknown) => { filtri.set(k, v); return q; },
      is: (k: string, v: unknown) => { filtri.set(k, v); return q; }, select: () => q,
      maybeSingle: async (): Promise<{ data: unknown; error: null }> => {
        sqlWrites++;
        const esito = await db.query(`update documenti_fiscali set note_interne=$1,version=$2,updated_at=now()
         where id=$3 and company_id=$4 and version=$5 and deleted_at is null returning *`,
        [valori.note_interne, valori.version, filtri.get("id"), filtri.get("company_id"), filtri.get("version")]);
        return { data: esito.rows[0] ?? null, error: null };
      },
    }; return q;
  });
});
afterEach(cleanup); afterAll(async () => db?.close());
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{children}</QueryClientProvider>;
const leggi = async () => mapRow((await db.query<Record<string, unknown>>("select * from documenti_fiscali where id='d1'")).rows[0]);

it("due editor sul database vero: il secondo non sovrascrive e mantiene le modifiche locali", async () => {
  const aperta = await leggi();
  const a = renderHook(() => useEditorState(aperta), { wrapper });
  const b = renderHook(() => useEditorState(aperta), { wrapper });
  act(() => a.result.current.dispatch({ type: "SET_FIELD", field: "note_interne", value: "Salvato A" }));
  await act(async () => { await a.result.current.saveNow(); });
  expect(a.result.current.state.version).toBe(2);
  act(() => b.result.current.dispatch({ type: "SET_FIELD", field: "note_interne", value: "Bozza B da conservare" }));
  await act(async () => { await expect(b.result.current.saveNow()).rejects.toMatchObject({ code: "40001" }); });
  expect((await leggi()).note_interne).toBe("Salvato A");
  expect(b.result.current).toMatchObject({ conflitto: true, isDirty: true, lastSaved: null });
  expect(b.result.current.state.note_interne).toBe("Bozza B da conservare");
  const prima = sqlWrites;
  await act(async () => { await expect(b.result.current.saveNow()).rejects.toMatchObject({ code: "40001" }); });
  expect(sqlWrites).toBe(prima);
  await act(async () => { b.result.current.dispatch({ type: "INIT", payload: await leggi() }); });
  expect(b.result.current.conflitto).toBe(false);
  act(() => b.result.current.dispatch({ type: "SET_FIELD", field: "note_interne", value: "Nuova modifica verificata" }));
  await act(async () => { await b.result.current.saveNow(); });
  expect((await leggi()).version).toBe(3);
});
it("due saveNow nella stessa scheda usano la versione restituita dalla scrittura precedente", async () => {
  const aperta = await leggi(); const h = renderHook(() => useEditorState(aperta), { wrapper });
  act(() => h.result.current.dispatch({ type: "SET_FIELD", field: "note_interne", value: "Prima" }));
  let primo!: Promise<void>;
  act(() => { primo = h.result.current.saveNow(); });
  act(() => h.result.current.dispatch({ type: "SET_FIELD", field: "note_interne", value: "Seconda" }));
  await act(async () => { await Promise.all([primo, h.result.current.saveNow()]); });
  expect((await leggi())).toMatchObject({ version: 3, note_interne: "Seconda" });
  expect(h.result.current.isDirty).toBe(false);
});
it("versione mancante e azienda estranea non producono scritture", async () => {
  const h = renderHook(() => useUpdateDocumento(), { wrapper });
  await act(async () => { await expect(h.result.current.mutateAsync({ id: "d1", note_interne: "Mai" })).rejects.toMatchObject({ code: "40001" }); });
  expect(sqlWrites).toBe(0);
  await act(async () => { await expect(h.result.current.mutateAsync({ id: "d2", version: 1, note_interne: "Mai" })).rejects.toMatchObject({ code: "40001" }); });
  await db.exec("reset role");
  expect((await db.query("select note_interne from documenti_fiscali where id='d2'")).rows).toEqual([{ note_interne: "Altra azienda" }]);
});
it("due scritture contemporanee della stessa versione hanno un solo vincitore", async () => {
  const a = renderHook(() => useUpdateDocumento(), { wrapper });
  const b = renderHook(() => useUpdateDocumento(), { wrapper });
  let esiti!: PromiseSettledResult<unknown>[];
  await act(async () => { esiti = await Promise.allSettled([
    a.result.current.mutateAsync({ id: "d1", version: 1, note_interne: "A" }),
    b.result.current.mutateAsync({ id: "d1", version: 1, note_interne: "B" }),
  ]); });
  expect(esiti.filter(e => e.status === "fulfilled")).toHaveLength(1);
  expect(esiti.filter(e => e.status === "rejected")).toHaveLength(1);
  expect((await leggi()).version).toBe(2);
});
