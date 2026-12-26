import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@testing-library/react";
import ScomposizioniVoce from "@/pages/azienda/ScomposizioniVoce";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const stato = vi.hoisted(() => ({
  rules: {} as Record<string,{decision:"allow"|"deny"|"inherit";scope:"company"}>,
  pending: false,
  refreshFailed:false,
  rpc: vi.fn(),
  permessi: { canEditOrders: true, canValidateBom: false, canManagePurchasing: false, canViewCosts: true, isAdmin: false },
  fasi: [] as unknown[],
  cambia: vi.fn(),
  quantita: vi.fn(),
  creaOrdini: vi.fn(),
  modificaMultipla: vi.fn(),
  richiediOfferta: vi.fn(),
  tabelle: {} as Record<string, unknown[]>,
  richieste: [] as unknown[],
  proposte: new Map<string, unknown>(),
  applica: vi.fn(),
  aggiorna: vi.fn(),
  allinea: vi.fn(),
  consumi: { rapportini: [] as unknown[], rientrati: new Map<string, number>() },
}));
vi.mock("@/hooks/useConsumiMateriali", () => ({ useConsumiMateriali: () => ({ data: stato.consumi }) }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {
 rpc:(...args:unknown[])=>stato.rpc(...args),
 from:(name:string)=>{const chain={select:()=>chain,eq:()=>chain,order:()=>chain,in:()=>chain,
 then:(resolve:(value:{data:unknown[];error:null})=>unknown)=>Promise.resolve(resolve({data:stato.tabelle[name]??[],error:null}))};return chain;},
} }));
vi.mock("@/contexts/ActionPermissionsContext",()=>({useActionPermissions:()=>({loading:stato.pending,decide:(id:string,legacy:boolean)=>({allowed:(!stato.refreshFailed&&stato.rules[id]?.decision==='allow')||(stato.rules[id]?.decision!=='deny'&&legacy),reason:'legacy'})})}));
vi.mock("@/hooks/usePrezziMateriali", () => ({
  usePrezziProposti: () => ({ proposte: stato.proposte, isLoading: false, isError: false }),
  useApplicaPrezziProposti: () => ({ mutate: stato.applica, isPending: false }),
}));
// La finestra dell'articolo è quella del vecchio elenco: qui si guarda solo cosa le si chiede.
vi.mock("@/components/orders/OrderItemsList", async (importOriginal) => {
  const vero = await importOriginal<typeof import("@/components/orders/OrderItemsList")>();
  return {
    ...vero,
    OrderItemsList: (p: { richiesta: unknown; soloFinestra?: boolean }) => {
      if (p.richiesta) stato.richieste.push(p.richiesta);
      return p.soloFinestra ? <div data-testid="finestra-articolo" /> : null;
    },
  };
});

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "utente" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({...stato.permessi,isLoading:false,solaLettura:false,actionPolicy:{version:1,actions:stato.rules}}) }));
vi.mock("@/hooks/useOperationalSuppliers", () => ({ useOperationalSuppliers: () => ({ suppliers: [{ id: "f1", name: "Elettroforniture Srl", is_active: true }, { id: "f2", name: "Fornitore Alternativo", is_active: true }] }) }));

vi.mock("@/hooks/useMaterialiPerFase", () => {
  const muta = (fn = vi.fn()) => ({ mutate: fn, isPending: false });
  return {
    useMaterialiPerFase: () => ({ fasi: stato.fasi, isLoading: false, isError: false, refetch: vi.fn() }),
    useAzioniMateriali: () => ({
      cambiaStato: muta(stato.cambia), validaFasi: muta(), aggiornaMateriale: muta(stato.quantita), spostaInFase: muta(), assegnaFornitore: muta(),
      richiediOfferta: muta(stato.richiediOfferta), creaOrdini: muta(stato.creaOrdini), elimina: muta(), allineaUnita: muta(stato.allinea), modificaMultipla: muta(stato.modificaMultipla),
    }),
    chiaviMateriali: { commessa: (id: string) => ["materiali-per-fase", id] },
  };
});

import { MaterialiPerFase } from "@/components/orders/materiali/MaterialiPerFase";

const materiale = (id: string, extra: Record<string, unknown> = {}) => ({
  id, order_id: "c1", name: `Materiale ${id}`, description: null as never, quantity: 37, status: "da_ordinare", supplier_id: null as never,
  purchase_price: 2, vat_rate: 22, phase_id: "fase-el", unita_misura: "pz", specifiche: null as never, origine_materiale: "computo",
  quantita_calcolata: 36.4, origini: [{ tipo: "computo", voce_id: "v", codice: "EL.05", descrizione: "Punto presa", quantita_voce: 37, unita_voce: "cad", quantita: 37 }],
  locale: null as never, supplier_rfq_item_id: null as never, stock_item_id: null as never, posizioni: null as never, stato: "da_ordinare", ordinabile: true, avviso: null as never, ...extra,
});


