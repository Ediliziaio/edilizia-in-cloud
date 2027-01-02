import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { VerificaRisultato } from "@/components/orders/VerificaRisultato";

vi.mock("@/hooks/useAffidabilitaConto",()=>({useAffidabilitaConto:()=>({esito:{controlli:[] as never[],nonControllati:[] as string[]}})}));
vi.mock("@/hooks/useCostoDaCedolini",()=>({useCostoDaCedolini:()=>({data:{
  rapportini:[{data_lavoro:"2027-01-03",presenze_registrate:[{employee_id:"m",ore:8,costo:208}]}],
  cedolini:[{employee_id:"m",anno:2027,mese:1,ore_lavorate:160,lordo:3400,contributi_datore:1080}],
}})}));
afterEach(cleanup);
const props={
  chiusa:true,apri:vi.fn(),bozze:false,
  fonti:{ordine:"o",registrati:308,sal:500,mesi:1,anomalie:[],merce:{bolle:1},
    piano:{riconciliaPaghe:true,fonti:{allAssignments:[{source:"employee",phase_id:"p",employee_id:"m",hours:8,cost_consuntivo:208}],phases:[]}}},
  p:{ricavi:{consuntivo:500,finale:500},costiDiretti:{consuntivo:308},struttura:{consuntivo:20},
    voci:[{key:"manodopera",label:"Manodopera",consuntivo:208,libero:null}]},
} as unknown as ComponentProps<typeof VerificaRisultato>;
it("segnala le bolle, collega la stima e cambia solo la simulazione",()=>{
  render(<VerificaRisultato {...props}/>);
  expect(screen.getByText("Verifica consegne e fatture")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/da stimare/}));
  expect(props.apri).toHaveBeenCalledWith("manodopera");
  expect(screen.getByText(/172,00/)).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole("combobox",{name:"Manodopera"}),{key:"Enter"});
  fireEvent.click(screen.getByRole("option",{name:"Cedolini"}));
  expect(screen.getByText(/156,00/)).toBeInTheDocument();
  expect(props.p.costiDiretti.consuntivo).toBe(308);
});
it("non applica i cedolini se la base dei costi non coincide",()=>{
  render(<VerificaRisultato {...props} fonti={{...props.fonti,registrati:300}}/>);
  expect(screen.queryByRole("combobox",{name:"Manodopera"})).toBeNull();
  expect(screen.getByText("Verifica SAL e costi")).toBeInTheDocument();
});
it("il riparto percentuale simula la perdita senza sommare di nuovo la quota storica",()=>{
  render(<VerificaRisultato {...props}/>);
  fireEvent.keyDown(screen.getByRole("combobox",{name:"Quota struttura"}),{key:"Enter"});
  fireEvent.click(screen.getByRole("option",{name:"Ricavi (%)"}));
  fireEvent.change(screen.getByRole("textbox",{name:"Ricavi (%)"}),{target:{value:"40,5"}});
  expect(screen.getByText(/-10,50/)).toBeInTheDocument();
  expect(screen.getByText(/202,50/)).toBeInTheDocument();
  expect(props.p.struttura.consuntivo).toBe(20);
});
it("il pannello senza SAL mostra la spesa registrata anche se non può calcolare il margine",()=>{
  render(<VerificaRisultato {...props} chiusa={false} fonti={{...props.fonti,sal:null}}
    p={{...props.p,ricavi:{...props.p.ricavi,consuntivo:null}}}/>);
  expect(screen.getByRole("row",{name:/Costi diretti 308,00/})).toBeInTheDocument();
  expect(screen.getByRole("row",{name:"Margine diretto — —"})).toBeInTheDocument();
});
