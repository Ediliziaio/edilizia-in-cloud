import { render,screen,fireEvent,cleanup,within } from "@testing-library/react";
import { afterEach,beforeEach,it,expect,vi } from "vitest";
import { configurazioneProgrammazioneValida, eventiProgrammazioneDefault, type ConfigurazioneProgrammazione } from "@/hooks/useProgrammazioneImpostazioni";
import { ImpostazioniProgrammazione } from "@/components/programmazione/ImpostazioniProgrammazione";
const h=vi.hoisted(()=>({hook:vi.fn(),salva:vi.fn(),preferenze:vi.fn(),simula:vi.fn(),simulaEventi:vi.fn(),rpc:vi.fn(),company:"azienda-A"}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:h.rpc}}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>h.company}));
vi.mock("@/hooks/useProgrammazioneImpostazioni",async original=>({...await original<typeof import("@/hooks/useProgrammazioneImpostazioni")>(),useProgrammazioneImpostazioni:()=>h.hook()}));
vi.mock("sonner",()=>({toast:{error:vi.fn(),success:vi.fn()}}));
const config:ConfigurazioneProgrammazione={eventi:eventiProgrammazioneDefault(),eventi_disponibili:false,versione:0,modificabile:true,ruoli:[{id:"operaio",nome:"Operaio",base:"operaio",attivo:true}],promemoria:{modalita:"simulazione",attivo:false,ora:"17:30",giorni:[1,2,3,4,5],canali:["in_app"],tipo:"domani",email_connessione:null,whatsapp_numero:null},preferenze:{canali:["in_app"]},connettori:[{id:"in_app",disponibile:true,motivo:null,opzioni:[]},{id:"email",disponibile:false,motivo:"Collega una casella",opzioni:[]}]};
beforeEach(()=>{vi.clearAllMocks();h.company="azienda-A";h.hook.mockReturnValue({query:{data:config,isLoading:false,isError:false},salva:{mutate:h.salva},preferenze:{mutate:h.preferenze},simula:{mutate:h.simula}});});afterEach(cleanup);
it("risposta incompleta o canali sconosciuti vengono rifiutati prima del rendering",()=>{expect(configurazioneProgrammazioneValida(config)).toBe(true);expect(configurazioneProgrammazioneValida({versione:1})).toBe(false);expect(configurazioneProgrammazioneValida({...config,ruoli:[{id:"x",nome:"Ruolo"}]})).toBe(false);expect(configurazioneProgrammazioneValida({...config,promemoria:{...config.promemoria,canali:["arbitrario"]}})).toBe(false);});
it("impostazioni mostrano connettori indisponibili disabilitati e simulano senza invio",()=>{render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));expect(screen.getByLabelText(/Email.*Collega una casella/)).toBeDisabled();fireEvent.click(screen.getByRole("button",{name:"Simula promemoria salvato"}));expect(h.simula).toHaveBeenCalledOnce();expect(h.salva).not.toHaveBeenCalled();expect(h.rpc).not.toHaveBeenCalled();});
it("ruolo personalizzato viene salvato con funzione base, senza permessi aziendali",()=>{render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));fireEvent.click(screen.getByRole("button",{name:"Aggiungi ruolo"}));fireEvent.click(screen.getByRole("button",{name:"Salva impostazioni"}));expect(h.salva).toHaveBeenCalledWith(expect.objectContaining({versione:0,ruoli:[expect.objectContaining({base:"operaio",attivo:true,id:expect.stringMatching(/^azienda:/)})]}),expect.any(Object));});
it("errore servizio o permessi offre riprova e non un salvataggio apparente",()=>{h.hook.mockReturnValue({query:{isError:true,isLoading:false,refetch:vi.fn()},salva:{},preferenze:{},simula:{}});render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));expect(screen.getByRole("alert")).toHaveTextContent("verifica il servizio e i permessi");expect(screen.queryByRole("button",{name:"Salva impostazioni"})).not.toBeInTheDocument();});

