import { beforeEach, describe, expect, it, vi } from 'vitest';
const state=vi.hoisted(()=>({company:'demo' as string|null,tables:{} as Record<string,Record<string,unknown>[]>,requests:[] as {table:string;filters:[string,string,unknown][];from:number;to:number}[],errorTable:''}));
vi.mock('@tanstack/react-query',()=>({useQuery:(options:unknown)=>options,useQueryClient:()=>({getQueryState:(): undefined => undefined,fetchQuery:({queryFn}:{queryFn:()=>unknown})=>queryFn()})}));
const ledger=vi.hoisted(()=>({load:vi.fn()}));
vi.mock('@/hooks/useForecastLedger',()=>({loadForecastDataset:ledger.load}));
vi.mock('@/hooks/useEffectiveCompanyId',()=>({useEffectiveCompanyId:()=>state.company}));
const builderFor=(table:string,filters:[string,string,unknown][]=[])=>{
  const request={table,filters,from:0,to:0};
  const builder={select:()=>builder,order:()=>builder,
    eq:(column:string,value:unknown)=>{request.filters.push(['eq',column,value]);return builder;},
    is:(column:string,value:unknown)=>{request.filters.push(['eq',column,value]);return builder;},
    neq:(column:string,value:unknown)=>{request.filters.push(['neq',column,value]);return builder;},
    in:(column:string,value:unknown)=>{request.filters.push(['in',column,value]);return builder;},
    or:(filter:string)=>{request.filters.push(['or','',filter]);return builder;},
    gte:(column:string,value:unknown)=>{request.filters.push(['gte',column,value]);return builder;},
    lte:(column:string,value:unknown)=>{request.filters.push(['lte',column,value]);return builder;},
    range:async(from:number,to:number)=>{
      Object.assign(request,{from,to});state.requests.push(request);
      const rows=(state.tables[table]??[]).filter(row=>request.filters.every(([mode,key,v])=>mode==='or'||mode==='arg'?true:mode==='eq'?row[key]===v:mode==='neq'?row[key]!==v:mode==='in'?(v as unknown[]).includes(row[key]):mode==='gte'?Number(row[key])>=Number(v):String(row[key])<=String(v)));
      return {data:rows.slice(from,to+1),error:state.errorTable===table?new Error('Read failed'):null};
    }};return builder;
};
// Le RPC che restituiscono righe si leggono a pagine come le tabelle; l'azienda arriva negli argomenti.
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:(table:string)=>builderFor(table),
  rpc:(name:string,args:{p_company_id:string})=>builderFor(name,[['arg','company_id',args.p_company_id]])}}));
import { useOrderMaterialUsage } from '@/hooks/useOrderMaterialUsage';
import { useCashFlow } from '@/hooks/controlloGestione/useCashFlow';
type Options<T>={queryKey:unknown[];enabled:boolean;queryFn:(ctx:{queryKey:unknown[]})=>Promise<T>};
beforeEach(()=>{state.company='demo';state.requests=[];state.errorTable='';state.tables={bank_accounts:[{id:'bank',company_id:'demo',is_active:true,currency:'EUR',current_balance:1000,balance_updated_at:'2026-10-10T00:00:00Z'}],scadenze:[],company_costs:[],prima_nota_entries:[],order_installments:[],cg_cash_flow_manuali:[],warehouse_movements:[],campo_rapportini:[],warehouse_stock:[]};});
describe('operations tenant-scoped read models',()=>{
  it('reads material pages beyond the server cap, while excluding other companies',async()=>{
    state.tables.warehouse_movements=Array.from({length:1001},(_,i)=>({id:String(i),company_id:'demo',order_id:'job',stock_item_id:'cement',quantity:1,movement_type:'scarico',unit_cost:10}));
    state.tables.warehouse_movements.push({id:'other',company_id:'other',order_id:'job',stock_item_id:'cement',quantity:999,movement_type:'scarico',unit_cost:10});
    state.tables.warehouse_stock=[{id:'cement',company_id:'demo',name:'Cemento'}];
    const config=useOrderMaterialUsage('demo','job') as unknown as Options<{rows:{delivered:number}[]}>;
    expect((await config.queryFn({queryKey:config.queryKey})).rows[0].delivered).toBe(1001);
    expect(state.requests.filter(r=>r.table==='warehouse_movements').map(r=>r.from)).toEqual([0,500,1000]);
    // order_items ha solo order_id. Per tutte le fonti con company_id richiediamo lo scope esplicito.
    for (const r of state.requests) {
      expect(r.filters).toContainEqual(r.table === 'order_items' ? ['eq','order_id','job'] : ['eq','company_id','demo']);
    }
    // La merce consegnata in cantiere e gli ordini d'acquisto della stessa commessa; gli ordini annullati non contano.
    const consegne = state.requests.find(r=>r.table==='ddt_consegne');
    expect(consegne?.filters).toEqual(expect.arrayContaining([['eq','order_id','job'],['eq','destinazione','cantiere']]));
    const ordini = state.requests.find(r=>r.table==='purchase_order_items');
    expect(ordini?.filters).toEqual(expect.arrayContaining([['eq','purchase_orders.order_id','job'],['neq','purchase_orders.status','annullato']]));
  });
  it('keeps material cache tenant-specific and disables without tenant',()=>{
    expect((useOrderMaterialUsage('demo','job') as unknown as Options<unknown>).queryKey).toEqual(['order-material-usage','job','demo']);
    expect((useOrderMaterialUsage(null,'job') as unknown as Options<unknown>).enabled).toBe(false);
  });
  it('builds the CdG forecast from the Previsionale dataset of the selected company',async()=>{
    const today=new Date();const day=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
    ledger.load.mockResolvedValue({companyId:'demo',today:day,opening:{cents:100000,source:'banca',updatedAt:null},movements:[],collected:[],issues:[],warnings:[]});
    const config=useCashFlow(new Date().getFullYear()) as unknown as Options<{meta:{company_id:string;saldo_apertura:number}}>;
    expect((await config.queryFn({queryKey:config.queryKey})).meta).toMatchObject({company_id:'demo',saldo_apertura:1000});
    expect(ledger.load).toHaveBeenCalledWith('demo',day);
    expect(state.requests.filter(r=>r.table==='cg_cash_flow_manuali').every(r=>r.filters.some(f=>f[1]==='company_id'&&f[2]==='demo'))).toBe(true);
    expect(config.queryKey.at(-1)).toBe('demo');
  });
  it('does not turn a missing bank balance into a zero cash forecast',async()=>{
    ledger.load.mockResolvedValue({companyId:'demo',today:'',opening:{cents:null,source:'banca',updatedAt:null,warning:'Il saldo di uno o più conti non è disponibile.'},movements:[],collected:[],issues:[],warnings:[]});
    const config=useCashFlow(new Date().getFullYear()) as unknown as Options<unknown>;
    await expect(config.queryFn({queryKey:config.queryKey})).rejects.toThrow(/saldo/);
    ledger.load.mockRejectedValue(new Error('Read failed'));await expect(config.queryFn({queryKey:config.queryKey})).rejects.toThrow('Read failed');
  });
  it('does not request a forecast for a historical year or without company context',()=>{
    expect((useCashFlow(new Date().getFullYear()-1) as unknown as Options<unknown>).enabled).toBe(false);
    state.company=null;expect((useCashFlow(new Date().getFullYear()) as unknown as Options<unknown>).enabled).toBe(false);
  });
});
