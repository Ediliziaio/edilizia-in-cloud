import { fireEvent,render,screen } from "@testing-library/react";
import { expect,it,vi } from "vitest";
import { IncollaExcelDialog } from "@/components/orders/generali/piano/IncollaExcelDialog";
const invia=vi.hoisted(()=>vi.fn());
vi.mock("@/hooks/useGeneralePiano",()=>({useAggiungiVoci:()=>({mutate:invia,isPending:false})}));
it("incolla lordo ed evita doppie conversioni fra anteprima e conferma",()=>{
 render(<IncollaExcelDialog open onOpenChange={()=>{}} generaleId="g" versioneId="v" figlie={[]} partenza="2026-01"/>);
 fireEvent.change(document.querySelector("textarea")!,{target:{value:"Descrizione;Tipo;Importo\nTerreno;Uscita;122\nVendita;Entrata;244"}});
 for(const value of ["22","netto","22"]) fireEvent.change(screen.getByLabelText(/Importi nel foglio/),{target:{value}});
 expect(invia).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Aggiungi 2 voci"}));
 expect(invia.mock.calls[0][0]).toEqual([expect.objectContaining({importo:100,aliquotaIva:22}),expect.objectContaining({importo:200,aliquotaIva:22})]);
});
