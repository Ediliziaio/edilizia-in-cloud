import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProntezzaBadge, ProntezzaPanel } from "@/components/operations/ProntezzaOperativa";
import type { ProntezzaCommessa } from "@/lib/operations/readiness";
const C = "d2000000-0000-4000-a000-000000000002", O = "d2000000-0000-4000-a000-000000000020", DAY = "2026-12-04";
function value(patch: Partial<ProntezzaCommessa> = {}): ProntezzaCommessa {
  return { companyId: C, orderId: O, giorno: DAY, stato: "pronto", ruleVersion: "operations-readiness-v1", evaluatedAt: DAY + "T10:00:00Z", completa: true,
    fonti: { programma: {stato:"ready",updatedAt:DAY+"T10:00:00Z"}, risorse: {stato:"ready",updatedAt:DAY+"T10:00:00Z"}, materiali: {stato:"ready",updatedAt:DAY+"T10:00:00Z"}, sicurezza: {stato:"ready",updatedAt:DAY+"T10:00:00Z"}, prerequisiti: {stato:"ready",updatedAt:DAY+"T10:00:00Z"} }, motivi: [], ...patch };
}
function panel(patch: Partial<React.ComponentProps<typeof ProntezzaPanel>> = {}) {
  return render(<MemoryRouter><ProntezzaPanel companyId={C} giorno={DAY} orders={[{id:O,label:"Cantiere dimostrativo"}]} byOrder={{[O]:value()}} isPending={false} {...patch}/></MemoryRouter>);
}
afterEach(cleanup);
describe("Prontezza condivisa: presentazione senza falsi verdi", () => {
  it.each([["pronto","Pronto"],["con_riserva","Con riserva"],["da_verificare","Da verificare"],["a_rischio","A rischio"],["bloccato","Bloccato"],["dati_insufficienti","Dati insufficienti"]] as const)("mostra lo stato %s senza nuovo calcolo",(stato,label)=>{
    render(<ProntezzaBadge value={value({stato})}/>);expect(screen.getByText(label)).toBeInTheDocument();
  });
  it("non mostra Pronto quando la copertura è incompleta o una fonte è negata",()=>{
    const v=value({completa:false});v.fonti.sicurezza={stato:"denied",updatedAt:null};panel({byOrder:{[O]:v}});
    expect(screen.queryByText("Pronto",{exact:true})).not.toBeInTheDocument();expect(screen.getByText("Dati insufficienti",{exact:true})).toBeInTheDocument();expect(screen.getByText(/0 pronti verificati/)).toBeInTheDocument();
  });
  it("un DTO che dichiara pronto senza data verificata non produce un badge verde",()=>{panel({byOrder:{[O]:value({evaluatedAt:null})}});expect(screen.queryByText("Pronto",{exact:true})).not.toBeInTheDocument();expect(screen.getByText("Dati insufficienti",{exact:true})).toBeInTheDocument();});
  it("una rilettura pendente o fallita non riutilizza titolo e motivi precedenti",()=>{
    const rendered=panel({isPending:true});expect(screen.getByRole("status")).toHaveTextContent("Controllo le fonti");expect(screen.queryByText("Cantiere dimostrativo")).not.toBeInTheDocument();
    rendered.rerender(<MemoryRouter><ProntezzaPanel companyId={C} giorno={DAY} orders={[{id:O,label:"Cantiere dimostrativo"}]} byOrder={{[O]:value()}} isPending={false} error={new Error("payload privato")}/></MemoryRouter>);
    expect(screen.getByRole("alert")).toHaveTextContent("Nessun cantiere viene considerato pronto");expect(screen.queryByText("payload privato")).not.toBeInTheDocument();expect(screen.queryByText("Cantiere dimostrativo")).not.toBeInTheDocument();
  });
  it.each([{companyId:"altra-azienda"},{giorno:"2026-12-05"},{orderId:"altra-commessa"}])("scarta DTO di un altro ambito %j",patch=>{
    panel({byOrder:{[O]:value(patch)}});expect(screen.getByText("Dati insufficienti",{exact:true})).toBeInTheDocument();expect(screen.queryByText("Pronto",{exact:true})).not.toBeInTheDocument();
  });
  it("nasconde motivi e link di fonti negate; lascia evidenze autorizzate parziali qualificate",()=>{
    const v=value({stato:"bloccato",completa:false,motivi:[{codice:"privato",fonte:"sicurezza",livello:"blocco",testo:"SALUTE RISERVATA",azioneUrl:"/azienda/sicurezza"},{codice:"guasto",fonte:"risorse",livello:"blocco",testo:"Mezzo da verificare",azioneUrl:"/azienda/mezzi"}]});v.fonti.sicurezza={stato:"denied",updatedAt:null};v.fonti.risorse={stato:"partial",updatedAt:null};panel({byOrder:{[O]:v}});
    const row=screen.getByText("Cantiere dimostrativo").closest("details")!;fireEvent.click(within(row).getByText("Cantiere dimostrativo"));
    expect(screen.queryByText("SALUTE RISERVATA")).not.toBeInTheDocument();expect(screen.getByText("Mezzo da verificare")).toHaveTextContent("verifica parziale");expect(screen.getAllByRole("link",{name:"Apri controllo"})).toHaveLength(1);
    expect(screen.getByRole("link",{name:"Apri controllo"})).toHaveAttribute("href","/azienda/mezzi");
  });
  it.each(["https://foreign.invalid/azienda/ordine", "https://local.invalid/azienda/ordine", "//local.invalid/azienda/ordine", "javascript:alert(1)"])("rifiuta azioni esterne %s senza trasformarle in comandi",azioneUrl=>{
    panel({byOrder:{[O]:value({stato:"da_verificare",motivi:[{codice:"x",fonte:"materiali",livello:"verifica",testo:"Controlla i materiali",azioneUrl}]})}});
    expect(screen.queryByRole("link",{name:"Apri controllo"})).not.toBeInTheDocument();
  });
  it("filtra e pagina lo stesso insieme verificato senza dichiarare pronto il resto",()=>{
    const orders=Array.from({length:8},(_,n)=>({id:`o${n}`,label:`Cantiere ${n}`}));const byOrder=Object.fromEntries(orders.map((o,n)=>[o.id,value({orderId:o.id,stato:n===7?"bloccato":"dati_insufficienti",completa:false})]));panel({orders,byOrder});
    expect(screen.getByText("1–6 di 8")).toBeInTheDocument();expect(screen.queryByText("Cantiere 7")).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Successive"}));expect(screen.getByText("Cantiere 7")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Da sbloccare",exact:true}));expect(screen.getByText("Cantiere 7")).toBeInTheDocument();expect(screen.queryByText("Cantiere 0")).not.toBeInTheDocument();expect(screen.queryByRole("navigation",{name:"Pagine della prontezza"})).not.toBeInTheDocument();
  });
  it("senza azienda non mostra righe precedenti",()=>{
    panel({companyId:null});expect(screen.queryByText("Cantiere dimostrativo")).not.toBeInTheDocument();expect(screen.getByText(/Seleziona un’azienda/)).toBeInTheDocument();
  });
});


