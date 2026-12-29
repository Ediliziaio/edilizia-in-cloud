import { it,expect,vi } from "vitest";
import { SuggerimentiAbbinamento, type SuggerimentiMovimento } from "@/components/tesoreria/MovimentoSuggerimenti";
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
import { render,screen,fireEvent } from "@testing-library/react";
import { liquidityWindows } from "@/lib/finance/liquidityWindows";
import { duplicateCandidates, nextBankSlot } from "@/lib/finance/treasuryChecks";
import { forecastFixture as data } from "@/test/fixtures/forecastDataset";
import { LiquidityWindows } from "@/components/forecast/LiquidityWindows";
import type {BankMovement} from "@/lib/finance/bankWorkspace";

const scenario={delayDays:30,includeEstimates:false,includeOverdueIncome:false};
const movements=data.movements.slice(0,2);
it("posticipa solo gli incassi e misura il recupero a 60 giorni",()=>{
 const rows=liquidityWindows(movements,1000000,data.today,scenario);
 expect(rows.map(r=>r.balance)).toEqual([-200000,1300000,1300000]);
 expect(rows.map(r=>r.delta)).toEqual([-1500000,0,0]);
 expect(rows[0].firstNegative).toBe(data.today);
 expect(liquidityWindows(movements,null,data.today,scenario)[0].balance).toBeNull();
});
it("propaga il periodo senza modificare i movimenti (lo scenario si sceglie nei filtri della pagina)",()=>{
 const select=vi.fn();
 render(<LiquidityWindows movements={movements} opening={1000000} today={data.today} scenario={scenario} partial={false} select={select}/>);
 fireEvent.click(screen.getByText(/60 giorni/));
 expect(select).toHaveBeenCalledWith(60);
 expect(movements[1].date).toBe("2026-10-16");
});
it("distingue due conti o valute e non segnala una stessa riga due volte",()=>{
 const a={id:"a",account_id:"c",currency:"EUR",amount:-30,transaction_type:"debit",description:"ACCONTO  A",booking_date:data.today} as BankMovement;
 const b={...a,id:"b",description:"acconto a"};
 expect(duplicateCandidates([a,a,b,{...a,id:"c",currency:"USD"},{...a,id:"d",account_id:"d"}])).toEqual([[a,b]]);
});
it.each([["2026-03-28T19:00Z","2026-03-29T05:00Z"],["2026-10-24T20:30Z","2026-10-25T06:00Z"],["2026-12-14T06:00Z","2026-12-14T17:00Z"]])("orario italiano dopo %s",(from,to)=>{
 expect(nextBankSlot(new Date(from))).toEqual(new Date(to));
});
it("un abbinamento pieno ma con la fattura successiva al pagamento chiede conferma e dice perché",()=>{
 const abbina=vi.fn();
 const c={tipo:"ricevuta",id:"fatt",key:"k",titolo:"Fattura 9",residuo:60};
 const controlli={avvisi:[{tipo:"data",key:"k",titolo:"Fattura 9",emissione:"2026-12-20",pagamento:"2026-12-12"}],inLettura:false,dateNonLette:false};
 const s={movementId:"m1",candidati:{},puoAbbinare:true,abbina,controlli,migliori:[{c,punteggio:100,motivi:["Stesso importo","Stessa controparte"]}]} as unknown as SuggerimentiMovimento;
 render(<SuggerimentiAbbinamento s={s} resto={60}/>);
 fireEvent.click(screen.getByRole("button",{name:/Abbina Fattura 9/}));
 expect(abbina).not.toHaveBeenCalled();
 expect(screen.getByText(/dopo il pagamento del/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Conferma"}));
 expect(abbina).toHaveBeenCalledExactlyOnceWith(c);
});
it("un abbinamento parziale richiede conferma e si annulla senza scrivere",()=>{
 const abbina=vi.fn();
 const c={tipo:"costo",id:"fatt",key:"k",titolo:"Acquisto",residuo:90};
 const s={movementId:"m1",candidati:{},puoAbbinare:true,abbina,controlli:{avvisi:[],inLettura:false,dateNonLette:false},migliori:[{c,punteggio:80,motivi:["Stessa controparte"]}]} as unknown as SuggerimentiMovimento;
 const view=render(<SuggerimentiAbbinamento s={s} resto={60}/>);
 const start=()=>fireEvent.click(screen.getByRole("button",{name:/Abbina Acquisto/}));
 start();
 expect(screen.getByRole("status").textContent).toContain("30,00");
 fireEvent.click(screen.getByText("Annulla"));
 expect(abbina).not.toHaveBeenCalled();
 start();
 view.rerender(<SuggerimentiAbbinamento s={{...s,movementId:"m2"}} resto={60}/>);
 expect(screen.queryByText("Conferma")).toBeNull();
 start();
 fireEvent.click(screen.getByRole("button",{name:"Conferma"}));
 expect(abbina).toHaveBeenCalledExactlyOnceWith(c);
});

it("segnala anche uno scoperto iniziale coperto oggi e rispetta la finestra", () => {
  const today = "2026-12-01";
  const receipt = { ...movements[0], date: today, direction: "in" as const, cents: 150000 };
  const timely = { ...scenario, delayDays: 0 };
  const view = render(<LiquidityWindows movements={[receipt]} opening={-100000} today={today} scenario={timely} partial={false} select={vi.fn()} />);
  expect(screen.getAllByText(/Primo saldo negativo il 01\/12\/2026/)).toHaveLength(3);
  view.unmount();
  const expense = { ...receipt, date: "2026-12-31", direction: "out" as const };
  expect(liquidityWindows([expense], 0, today, timely).map(w => w.firstNegative))
    .toEqual([undefined, expense.date, expense.date]);
  expect(liquidityWindows([receipt], null, today, timely)[0].firstNegative).toBeUndefined();
});