const mount=(node:React.ReactNode)=><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>;
beforeEach(()=>{
 stato.rules={};stato.pending=false;stato.refreshFailed=false;stato.rpc.mockReset();stato.quantita.mockReset();stato.cambia.mockReset();stato.tabelle={};
 stato.permessi={canEditOrders:false,canValidateBom:false,canManagePurchasing:false,canViewCosts:false,isAdmin:false};
 stato.fasi=[{id:'fase-el',nome:'Technical phase',posizione:1,validazione:{stato:'bozza',updated_at:'phase-version'},materiali:[materiale('a',{quantity:2,unita_misura:'m',updated_at:'item-version'})]}];
});
it('renders the actual technical quantity and specifications controls with individual2 and no broad write flag',()=>{
 stato.rules={'can_validate_bom.2':{decision:'allow',scope:'company'}};
 render(mount(<MaterialiPerFase orderId="c1"/>));
 const input=screen.getByLabelText('Specifiche di Materiale a');fireEvent.change(input,{target:{value:'Technical specification'}});fireEvent.blur(input);
 expect(stato.quantita).toHaveBeenCalledWith({id:'a',tecnico:true,version:'item-version',modifica:{specifiche:'Technical specification'}});
 const quantity=screen.getByLabelText(/Quantità di Materiale a/);fireEvent.change(quantity,{target:{value:'3.25'}});fireEvent.blur(quantity);
 expect(stato.quantita).toHaveBeenCalledWith(expect.objectContaining({id:'a',version:'item-version',modifica:{quantity:3.25}}));
 expect(screen.queryByRole('button',{name:'Valida'})).not.toBeInTheDocument();
});
it('hides cached material names after a read denial and displays initial verification without a false denial',()=>{
 stato.rules={'can_validate_bom.1':{decision:'deny',scope:'company'}};
 const view=render(mount(<MaterialiPerFase orderId="c1"/>));expect(screen.queryByText('Materiale a')).not.toBeInTheDocument();
 stato.rules={'can_validate_bom.2':{decision:'allow',scope:'company'}};stato.pending=true;
 view.rerender(mount(<MaterialiPerFase orderId="c1"/>));expect(screen.getByText('Carico gli articoli…')).toBeInTheDocument();expect(screen.queryByText(/Non hai il permesso/)).not.toBeInTheDocument();
});
it('keeps new correction deny effective for an existing office editor',()=>{
 stato.permessi.canEditOrders=true;stato.permessi.canValidateBom=true;stato.rules={'can_validate_bom.2':{decision:'deny',scope:'company'}};
 render(mount(<MaterialiPerFase orderId="c1"/>));expect(screen.queryByLabelText('Quantità di Materiale a')).not.toBeInTheDocument();expect(screen.queryByLabelText('Specifiche di Materiale a')).not.toBeInTheDocument();
});
it('approves an actual library proposal with independent5 through the versioned finite RPC and no general editor',async()=>{
 stato.rules={'can_validate_bom.5':{decision:'allow',scope:'company'}};
 stato.tabelle.scomposizioni_voce=[{id:'proposal',nome:'Native proposed library',codice_prezzario:null as string|null,parole_chiave:[] as string[],attiva:false,origine:'ai',approvata_il:null as string|null,updated_at:'proposal-version',componenti:[] as unknown[]}];
 stato.rpc.mockImplementation(async(name:string)=>name==='authorization_bom_decompositions'?{data:stato.tabelle.scomposizioni_voce,error:null as string|null}:{data:{id:'proposal',stato:null as string|null},error:null as string|null});
 const view=render(mount(<ScomposizioniVoce/>));fireEvent.click(await screen.findByRole('button',{name:'Approva'}));
 await waitFor(()=>expect(stato.rpc).toHaveBeenCalledWith('authorization_bom_command',{_kind:'decomposition',_target:'proposal',_action:'approva',_version:'proposal-version',_payload:{}}));
 expect(screen.queryByRole('button',{name:'Modifica'})).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'Nuova scomposizione'})).not.toBeInTheDocument();
 stato.rules={'can_validate_bom.5':{decision:'deny',scope:'company'}};view.rerender(mount(<ScomposizioniVoce/>));expect(screen.queryByRole('button',{name:'Approva'})).not.toBeInTheDocument();
});

it('keeps the loaded proposal and search draft on a temporary warm failure while pausing approval, and hides data on real source revocation',async()=>{
 stato.rules={'can_validate_bom.5':{decision:'allow',scope:'company'}};
 const proposal={id:'warm-proposal',nome:'Loaded technical proposal',codice_prezzario:null as string|null,parole_chiave:[] as string[],attiva:false,origine:'ai',approvata_il:null as string|null,updated_at:'v1',componenti:[] as unknown[]};
 stato.rpc.mockResolvedValue({data:[proposal],error:null as string|null,status:200});
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}}),frame=()=> <QueryClientProvider client={client}><MemoryRouter><ScomposizioniVoce/></MemoryRouter></QueryClientProvider>;
 const view=render(frame());await screen.findByText('Loaded technical proposal');
 const search=screen.getByPlaceholderText('Cerca per nome, codice, parola');fireEvent.change(search,{target:{value:'Loaded'}});
 stato.refreshFailed=true;view.rerender(frame());expect(screen.getByRole('button',{name:'Approva'})).toBeDisabled();
 stato.rpc.mockResolvedValue({data:null as unknown[]|null,error:{message:'Temporary database timeout',code:'57014'},status:503});
 await client.invalidateQueries({queryKey:['scomposizioni']});
 expect(screen.getByText('Loaded technical proposal')).toBeInTheDocument();expect(search).toHaveValue('Loaded');expect(screen.queryByRole('alert')).not.toBeInTheDocument();
 stato.rpc.mockResolvedValue({data:null as unknown[]|null,error:{message:'Source authority revoked',code:'42501'},status:403});
 await client.invalidateQueries({queryKey:['scomposizioni']});
 await waitFor(()=>expect(screen.queryByText('Loaded technical proposal')).not.toBeInTheDocument());expect(screen.getByRole('alert')).toHaveTextContent('Source authority revoked');
});