it("cambio azienda chiude il dialogo e scarta la bozza A anche con B in cache alla stessa versione",()=>{
 const a={...config,ruoli:[...config.ruoli,{id:"azienda:a",nome:"Ruolo A",base:"operaio",attivo:true}]};
 const b={...config,ruoli:[...config.ruoli,{id:"azienda:b",nome:"Ruolo B",base:"operaio",attivo:true}]};
 h.hook.mockImplementation(()=>({companyId:h.company,query:{data:h.company==="azienda-A"?a:b,isLoading:false,isError:false},salva:{mutate:h.salva},preferenze:{mutate:h.preferenze},simula:{mutate:h.simula}}));
 const view=render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));
 fireEvent.change(screen.getByDisplayValue("Ruolo A"),{target:{value:"Modifica A non salvata"}});
 h.company="azienda-B";view.rerender(<ImpostazioniProgrammazione/>);expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));expect(screen.getByDisplayValue("Ruolo B")).toBeInTheDocument();expect(screen.queryByDisplayValue("Modifica A non salvata")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Salva impostazioni"}));expect(h.salva).toHaveBeenCalledWith(expect.objectContaining({ruoli:[expect.objectContaining({nome:"Ruolo B"})]}),expect.any(Object));
});

it("canale già selezionato ma scollegato resta deselezionabile per azienda e preferenze personali",()=>{const cfg={...config,promemoria:{...config.promemoria,canali:["email"],attivo:false},preferenze:{canali:["email"]}};h.hook.mockReturnValue({companyId:h.company,query:{data:cfg,isLoading:false,isError:false},salva:{mutate:h.salva},preferenze:{mutate:h.preferenze},simula:{mutate:h.simula}});render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));const azienda=screen.getByLabelText(/Email.*Collega una casella/);expect(azienda).toBeEnabled();fireEvent.click(azienda);fireEvent.click(screen.getByRole("button",{name:"Salva impostazioni"}));expect(h.salva).toHaveBeenCalledWith(expect.objectContaining({promemoria:expect.objectContaining({attivo:false,canali:[]})}),expect.any(Object));fireEvent.click(screen.getByLabelText("Email"));fireEvent.click(screen.getByRole("button",{name:"Salva le tue preferenze"}));expect(h.preferenze).toHaveBeenCalledWith([],expect.any(Object));});

