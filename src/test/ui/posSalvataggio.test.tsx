import { act, renderHook, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lavorazioneVuota, posVuoto, type ContestoPos } from "../../../supabase/functions/_shared/posModello";
import type { ReactNode } from "react";
const s=vi.hoisted(()=>({company:'azienda-a',conflitto:false,tipoDocumento:'pos' as string|null,filtri:[] as Array<[string,unknown]>,clock:1}));
vi.mock('@/hooks/useEffectiveCompanyId',()=>({useEffectiveCompanyId:()=>s.company}));
vi.mock('sonner',()=>({toast:{error:vi.fn(),success:vi.fn()}}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{auth:{getSession:async()=>({data:{session:{access_token:'token-di-prova'}}})},from:()=>{
 const filters:Record<string,unknown>={};let update:Record<string,unknown>|null=null;
 const q={select:()=>q,eq:(k:string,v:unknown)=>{filters[k]=v;s.filtri.push([k,v]);return q;},is:(k:string,v:unknown)=>{filters[k]=v;s.filtri.push([k,v]);return q;},or:(value:string)=>{filters.or=value;return q;},update:(v:Record<string,unknown>)=>{update=v;return q;},maybeSingle:async()=>{
  if(filters.company_id!=='azienda-a'||s.conflitto)return {data:null,error:null};
  if(filters.or==='document_type.is.null,document_type.eq.pos'&&s.tipoDocumento!==null&&s.tipoDocumento!=='pos')return {data:null,error:null};
  return {data:{id:'pos-1',company_id:'azienda-a',order_id:'ordine-1',status:'bozza',revisione:0,revisioni:[] as never[],contenuto:update?.contenuto||{},iter:update?.iter||{},approvato_da_nome:null as null,approvato_il:null as null,created_at:'2026-10-27T00:00:00Z',updated_at:`2026-10-27T00:00:0${++s.clock}Z`,document_type:s.tipoDocumento,commessa:null as null},error:null as null};
 }};return q;
}}}));
import { usePos, useSalvaPos, useApprovaPos, useCreaPos, chiaveDatiAppPos, type PosRiga } from '@/hooks/usePos';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});beforeEach(()=>{s.company='azienda-a';s.conflitto=false;s.tipoDocumento='pos';s.filtri=[];s.clock=1;});
function contesto(seed=true){const qc=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
 const originale={id:'pos-1',company_id:'azienda-a',order_id:'ordine-1',status:'bozza',revisione:0,revisioni:[],contenuto:posVuoto(),daCompilare:false,iter:{},approvato_da_nome:null,approvato_il:null,created_at:'2026-10-27T00:00:00Z',updated_at:'2026-10-27T00:00:01Z',commessa:null} as PosRiga;
 if(seed)qc.setQueryData(['pos','uno','azienda-a','pos-1'],originale);
 return {qc,originale,wrapper:({children}:{children:ReactNode})=><QueryClientProvider client={qc}>{children}</QueryClientProvider>};}
describe('Salvataggio POS senza sovrascrivere una versione diversa',()=>{
 it('se un’altra modifica ha precedenza non dichiara un salvataggio riuscito',async()=>{const c=contesto();s.conflitto=true;const h=renderHook(()=>useSalvaPos('pos-1'),{wrapper:c.wrapper});await act(async()=>{await expect(h.result.current.mutateAsync({contenuto:posVuoto(),attesa_updated_at:c.originale.updated_at})).rejects.toThrow(/Il POS è cambiato/);});expect(c.qc.getQueryData(['pos','uno','azienda-a','pos-1'])).toEqual(c.originale);});
 it('dopo un conflitto rilegge la versione del server, così Annulla e il salvataggio successivo ripartono da quella',async()=>{const c=contesto();s.conflitto=true;const h=renderHook(()=>useSalvaPos('pos-1'),{wrapper:c.wrapper});await act(async()=>{await expect(h.result.current.mutateAsync({contenuto:posVuoto(),attesa_updated_at:c.originale.updated_at})).rejects.toThrow(/Annulla/);});expect(c.qc.getQueryState(['pos','uno','azienda-a','pos-1'])?.isInvalidated).toBe(true);});
 it('due salvataggi consecutivi usano ogni volta il timestamp restituito dal server',async()=>{const c=contesto();const h=renderHook(()=>useSalvaPos('pos-1'),{wrapper:c.wrapper});await act(async()=>{await h.result.current.mutateAsync({contenuto:posVuoto(),attesa_updated_at:c.originale.updated_at});});await act(async()=>{await h.result.current.mutateAsync({iter:{note:'Seconda modifica'},attesa_updated_at:'2026-10-27T00:00:02Z'});});expect(s.filtri.filter(([k])=>k==='updated_at').map(([,v])=>v)).toEqual(['2026-10-27T00:00:01Z','2026-10-27T00:00:02Z']);});
 it('senza una versione caricata non salva alla cieca',async()=>{const c=contesto(false);const h=renderHook(()=>useSalvaPos('pos-1'),{wrapper:c.wrapper});await act(async()=>{await expect(h.result.current.mutateAsync({contenuto:posVuoto(),attesa_updated_at:undefined as never})).rejects.toThrow(/Ricarica il POS/);});expect(s.filtri).toEqual([]);});
 it('un aggiornamento della cache non cambia il token esplicitamente letto nell’editor',async()=>{const c=contesto();c.qc.setQueryData(['pos','uno','azienda-a','pos-1'],{...c.originale,updated_at:'2026-10-27T00:00:09Z'});const h=renderHook(()=>useSalvaPos('pos-1'),{wrapper:c.wrapper});await act(async()=>{await h.result.current.mutateAsync({contenuto:posVuoto(),attesa_updated_at:c.originale.updated_at});});expect(s.filtri).toContainEqual(['updated_at','2026-10-27T00:00:01Z']);expect(s.filtri).not.toContainEqual(['updated_at','2026-10-27T00:00:09Z']);});
 it('l’approvazione trasmette la versione letta e propaga il conflitto senza dichiarare successo',async()=>{const c=contesto();const richieste:Record<string,unknown>[]=[];vi.stubGlobal('fetch',vi.fn(async(_url,options)=>{richieste.push(JSON.parse(options.body));return new Response(JSON.stringify({ok:false,error:'Versione modificata'}),{status:409});}));const h=renderHook(()=>useApprovaPos(),{wrapper:c.wrapper});await act(async()=>{await expect(h.result.current.mutateAsync({posId:'pos-1',attesaUpdatedAt:c.originale.updated_at})).rejects.toThrow('Versione modificata');});expect(richieste[0]).toMatchObject({azione:'prepara_emissione',company_id:'azienda-a',pos_id:'pos-1',attesa_updated_at:c.originale.updated_at,versione_client:2});expect(richieste).toHaveLength(1);vi.unstubAllGlobals();});
 it('il cambio azienda non conserva il documento della precedente nella stessa URL',async()=>{const c=contesto(false);const h=renderHook(()=>usePos('pos-1'),{wrapper:c.wrapper});await waitFor(()=>expect(h.result.current.data?.company_id).toBe('azienda-a'));s.company='azienda-b';h.rerender();await waitFor(()=>expect(h.result.current.isSuccess).toBe(true));expect(h.result.current.data).toBeNull();expect(s.filtri).toContainEqual(['company_id','azienda-b']);});
 it.each(['psc', null])('l’editor distingue i POS storici dagli altri documenti di sicurezza (%s)', async (tipo) => {
  s.tipoDocumento = tipo;
  const c = contesto(false);
  const h = renderHook(() => usePos('pos-1'), { wrapper: c.wrapper });
  await waitFor(() => expect(h.result.current.isSuccess).toBe(true));
  expect(h.result.current.data?.id ?? null).toBe(tipo === null ? 'pos-1' : null);
 });
});

