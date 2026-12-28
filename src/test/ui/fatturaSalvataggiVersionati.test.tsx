import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
const m = vi.hoisted(() => ({ from: vi.fn(), company: "c1" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: m.from } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => m.company }));
vi.mock("@/hooks/useBillingAuthorization", () => ({ useBillingAuthorization: () => ({ scoped: false, edit: true }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { mapRow, useUpdateDocumento } from "@/hooks/useDocumentiFiscali";
import { useEditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";
// Il driver PG restituisce Date; la Data API usata dall'app restituisce ISO.
function rigaApi(r: Record<string, unknown> | undefined) {
 return r && Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v instanceof Date ? (k==='data_scadenza' ? v.toISOString().slice(0,10) : v.toISOString()) : v]));
}
let db: PGlite;
let sqlWrites = 0;
let primaDelRetry: (() => Promise<void>) | undefined;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role authenticated; create table documenti_fiscali(id text primary key,company_id text,version int not null default 1,
   stato text default 'bozza',tipo text default 'fattura',note_interne text,pdf_url text,data_scadenza date,scadenze_pagamento jsonb default '[]',righe jsonb default '[]',totale_documento numeric default 65141.87,totale_da_pagare numeric default 65141.87,deleted_at timestamptz,updated_at timestamptz default now());
   create function versione_riga()returns trigger language plpgsql as $$begin
    if NEW.version is distinct from OLD.version then raise exception 'Conflitto' using errcode='PT409';end if;
    NEW.version:=OLD.version+1;return NEW;end;$$;
   create trigger versione before update on documenti_fiscali for each row execute function versione_riga();
   alter table documenti_fiscali enable row level security;
   create policy azienda on documenti_fiscali to authenticated using(company_id=current_setting('app.company')) with check(company_id=current_setting('app.company'));
   grant select,update on documenti_fiscali to authenticated;`);
});
beforeEach(async () => {
  m.company = "c1"; sqlWrites = 0; primaDelRetry = undefined;
  await db.exec("reset role;truncate documenti_fiscali;insert into documenti_fiscali(id,company_id,note_interne)values('d1','c1','Originale'),('d2','c2','Altra azienda');select set_config('app.company','c1',false);set role authenticated");
  m.from.mockImplementation(() => {
    const filtri = new Map<string, unknown>(); let valori: Record<string, unknown> | undefined;
    const q = {
      update: (v: Record<string, unknown>) => { valori = v; return q; },
      eq: (k: string, v: unknown) => { filtri.set(k, v); return q; },
      is: (k: string, v: unknown) => { filtri.set(k, v); return q; }, select: () => q,
      maybeSingle: async (): Promise<{ data: unknown; error: null }> => {
        if (!valori) {
          const letto = await db.query('select * from documenti_fiscali where id=$1 and company_id=$2 and deleted_at is null', [filtri.get("id"), filtri.get("company_id")]);
          return { data: rigaApi(letto.rows[0] as Record<string,unknown>) ?? null, error: null };
        }
        expect(valori).not.toHaveProperty("originale");
        sqlWrites++;
        if (sqlWrites === 2 && primaDelRetry) await primaDelRetry();
        const campi = Object.entries(valori).filter(([k]) => ['note_interne','version','data_scadenza','scadenze_pagamento'].includes(k));
        const parametri = campi.map(([k,v]) => k === 'scadenze_pagamento' ? JSON.stringify(v) : v);
        const offset = parametri.length;
        const esito = await db.query(`update documenti_fiscali set ${campi.map(([k],i) => `${k}=$${i+1}`).join(',')},updated_at=now()
         where id=$${offset+1} and company_id=$${offset+2} and version=$${offset+3} and deleted_at is null returning *`,
        [...parametri,filtri.get("id"),filtri.get("company_id"),filtri.get("version")]);
        return { data: rigaApi(esito.rows[0] as Record<string,unknown>) ?? null, error: null };
      },
    }; return q;
  });
});
afterEach(cleanup); afterAll(async () => db?.close());
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{children}</QueryClientProvider>;
const leggi = async () => mapRow(rigaApi((await db.query<Record<string, unknown>>("select * from documenti_fiscali where id='d1'")).rows[0])!);

it("righe salvate senza id: ognuna ne riceve uno, e aprire il documento non lo segna modificato", async () => {
  const riga = { descrizione: "Posa", quantita: 1, prezzo_unitario: 10, aliquota_iva: 22 };
  const aperta = { ...(await leggi()), righe: [riga, { ...riga, id: "x" }, riga] } as unknown as Awaited<ReturnType<typeof leggi>>;
  vi.useFakeTimers();
  try {
    const { result } = renderHook(() => useEditorState(aperta), { wrapper });
    const id = result.current.state.righe.map((r) => r.id);
    expect(new Set(id).size).toBe(3); expect(id[1]).toBe("x"); expect(id.every(Boolean)).toBe(true);
    expect(result.current.isDirty).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(sqlWrites).toBe(0);
  } finally { vi.useRealTimers(); }
});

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

it("un PDF rigenerato fra apertura e salvataggio non blocca la modifica e recupera la versione", async () => {
  const originale = await leggi();
  await db.query("update documenti_fiscali set pdf_url='https://esempio.invalid/anteprima.pdf' where id='d1'");
  const h = renderHook(() => useUpdateDocumento(), { wrapper });
  await act(async () => { await h.result.current.mutateAsync({ id:"d1",version:1,originale,note_interne:"Nota salvata" }); });
  expect(await leggi()).toMatchObject({ version:3,note_interne:"Nota salvata",pdf_url:'https://esempio.invalid/anteprima.pdf' });
  expect(sqlWrites).toBe(2);
});
it("righe senza id e PDF rigenerato da fuori: si salva, senza un conflitto finto", async () => {
  await db.query("update documenti_fiscali set righe=$1 where id='d1'", [JSON.stringify([{ descrizione: "Posa", quantita: 1, prezzo_unitario: 10 }])]);
  const aperta = await leggi();
  const h = renderHook(() => useEditorState(aperta), { wrapper });
  await db.exec("update documenti_fiscali set pdf_url='rigenerato' where id='d1'");
  act(() => h.result.current.dispatch({ type: "SET_FIELD", field: "note_interne", value: "Salvata" }));
  await act(async () => { await h.result.current.saveNow(); });
  expect((await leggi()).note_interne).toBe("Salvata");
  expect(h.result.current.conflitto).toBe(false);
});
it("il confronto conserva un vero conflitto: non sovrascrive una modifica di un collega", async () => {
 const originale = await leggi();
 await db.query("update documenti_fiscali set note_interne='Modifica del collega' where id='d1'");
 const h = renderHook(() => useUpdateDocumento(), { wrapper });
 await act(async () => { await expect(h.result.current.mutateAsync({ id:"d1",version:1,originale,note_interne:"Non sovrascrivere" })).rejects.toMatchObject({code:"40001"}); });
 expect((await leggi()).note_interne).toBe('Modifica del collega');expect(sqlWrites).toBe(1);
});
it("non recupera automaticamente una fattura il cui stato è cambiato", async () => {
 const originale = await leggi();
 await db.query("update documenti_fiscali set stato='emessa' where id='d1'");
 const h = renderHook(() => useUpdateDocumento(), { wrapper });
 await act(async () => { await expect(h.result.current.mutateAsync({ id:"d1",version:1,originale,note_interne:"Non salvare" })).rejects.toMatchObject({code:"40001"}); });
 expect((await leggi()).note_interne).toBe('Originale');expect(sqlWrites).toBe(1);
});

it("una seconda modifica durante il recupero resta un conflitto: nessun retry infinito", async()=>{
 const originale=await leggi();await db.exec("update documenti_fiscali set pdf_url='anteprima' where id='d1'");
 primaDelRetry=async()=>{await db.exec("update documenti_fiscali set note_interne='Collega durante recupero' where id='d1'");};
 const h=renderHook(()=>useUpdateDocumento(),{wrapper});
 await act(async()=>{await expect(h.result.current.mutateAsync({id:'d1',version:1,originale,note_interne:'Mai sovrascrivere'})).rejects.toMatchObject({code:'40001'});});
 expect(sqlWrites).toBe(2);expect((await leggi()).note_interne).toBe('Collega durante recupero');
});
it("scadenze come il caso 253: salva dal vero hook dopo un aggiornamento PDF preservando importi e prima rata", async()=>{
 await db.query("update documenti_fiscali set stato='emessa',scadenze_pagamento=$1 where id='d1'",[JSON.stringify([
 {numero_rata:1,data_scadenza:'2027-01-31',importo:32570.93,pagato:false,metodo_pagamento:'MP05'},
 {numero_rata:2,data_scadenza:'2027-02-28',importo:32570.93,pagato:false,metodo_pagamento:'MP05'}])]);
 const originale=await leggi();const h=renderHook(()=>useEditorState(originale),{wrapper});
 await db.exec("update documenti_fiscali set pdf_url='nuovo-pdf' where id='d1'");
 act(()=>h.result.current.dispatch({type:'UPDATE_SCADENZA',index:1,scadenza:{data_scadenza:'2027-03-15'}}));
 await act(async()=>{await h.result.current.saveNow();});
 const dopo=await leggi();expect(dopo.scadenze_pagamento.map(r=>r.data_scadenza)).toEqual(['2027-01-31','2027-03-15']);
 expect(dopo.totale_documento).toBe(65141.87);expect(dopo.scadenze_pagamento.map(r=>r.importo)).toEqual([32570.93,32570.93]);
 expect(dopo.data_scadenza).toBe('2027-01-31');expect(h.result.current.isDirty).toBe(false);expect(sqlWrites).toBe(2);
});

it('il vero writer invalida report e cruscotti dopo il commit senza toccare query estranee',async()=>{
 const qc=new QueryClient({defaultOptions:{mutations:{retry:false}}});
 const keys=[['dashboard-billing-kpi','c1','native-importate-v3-vat'],['top-clienti-fatturato','c1',5,'native-importate-v3-vat'],['documenti-report-all','c1','native-e-importate']];
 for(const k of keys)qc.setQueryData(k,{ok:true});qc.setQueryData(['calendar'],{ok:true});
 const provider=({children}:{children:ReactNode})=><QueryClientProvider client={qc}>{children}</QueryClientProvider>;
 const h=renderHook(()=>useUpdateDocumento(),{wrapper:provider});
 await act(async()=>{await h.result.current.mutateAsync({id:'d1',version:1,note_interne:'Commit confermato'});});
 for(const k of keys)expect(qc.getQueryState(k)?.isInvalidated).toBe(true);
 expect(qc.getQueryState(['calendar'])?.isInvalidated).toBe(false);expect(sqlWrites).toBe(1);qc.clear();
});
