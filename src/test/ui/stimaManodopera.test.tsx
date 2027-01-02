import { cleanup,render,screen } from "@testing-library/react";
import { afterEach,expect,it,vi } from "vitest";
import type { ComponentProps } from "react";
import { StimaManodopera } from "@/components/orders/StimaManodopera";

vi.mock("@/hooks/useCostoDaCedolini",()=>({useCostoDaCedolini:()=>({data:{
  rapportini:[{data_lavoro:"2027-01-03",presenze_registrate:[{employee_id:"m",ore:8,costo:208}]}],
  cedolini:[{employee_id:"m",anno:2027,mese:1,ore_lavorate:160,lordo:3400,contributi_datore:1080}],
}})}));
afterEach(cleanup);
const props={
  ordine:"o",ricavo:1000,costi:308,registrati:308,budget:516,impegniExtra:0,sal:500,chiusa:false,verificato:true,
  piano:{riconciliaPaghe:true,previsto:{manodopera:416},fonti:{
    allAssignments:[{source:"employee",phase_id:"p",employee_id:"m",hours:8,planned_hours:16,cost_preventivo:416,cost_consuntivo:208}],
    phases:[{id:"p",status:"in_corso",percentuale:50}],
  }},
} as unknown as ComponentProps<typeof StimaManodopera>;
it("rettifica sia il SAL che la previsione senza sommare di nuovo il costo approvato",()=>{
  render(<StimaManodopera {...props}/>);
  expect(screen.getByText(/Margine stimato a fine lavori/).textContent).toContain("468,00");
  expect(screen.getByText(/176,00/)).toBeInTheDocument();
  expect(screen.getByText(/Oltre budget di/).textContent).toContain("16,00");
});
it("senza budget completo l'effetto sul margine rimane separato",()=>{
  render(<StimaManodopera {...props} budget={null}/>);
  expect(screen.getByText(/Effetto sul margine/).textContent).toContain("-16,00");
  expect(screen.queryByText(/Margine stimato a fine lavori/)).toBeNull();
});
it("senza autorizzazione non mostra paghe già presenti in cache",()=>{
  const {container}=render(<StimaManodopera {...props} piano={{...props.piano,riconciliaPaghe:false}}/>);
  expect(container).toBeEmptyDOMElement();
});
it("a lavori conclusi mostra il confronto senza previsioni vuote e tiene chiusi i mesi",()=>{
  const {container}=render(<StimaManodopera {...props} chiusa budget={null}/>);
  expect(screen.getByText(/Effetto sul margine/).textContent).toContain("-16,00");
  expect(screen.getByText(/176,00/)).toBeInTheDocument();
  expect(container.textContent).not.toMatch(/residu|Stima parziale|a fine lavori|—|0 h alla tariffa/);
  const mesi = screen.getByText("Rapportini mese per mese");
  expect(mesi.closest("details")).not.toHaveAttribute("open");
  mesi.click();
  expect(mesi.closest("details")).toHaveAttribute("open");
  expect(screen.getByRole("row", {name:/2027.*8 h.*208,00.*224,00.*16,00/})).toBeInTheDocument();
});
it("senza verifiche non pubblica un margine sul SAL",()=>{
  render(<StimaManodopera {...props} verificato={false} chiusa/>);
  expect(screen.queryByText(/Margine sul SAL/)).toBeNull();
  expect(screen.getByText(/Effetto sul margine/)).toBeInTheDocument();
});
