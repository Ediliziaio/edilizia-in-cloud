import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ImpiantoInstallatoReale, VerbaleInstallatoReale } from "@/lib/planimetrie/installatoReale";
import { SelettoreInstallatoReale } from "@/components/planimetrie/editor/SelettoreInstallatoReale";
const m=vi.hoisted(()=>({company:"a",canView:true,impianti:vi.fn(),verbali:vi.fn()}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:m.company},user:{id:"u"}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewManutenzione:m.canView,canViewTickets:true,onlyAssignedWork:false})}));
vi.mock("@/lib/planimetrie/installatoReale",async importOriginal=>({...await importOriginal<typeof import("@/lib/planimetrie/installatoReale")>(),cercaImpiantiInstallati:m.impianti,verbaliImpiantoInstallato:m.verbali}));
const value={elementoId:"e",versioneModello:"3",matricola:"M",garanzia:"",verbale:"Rapporto",asBuilt:"tavola",impiantoId:"i",verbaleId:"v"};
const impianto:ImpiantoInstallatoReale={id:"i",company_id:"a",codice:"IMP1",tipo_impianto:"caldaia",marca:null,modello:null,matricola:"M",garanzia_scadenza:null,attivo:true};
const rapporto:VerbaleInstallatoReale={id:"v",company_id:"a",impianto_id:"i",ticket_id:"ticket",numero:3,data_intervento:"2026-11-29",stato_chiusura:null,firmato_tecnico_at:null};
const onVerifica=vi.fn();
function vista(){return <QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><SelettoreInstallatoReale value={value} onChange={()=>{}} elementi={[]} onVerificaArchivio={onVerifica}/></QueryClientProvider>;}
beforeEach(()=>{m.company="a";m.canView=true;m.impianti.mockReset().mockResolvedValue([impianto]);m.verbali.mockReset().mockResolvedValue([rapporto]);onVerifica.mockReset();});
afterEach(cleanup);
it("non legge l'archivio senza il permesso e non conferma UUID salvati",()=>{
  m.canView=false;render(vista());expect(screen.getByText(/richiede il permesso Manutenzione/)).toBeVisible();expect(m.impianti).not.toHaveBeenCalled();expect(m.verbali).not.toHaveBeenCalled();expect(onVerifica).toHaveBeenLastCalledWith(expect.objectContaining({stato:"non_disponibile"}));
});
it("conferma soltanto la correlazione impianto-rapportino riscontrata e offre link nativi",async()=>{
  render(vista());await waitFor(()=>expect(onVerifica).toHaveBeenLastCalledWith({impiantoId:"i",verbaleId:"v",stato:"verificato"}));
  expect(screen.getByRole("link",{name:"Apri scheda impianto"})).toHaveAttribute("href","/azienda/manutenzione/impianto/i");
  expect(screen.getByRole("link",{name:"Apri intervento del rapportino"})).toHaveAttribute("href","/azienda/assistenza/ticket");
  expect(screen.getByRole("option",{name:/Rapportino 3/})).toHaveTextContent("firma non registrata");
});
it("un record di un'altra azienda non produce link o conferme anche con gli stessi UUID",async()=>{
  m.company="b";render(vista());await waitFor(()=>expect(screen.getByText(/non è disponibile nell'azienda corrente/)).toBeVisible());
  expect(screen.queryByRole("link",{name:"Apri scheda impianto"})).not.toBeInTheDocument();expect(m.verbali).not.toHaveBeenCalled();expect(onVerifica).not.toHaveBeenCalledWith(expect.objectContaining({stato:"verificato"}));
});

it("scarta risposte pendenti della vecchia azienda dopo il cambio dell'azienda corrente", async () => {
  let termina!: (impianti: typeof impianto[]) => void;
  const pendente = new Promise<typeof impianto[]>(resolve => { termina = resolve; });
  m.impianti.mockImplementation(async (ambito: { aziendaId: string }) => ambito.aziendaId === "a" ? await pendente : []);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = () => <QueryClientProvider client={client}><SelettoreInstallatoReale value={value} onChange={() => {}} elementi={[]} onVerificaArchivio={onVerifica}/></QueryClientProvider>;
  const r = render(ui());
  m.company = "b"; r.rerender(ui());
  await waitFor(() => expect(onVerifica).toHaveBeenLastCalledWith(expect.objectContaining({ stato: "non_disponibile" })));
  termina([impianto]);
  await waitFor(() => expect(client.getQueryState(["planimetrie-impianto-installato", "a", undefined, "i"])?.status).toBe("success"));
  expect(screen.queryByRole("link", { name: "Apri scheda impianto" })).not.toBeInTheDocument();
  expect(onVerifica).not.toHaveBeenCalledWith(expect.objectContaining({ stato: "verificato" }));
  expect(m.verbali).not.toHaveBeenCalled();
});

it("revoca il riscontro precedente quando cambia impianto e il vecchio rapportino non è correlato", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let scelto = { ...value };
  m.impianti.mockImplementation(async (_ambito: unknown, _ricerca: string, id?: string) => id === "j" ? [{ ...impianto, id: "j" }] : [impianto]);
  m.verbali.mockImplementation(async (_ambito: unknown, id: string) => id === "i" ? [rapporto] : []);
  const ui = () => <QueryClientProvider client={client}><SelettoreInstallatoReale value={scelto} onChange={() => {}} elementi={[]} onVerificaArchivio={onVerifica}/></QueryClientProvider>;
  const r = render(ui());
  await waitFor(() => expect(onVerifica).toHaveBeenLastCalledWith(expect.objectContaining({ impiantoId: "i", stato: "verificato" })));
  onVerifica.mockClear(); scelto = { ...value, impiantoId: "j" }; r.rerender(ui());
  await waitFor(() => expect(onVerifica).toHaveBeenLastCalledWith({ impiantoId: "j", verbaleId: "v", stato: "non_disponibile" }));
  expect(onVerifica).not.toHaveBeenCalledWith(expect.objectContaining({ impiantoId: "j", stato: "verificato" }));
  expect(screen.queryByRole("link", { name: "Apri intervento del rapportino" })).not.toBeInTheDocument();
});