it("regole per evento selezionano canali distinti e restano in simulazione prima di salvare",()=>{
 const cfg:ConfigurazioneProgrammazione={...config,eventi_disponibili:true,connettori:[...config.connettori.filter(c=>c.id!=="email"),{id:"email",disponibile:true,motivo:null,opzioni:[{id:"casella",nome:"Ufficio"}]}]};
 h.hook.mockReturnValue({companyId:h.company,query:{data:cfg,isLoading:false,isError:false},salva:{mutate:h.salva},preferenze:{mutate:h.preferenze},simula:{mutate:h.simula},simulaEventi:{mutate:h.simulaEventi}});
 render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));
 expect(screen.getByRole("combobox",{name:"Modalità notifiche per evento"})).toHaveValue("simulazione");fireEvent.click(screen.getByRole("checkbox",{name:"Programma modificato: Email"}));
 expect(screen.getByRole("checkbox",{name:"Programma pubblicato: Email"})).not.toBeChecked();fireEvent.change(screen.getByRole("combobox",{name:"Mittente eventi email"}),{target:{value:"casella"}});
 expect(h.salva).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("button",{name:"Salva impostazioni"}));expect(h.salva).toHaveBeenCalledWith(expect.objectContaining({eventi:expect.objectContaining({modalita:"simulazione",canali:["email"],email_connessione:"casella",regole:expect.objectContaining({modifica:["email"],pubblicazione:[]})})}),expect.any(Object));
 fireEvent.click(screen.getByRole("button",{name:"Simula regole evento salvate"}));expect(h.simulaEventi).toHaveBeenCalledOnce();expect(h.rpc).not.toHaveBeenCalled();
});
it("servizio precedente non finge di salvare regole per evento",()=>{
 render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));expect(screen.getByText(/Le regole per evento non sono ancora disponibili/)).toBeVisible();expect(screen.queryByRole("checkbox",{name:"Programma pubblicato: Email"})).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Salva impostazioni"}));expect(h.salva.mock.calls[0][0]).not.toHaveProperty("eventi");
});
it("un canale evento scollegato può essere rimosso, senza modificare gli altri eventi",()=>{
 const eventi=eventiProgrammazioneDefault();eventi.canali=["email"];eventi.regole.modifica=["email"];const cfg:ConfigurazioneProgrammazione={...config,eventi,eventi_disponibili:true};
 h.hook.mockReturnValue({companyId:h.company,query:{data:cfg,isLoading:false,isError:false},salva:{mutate:h.salva},preferenze:{mutate:h.preferenze},simula:{mutate:h.simula},simulaEventi:{mutate:h.simulaEventi}});render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));expect(screen.getByRole("checkbox",{name:"Programma modificato: Email"})).toBeEnabled();expect(screen.getByRole("checkbox",{name:"Programma pubblicato: Email"})).toBeDisabled();fireEvent.click(screen.getByRole("checkbox",{name:"Programma modificato: Email"}));fireEvent.click(screen.getByRole("button",{name:"Salva impostazioni"}));expect(h.salva).toHaveBeenCalledWith(expect.objectContaining({eventi:expect.objectContaining({canali:[],regole:expect.objectContaining({modifica:[]})})}),expect.any(Object));
});

it("ricevere email non richiede una casella personale per inviarle",()=>{
 const cfg:ConfigurazioneProgrammazione={...config,connettori:config.connettori.map(c=>c.id==="email"?{...c,ricezione_disponibile:true}:c)};
 h.hook.mockReturnValue({companyId:h.company,query:{data:cfg,isLoading:false,isError:false},salva:{mutate:h.salva},preferenze:{mutate:h.preferenze},simula:{mutate:h.simula}});render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));expect(screen.getByLabelText(/Email.*Collega una casella/)).toBeDisabled();expect(screen.getByLabelText("Email")).toBeEnabled();fireEvent.click(screen.getByLabelText("Email"));fireEvent.click(screen.getByRole("button",{name:"Salva le tue preferenze"}));expect(h.preferenze).toHaveBeenCalledWith(["in_app","email"],expect.any(Object));
});
it("una sezione alla volta: l'indice mostra lo stato e le modifiche restano cambiando sezione",()=>{
 Element.prototype.scrollIntoView=Element.prototype.scrollIntoView??(()=>{});
 render(<ImpostazioniProgrammazione/>);fireEvent.click(screen.getByRole("button",{name:"Impostazioni"}));
 const nav=screen.getAllByRole("navigation",{name:"Sezioni"}).at(-1)!;
 expect(document.getElementById("imp-promemoria")).not.toHaveClass("hidden");expect(document.getElementById("imp-ruoli")).toHaveClass("hidden");
 const ruoli=within(nav).getByRole("button",{name:/Ruoli/});expect(ruoli).toHaveTextContent("Solo quelli di base");
 fireEvent.click(ruoli);expect(ruoli).toHaveAttribute("aria-current","true");
 expect(document.getElementById("imp-ruoli")).not.toHaveClass("hidden");expect(document.getElementById("imp-promemoria")).toHaveClass("hidden");
 fireEvent.click(screen.getByRole("button",{name:"Aggiungi ruolo"}));
 expect(ruoli).toHaveTextContent("1 tuo");expect(within(ruoli).getByLabelText("Modifiche non salvate")).toBeInTheDocument();
 fireEvent.click(within(nav).getByRole("button",{name:/Promemoria/}));fireEvent.click(ruoli);
 expect(ruoli).toHaveTextContent("1 tuo");
});
