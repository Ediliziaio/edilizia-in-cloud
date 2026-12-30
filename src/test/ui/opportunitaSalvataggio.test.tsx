import "@testing-library/jest-dom/vitest";
import {vi,it,expect,afterEach} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {OpportunityDetailDialog} from '@/components/opportunities/OpportunityDetailDialog';
const x=vi.hoisted(()=>({nota:vi.fn(),chiamate:[] as Record<string,unknown>[],note:[] as Record<string,unknown>[],condivisi:vi.fn(),attivita:0,rpc:vi.fn(),centralino:false,close:vi.fn(),write:vi.fn(),opp:vi.fn(),other:vi.fn(),success:vi.fn(),tags:vi.fn(),cf:vi.fn(),edit:true}));
vi.mock('sonner',()=>({toast:{info:vi.fn(),success:x.success,error:vi.fn()}}));
vi.mock('react-router-dom',()=>({useNavigate:()=>vi.fn()}));
vi.mock('@/hooks/useMarketingRoutePrefix',()=>({useMarketingRoutePrefix:()=>'/azienda/marketing'}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:{id:'u'},effectiveCompany:{id:'a'}})}));
vi.mock('@/hooks/useIsPlatformCrm',()=>({useIsPlatformCrm:()=>false}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({isAdmin:true,canEditMarketingContacts:x.edit,canEditMarketingOpportunities:x.edit})}));
vi.mock('@/hooks/useFeatureFlags',()=>({useFeatureFlags:()=>({isFeatureEnabled:()=>false})}));
vi.mock('@/hooks/useLossReasons',()=>({useLossReasons:()=>({motivi:[] as unknown[]})}));
vi.mock('@/components/telephony/SoftphoneProvider',()=>({useSoftphoneOptional:()=>({status:"idle",startCall:vi.fn()})}));
vi.mock('@/hooks/useSalesOS',()=>({useUpdateOpportunityMutation:()=>({mutate:x.other})}));
vi.mock('@tanstack/react-query',()=>({useQuery:({queryKey}:{queryKey:string[]})=>queryKey[0]==='opp-telefonate'?{data:{storico:x.chiamate}}:queryKey[0]==='opp-telefono'?{data:x.centralino}:queryKey[0]==='opportunita-catena'?{data:{preventivoAccettato:{quote_number:'P1'}}}:{},useQueryClient:()=>({invalidateQueries:vi.fn()})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:x.rpc,from:()=>({upsert:x.condivisi,select:()=>({eq:()=>({eq:()=>({neq:async()=>({count:x.attivita})})})}),update:(d:unknown)=>{x.tags(d);return {eq:()=>({eq:()=>Promise.resolve({})})}}})}}));
vi.mock('@/hooks/useTagSync',()=>({syncTagsToContact:vi.fn(),removeTagFromContact:vi.fn()}));
vi.mock('@/hooks/useOpportunitiesData',()=>({
 useUpdateOpportunity:()=>({mutateAsync:x.opp}),useDeleteOpportunity:()=>({}),useCompanyStaff:()=>({data:[{id:"u",name:"Elisa Villa"}]}),useCompanySalespeople:()=>({}),useCompanyCallCenterUsers:()=>({}),useOpportunityNotes:()=>({data:x.note}),useAddOpportunityNote:()=>({mutateAsync:x.nota}),usePipelines:()=>({})
}));
vi.mock('@/hooks/useOpportunityDetailData',()=>({
 useOpportunityCustomFields:()=>({data:[{id:'zona',field_type:'checkbox',name:'Accesso camion'}]}),useContactCustomFields:()=>({data:["a","b"].map(company_id=>({company_id,id:company_id,object_type:"contact",field_type:"text",name:"Settore "+company_id}))}),useContactFieldValues:()=>({data:[{field_id:"a",value:"Milano Nord"},{field_id:"b",value:"Dati altra azienda"}]}),useOpportunityFieldValues:()=>({}),useUpdateContact:()=>({mutateAsync:x.write}),useUpsertContactFieldValues:()=>({}),useUpsertOpportunityFieldValues:()=>({mutateAsync:x.cf})
}));
const record={id:'o',company_id:'a',name:'Tetto',status:'open',contact_id:'c',pipeline_id:'p',stage_id:'s',value:1000,marketing_contacts:{id:'c',first_name:'Mario',phone:'3331234567',email:'m@example.test'}};
function popup(o=record){return <OpportunityDetailDialog opportunity={o} open onOpenChange={x.close} stages={[{id:'s',name:'Nuovo'},{id:'v',name:'Vinta',auto_status:'won'}]}/>;}
afterEach(()=>{cleanup();vi.clearAllMocks();x.note=[];x.chiamate=[];x.attivita=0;x.edit=true;x.centralino=false});
vi.mock('@/components/opportunities/ServizioAedixFields',()=>({ServizioAedixFields:():null=>null}));
vi.mock('@/components/opportunities/ConvertiClienteServizioDialog',()=>({ConvertiClienteServizioDialog:():null=>null}));
vi.mock('@/components/marketing/preventivi/NewPreventivoMenu',()=>({NewPreventivoMenu:():null=>null}));
vi.mock('@/components/shared/CampoIndirizzo',()=>({CampoIndirizzo:():null=>null}));
vi.mock('@/components/marketing/TagSelector',()=>({TagSelector:():null=>null}));
vi.mock('@/components/opportunities/MotivoPerditaSelect',()=>({MotivoPerditaSelect:({onChange}:{onChange:(value:string)=>void})=><button onClick={()=>onChange("prezzo")}>Prezzo alto</button>}));
vi.mock('@/components/tasks/LinkedTasks',()=>({LinkedTasks:():null=>null}));
vi.mock('@/components/render/LinkedRendersList',()=>({LinkedRendersList:():null=>null}));
vi.mock('@/components/marketing/MarketingDocumentsPanel',()=>({MarketingDocumentsPanel:():null=>null}));
vi.mock('@/components/opportunities/OpportunityAppointmentTab',()=>({OpportunityAppointmentTab:():null=>null}));
vi.mock('@/components/opportunities/OpportunityQuotesTab',()=>({OpportunityQuotesTab:({onValore}:{onValore?:(v:number)=>void})=><button onClick={()=>onValore?.(188.1)}>Preventivo salvato</button>}));
vi.mock('@/components/sopralluoghi/SopralluoghiVendita',()=>({SopralluoghiVendita:():null=>null}));
vi.mock('@/components/contacts/ContactActivityRegister',()=>({ContactActivityRegister:():null=>null}));
vi.mock('@/components/marketing/LogCallButton',()=>({LogCallButton:():null=>null}));
vi.mock('@/components/marketing/NotaModificabile',()=>({NotaModificabile:({nota}:{nota:{content:string}})=><p>{nota.content}</p>}));
vi.mock('@/components/opportunities/OpportunityPrintSheet',()=>({OpportunityPrintSheet:():null=>null}));
vi.mock('@/components/contacts/QuickContactSendDialog',()=>({QuickContactSendDialog:():null=>null}));
const salva=()=>fireEvent.click(screen.getByRole("button",{name:"Aggiorna"}));
it("attende il contatto, blocca il doppio clic e mantiene la bozza se fallisce",async()=>{
 let interrompi!: (e:Error)=>void;
 x.write.mockImplementationOnce(()=>new Promise((_,reject)=>{interrompi=reject}));
 render(popup());
 fireEvent.change(screen.getByDisplayValue("3331234567"),{target:{value:"3337654321"}});
 salva();salva();
 fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
 expect(x.write).toHaveBeenCalledOnce();
 expect(x.write.mock.calls[0][0]).toEqual({id:"c",phone:"3337654321"});
 expect(x.close).not.toHaveBeenCalled();
 interrompi(new Error("offline"));
 expect(await screen.findByRole("alert")).toHaveTextContent("offline");
 expect(x.success).not.toHaveBeenCalled();
 expect(screen.getByDisplayValue("3337654321")).toBeTruthy();
 salva();
 await waitFor(()=>expect(x.close).toHaveBeenCalledOnce());
});
it("un preventivo salvato da qui aggiorna il valore, e la stima di prima si può rimettere",async()=>{
 render(popup());
 const apri=(nome:RegExp)=>fireEvent.mouseDown(screen.getAllByRole("tab",{name:nome})[0],{button:0});
 const vai=(nome:RegExp)=>{const b=screen.queryAllByRole("tab",{name:nome});if(b.length)apri(nome);else fireEvent.click(screen.getAllByRole("button",{name:nome})[0]);};
 vai(/^Preventivi/);
 fireEvent.click(await screen.findByRole("button",{name:"Preventivo salvato"}));
 vai(/^Dettagli dell'opportunità/);
 const valore=document.getElementById("valore-opportunita") as HTMLInputElement;
 expect(valore).toHaveValue(188.1);
 fireEvent.change(valore,{target:{value:"1000"}});
 salva();
 await waitFor(()=>expect(x.opp).toHaveBeenCalledOnce());
 expect(x.opp.mock.calls[0][0]).toMatchObject({value:1000,baseAttesa:{value:188.1}});
});
it("Annulla non salva la probabilità al blur",()=>{
 render(popup());
 const prob=screen.getByPlaceholderText("Auto da stage");
 fireEvent.change(prob,{target:{value:"80"}});fireEvent.blur(prob);
 fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
 expect(x.other).not.toHaveBeenCalled();expect(x.opp).not.toHaveBeenCalled();
});
it("il refresh dello stesso record non cancella la modifica",()=>{
 const r=render(popup());
 fireEvent.change(screen.getByDisplayValue("Tetto"),{target:{value:"Tetto nuovo"}});
 r.rerender(popup({...record}));
 expect(screen.getByDisplayValue("Tetto nuovo")).toBeTruthy();
});
it("aprire la scheda non scrive i tag",()=>{
 render(popup({...record,marketing_contacts:{...record.marketing_contacts,tags:["sopralluogo"]}} as typeof record));
 expect(x.tags).not.toHaveBeenCalled();
});
it("checkbox visibile su mobile e mancato salvataggio dei campi",async()=>{
 x.cf.mockRejectedValueOnce(new Error("campo negato"));
 render(popup());
 const input=screen.getByRole("checkbox",{name:"Accesso camion"});
 expect(input.closest('[class~="max-sm:hidden"]')).toBeNull();
 fireEvent.click(input);salva();
 expect(await screen.findByRole("alert")).toHaveTextContent("campo negato");
 expect(x.close).not.toHaveBeenCalled();
 expect(x.cf).toHaveBeenCalledWith([{opportunity_id:"o",field_id:"zona",value:"true"}]);
});
it("utente senza modifica non può digitare telefono, data, valore o nome",()=>{
 x.edit=false;render(popup());
 for(const v of ["3331234567","Tetto"]) expect(screen.getByDisplayValue(v)).toBeDisabled();
 expect(document.querySelector("input[type=date]")).toBeDisabled();
 expect(screen.getByRole("button",{name:"Aggiorna"})).toBeDisabled();
});
it("la vittoria aggiorna stato e fase in una sola richiesta",async()=>{
 render(popup());
 fireEvent.click(screen.getByRole("button",{name:"Segna come vinta"}));
 expect(x.other).not.toHaveBeenCalled();
 salva();
 await waitFor(()=>expect(x.close).toHaveBeenCalledOnce());
 expect(x.opp).toHaveBeenCalledOnce();
 expect(x.opp.mock.calls[0][0]).toMatchObject({status:"won",stage_id:"v",statoAtteso:"open",faseAttesa:"s"});
});

it.each(["lost","abandoned"])("confermare il motivo riprende il salvataggio per %s", async status=>{
 render(popup({...record,status}));
 salva();
 fireEvent.click(await screen.findByRole("button",{name:"Prezzo alto"}));
 expect(x.opp).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Conferma perdita"}));
 await waitFor(()=>expect(x.close).toHaveBeenCalledOnce());
 expect(x.opp).toHaveBeenCalledOnce();
 expect(x.opp.mock.calls[0][0]).toMatchObject({lost_reason_category:"prezzo",statoAtteso:status});
});
it("invia solo il nome corretto e senza spazi, anche se il telefono è cambiato sul server", async ()=>{
 const scheda=render(popup());
 fireEvent.change(screen.getByDisplayValue("Mario"),{target:{value:"  Marco  "}});
 scheda.rerender(popup({...record,marketing_contacts:{...record.marketing_contacts,phone:"3334567890"}}));
 salva();
 await waitFor(()=>expect(x.close).toHaveBeenCalledOnce());
 expect(x.write).toHaveBeenCalledExactlyOnceWith({id:"c",first_name:"Marco"});
});
it("il provider da solo non abilita la telefonata e non apre tel:",()=>{
 render(popup());
 expect(screen.queryByRole("button",{name:"Chiama"})).toBeNull();
 expect(document.querySelector('a[href^="tel:"]')).toBeNull();
 expect(screen.getAllByRole("button",{name:"Registra chiamata"}).length).toBeGreaterThan(0);
});
it("il numero aziendale verificato abilita Chiama",()=>{
 x.centralino=true;render(popup());
 expect(screen.getAllByRole("button",{name:"Chiama"})[0]).toBeEnabled();
});
it("avverte se si chiude una bozza e consente di riprendere",()=>{
 render(popup());
 fireEvent.change(screen.getByDisplayValue("Tetto"),{target:{value:"Tetto nuovo"}});
 fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
 expect(x.close).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Continua a modificare"}));
 expect(screen.getByDisplayValue("Tetto nuovo")).toBeTruthy();
});
it("un errore non cancella la telefonata e il nuovo richiamo resta dopo Aggiorna",async()=>{
 render(popup());
 fireEvent.click(screen.getByRole("button",{name:"Registra esito"}));
 fireEvent.change(screen.getByLabelText("Appunto"),{target:{value:"Rivedere misure"}});
 fireEvent.click(screen.getByRole("button",{name:"Da richiamare"}));
 fireEvent.click(screen.getByRole("button",{name:"+60 min"}));
 x.rpc.mockResolvedValueOnce({error:{message:"offline"}}).mockResolvedValueOnce({data:"Richiamare (tel) · 11:30 · Elisa Villa"});
 fireEvent.click(screen.getByRole("button",{name:"Salva chiamata"}));
 expect(await screen.findByRole("alert")).toHaveTextContent("Salvataggio non confermato");
 fireEvent.click(screen.getByRole("button",{name:"Salva chiamata"}));
 await waitFor(()=>expect(screen.getByRole("button",{name:"Sposta"})).toBeEnabled());
 expect(x.rpc.mock.calls[0][1].p_request).toEqual(x.rpc.mock.calls[1][1].p_request);
 expect(x.rpc.mock.calls[0][1]).toMatchObject({p_notes:"Rivedere misure",p_owner:"u",p_outcome:"callback",p_contact:"c",p_opp:"o",p_company:"a"});
 fireEvent.change(screen.getByDisplayValue("Tetto"),{target:{value:"Modificato"}});
 salva();
 await waitFor(()=>expect(x.close).toHaveBeenCalledOnce());
 expect(x.opp.mock.calls[0][0]).not.toHaveProperty("next_action");
});
it("città e provincia sono nel riepilogo, cambiando provincia aggiorna la regione",async()=>{
 render(popup());
 const citta=screen.getByLabelText("Città");
 expect(citta.closest("details")).toBeNull();
 fireEvent.change(citta,{target:{value:"Roma"}});
 fireEvent.change(screen.getByLabelText("Provincia"),{target:{value:"rm"}});
 expect(screen.getByLabelText("Regione")).toHaveTextContent("Lazio");
 salva();
 await waitFor(()=>expect(x.write).toHaveBeenCalledWith({id:"c",city:"Roma",province:"RM",region:"Lazio"}));
});

it("avverte prima della chiusura con attività aperte",async()=>{
 x.attivita=2;
 render(popup());
 fireEvent.click(screen.getByRole("button",{name:"Segna come vinta"}));
 salva();
 const conferma=await screen.findByRole("button",{name:"Chiudi comunque"});
 expect(x.opp).not.toHaveBeenCalled();
 fireEvent.click(conferma);
 await waitFor(()=>expect(x.opp).toHaveBeenCalledOnce());
});

it("la bozza volontaria resta legata alla singola opportunità",()=>{
 const a=render(popup());
 fireEvent.change(screen.getByDisplayValue("Tetto"),{target:{value:"Tetto verde"}});
 fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
 fireEvent.click(screen.getByRole("button",{name:"Conserva bozza ed esci"}));
 a.unmount();
 const b=render(popup({...record,id:"altra"}));
 expect(screen.queryByText("Ripristina")).toBeNull();
 b.unmount();
 render(popup());
 fireEvent.click(screen.getByRole("button",{name:"Ripristina"}));
 expect(screen.getByDisplayValue("Tetto verde")).toBeTruthy();
 expect(x.opp).not.toHaveBeenCalled();
 sessionStorage.clear();
});

it("separa anagrafica, opportunità e azienda e salva solo il campo modificato",async()=>{
 x.condivisi.mockReturnValueOnce({select:async()=>({data:[{field_id:"a"}]})});
 render(popup());
 expect(screen.queryByDisplayValue("Dati altra azienda")).toBeNull();
 fireEvent.change(screen.getByDisplayValue("Milano Nord"),{target:{value:"Milano Sud"}});
 salva();
 await waitFor(()=>expect(x.close).toHaveBeenCalledOnce());
 expect(x.condivisi).toHaveBeenCalledWith([{contact_id:"c",field_id:"a",value:"Milano Sud"}],{onConflict:"contact_id,field_id"});
 expect(x.cf).not.toHaveBeenCalled();
});

it("un aggiornamento dal registro mantiene la versione originale e la modifica in corso",async()=>{
 const iniziale={...record,updated_at:"v1"};
 const vista=render(popup(iniziale));
 fireEvent.click(screen.getByRole("button",{name:"Segna come vinta"}));
 vista.rerender(popup({...iniziale,updated_at:"v2"} as typeof iniziale));
 salva();
 await waitFor(()=>expect(x.opp).toHaveBeenCalledOnce());
 expect(x.opp.mock.calls[0][0]).toMatchObject({
   aggiornamentoAtteso:"v1",baseAttesa:{updated_at:"v1",stage_id:"s"},stage_id:"v",status:"won"
 });
});

it("Appunti segue Riepilogo e condivide la bozza laterale senza duplicare l'invio",async()=>{
 render(popup());
 const tab=screen.getByRole("button",{name:"Appunti"});
 expect(tab.previousElementSibling).toHaveAttribute("aria-current","page");
 const campo=screen.getByLabelText("Nuovo appunto");
 fireEvent.change(campo,{target:{value:"  Inviare scheda  "}});
 fireEvent.click(tab);
 expect(screen.getByLabelText("Nuovo appunto")).toHaveValue("  Inviare scheda  ");
 fireEvent.click(screen.getByRole("button",{name:"Dettagli dell'opportunità"}));
 const laterale=screen.getByLabelText("Nuovo appunto");
 fireEvent.keyDown(laterale,{key:"Enter",metaKey:true});
 fireEvent.keyDown(laterale,{key:"Enter",ctrlKey:true});
 await waitFor(()=>expect(laterale).toHaveValue(""));
 expect(x.nota).toHaveBeenCalledOnce();
 expect(x.nota).toHaveBeenCalledWith({opportunityId:"o",contactId:"c",content:"Inviare scheda"});
 expect(x.close).not.toHaveBeenCalled();
 expect(x.opp).not.toHaveBeenCalled();
});

it("conserva il testo dopo un errore e apre il richiamo solo ad appunto salvato",async()=>{
 x.nota.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
 render(popup());
 const campo=screen.getByLabelText("Nuovo appunto");
 fireEvent.change(campo,{target:{value:"Contattare il cliente"}});
 const pulsante=screen.getByRole("button",{name:"Salva e pianifica richiamo"});
 fireEvent.click(pulsante);
 await waitFor(()=>expect(x.nota).toHaveBeenCalledOnce());
 expect(campo).toHaveValue("Contattare il cliente");
 expect(screen.queryByText("Salva richiamo")).toBeNull();
 fireEvent.click(pulsante);
 await screen.findByText("Salva richiamo");
 fireEvent.click(screen.getByRole("button",{name:"+60 min"}));
 x.rpc.mockResolvedValueOnce({data:"Richiamare (tel) · 11:30 · Elisa Villa"});
 fireEvent.click(screen.getByRole("button",{name:"Salva richiamo"}));
 await waitFor(()=>expect(screen.getByRole("button",{name:"Sposta"})).toBeEnabled());
 expect(x.rpc.mock.calls[0][1]).toMatchObject({p_outcome:"schedule",p_owner:"u",p_contact:"c",p_opp:"o",p_notes:""});
 expect(campo).toHaveValue("");
});

it("cerca per autore e testo rispettando il filtro per opportunità",()=>{
 x.note=[
  {id:"1",content:"Offerta inviata",opportunity_id:"o",profiles:{first_name:"Elisa"}},
  {id:"2",content:"Consegna martedì",opportunity_id:null},
  {id:"3",content:"Offerta precedente",opportunity_id:"altra"}
 ].map(n=>({...n,created_at:"2026-12-14T08:30:00Z"}));
 render(popup());
 fireEvent.click(screen.getByRole("button",{name:"Appunti (3)"}));
 const filtro=screen.getByLabelText("Cerca negli appunti");
 fireEvent.change(filtro,{target:{value:"ELISA"}});
 expect(screen.getByText("Offerta inviata")).toBeVisible();
 expect(screen.queryByText("Consegna martedì")).toBeNull();
 fireEvent.change(filtro,{target:{value:"offerta"}});
 expect(screen.queryByText("Offerta precedente")).toBeNull();
 fireEvent.click(screen.getByText("Mostra anche gli appunti delle altre opportunità"));
 expect(screen.getByText("Offerta precedente")).toBeVisible();
});

it("in sola lettura non permette l'inserimento dalla barra o dalla scheda",()=>{
 x.edit=false;
 render(popup());
 expect(screen.queryByLabelText("Nuovo appunto")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Appunti"}));
 expect(screen.getByText("Appunti in sola lettura")).toBeVisible();
 expect(screen.queryByLabelText("Nuovo appunto")).toBeNull();
});

it("mantiene l’esito reale quando si programma un altro tentativo",async()=>{
 render(popup());
 fireEvent.click(screen.getByRole("button",{name:"Registra esito"}));
 fireEvent.click(screen.getByRole("button",{name:"Non risponde"}));
 fireEvent.click(screen.getByLabelText("Pianifica anche un richiamo"));
 fireEvent.click(screen.getByRole("button",{name:"+3 giorni"}));
 fireEvent.change(screen.getByLabelText("Preavviso incaricato"),{target:{value:"30"}});
 x.rpc.mockResolvedValueOnce({data:"Richiamare (tel) · 10:00 · Elisa Villa"});
 fireEvent.click(screen.getByRole("button",{name:"Salva chiamata e richiamo"}));
 await waitFor(()=>expect(x.rpc).toHaveBeenCalledOnce());
 expect(x.rpc.mock.calls[0][1]).toMatchObject({p_outcome:"no_answer",p_time:"10:00",p_owner:"u",p_minutes:30});
});

it("mostra gli esiti anche senza testo e conserva una sola copia della nota corretta",()=>{
 const base={started_at:"2026-12-14T08:30:00Z",user_id:"u",commercial_opportunity_id:"o",outcome:"no_answer",notes:null as string | null};
 x.chiamate=[
  {...base,id:"1"},
  {...base,id:"2",outcome:"answered",notes:"Prima versione"},
  {...base,id:"3",commercial_opportunity_id:null,notes:"Provare domani"},
  {...base,id:"4",commercial_opportunity_id:"altra",notes:"Altra trattativa"}
 ];
 x.note=[{id:"2",content:"Versione corretta",opportunity_id:"o",callback_source:"chiamata",created_at:base.started_at}];
 render(popup());
 fireEvent.click(screen.getByRole("button",{name:"Appunti (4)"}));
 fireEvent.change(screen.getByLabelText("Filtra appunti"),{target:{value:"chiamata"}});
 expect(screen.getByText("Non ha risposto")).toBeVisible();
 expect(screen.getByText(/Provare domani/)).toBeVisible();
 expect(screen.getByText("Versione corretta")).toBeVisible();
 expect(screen.queryByText(/Prima versione|Altra trattativa/)).toBeNull();
 fireEvent.change(screen.getByLabelText("Cerca negli appunti"),{target:{value:"Elisa Villa"}});
 expect(screen.getByText("Non ha risposto")).toBeVisible();
 expect(screen.queryByText("Versione corretta")).toBeNull();
});
