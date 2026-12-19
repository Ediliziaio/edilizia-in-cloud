import {describe, it, vi, expect} from "vitest";
import {render, fireEvent, within} from "@testing-library/react";
import AgendaCommerciale from "@/components/marketing/AgendaCommerciale";
import {possibiliRiunioniComuni, stimaTrasferta, riepilogoVendite, suggerimentiContatto} from "@/lib/marketing/agendaCommerciale";
import type {MarketingAppointment} from "@/types/marketingCalendar";
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=> (s:string)=>s}));

const evento = (id:string, status:string, assigned_to:string|null="a"):MarketingAppointment => ({
  id,status,assigned_to, appointment_date:"2026-12-15", appointment_time:"09:00", appointment_end_time:"10:00",
  title:"Visita "+id, calendar_id:"cal", contact_id:null, description:null, is_completed:false, appointment_type:"altro",
});
const props = {
  eventi:[evento("1","venduto"),evento("2","perso","b"),evento("3","annullato"),{...evento("4","confermato"),is_blocked_slot:true}],
  giorno:"2026-12-15", utenti:[{id:"a",first_name:"Ada", last_name:"Demo"},{id:"b",first_name:"Bruno", last_name:"Demo"}],
  onGiorno:vi.fn(), apri:vi.fn(), conflitti:new Set(["1"]),
};
describe("Agenda commerciale",()=>{
  it("non inventa percentuali in assenza di esiti",()=>{
    expect(riepilogoVendite([evento("1","confermato")]).conversione).toBeNull();
    expect(riepilogoVendite([evento("1","venduto"),evento("2","perso"),evento("3","no_show")])).toMatchObject({conversione:50,assenti:1, followUp:1});
  });
  it("mostra i venditori e apre la scheda corretta senza divulgare il titolo del blocco",()=>{
    const ui=within(render(<AgendaCommerciale {...props} statistiche={false}/>).container);
    expect(ui.getByText("Conflitto")).toBeTruthy();
    expect(ui.getByText("Occupato")).toBeTruthy();
    expect(ui.queryByText("Visita 4")).toBeNull();
    expect(ui.queryByText("Visita 3")).toBeNull();
    fireEvent.click(ui.getByText("Visita 1"));
    expect(props.apri).toHaveBeenCalledWith(props.eventi[0]);
  });
  it("filtra le statistiche per venditore e naviga per mese",()=>{
    const ui=within(render(<AgendaCommerciale {...props} statistiche/>).container);
    expect(ui.getByText("50%")).toBeTruthy();
    fireEvent.change(ui.getByRole("combobox"), {target:{value:"b"}});
    expect(ui.getByText("0%")).toBeTruthy();
    fireEvent.change(ui.getByLabelText("Periodo"),{target:{value:"2027-01"}});
    expect(props.onGiorno).toHaveBeenCalledWith("2027-01-01");
  });
  it("ricava indizi distinti dal testo e ignora date e orari",()=>{
    expect(suggerimentiContatto("15/12/2026 10:15 Roma 42")).toEqual([]);
    expect(suggerimentiContatto("DEMO@example.org +39 333 123 4567 demo@example.org")).toEqual(["demo@example.org","+393331234567"]);
  });
  it("usa i metri della tratta e accetta la virgola decimale",()=>{
    expect(stimaTrasferta(15500,"0,60")).toBe(9.30);
    expect(stimaTrasferta(0,"0")).toBe(0);
    for(const input of ["","-2","12abc"]) expect(stimaTrasferta(1500,input)).toBeNull();
  });
});

it("riconosce una riunione condivisa senza fondere appuntamenti con lo stesso titolo",()=>{
  const a={...evento("1","confermato"),meeting_url:"https://meet.google.com/demo"};
  const b={...a,id:"2",assigned_to:"b"};
  expect(possibiliRiunioniComuni([a,b,{...b,id:"3",meeting_url:null},{...b,id:"4",appointment_time:"14:00"}])).toEqual(new Set(["1","2"]));
});