describe("Controlli della giornata: riepilogo compatto", () => {
  it("mostra una sola riga iniziale senza vecchio titolo, filtri o nomi delle commesse",()=>{
    panel({compact:true,byOrder:{[O]:value({stato:"bloccato",completa:false})},onApri:vi.fn()});
    expect(screen.getByRole("heading",{name:"Controlli della giornata"})).toBeInTheDocument();
    expect(screen.getByText("1 bloccato",{exact:true})).toBeInTheDocument();
    expect(screen.queryByText("Prima di partire")).not.toBeInTheDocument();
    expect(screen.queryByText("Cantiere dimostrativo")).not.toBeInTheDocument();
    expect(screen.queryByRole("group",{name:"Filtra per prontezza"})).not.toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Dettagli"})).toHaveAttribute("aria-expanded","false");
    const controlled=screen.getByRole("button",{name:"Dettagli"}).getAttribute("aria-controls");
    expect(document.getElementById(controlled!)).toHaveAttribute("hidden");
    expect(screen.queryByRole("button",{name:/Apri commessa/})).not.toBeInTheDocument();
  });
  it("apre i dettagli solo su richiesta, con Apri inline, e li smonta richiudendo",()=>{
    const onApri=vi.fn();panel({compact:true,onApri});
    fireEvent.click(screen.getByRole("button",{name:"Dettagli"}));
    expect(screen.getByText("Cantiere dimostrativo")).toBeInTheDocument();
    expect(screen.queryByRole("group",{name:"Filtra per prontezza"})).not.toBeInTheDocument();
    const button=screen.getByRole("button",{name:"Apri commessa Cantiere dimostrativo"});
    expect(button.parentElement?.querySelector("details")).toBeTruthy();
    fireEvent.click(button);expect(onApri).toHaveBeenCalledWith(O);
    fireEvent.click(screen.getByRole("button",{name:"Chiudi"}));
    expect(screen.queryByText("Cantiere dimostrativo")).not.toBeInTheDocument();
  });
  it.each([{isPending:true},{error:new Error("RISERVATO")},{scopeConfirmed:false},{companyId:null}])("nasconde conteggi e dati quando il contesto non è corrente %j",patch=>{
    panel({compact:true,byOrder:{[O]:value({stato:"bloccato",completa:false})},...patch});
    expect(screen.queryByText("1 bloccato",{exact:true})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Dettagli"}));
    expect(screen.queryByText("Cantiere dimostrativo")).not.toBeInTheDocument();
    expect(screen.queryByText("RISERVATO")).not.toBeInTheDocument();
    expect(screen.queryByText(/1 pronto verificato/)).not.toBeInTheDocument();
  });
  it("rinnovo pendente ed errore eliminano subito il riepilogo precedente anche dopo l'apertura",()=>{
    const props={companyId:C,giorno:DAY,orders:[{id:O,label:"Cantiere dimostrativo"}],byOrder:{[O]:value({stato:"bloccato",completa:false})},compact:true,isPending:false};
    const rendered=render(<MemoryRouter><ProntezzaPanel {...props}/></MemoryRouter>);
    fireEvent.click(screen.getByRole("button",{name:"Dettagli"}));
    rendered.rerender(<MemoryRouter><ProntezzaPanel {...props} isPending/></MemoryRouter>);
    expect(screen.queryByText("1 bloccato",{exact:true})).not.toBeInTheDocument();
    expect(screen.queryByText("Cantiere dimostrativo")).not.toBeInTheDocument();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    rendered.rerender(<MemoryRouter><ProntezzaPanel {...props} error={new Error("no")}/></MemoryRouter>);
    expect(screen.queryByText("Cantiere dimostrativo")).not.toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
  it("cambio giorno richiude il riepilogo e non promuove DTO del giorno precedente",()=>{
    const props={companyId:C,giorno:DAY,orders:[{id:O,label:"Cantiere dimostrativo"}],byOrder:{[O]:value()},compact:true,isPending:false};
    const rendered=render(<MemoryRouter><ProntezzaPanel {...props}/></MemoryRouter>);
    fireEvent.click(screen.getByRole("button",{name:"Dettagli"}));
    rendered.rerender(<MemoryRouter><ProntezzaPanel {...props} giorno="2026-12-05"/></MemoryRouter>);
    expect(screen.getByRole("button",{name:"Dettagli"})).toHaveAttribute("aria-expanded","false");
    expect(screen.getByText("1 da verificare",{exact:true})).toBeInTheDocument();
    expect(screen.queryByText("1 pronto verificato",{exact:true})).not.toBeInTheDocument();
    expect(screen.queryByText("Cantiere dimostrativo")).not.toBeInTheDocument();
    rendered.rerender(<MemoryRouter><ProntezzaPanel {...props}/></MemoryRouter>);
    expect(screen.getByRole("button",{name:"Dettagli"})).toHaveAttribute("aria-expanded","false");
  });
  it("distingue rischio, blocco e dato da verificare senza falsi pronti",()=>{
    const orders=[{id:O,label:"A"},{id:"b",label:"B"},{id:"c",label:"C"}];
    panel({compact:true,orders,byOrder:{[O]:value({stato:"bloccato",completa:false}),b:value({orderId:"b",stato:"a_rischio",completa:false}),c:value({orderId:"c",completa:false})}});
    expect(screen.getByText("1 bloccato · 1 a rischio · 1 da verificare",{exact:true})).toBeInTheDocument();
    expect(screen.queryByText(/pronto verificato/)).not.toBeInTheDocument();
  });
  it("mantiene invariato il pannello completo per gli altri consumer",()=>{panel();expect(screen.getByRole("heading",{name:"Prima di partire"})).toBeInTheDocument();expect(screen.getByText("Cantiere dimostrativo")).toBeInTheDocument();});
});

describe("Controlli della giornata: sistemare sul posto", () => {
  it("un motivo risolvibile mostra il bottone dell'azione al posto del link, gli altri tengono il link",()=>{
    const esegui=vi.fn();
    const v=value({stato:"a_rischio",motivi:[{codice:"piano_vuoto",fonte:"risorse",livello:"verifica",testo:"Manca la squadra",azioneUrl:`/azienda/ordini?tab=programmazione&giorno=${DAY}`},{codice:"materiali_residuo",fonte:"materiali",livello:"rischio",testo:"Materiale da ordinare",azioneUrl:`/azienda/ordini/${O}`}]});
    const azioneDi=vi.fn((id:string,m:{codice:string})=>m.codice==="piano_vuoto"?{etichetta:"Assegna squadra",esegui}:null);
    panel({byOrder:{[O]:v},azioneDi});
    fireEvent.click(screen.getByText("Cantiere dimostrativo"));
    fireEvent.click(screen.getByRole("button",{name:"Assegna squadra"}));
    expect(esegui).toHaveBeenCalledTimes(1);expect(azioneDi).toHaveBeenCalledWith(O,expect.objectContaining({codice:"piano_vuoto"}));
    expect(screen.getAllByRole("link",{name:"Apri controllo"})).toHaveLength(1);
    expect(screen.getByRole("link",{name:"Apri controllo"})).toHaveAttribute("href",`/azienda/ordini/${O}`);
  });
});

describe("Controlli della giornata: pannello sovrapposto e compatto", () => {
  it("raggruppa le commesse senza dati in una riga, mostra i filtri solo se servono, si chiude con Esc",()=>{
    const orders=[{id:"a",label:"SIM-01"},{id:"b",label:"SIM-03"},{id:"c",label:"SIM-06"}];
    const v=(id:string)=>{const x=value({orderId:id,stato:"dati_insufficienti",completa:false});x.fonti.materiali={stato:"unknown",updatedAt:null};return x;};
    const onApri=vi.fn();panel({compact:true,orders,byOrder:{a:v("a"),b:v("b"),c:v("c")},onApri});
    fireEvent.click(screen.getByRole("button",{name:"Dettagli"}));
    expect(screen.queryByRole("group",{name:"Filtra per prontezza"})).not.toBeInTheDocument();
    expect(screen.getByText(/3 commesse · da completare: materiali/)).toBeInTheDocument();
    expect(document.querySelectorAll("details")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button",{name:"Apri commessa SIM-03"}));expect(onApri).toHaveBeenCalledWith("b");
    fireEvent.keyDown(document,{key:"Escape"});
    expect(screen.getByRole("button",{name:"Dettagli"})).toHaveAttribute("aria-expanded","false");
  });
  it("con stati diversi i filtri restano",()=>{
    panel({compact:true,orders:[{id:O,label:"A"},{id:"b",label:"B"}],byOrder:{[O]:value({stato:"bloccato",completa:false}),b:value({orderId:"b"})}});
    fireEvent.click(screen.getByRole("button",{name:"Dettagli"}));
    expect(screen.getByRole("group",{name:"Filtra per prontezza"})).toBeInTheDocument();
  });
});
