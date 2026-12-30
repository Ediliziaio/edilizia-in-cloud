import {expect, it,vi} from "vitest";
import {act,render,fireEvent,screen,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {EditorConSalvataggio} from "@/components/planimetrie/editor/EditorConSalvataggio";
import {nuovaPlanimetria,type Planimetria} from "../../../shared/planimetrie/modello";
const mock=vi.hoisted(()=>({avvisa:()=>{},leggi:vi.fn(),salva:vi.fn(),errore:vi.fn()}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({solaLettura:false})}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"u"},effectiveCompany:{id:"c"}})}));
vi.mock("@/components/planimetrie/editor/useVersioneRemota",()=>({useVersioneRemota:(_a:unknown,_b:unknown,_c:unknown,_d:unknown,f:()=>void)=>{mock.avvisa=f;}}));
vi.mock("@/lib/planimetrie/archivio",async originale=>({...await originale<typeof import("@/lib/planimetrie/archivio")>(),caricaPlanimetria:mock.leggi,salvaNuovaVersione:mock.salva}));
vi.mock("@/lib/planimetrie/effettoPrezzo",()=>({useRigheCollegate:()=>({})}));
vi.mock("@/components/planimetrie/editor/TotaleLavori",()=>({TotaleLavori:():null=>null}));
vi.mock("@/components/planimetrie/CommentiPianta",()=>({CommentiPianta:():null=>null}));
vi.mock("sonner",()=>({toast:{error:mock.errore,success:vi.fn(),info:vi.fn()}}));
vi.mock("@/components/planimetrie/editor/EditorPlanimetria",async()=>{
 const {useEffect}=await import("react");
 return {default:function Disegno({piantaIniziale:d,onChange}:{piantaIniziale:Planimetria;onChange:(d:Planimetria)=>void}){
   useEffect(()=>onChange(d),[d,onChange]);
   return <button onClick={()=>{const l=structuredClone(d);l.livelli[0].fatto.testi.push({id:"l",testo:"locale",posizione:{x:1,y:1}});onChange(l);}}>Modifica locale</button>;
 }};
});
it("integra il disegno remoto prima di salvare su una versione nuova",async()=>{
 const base=nuovaPlanimetria("Casa");
 const remoto=structuredClone(base);
 remoto.livelli[0].fatto.testi.push({id:"r",testo:"remoto",posizione:{x:2,y:2}});
 mock.leggi.mockResolvedValue({riga:{company_id:"c"},versione:{numero:2,documento:remoto}});
 mock.salva.mockResolvedValue(3);
 render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><EditorConSalvataggio companyId="c" titoloPagina="Casa" planimetriaId="p" versioneAttesa={1} iniziale={base}/></QueryClientProvider></MemoryRouter>);
 fireEvent.click(screen.getByText("Modifica simultanea"));
 fireEvent.click(screen.getByText("Modifica locale"));
 act(()=>mock.avvisa());
 await waitFor(()=>expect(mock.salva).toHaveBeenCalledTimes(1),{timeout:15000});
 expect(mock.salva.mock.calls[0][0].versioneAttesa).toBe(2);
 expect(mock.salva.mock.calls[0][0].documento.livelli[0].fatto.testi.map((t:{id:string})=>t.id)).toEqual(["r","l"]);
 expect(mock.errore).not.toHaveBeenCalled();
},25000);
