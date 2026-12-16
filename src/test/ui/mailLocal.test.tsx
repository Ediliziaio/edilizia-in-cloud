import '@testing-library/jest-dom/vitest';
import {it,expect,vi,afterEach,beforeEach} from "vitest";
import {render,screen,cleanup,fireEvent,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {EmailComposeDialog,type ComposeContext} from "@/pages/azienda/email/components/EmailComposeDialog";
import {EmailDraftList} from "@/pages/azienda/email/components/EmailDraftList";
import {EmailSearchBar} from "@/pages/azienda/email/components/EmailSearchBar";
import {EmailList} from "@/pages/azienda/email/components/EmailList";
import {cleanMailText,mailNextStep} from "@/pages/azienda/email/lib/mailPresentation";
const db=vi.hoisted(()=>({company:"",account:"",fail:false, rows:[] as Record<string,unknown>[],invoke:vi.fn(),rpc:vi.fn(),where:vi.fn(),upload:vi.fn()}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"local"},effectiveCompany:{id:db.company}})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  functions:{invoke:db.invoke},rpc:db.rpc,storage:{from:()=>({upload:db.upload})},
  from:(table:string)=>{
    const rows=table==="email_outbox"?db.rows:table==="v_email_oauth_connections_meta"?[{id:db.account,provider:"imap",email_address:"test@example.invalid"}]:
      [1,2].map(n=>({id:"m"+n,thread_id:"thread",subject:"Ordine demo",from_name:"Mittente lungo ".repeat(20),received_at:"2026-01-01",preview:"data:image/png;base64,abc "+"Test ".repeat(100),is_read:false}));
    const chain={select:()=>chain,order:()=>chain,range:()=>chain,abortSignal:()=>chain,not:()=>chain,
      eq:(key:string,value:string)=>{db.where(key,value);return chain;},
      in:(key:string,values:string[])=>{db.where(key,values);return chain;},
      insert:(row:Record<string,unknown>)=>({select:()=>({single:async()=>{
        if(db.fail)return {error:new Error("offline")};
        db.rows.push({...row,id:"d1",updated_at:"2026-01-01"});
        return {data:{id:"d1"}};
      }})}),
      then:(resolve:(value:unknown)=>void)=>resolve({data:rows,count:rows.length,error:null as null})};
    return chain;
  }
}}));
vi.mock("@/components/email/EmailTemplatePicker",()=>({EmailTemplatePicker:():null=>null}));
vi.mock("@/pages/azienda/email/components/RecipientField",()=>({RecipientField:({value}:{value:string})=><span>{value}</span>}));
vi.mock("@/pages/azienda/email/components/RichTextEditor",()=>({RichTextEditor:({value}:{value:string})=><span>{value}</span>}));
function mount(ui:React.ReactNode){
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  return render(<MemoryRouter><QueryClientProvider client={client}>{ui}</QueryClientProvider></MemoryRouter>);
}
beforeEach(()=>{db.fail=false;db.rows=[];vi.clearAllMocks();});
afterEach(()=>{cleanup();expect(db.invoke).not.toHaveBeenCalled();});
for(const company of ["Superadmin","Demo Azienda 2"]){
  it(company+" · chiusura rapida e recupero di copie, corpo, file e conversazione",async()=>{
    db.company=company;db.account="imap-"+company;
    const close=vi.fn();
    const context:ComposeContext={mode:"new",initialTo:["test@example.invalid"],initialCc:["cc@example.invalid"],initialBcc:["bcc@example.invalid"],initialBody:"Corpo di prova",draftThread:"thread",draftReply:"m1",initialAttachments:[{name:"prova.pdf",size:32,mime:"application/pdf",storage_path:"local/prova.pdf"}]};
    const view=mount(<EmailComposeDialog open context={context} onOpenChange={close}/>);
    await waitFor(()=>expect(screen.getByRole("combobox")).toHaveTextContent("test@example.invalid"));
    fireEvent.change(screen.getByLabelText("Oggetto"),{target:{value:"Rilievo"}});
    fireEvent.click(screen.getAllByText("Chiudi").at(-1)!);
    await waitFor(()=>expect(close).toHaveBeenCalledWith(false));
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({status:"draft",user_id:"local",company_id:company,oauth_connection_id:db.account,subject:"Rilievo"});
    view.unmount();
    const open=vi.fn();
    const list=mount(<EmailDraftList companyId={company} userId="local" accounts={[db.account]} search="" onOpen={open}/>);
    fireEvent.click(await screen.findByText("Rilievo"));
    expect(db.where).toHaveBeenCalledWith("oauth_connection_id",[db.account]);
    expect(db.where).toHaveBeenCalledWith("status","draft");
    expect(open).toHaveBeenCalledWith(expect.objectContaining({...context,initialOutboxId:"d1",initialAccountId:db.account,initialAttachments:[expect.objectContaining({name:"prova.pdf"})]}));
    list.unmount();
    close.mockClear();
    mount(<EmailComposeDialog open context={open.mock.calls[0][0]} onOpenChange={close}/>);
    await waitFor(()=>expect(screen.getByRole("combobox")).toHaveTextContent("test@example.invalid"));
    expect(screen.getByLabelText("Oggetto")).toHaveValue("Rilievo");
    expect(screen.getByText(/Corpo di prova/)).toBeVisible();
    expect(screen.getByText(/prova.pdf/)).toBeVisible();
    fireEvent.click(screen.getAllByText("Chiudi").at(-1)!);
    await waitFor(()=>expect(close).toHaveBeenCalledWith(false));
    expect(db.rows).toHaveLength(1);
  });
  it(company+" · non chiude se il salvataggio fallisce",async()=>{
    db.company=company;db.account="demo";db.fail=true;const close=vi.fn();
    mount(<EmailComposeDialog open context={{mode:"new",initialSubject:"Da conservare"}} onOpenChange={close}/>);
    await waitFor(()=>expect(screen.getByRole("combobox")).toHaveTextContent("test@example.invalid"));
    fireEvent.click(screen.getAllByText("Chiudi").at(-1)!);
    expect(await screen.findByText("Errore salvataggio")).toBeVisible();
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Oggetto")).toHaveValue("Da conservare");
  });
  it(company+" · un allegato lento non passa alla prossima bozza", async()=>{
    db.company=company;db.account="test";
    let finish!:()=>void;
    db.upload.mockImplementation(()=>new Promise(resolve=>{finish=()=>resolve({error:null as null});}));
    const close=vi.fn();
    const view=mount(<EmailComposeDialog open context={{mode:"new",initialSubject:"Computo"}} onOpenChange={close}/>);
    await waitFor(()=>expect(screen.getByRole("combobox")).toHaveTextContent("test@example.invalid"));
    const file=new File(["esempio"],"esempio.pdf",{type:"application/pdf"});
    fireEvent.change(document.querySelector('input[type=file]')!,{target:{files:[file]}});
    await waitFor(()=>expect(db.upload).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(document,{key:"Escape"});
    expect(close).not.toHaveBeenCalled();
    finish();
    await screen.findByTitle("Rimuovi");
    fireEvent.click(screen.getAllByText("Chiudi").at(-1)!);
    await waitFor(()=>expect(close).toHaveBeenCalledWith(false));
    expect(db.rows[0].attachments).toEqual([expect.objectContaining({filename:"esempio.pdf"})]);
    view.unmount();
    mount(<EmailComposeDialog open context={{mode:"new"}} onOpenChange={vi.fn()}/>);
    expect(screen.queryByTitle("Rimuovi")).toBeNull();
  });
  it(company+" · nessun cambio automatico di mittente scollegato",async()=>{
    db.company=company;db.account="altro";
    mount(<EmailComposeDialog open context={{mode:"new",initialAccountId:"scollegato"}} onOpenChange={vi.fn()}/>);
    await screen.findByText(/Il mittente originale/);
    expect(screen.getByRole("button",{name:"Invia"})).toBeDisabled();
  });
  it(company+" · raggruppa due messaggi e contrassegna solo quelli della casella",async()=>{
    db.company=company;db.account="imap-"+company;db.rpc.mockResolvedValue({data:true,error:null as null});
    mount(<EmailList scopedAccountIds={[db.account,"secondary"]} filter={{folder:{type:"system",key:"inbox"}}} selectedThreadId={null} onSelectThread={vi.fn()}/>);
    fireEvent.click(await screen.findByRole("checkbox",{name:"Seleziona Ordine demo"}));
    fireEvent.click(screen.getByText("Contrassegna"));
    await screen.findByText("Conversazioni aggiornate");
    expect(db.rpc).toHaveBeenCalledTimes(2);
    expect(db.where).toHaveBeenCalledWith("oauth_connection_id",[db.account,"secondary"]);
    expect(db.rpc).toHaveBeenCalledWith("email_inbox_toggle_flag",expect.objectContaining({p_flag:"starred"}));
  });
}
it("pulisce anteprime senza modificare il testo originario",()=>{
  expect(cleanMailText("CaffÃ¨ â€“ prova .slogan:before {color:red} data:image/png;base64,abc")).toBe("Caffè – prova");
});
it("Silvio distingue conferme, contestazioni, testo citato e newsletter",()=>{
  expect(mailNextStep("Conferma ordine","")).toContain("quantità");
  expect(mailNextStep("Conferma ordine","Contestazione")).toContain("ticket");
  expect(mailNextStep("Richiesta preventivo","")).toContain("misure");
  expect(mailNextStep("Risposta","Grazie\n> Sopralluogo")).toBeNull();
  expect(mailNextStep("Newsletter","Nostra offerta")).toBeNull();
});

it("ricerca combinata e cancellazione senza nuovi invii",async()=>{
  const search=vi.fn();
  mount(<EmailSearchBar onSearch={search}/>);
  fireEvent.change(screen.getByLabelText("Cerca nello storico email"),{target:{value:"from:demo@example.invalid has:attachment preventivo"}});
  await waitFor(()=>expect(search).toHaveBeenCalledWith(expect.objectContaining({from:"demo@example.invalid",hasAttachment:true,text:"preventivo"})));
  fireEvent.click(screen.getByLabelText("Cancella ricerca"));
  await waitFor(()=>expect(search).toHaveBeenLastCalledWith(null));
});

for(const company of ["Superadmin","Demo Azienda 2"]){
  it(company+" · annulla entro dieci secondi prima di creare una coda",async()=>{
    db.company=company;db.account="test";
    mount(<EmailComposeDialog mailboxTools open context={{mode:"new",initialSubject:"Test",initialTo:["test@example.invalid"]}} onOpenChange={vi.fn()}/>);
    await waitFor(()=>expect(screen.getByRole("combobox")).toHaveTextContent("test@example.invalid"));
    fireEvent.click(screen.getByRole("button",{name:"Invia"}));
    fireEvent.click(screen.getByText("Annulla invio"));
    expect(screen.queryByText("Annulla invio")).toBeNull();
    expect(db.rows).toHaveLength(0);
  });
  it(company+" · programma senza invocare il provider",async()=>{
    db.company=company;db.account="test";const close=vi.fn();
    mount(<EmailComposeDialog mailboxTools open context={{mode:"new",initialSubject:"Test",initialTo:["test@example.invalid"]}} onOpenChange={close}/>);
    await waitFor(()=>expect(screen.getByRole("combobox")).toHaveTextContent("test@example.invalid"));
    fireEvent.change(screen.getByLabelText("Data e ora invio"),{target:{value:"2099-01-02T10:00"}});
    fireEvent.click(screen.getByRole("button",{name:"Programma invio"}));
    await waitFor(()=>expect(close).toHaveBeenCalledWith(false));
    expect(db.rows).toMatchObject([{scheduled_by_mailbox:true,status:"queued",scheduled_for:new Date("2099-01-02T10:00").toISOString()}]);
  });
}

it("data e ora leggibili anche con nomi e anteprime lunghe",async()=>{
 db.company="Demo Azienda 2";
 mount(<EmailList scopedAccountIds={["test","secondary"]} filter={{folder:{type:"system",key:"inbox"}}} selectedThreadId={null} onSelectThread={vi.fn()}/>);
 await screen.findByRole("checkbox",{name:"Seleziona Ordine demo"});
 const stamp=document.querySelector("time");
 expect(stamp).toHaveTextContent(/01\/01(\/26)? · \d\d:\d\d/);
 expect(stamp).toHaveClass("shrink-0","whitespace-nowrap");
});
it("una call conoscitiva non è una fattura, una coda non è un ordine",async()=>{
 const {predictEmailReconciliation:predict}=await import("@/pages/azienda/email/lib/predictiveReconciliation");
 expect(predict({subject:"Possibile collaborazione commerciale",body:"call conoscitiva in coda"}).targets).toEqual([]);
 expect(predict({subject:"ODA-123",body:"fattura allegata"}).targets.map(t=>t.type)).toEqual(expect.arrayContaining(["oda","fattura"]));
});

for(const company of ["Superadmin","Demo Azienda 2"]){
  it(company+" · blocca il totale oltre 25 MB prima della coda",async()=>{
    db.company=company;db.account="test";
    mount(<EmailComposeDialog mailboxTools open context={{mode:"new",initialSubject:"Test",initialTo:["test@example.invalid"],
      initialAttachments:["a","b"].map(name=>({name,size:14*1024**2,mime:"application/pdf",storage_path:name}))}} onOpenChange={vi.fn()}/>);
    await waitFor(()=>expect(screen.getByRole("combobox")).toHaveTextContent("test@example.invalid"));
    fireEvent.click(screen.getByRole("button",{name:"Invia"}));
    expect(screen.getByText(/superano 25 MB totali/)).toBeInTheDocument();
    expect(db.rows).toHaveLength(0);
  });
  it(company+" · avvisa se manca il documento citato",async()=>{
    db.company=company;db.account="test";
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
    try {
      mount(<EmailComposeDialog mailboxTools open context={{mode:"new",initialSubject:"Test",initialBody:"In allegato il listino",initialTo:["test@example.invalid"]}} onOpenChange={vi.fn()}/>);
      await waitFor(()=>expect(screen.getByRole("combobox")).toHaveTextContent("test@example.invalid"));
      fireEvent.click(screen.getByRole("button",{name:"Invia"}));
      expect(confirm).toHaveBeenCalledOnce();
      expect(db.rows).toHaveLength(0);
    } finally {confirm.mockRestore();}
  });
}
