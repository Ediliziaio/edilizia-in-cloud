import {it,expect} from "vitest";
import {render,screen,fireEvent,within} from "@testing-library/react";
import {SimulaAbbinamenti} from "@/components/costi/SimulaAbbinamenti";
import type {UnifiedCost} from "@/lib/costsUtils";
import type {CostBankMatch} from "@/lib/costiBankMatch";
it("simula due saldi e un acconto senza riutilizzare i movimenti",()=>{
 const costs=["Ufficio","Leasing","Piattaforma","Vigilanza"].map((name,i)=>({name,id:String(i)} as UnifiedCost));
 const debits=[-1647,-1195.6,-400].map((amount,i)=>({id:"t"+i,amount,booking_date:"2026-12-10",description:"SIM"+i}));
 const balances=new Map([164700,119560,78080,22570].map((n,i)=>[String(i),n]));
 const matches=debits.slice(0,2).map((tx,i)=>({tx,cost:costs[i]} as CostBankMatch));
 render(<SimulaAbbinamenti costs={costs} balances={balances} debits={debits} matches={matches}/>);
 fireEvent.click(screen.getByText("Prova le proposte"));
 fireEvent.change(screen.getByLabelText("Movimento per Piattaforma"),{target:{value:"t2"}});
 expect(screen.getByText(/Acconto simulato/).textContent).toContain("380,80");
 expect(screen.getByText(/^Residuo 606,50/)).toBeTruthy();
 expect(within(screen.getByLabelText("Movimento per Ufficio")).queryByText(/SIM2/)).toBeNull();
 fireEvent.click(screen.getByText("Azzera"));
 expect(screen.getByText(/^Residuo 3.849,10/)).toBeTruthy();
});