it("dà subito il risultato di creazione e conserva il contesto solo per il POS e l’azienda giusti", async () => {
  const { qc, wrapper } = contesto(false);
  const avvisi = ["Indicare il turno"];
  const dati: ContestoPos = { avvisi, mezzi: [], subappaltatori: [] };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ pos_id: "nuova-bozza", avvisi, contesto: dati }), { status: 200 })));
  const invalida = vi.spyOn(qc, "invalidateQueries").mockReturnValue(new Promise(() => {}));
  const h = renderHook(() => useCreaPos(), { wrapper });
  await act(async () => {
    await expect(h.result.current.mutateAsync({ orderId: "ordine-1" })).resolves.toMatchObject({ pos_id: "nuova-bozza" });
  });
  expect(qc.getQueryData(chiaveDatiAppPos("azienda-a", "nuova-bozza"))).toEqual({ contesto: dati });
  expect(qc.getQueryData(chiaveDatiAppPos("azienda-b", "nuova-bozza"))).toBeUndefined();
  expect(invalida).toHaveBeenCalledWith({ queryKey: ["pos", "elenco", "azienda-a"] });
});


it("il nuovo editor salva la capacità persistente e conserva le rimozioni deliberate senza mutare l’input", async () => {
  const c = contesto(); const h = renderHook(() => useSalvaPos("pos-1"), { wrapper: c.wrapper });
  const p = posVuoto();
  p.lavorazioni = [{ ...lavorazioneVuota("l1"), titolo: "TEST fonte integrale", fonti_scheda: { computo: { id: "c1", titolo: "Computo", voci: [{ id: "v1", titolo: "Sintesi", descrizione_integrale: "TEST testo completo da conservare", codice: "T", capitolo: "Nord" }] } } }];
  const prima = JSON.stringify(p);
  let salvato!: PosRiga;
  await act(async () => { salvato = await h.result.current.mutateAsync({ contenuto: p, attesa_updated_at: c.originale.updated_at }); });
  expect(salvato.contenuto.versione_fonti_integrali).toBe(1);
  expect(salvato.contenuto.lavorazioni[0].fonti_scheda?.computo?.voci[0].descrizione_integrale).toBe("TEST testo completo da conservare");
  expect(JSON.stringify(p)).toBe(prima);
  await act(async () => { salvato = await h.result.current.mutateAsync({ contenuto: { ...salvato.contenuto, lavorazioni: [] }, attesa_updated_at: salvato.updated_at }); });
  expect(salvato.contenuto.versione_fonti_integrali).toBe(1); expect(salvato.contenuto.lavorazioni).toEqual([]);
});


it("non trasforma una versione sconosciuta in marker1 durante il salvataggio", async () => {
  const c = contesto(); const h = renderHook(() => useSalvaPos("pos-1"), { wrapper: c.wrapper });
  const p = { ...posVuoto(), versione_fonti_integrali: 2 };
  await act(async () => { await expect(h.result.current.mutateAsync({ contenuto: p as never, attesa_updated_at: c.originale.updated_at })).rejects.toThrow(/Versione delle fonti integrali/); });
  expect(s.filtri).toEqual([]);
});
